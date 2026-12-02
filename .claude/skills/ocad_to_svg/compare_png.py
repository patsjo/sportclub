"""Compare an ocad_to_svg SVG with an OCAD PNG export (+ .pgw world file in EPSG:3857).

usage: python compare_png.py map.svg export.png out_dir [--tiles N] [--x X --y Y --size M]

Writes side-by-side crops (left: SVG, right: OCAD PNG) of the N tiles that differ most,
or of one spot given in Mercator metres (--x/--y, crop --size metres). Both sides are
rendered at the PNG's own resolution, so line widths are comparable. Note: OCAD's PNG
export uses colour-managed CMYK->RGB (e.g. darker cyan) while the SVG uses OCAD's plain
conversion (same as OCAD's own SVG export), so look at shapes, not exact colours.
"""
import argparse, io, os, re
import numpy as np
import resvg_py
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ap = argparse.ArgumentParser()
ap.add_argument("svg"); ap.add_argument("png"); ap.add_argument("out")
ap.add_argument("--tiles", type=int, default=6)
ap.add_argument("--x", type=float); ap.add_argument("--y", type=float); ap.add_argument("--size", type=float, default=150)
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
A, D, B, E, C, F = [float(v) for v in open(os.path.splitext(a.png)[0] + ".pgw").read().split()]
img = Image.open(a.png).convert("RGBA"); W, H = img.size
bg = Image.new("RGBA", img.size, "white"); bg.alpha_composite(img); ref = bg.convert("RGB")
left, top = C - A / 2, F - E / 2
src = open(a.svg, encoding="utf-8").read()


def render(x0, ytop, w_m, h_m, w_px, h_px):
    s = re.sub(r'viewBox="[^"]*"', 'viewBox="%f %f %f %f"' % (x0, -ytop, w_m, h_m), src, count=1)
    s = re.sub(r'(<svg[^>]*?) width="[^"]*" height="[^"]*"', r'\1 width="%d" height="%d"' % (w_px, h_px), s, count=1)
    return Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=s, background="white", dpi=96.0)))).convert("RGB")


def pair(px0, py0, n, name, zoom=600):
    mine = render(left + px0 * A, top + py0 * E, n * A, -n * E, n, n).resize((zoom, zoom), Image.LANCZOS)
    theirs = ref.crop((px0, py0, px0 + n, py0 + n)).resize((zoom, zoom), Image.LANCZOS)
    im = Image.new("RGB", (2 * zoom + 10, zoom), "white"); im.paste(mine, (0, 0)); im.paste(theirs, (zoom + 10, 0))
    p = os.path.join(a.out, name); im.save(p); print(p)


if a.x is not None:
    n = int(a.size / A)
    pair(int((a.x - left) / A - n / 2), int((a.y - top) / E - n / 2), n, "spot.png")
else:
    mine = np.asarray(render(left, top, W * A, -H * E, W, H)).astype(int)
    r = np.asarray(ref).astype(int)
    bad = np.abs(mine - r).sum(axis=2) > 150
    ink = (r.sum(axis=2) < 750) | (mine.sum(axis=2) < 750)
    print("differing pixels: %.1f%% of map ink (colours and pattern phase included)" % (100 * bad.sum() / max(1, ink.sum())))
    T = 250
    sc = sorted(((bad[y:y + T, x:x + T].mean(), x, y) for y in range(0, H, T) for x in range(0, W, T)), reverse=True)
    for i, (v, x, y) in enumerate(sc[:a.tiles]):
        print("tile %d: %.1f%% differ, Mercator x=%.0f y=%.0f" % (i, 100 * v, left + (x + T / 2) * A, top + (y + T / 2) * E))
        pair(x, y, T, "tile%d.png" % i)
