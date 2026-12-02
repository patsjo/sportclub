"""Lay processed map PNGs on top of a base map (QGIS MapSources), seamlessly.

Usage:
  python map_on_map.py "<base>.png" ["<overlay1>.png" "<overlay2>.png" ...] [--check <dir>] [--refresh-base]

  Overlays are given bottom -> top (the last one ends up on top). If none are given, the list is read
  from Backup\\<base>.layers.txt (written on every run), so a re-run repeats the same composite.

Every run starts from Backup\\<base>.base.png (a copy of the finished single base map, made on the first
run, or again with --refresh-base after the base was re-processed with ocad_to_qgis). Overlays are the
processed top-level pngs (transparent outside, made with ocad_to_qgis). Their own RedOnly files are
not used.

Per overlay:
  1. Placement from the .pgw world files (pixel size, rotation and origin).
  2. Fine alignment: phase correlation of 256 px patches (overlay vs base, sub-pixel). The robust
     median shift (and an affine fit to check scale/rotation) corrects the world-file position.
     A whole-pixel offset is pasted as-is (no resampling, lines stay crisp); otherwise the overlay is
     resampled (premultiplied bicubic).
  3. Seam: the overlay's white rim (white strip outside boundary lines, white margin) that is connected
     to the outside within --rim px of the overlay edge is dropped where the base has map underneath,
     so the base shows right up to the overlay's outermost ink. Where the base has no map, the overlay
     is kept as it is.
Then the composite is saved over <base>.png, and RedOnly\\<base>.png is rebuilt from the new outline
(same purple fill + 20 px stroke as ocad_to_qgis).
"""
import argparse
import os
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.registration import phase_cross_correlation

Image.MAX_IMAGE_PIXELS = None
FILL = (255, 4, 255, 67)
STROKE = (132, 0, 142, 255)


def read_pgw(p):
    v = [float(s) for s in Path(p).read_text().split()]
    return np.array([[v[0], v[2], v[4]], [v[1], v[3], v[5]]])  # world = M @ [col, row, 1]


def ov_to_base(gb, go):
    """2x3 affine: overlay pixel (col,row,1) -> base pixel (col,row)."""
    Mb = np.vstack([gb, [0, 0, 1]])
    Mo = np.vstack([go, [0, 0, 1]])
    return (np.linalg.inv(Mb) @ Mo)[:2]


def write_pgw(p, g):
    Path(p).write_text(f"{g[0, 0]:.12f}\n{g[1, 0]:.12f}\n{g[0, 1]:.12f}\n{g[1, 1]:.12f}\n"
                       f"{g[0, 2]:.4f}\n{g[1, 2]:.4f}\n")


def extend_canvas(base_img, gb, overlays, margin=8):
    """Pad the base canvas with transparency so every overlay's world-file footprint (+ margin for the
    fine alignment) fits. Returns (img, new world matrix, (left, top, right, bottom) or None)."""
    W, H = base_img.size
    x0, y0, x1, y1 = 0, 0, W, H
    for p in overlays:
        with Image.open(p) as im:
            w, h = im.size
            a = np.asarray(im.getchannel("A")) > 0 if im.mode in ("RGBA", "LA") else np.ones((h, w), bool)
        rows, cols = np.nonzero(a.any(axis=1))[0], np.nonzero(a.any(axis=0))[0]
        if not len(rows):
            continue
        A = ov_to_base(gb, read_pgw(Path(p).with_suffix(".pgw")))
        cs = np.array([[cols[0], rows[0], 1], [cols[-1] + 1, rows[0], 1],
                       [cols[0], rows[-1] + 1, 1], [cols[-1] + 1, rows[-1] + 1, 1]], float) @ A.T
        x0, y0 = min(x0, int(np.floor(cs[:, 0].min())) - margin), min(y0, int(np.floor(cs[:, 1].min())) - margin)
        x1, y1 = max(x1, int(np.ceil(cs[:, 0].max())) + margin), max(y1, int(np.ceil(cs[:, 1].max())) + margin)
    if (x0, y0, x1, y1) == (0, 0, W, H):
        return base_img, gb, None
    big = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    big.paste(base_img, (-x0, -y0))
    g2 = gb.copy()
    g2[:, 2] = gb @ np.array([x0, y0, 1.0])  # world position of the new top-left pixel
    return big, g2, (-x0, -y0, x1 - W, y1 - H)


def gray(rgba):
    g = 255 - rgba[..., :3].astype(np.float32).mean(axis=2)
    g[rgba[..., 3] < 128] = np.nan
    return g


def save_png(img, path):
    """Write next to the target, then swap it in. QGIS keeps the png it shows open (memory-mapped), and
    Windows then refuses to truncate it (OSError 22 'Invalid argument'). Retry the swap a few times; if it
    still fails the result stays in <name>.new.png and the user must remove the layer in QGIS and re-run."""
    path = Path(path)
    tmp = path.with_name(path.stem + ".new.png")
    img.save(tmp, optimize=False)
    for i in range(10):
        try:
            os.replace(tmp, path)
            return
        except OSError as e:
            err = e
            time.sleep(2)
    sys.exit(f"could not replace {path} ({err}) - it is probably open in QGIS. Remove that layer (or close "
             f"QGIS), then re-run. The new result is in {tmp}")


def register(base_img, ov, A, patch=256):
    """Measure the shift of overlay vs base, relative to the world-file origin rounded to whole pixels.
    Returns (dx, dy, n_patches, inlier_frac, affine_residual_px): overlay origin = round(A[:,2]) + (dx, dy)."""
    h, w = ov.shape[:2]
    tx, ty = int(round(A[0, 2])), int(round(A[1, 2]))
    if abs(A[0, 0] - 1) > 1e-6 or abs(A[1, 1] - 1) > 1e-6 or abs(A[0, 1]) > 1e-6 or abs(A[1, 0]) > 1e-6:
        ov = warp(ov, A, (tx, ty), (w, h))  # bring to base pixel size first
    gb = gray(np.asarray(base_img.crop((tx, ty, tx + w, ty + h)).convert("RGBA")))
    go = gray(ov)
    res = []
    for y in range(0, h - patch, patch // 2):
        for x in range(0, w - patch, patch // 2):
            a, b = go[y:y + patch, x:x + patch], gb[y:y + patch, x:x + patch]
            if np.isnan(a).any() or np.isnan(b).any() or a.std() < 20:
                continue
            s, _, _ = phase_cross_correlation(b, a, upsample_factor=20, normalization=None)
            res.append((x + patch / 2, y + patch / 2, s[1], s[0]))
    if len(res) < 4:
        return 0.0, 0.0, len(res), 0.0, 0.0
    r = np.array(res)
    mx, my = np.median(r[:, 2]), np.median(r[:, 3])
    ok = (np.abs(r[:, 2] - mx) < 1.5) & (np.abs(r[:, 3] - my) < 1.5)
    dx, dy = r[ok, 2].mean(), r[ok, 3].mean()
    D = np.c_[r[ok, 0], r[ok, 1], np.ones(ok.sum())]
    cx = np.linalg.lstsq(D, r[ok, 2], rcond=None)[0]
    cy = np.linalg.lstsq(D, r[ok, 3], rcond=None)[0]
    # largest deviation of the affine fit from a pure shift over the overlay's extent
    corners = np.array([[0, 0, 1], [w, 0, 1], [0, h, 1], [w, h, 1]], float)
    aff = max(np.abs(corners @ cx - dx).max(), np.abs(corners @ cy - dy).max())
    return dx, dy, len(r), ok.mean(), aff


def warp(ov, A, origin, size):
    """Resample overlay (RGBA array) with affine A (overlay px -> base px) into a base-grid window
    starting at origin (base px) with size (w,h). Premultiplied, bicubic."""
    Ai = np.linalg.inv(np.vstack([A, [0, 0, 1]]))
    T = Ai @ np.array([[1, 0, origin[0]], [0, 1, origin[1]], [0, 0, 1]])
    im = Image.fromarray(ov).convert("RGBa")
    out = im.transform(size, Image.AFFINE, tuple(T[:2].ravel()), resample=Image.BICUBIC)
    out = np.array(out.convert("RGBA"))
    out[out[..., 3] < 128] = 0
    out[..., 3] = np.where(out[..., 3] >= 128, 255, 0)
    return out


def drop_rim(o_rgb, o_a, b_a, white, rim):
    """Overlay white pixels connected to the overlay's outside within `rim` px of its edge -> dropped,
    where the base has map underneath."""
    wht = o_a & (o_rgb.min(axis=2) >= white)
    cand = wht & (ndi.distance_transform_edt(o_a) <= rim)
    seed = cand & ndi.binary_dilation(~o_a)
    reached = ndi.binary_propagation(seed, mask=cand, structure=np.ones((3, 3)))
    return reached & b_a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("overlays", nargs="*")
    ap.add_argument("--rim", type=int, default=16, help="max width (px) of an overlay's white edge rim to drop")
    ap.add_argument("--shrink", type=float, default=2,
                    help="trim this many px off the overlay edge where the base has map (hides anti-aliased edge px)")
    ap.add_argument("--white", type=int, default=235, help="min(R,G,B) >= this counts as white")
    ap.add_argument("--stroke", type=int, default=20)
    ap.add_argument("--min-agree", type=float, default=0.3,
                    help="min share of alignment patches that must agree, else fall back to the world file")
    ap.add_argument("--check", help="write seam check images to this folder")
    ap.add_argument("--refresh-base", action="store_true",
                    help="copy the current <base>.png to Backup\\<base>.base.png first (after re-running ocad_to_qgis)")
    a = ap.parse_args()

    src = Path(a.base).resolve()
    bk = src.parent / "Backup"
    base_copy = bk / (src.stem + ".base.png")
    layers_file = bk / (src.stem + ".layers.txt")
    if a.refresh_base or not base_copy.exists():
        bk.mkdir(exist_ok=True)
        shutil.copy2(src, base_copy)
        shutil.copy2(src.with_suffix(".pgw"), base_copy.with_suffix(".pgw"))
        print(f"base copy: {base_copy}")
    overlays = [Path(p).resolve() for p in a.overlays]
    if not overlays:
        if not layers_file.exists():
            sys.exit(f"no overlays given and no {layers_file}")
        overlays = [src.parent / l.strip() for l in layers_file.read_text(encoding="utf-8").splitlines()
                    if l.strip() and not l.startswith("#")]
    layers_file.write_text("# overlays, bottom -> top (map_on_map)\n" + "".join(p.name + "\n" for p in overlays),
                           encoding="utf-8")

    base_img = Image.open(base_copy).convert("RGBA")
    W, H = base_img.size
    gb = read_pgw(base_copy.with_suffix(".pgw"))
    print(f"base: {src.name} {W}x{H}")
    base_img, gb, ext = extend_canvas(base_img, gb, overlays)
    if ext:
        W, H = base_img.size
        print(f"canvas extended by left {ext[0]}, top {ext[1]}, right {ext[2]}, bottom {ext[3]} px -> {W}x{H}")
    seams = []
    for p in overlays:
        ov = np.array(Image.open(p).convert("RGBA"))
        if (ov[..., 3] == 255).all():
            sys.exit(f"{p.name} has no transparent surroundings - run ocad_to_qgis on it first")
        A = ov_to_base(gb, read_pgw(p.with_suffix(".pgw")))
        dx, dy, n, inl, aff = register(base_img, ov, A)
        print(f"{p.name}: world file -> base px ({A[0, 2]:.2f}, {A[1, 2]:.2f}); measured "
              f"({round(A[0, 2]) + dx:.2f}, {round(A[1, 2]) + dy:.2f}) = world file "
              f"{round(A[0, 2]) + dx - A[0, 2]:+.2f}, {round(A[1, 2]) + dy - A[1, 2]:+.2f} px "
              f"({n} patches, {inl:.0%} agree, scale/rotation error {aff:.2f} px)")
        if n < 4 or inl < a.min_agree:
            print("  WARNING: too little agreement with the base - using the world file only")
            # keep the world file's exact (sub-pixel) position, even if that means resampling - never snap
            # to whole pixels (user 2026-11-28: "behåll pixlarna där de är och låt förskjutningen vara")
            dx, dy = A[0, 2] - round(A[0, 2]), A[1, 2] - round(A[1, 2])
        A2 = A.copy()
        A2[0, 2] = round(A[0, 2]) + dx
        A2[1, 2] = round(A[1, 2]) + dy
        h, w = ov.shape[:2]
        pure = np.allclose(A2[:, :2], np.eye(2), atol=1e-6)
        tx, ty = int(round(A2[0, 2])), int(round(A2[1, 2]))
        if pure and abs(A2[0, 2] - tx) <= 0.3 and abs(A2[1, 2] - ty) <= 0.3:
            print(f"  placed at ({tx}, {ty}), whole pixels (residual {A2[0, 2] - tx:+.2f}, {A2[1, 2] - ty:+.2f} px)")
            x0, y0, placed = tx, ty, ov
        else:
            cs = np.array([[0, 0, 1], [w, 0, 1], [0, h, 1], [w, h, 1]], float) @ A2.T
            x0, y0 = int(np.floor(cs[:, 0].min())) - 2, int(np.floor(cs[:, 1].min())) - 2
            x1, y1 = int(np.ceil(cs[:, 0].max())) + 2, int(np.ceil(cs[:, 1].max())) + 2
            placed = warp(ov, A2, (x0, y0), (x1 - x0, y1 - y0))
            print(f"  resampled into ({x0}, {y0})-({x1}, {y1})")
        ph, pw = placed.shape[:2]
        # clip to base canvas
        cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(W, x0 + pw), min(H, y0 + ph)
        if cx0 > 0 or cy0 > 0 or cx1 < x0 + pw or cy1 < y0 + ph:
            lost = placed[..., 3].astype(bool).sum() - placed[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0, 3].astype(bool).sum()
            if lost:
                print(f"  WARNING: {lost} overlay px fall outside the base canvas and are lost")
        placed = placed[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]
        box = (cx0, cy0, cx1, cy1)
        bcrop = np.array(base_img.crop(box))
        o_a = placed[..., 3] > 0
        b_a = bcrop[..., 3] > 0
        rim = drop_rim(placed[..., :3], o_a, b_a, a.white, a.rim)
        keep = o_a & ~rim
        # the overlay's outermost px are anti-aliased towards white by the OCAD export -> a light hairline
        # in area fills; let the base show there (only where the base has map on the other side)
        if a.shrink > 0:
            # ... but only where the base has map under it: trimming over empty base left transparent
            # slivers along the join (Torhamns udde 2026-11-28)
            keep &= (ndi.distance_transform_edt(~(~keep & b_a)) > a.shrink) | ~b_a
        print(f"  seam: dropped {int(rim.sum())} white rim px where the base has map, edge trimmed {a.shrink} px")
        out = bcrop.copy()
        out[keep] = placed[keep]
        base_img.paste(Image.fromarray(out), box[:2])
        seams.append((p.stem, box, keep))

    save_png(base_img, src)
    print(f"saved: {src}")
    write_pgw(src.with_suffix(".pgw"), gb)

    # RedOnly from the composite outline
    mask = np.asarray(base_img.getchannel("A")) > 0
    red_dir = src.parent / "RedOnly"
    red_dir.mkdir(exist_ok=True)
    red = red_dir / src.name
    half = a.stroke // 2
    size = 2 * half + 1
    m8 = mask.astype(np.uint8)
    dil = ndi.maximum_filter1d(ndi.maximum_filter1d(m8, size, axis=0), size, axis=1)
    ero = ndi.minimum_filter1d(ndi.minimum_filter1d(m8, size, axis=0), size, axis=1)
    outr = np.zeros(mask.shape + (4,), np.uint8)
    outr[mask] = FILL
    outr[(dil == 1) & (ero == 0)] = STROKE
    del dil, ero, m8
    save_png(Image.fromarray(outr), red)
    shutil.copy2(src.with_suffix(".pgw"), red.with_suffix(".pgw"))
    print(f"saved: {red}")

    if a.check:
        write_checks(Path(a.check), src, base_copy, seams, off=(ext[0], ext[1]) if ext else (0, 0))


def write_checks(out, src, base_copy, seams, n=12, R=150, off=(0, 0)):
    """For each overlay: n points round its seam; tile = base only | composite | composite + seam (cyan)."""
    out.mkdir(parents=True, exist_ok=True)
    comp = Image.open(src)
    base = Image.open(base_copy)
    for name, box, keep in seams:
        edge = keep & ~ndi.binary_erosion(keep)
        ys, xs = np.nonzero(edge[::4, ::4])
        if not len(ys):
            continue
        cy, cx = ys.mean(), xs.mean()
        ang = np.arctan2(ys - cy, xs - cx)
        tiles = []
        for k in range(n):
            t = -np.pi + 2 * np.pi * (k + 0.5) / n
            i = np.argmin(np.abs(((ang - t + np.pi) % (2 * np.pi)) - np.pi))
            x, y = box[0] + xs[i] * 4, box[1] + ys[i] * 4
            cb = (x - R, y - R, x + R, y + R)
            tile = Image.new("RGB", (6 * R + 20, 2 * R + 18), (40, 40, 40))
            panels = []
            for im, (ox, oy) in ((base, off), (comp, (0, 0))):
                bg = Image.new("RGBA", (2 * R, 2 * R), (255, 0, 255, 255))
                bg.alpha_composite(im.crop((cb[0] - ox, cb[1] - oy, cb[2] - ox, cb[3] - oy)).convert("RGBA"))
                panels.append(bg.convert("RGB"))
            sm = np.array(panels[1])
            ex0, ey0 = cb[0] - box[0], cb[1] - box[1]
            e = np.zeros((2 * R, 2 * R), bool)
            sx0, sy0 = max(0, ex0), max(0, ey0)
            sx1, sy1 = min(edge.shape[1], ex0 + 2 * R), min(edge.shape[0], ey0 + 2 * R)
            if sx1 > sx0 and sy1 > sy0:
                e[sy0 - ey0:sy1 - ey0, sx0 - ex0:sx1 - ex0] = edge[sy0:sy1, sx0:sx1]
            sm[e] = (0, 220, 255)
            panels.append(Image.fromarray(sm))
            for j, pnl in enumerate(panels):
                tile.paste(pnl, (j * (2 * R + 10), 18))
            ImageDraw.Draw(tile).text((4, 3), f"{name} #{k} ({x},{y})  base | composite | seam", fill=(255, 255, 0))
            tiles.append(tile)
        for pg in range(0, len(tiles), 6):
            tw, th = tiles[0].size
            sheet = Image.new("RGB", (tw * 2, th * 3), (0, 0, 0))
            for j, t in enumerate(tiles[pg:pg + 6]):
                sheet.paste(t, ((j % 2) * tw, (j // 2) * th))
            fn = out / f"{''.join(c if c.isascii() and c.isalnum() else '_' for c in name)}_{pg // 6}.png"
            sheet.save(fn)
            print(fn)


if __name__ == "__main__":
    main()
