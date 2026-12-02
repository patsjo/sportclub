"""Render suggested removals, one image per part, for the user to approve.

Usage:
  python suggest.py "<map>.png" "<suggest.txt>" "<out_dir>" [--pad 250] [--width 1400] [--current "<output>.png" | --result "<output>.png"]
  --current: suggestion drawn on the current output (use for new suggestions on an already-cut map)
  --result : right panel = actual output after the cut was applied

<suggest.txt> uses the same format as <name>.exclude.txt: one polygon per line
("x,y x,y ..." in full-res pixels). A '# LABEL: description' comment line names the
polygon below it. For every polygon writes <out_dir>/<LABEL>.png:
  left  = original with the suggested cut outlined in red
  right = same crop with the area removed (dark = transparent)
"""
import argparse
import re
from pathlib import Path

from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None


def read_polys(path):
    out, label, n = [], None, 0
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if s.startswith("#"):
            m = re.match(r"#\s*([A-Za-z0-9_-]+)\s*:", s)
            if m:
                label = m.group(1)
            continue
        if s:
            n += 1
            out.append((label or f"part{n}", [tuple(float(v) for v in p.split(",")) for p in s.lstrip("+").split()]))
            label = None
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("png")
    ap.add_argument("polys")
    ap.add_argument("out_dir")
    ap.add_argument("--pad", type=int, default=250)
    ap.add_argument("--width", type=int, default=1400)
    ap.add_argument("--current", help="current output png: draw the suggestion on it (both panels) instead of the original")
    ap.add_argument("--result", help="actual output png: right panel shows the real result instead of a simulation")
    a = ap.parse_args()
    im = Image.open(a.current or a.png).convert("RGBA")
    res = Image.open(a.result).convert("RGBA") if a.result else None
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    for label, poly in read_polys(a.polys):
        xs, ys = [p[0] for p in poly], [p[1] for p in poly]
        box = (max(0, int(min(xs)) - a.pad), max(0, int(min(ys)) - a.pad),
               min(im.width, int(max(xs)) + a.pad), min(im.height, int(max(ys)) + a.pad))
        crop = im.crop(box)
        bg = Image.new("RGBA", crop.size, (40, 40, 40, 255))
        bg.alpha_composite(crop)
        local = [(x - box[0], y - box[1]) for x, y in poly]
        before = bg.convert("RGB")
        lw = max(3, crop.width // 250)
        ImageDraw.Draw(before).line(local + [local[0]], fill=(230, 0, 0), width=lw)
        if res is not None:
            after = Image.new("RGBA", crop.size, (40, 40, 40, 255))
            after.alpha_composite(res.crop(box))
            after = after.convert("RGB")
        else:
            after = bg.convert("RGB")
            mask = Image.new("L", crop.size, 0)
            ImageDraw.Draw(mask).polygon(local, fill=255)
            after.paste((40, 40, 40), mask=mask)
        gap = 20
        sheet = Image.new("RGB", (crop.width * 2 + gap, crop.height), (255, 255, 255))
        sheet.paste(before, (0, 0))
        sheet.paste(after, (crop.width + gap, 0))
        if sheet.width > a.width:
            sheet = sheet.resize((a.width, int(sheet.height * a.width / sheet.width)), Image.LANCZOS)
        d = ImageDraw.Draw(sheet)
        d.rectangle((0, 0, 200, 22), fill=(255, 255, 255))
        d.text((5, 5), f"{label}  before | after", fill=(200, 0, 0))
        p = out / f"{label}.png"
        sheet.save(p)
        print(p)


if __name__ == "__main__":
    main()
