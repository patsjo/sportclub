"""Remove fully transparent (empty) PNG tiles from a tile folder tree.

A tile is "empty" only when every pixel has alpha == 0. Tiles without any
transparency (no alpha channel, no tRNS) are never considered empty.

Usage:
    python remove_empty_tiles.py [ROOT] [--dry-run] [--keep-dirs] [--workers N]

ROOT defaults to the folder 'tiles' of .claude/skills/map_paths.py. All empty folders under ROOT are deleted too,
both ones emptied by the tile removal and ones that were already empty
(unless --keep-dirs). ROOT itself is never removed.
"""
import argparse
import os
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import map_paths  # noqa: E402  (.claude/skills/map_paths.py, the folders of this computer)


def is_empty(path):
    """Return (path, True/False/None). None means the file could not be read."""
    try:
        with Image.open(path) as im:
            has_alpha = im.mode in ("RGBA", "LA", "PA", "La", "RGBa") or "transparency" in im.info
            if not has_alpha:
                return path, False
            if im.mode != "RGBA":
                im = im.convert("RGBA")
            lo, hi = im.getchannel("A").getextrema()
            return path, hi == 0
    except Exception as e:  # corrupt / unreadable: never delete
        print(f"  WARN cannot read {path}: {e}", file=sys.stderr)
        return path, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", nargs="?", help="default: the folder 'tiles' of map_paths")
    ap.add_argument("--dry-run", action="store_true", help="only report, delete nothing")
    ap.add_argument("--keep-dirs", action="store_true", help="don't remove empty folders")
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    args = ap.parse_args()

    root = os.path.abspath(args.root or map_paths.require("tiles"))
    if not os.path.isdir(root):
        sys.exit(f"Not a folder: {root}")

    pngs = []
    for dirpath, _, files in os.walk(root):
        pngs.extend(os.path.join(dirpath, f) for f in files if f.lower().endswith(".png"))
    print(f"Scanning {len(pngs)} PNG tiles under {root} ...")

    def group(p):
        """Top-level subfolder (zoom level, or 'courses/<event>') a tile belongs to."""
        rel = os.path.relpath(p, root).split(os.sep)
        if len(rel) == 1:
            return "."
        if rel[0].lower() == "courses" and len(rel) > 2:
            return f"courses/{rel[1]}"
        return rel[0]

    empty, unreadable = [], []
    stats = {}  # group -> [total, empty, unreadable, bytes freed]
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for path, res in ex.map(is_empty, pngs, chunksize=64):
            s = stats.setdefault(group(path), [0, 0, 0, 0])
            s[0] += 1
            if res is True:
                empty.append(path)
                s[1] += 1
                s[3] += os.path.getsize(path)
            elif res is None:
                unreadable.append(path)
                s[2] += 1

    freed = sum(s[3] for s in stats.values())

    def order(k):
        return (0, int(k), "") if k.isdigit() else (1, 0, k)

    w = max([len("Zoom"), len("Total")] + [len(k) for k in stats])
    line = f"  {'-' * w}  {'-' * 8}  {'-' * 8}  {'-' * 8}  {'-' * 10}"
    print(f"\n  {'Zoom':<{w}}  {'Total':>8}  {'Content':>8}  {'Empty':>8}  {'Freed MB':>10}")
    print(line)
    tot = [0, 0, 0, 0]
    for k in sorted(stats, key=order):
        t, e, u, b = stats[k]
        tot = [tot[0] + t, tot[1] + e, tot[2] + u, tot[3] + b]
        print(f"  {k:<{w}}  {t:>8}  {t - e:>8}  {e:>8}  {b / 1e6:>10.1f}")
    print(line)
    print(f"  {'Total':<{w}}  {tot[0]:>8}  {tot[0] - tot[1]:>8}  {tot[1]:>8}  {tot[3] / 1e6:>10.1f}\n")

    verb = "Would remove" if args.dry_run else "Removing"
    print(f"{verb} {len(empty)} empty tiles of {len(pngs)} ({freed / 1e6:.1f} MB)")
    if unreadable:
        print(f"Skipped {len(unreadable)} unreadable files (kept, counted as content).")

    # Every folder under root that is (or will be, after the tile removal) empty:
    # no files left and only empty subfolders. Walk bottom-up; never root itself.
    to_delete = set(empty)
    empty_dirs = []
    if not args.keep_dirs:
        gone = set()
        for dirpath, dirs, files in os.walk(root, topdown=False):
            if dirpath == root:
                continue
            if all(os.path.join(dirpath, f) in to_delete for f in files) and \
               all(os.path.join(dirpath, d) in gone for d in dirs):
                gone.add(dirpath)
                empty_dirs.append(dirpath)
        verb = "Would remove" if args.dry_run else "Removing"
        print(f"{verb} {len(empty_dirs)} empty folders")

    if args.dry_run:
        return

    for p in empty:
        os.remove(p)

    removed_dirs = 0
    for d in empty_dirs:  # already deepest-first
        try:
            os.rmdir(d)  # only succeeds if really empty
            removed_dirs += 1
        except OSError as e:
            print(f"  WARN could not remove folder {d}: {e}", file=sys.stderr)
    print(f"Done. Removed {len(empty)} tiles and {removed_dirs} empty folders.")


if __name__ == "__main__":
    main()
