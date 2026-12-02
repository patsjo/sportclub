"""Find road/path ends (black lines) that stop a little short of the map edge.

Usage:
  python road_ends.py "<processed map>.png" "<out_dir>" [--min 15] [--max 150]

Reads the processed (transparent-surroundings) png. Prints candidate end points
(full-res px, distance to edge in px) and writes <out_dir>/road_ends.png: a contact
sheet with one 1:1 crop per candidate (red ring = line end), numbered like the list.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

Image.MAX_IMAGE_PIXELS = None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("png")
    ap.add_argument("out_dir")
    ap.add_argument("--min", type=float, default=15, help="min distance to edge (px) to report")
    ap.add_argument("--max", type=float, default=150, help="max distance to edge (px) to report")
    ap.add_argument("--min-len", type=int, default=200, help="min line length (px)")
    ap.add_argument("--min-cos", type=float, default=0.6, help="how directly the line must point at the edge (1 = straight at it)")
    a = ap.parse_args()
    f = 2  # work at half resolution
    im = Image.open(a.png).convert("RGBA")
    sm = np.asarray(im.resize((im.width // f, im.height // f), Image.BOX)).astype(int)
    inside = sm[..., 3] > 127
    dist = ndi.distance_transform_edt(inside)  # px (half-res) to the transparent outside
    band = inside & (dist < (a.max + 150) / f)
    black = (sm[..., :3].max(axis=2) < 100) & band
    yy, xx = np.ogrid[-3:4, -3:4]
    black = ndi.binary_closing(black, xx * xx + yy * yy <= 9)  # join dashes
    lab, n = ndi.label(black, np.ones((3, 3)))
    skel = skeletonize(black)
    lens = ndi.sum(skel, lab, range(1, n + 1))
    keep = np.isin(lab, 1 + np.nonzero(lens >= a.min_len / f)[0])
    skel &= keep
    nb = ndi.convolve(skel.astype(int), np.ones((3, 3), int), mode="constant") - 1
    ends = np.argwhere(skel & (nb == 1))
    # outward direction = towards decreasing distance
    gy, gx = np.gradient(ndi.gaussian_filter(dist, 6))
    sk_pts = np.argwhere(skel)
    lab_sk = lab[skel]
    cands = []
    R = 20  # half-res px of line used for the direction
    for y, x in ends:
        d = dist[y, x] * f
        if not (a.min <= d <= a.max):
            continue
        sel = (lab_sk == lab[y, x]) & (np.abs(sk_pts[:, 0] - y) <= R) & (np.abs(sk_pts[:, 1] - x) <= R)
        pts = sk_pts[sel]
        if len(pts) < R // 2:
            continue
        vy, vx = y - pts[:, 0].mean(), x - pts[:, 1].mean()  # line direction at its end
        oy, ox = -gy[y, x], -gx[y, x]  # outward
        nv, no = np.hypot(vy, vx), np.hypot(oy, ox)
        if nv == 0 or no == 0:
            continue
        cos = (vy * oy + vx * ox) / (nv * no)
        if cos >= a.min_cos:
            cands.append((int(x * f), int(y * f), int(d)))
    # merge ends closer than 80 px
    merged = []
    for c in sorted(cands, key=lambda c: c[2]):
        if all((c[0] - m[0]) ** 2 + (c[1] - m[1]) ** 2 > 80 ** 2 for m in merged):
            merged.append(c)
    merged.sort(key=lambda c: (c[1], c[0]))
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    tiles = []
    for i, (x, y, d) in enumerate(merged, 1):
        print(f"{i}: x={x} y={y} dist_to_edge={d}px")
        box = (x - 250, y - 250, x + 250, y + 250)
        t = Image.new("RGBA", (500, 500), (40, 40, 40, 255))
        t.alpha_composite(im.crop(box))
        t = t.convert("RGB")
        dr = ImageDraw.Draw(t)
        dr.ellipse((235, 235, 265, 265), outline=(255, 0, 0), width=4)
        dr.rectangle((0, 0, 120, 18), fill=(255, 255, 255))
        dr.text((4, 3), f"#{i} {x},{y}", fill=(200, 0, 0))
        tiles.append(t)
    if tiles:
        cols = 4
        rows = (len(tiles) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * 505, rows * 505), (255, 255, 255))
        for i, t in enumerate(tiles):
            sheet.paste(t, ((i % cols) * 505, (i // cols) * 505))
        sheet.save(out / "road_ends.png")
        print(out / "road_ends.png")


if __name__ == "__main__":
    main()
