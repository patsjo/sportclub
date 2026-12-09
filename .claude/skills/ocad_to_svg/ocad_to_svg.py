"""Convert OCAD maps (.ocd) to SVG in EPSG:3857 (Google / Web Mercator).

usage: python ocad_to_svg.py [names or paths ...] [--src DIR] [--dst DIR] [--out FILE]
                             [--preview PNG] [--force] [--digits N] [--tolerance M]

Without names, every .ocd in --src is converted. Output: <dst>/<name>.svg.
"""
import argparse
import glob
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ocd_reader import OcdFile  # noqa: E402
from render import Renderer, esc  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import map_paths  # noqa: E402  (.claude/skills/map_paths.py, the folders of this computer)

MARK = "Generator: ocad_to_svg"


def generated_by_us(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return MARK in f.read(400)
    except OSError:
        return False


def convert(src, out, digits=1, tolerance=0.5, quiet=False):
    t0 = time.time()
    ocd = OcdFile(src)
    r = Renderer(ocd, digits, tolerance)
    say = (lambda *a: None) if quiet else (lambda *a: print(*a, flush=True))
    say(f"{os.path.basename(src)}: OCAD file version {ocd.version}.{ocd.subversion}, "
        f"scale 1:{ocd.georef['m']:.0f}, EPSG:{r.source_epsg}"
        + (" (Google Mercator, exact)" if r.source_epsg == r.geo.epsg else " -> EPSG:3857 (object points reprojected)"))
    cv = r.run(progress=lambda i, n: say(f"  {i}/{n} objects"))
    lo, hi = cv.lo, cv.hi
    # whole metres: exact in float32 renderers
    x0, y0 = math.floor(lo[0]), math.floor(lo[1])
    x1, y1 = math.ceil(hi[0]), math.ceil(hi[1])
    w, h = x1 - x0, y1 - y0
    k = r.geo.k                                # svg units per 1/100 mm of paper
    w_mm, h_mm = w / k / 100.0, h / k / 100.0
    meta = {
        "source": os.path.basename(src),
        "ocad_version": "%d.%d.%d" % (ocd.version, ocd.subversion, ocd.subsubversion),
        "crs": "EPSG:3857",
        "axes": "svg x = Mercator easting (m), svg y = -Mercator northing (m)",
        "map_scale": ocd.georef["m"],
        "source_crs": "EPSG:%s" % r.source_epsg,
        "mercator_m_per_paper_mm": round(k * 100, 6),
        "extent_3857": [x0, -y1, x1, -y0],
        "content_origin": "content is inside <g id=map transform=translate(%g %g)>" % tuple(cv.origin),
    }
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        "<!-- %s (Claude skill). Coordinates: EPSG:3857 metres, y = -northing. -->" % MARK,
        '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="%.3fmm" height="%.3fmm" '
        'viewBox="%s %s %s %s" fill-rule="evenodd" data-crs="EPSG:3857" data-scale="%g">'
        % (w_mm, h_mm, cv._num(x0), cv._num(y0), cv._num(w), cv._num(h), ocd.georef["m"]),
        "<metadata>%s</metadata>" % esc(json.dumps(meta, ensure_ascii=False)),
        "<title>%s</title>" % esc(os.path.splitext(os.path.basename(src))[0]),
    ]
    if cv.patterns:
        parts.append("<defs>")
        parts.extend(cv.patterns.values())
        parts.append("</defs>")
    parts.append('<g id="map" transform="translate(%s %s)">' % (cv._num(cv.origin[0]), cv._num(cv.origin[1])))
    parts.append(cv.svg_body())
    parts.append("</g>")
    parts.append("</svg>\n")
    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(parts))
    os.replace(tmp, out)
    say(f"  wrote {out} ({os.path.getsize(out) / 1e6:.1f} MB, {len(r.objects)} objects, "
        f"{w_mm:.0f} x {h_mm:.0f} mm, {time.time() - t0:.1f} s)")
    if cv.points_in:
        say(f"  simplified: {cv.points_in} points -> {cv.points_out} ({100.0 * cv.points_out / cv.points_in:.0f} %), "
            f"points moved at most {tolerance:g} m on the ground" if tolerance > 0 else "  not simplified (--tolerance 0)")
    for msg, n in sorted(r.skipped.items()):
        say(f"  skipped {n}: {msg}")
    for msg, n in sorted(cv.warnings.items()):
        say(f"  warning ({n}x): {msg}")
    return out, meta


def preview(svg, png, width=2400):
    import resvg_py
    data = resvg_py.svg_to_bytes(svg_path=svg, width=width, dpi=96.0, background="white")
    with open(png, "wb") as f:
        f.write(bytes(data))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("maps", nargs="*", help="map names (without .ocd) or .ocd paths; default: all in --src")
    ap.add_argument("--src", help="default: the folder 'ocad' of map_paths")
    ap.add_argument("--dst", help="default: the folder 'svg' of map_paths")
    ap.add_argument("--out", help="output file (single map only)")
    ap.add_argument("--preview", help="also write a PNG preview (single map only)")
    ap.add_argument("--preview-width", type=int, default=2400)
    ap.add_argument("--force", action="store_true", help="overwrite SVGs not made by this tool")
    ap.add_argument("--digits", type=int, default=1, help="decimals of the metre coordinates (default 1 = dm)")
    ap.add_argument("--tolerance", type=float, default=0.5,
                    help="metres on the ground a point may move when the paths are simplified (default 0.5, 0 = off)")
    a = ap.parse_args()
    # The folders of this computer, only the ones that are needed (a test with an .ocd path and --out needs none)
    if a.src is None and (not a.maps or not all(os.path.exists(m) for m in a.maps)):
        a.src = map_paths.require("ocad")
    if a.dst is None and not a.out:
        a.dst = map_paths.require("svg")

    if a.maps:
        srcs = []
        for m in a.maps:
            p = m if os.path.exists(m) else os.path.join(a.src, m if m.lower().endswith(".ocd") else m + ".ocd")
            if not os.path.exists(p):
                hits = glob.glob(os.path.join(a.src, "*%s*.ocd" % m))
                if len(hits) == 1:
                    p = hits[0]
                else:
                    sys.exit(f"map not found: {m}" + (f" (matches: {hits})" if hits else ""))
            srcs.append(p)
    else:
        srcs = sorted(glob.glob(os.path.join(a.src, "*.ocd")))
    if (a.out or a.preview) and len(srcs) != 1:
        sys.exit("--out/--preview need exactly one map")
    if a.dst:
        os.makedirs(a.dst, exist_ok=True)
    failed = []
    for src in srcs:
        out = a.out or os.path.join(a.dst, os.path.splitext(os.path.basename(src))[0] + ".svg")
        if os.path.exists(out) and not a.force and not generated_by_us(out):
            print(f"{os.path.basename(src)}: SKIPPED, {out} exists and was not made by ocad_to_svg "
                  f"(e.g. an OCAD export). Use --force or --out to write anyway.")
            failed.append(src)
            continue
        try:
            convert(src, out, a.digits, a.tolerance)
            if a.preview:
                preview(out, a.preview, a.preview_width)
                print(f"  preview {a.preview}")
        except Exception as e:  # report and continue with the next map
            print(f"{os.path.basename(src)}: FAILED: {e}")
            failed.append(src)
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
