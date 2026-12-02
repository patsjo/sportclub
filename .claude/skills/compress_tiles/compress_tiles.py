"""Losslessly recompress PNG tiles in a tile folder tree with oxipng.

Every new file is decoded and compared pixel by pixel (RGBA) with the
original; only identical, smaller results replace the tile (atomic swap).

Usage:
    python compress_tiles.py [ROOT] [--dry-run] [--level N] [--workers N] [--sample N]

ROOT defaults to the folder 'tiles' of .claude/skills/map_paths.py. Needs: pip install pyoxipng pillow numpy
"""
import argparse
import io
import os
import random
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import oxipng
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import map_paths  # noqa: E402  (.claude/skills/map_paths.py, the folders of this computer)


def rgba(data):
    with Image.open(io.BytesIO(data)) as im:
        return np.asarray(im.convert("RGBA"))


def compress(job):
    """Return (path, size_before, size_after, status)."""
    path, level, dry = job
    try:
        with open(path, "rb") as f:
            data = f.read()
        new = oxipng.optimize_from_memory(data, level=level, strip=oxipng.StripChunks.safe())
        if len(new) >= len(data):
            return path, len(data), len(data), "optimal"
        if not np.array_equal(rgba(data), rgba(new)):
            return path, len(data), len(data), "skipped"
        if not dry:
            tmp = path + ".tmp"
            with open(tmp, "wb") as f:
                f.write(new)
            os.replace(tmp, path)
        return path, len(data), len(new), "compressed"
    except Exception as e:  # unreadable / broken: keep as is
        print(f"  WARN {path}: {e}", file=sys.stderr)
        try:
            os.remove(path + ".tmp")
        except OSError:
            pass
        size = os.path.getsize(path) if os.path.exists(path) else 0
        return path, size, size, "skipped"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", nargs="?", help="default: the folder 'tiles' of map_paths")
    ap.add_argument("--dry-run", action="store_true", help="compress in memory only, write nothing")
    # level 2 vs 4 on 300 tiles: same size (10.9 MB), 4 s vs 19 s
    ap.add_argument("--level", type=int, default=2, help="oxipng level 0-6 (default 2)")
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    ap.add_argument("--sample", type=int, default=0, help="test N random tiles only (implies --dry-run)")
    args = ap.parse_args()

    root = os.path.abspath(args.root or map_paths.require("tiles"))
    if not os.path.isdir(root):
        sys.exit(f"Not a folder: {root}")
    dry = args.dry_run or args.sample > 0

    pngs = []
    for dirpath, _, files in os.walk(root):
        pngs.extend(os.path.join(dirpath, f) for f in files if f.lower().endswith(".png"))
    if args.sample:
        random.seed(0)
        pngs = random.sample(pngs, min(args.sample, len(pngs)))
    mode = f"sample of {len(pngs)}" if args.sample else ("dry run" if dry else "compressing")
    print(f"{len(pngs)} PNG tiles under {root} ({mode}, oxipng level {args.level}) ...")

    def group(p):
        """Top-level subfolder (zoom level, or 'courses/<event>') a tile belongs to."""
        rel = os.path.relpath(p, root).split(os.sep)
        if len(rel) == 1:
            return "."
        if rel[0].lower() == "courses" and len(rel) > 2:
            return f"courses/{rel[1]}"
        return rel[0]

    def order(k):
        return (0, int(k), "") if k.isdigit() else (1, 0, k)

    t0 = time.time()
    stats = {}  # group -> [total, compressed, bytes before, bytes after]
    counts = {"compressed": 0, "optimal": 0, "skipped": 0}
    skipped = []
    jobs = [(p, args.level, dry) for p in pngs]
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for path, before, after, status in ex.map(compress, jobs, chunksize=32):
            s = stats.setdefault(group(path), [0, 0, 0, 0])
            s[0] += 1
            s[2] += before
            s[3] += after
            counts[status] += 1
            if status == "compressed":
                s[1] += 1
            elif status == "skipped":
                skipped.append(path)

    w = max([len("Zoom"), len("Total")] + [len(k) for k in stats])
    hdr = ["Total", "Compressed", "MB before", "MB after", "MB saved"]
    line = "  " + "-" * w + "".join("  " + "-" * 10 for _ in hdr)
    print("\n  " + f"{'Zoom':<{w}}" + "".join(f"  {h:>10}" for h in hdr))
    print(line)
    tot = [0, 0, 0, 0]
    for k in sorted(stats, key=order):
        t, c, b, a = stats[k]
        tot = [x + y for x, y in zip(tot, stats[k])]
        print(f"  {k:<{w}}  {t:>10}  {c:>10}  {b / 1e6:>10.1f}  {a / 1e6:>10.1f}  {(b - a) / 1e6:>10.1f}")
    print(line)
    t, c, b, a = tot
    print(f"  {'Total':<{w}}  {t:>10}  {c:>10}  {b / 1e6:>10.1f}  {a / 1e6:>10.1f}  {(b - a) / 1e6:>10.1f}\n")

    pct = f"{a / b:.0%}" if b else "-"
    verb = "Would save" if dry else "Saved"
    print(f"{verb} {(b - a) / 1e6:.1f} MB: {b / 1e6:.1f} MB -> {a / 1e6:.1f} MB ({pct} of original)")
    print(f"Compressed: {counts['compressed']}, already optimal: {counts['optimal']}, "
          f"skipped (kept unchanged): {counts['skipped']}  [{time.time() - t0:.0f} s]")
    for p in skipped[:20]:
        print(f"  skipped: {p}")


if __name__ == "__main__":
    main()
