---
name: compress_tiles
description: Losslessly recompress the PNG map tiles in the tile folder (the QGIS export) and all its subfolders with oxipng. Pixel-identical, every tile is verified. Use when the user says compress_tiles, or asks to shrink, compress or optimise tiles without losing quality.
---

# compress_tiles

**Folders** are per computer, remembered in `.claude/skills/map_paths.local.json` (not in git). `python .claude/skills/map_paths.py` prints them; below, `<tiles>` is the folder `tiles`. When one isn't set (or no longer exists), `map_paths.py get <key>` and the scripts stop with exit code 2: ask the user for the folder (AskUserQuestion), save it with `python .claude/skills/map_paths.py set <key> "<folder>"` and go on. It is asked only once per computer. Paths in the commands below are relative to the repo root.

Folder: `<tiles>` (XYZ tile tree `<z>\<x>\<y>.png`, plus `courses\<event>\...`). Every subfolder is included.
Script: `.claude/skills/compress_tiles/compress_tiles.py` (needs Python with `pyoxipng pillow numpy`).

**Lossless, strictly.** Each tile is recompressed in memory with oxipng. The new file is decoded and compared pixel by pixel (RGBA) with the original. It replaces the tile only if every pixel is identical and the file is smaller. The tile is written to a `.tmp` file and then swapped in atomically. `optimize_alpha` is off, so even the hidden colour of transparent pixels is kept. Tiles that fail the check, or can't be read, stay untouched ("skipped"). Re-running is safe: tiles that are already optimised are left alone.

`/remove_empty_tiles` runs this skill automatically at the end, so after a new tile export, running `/remove_empty_tiles` is usually all that's needed. If you run this skill on its own, run `/remove_empty_tiles` first, because compressing tiles that will be deleted is wasted time.

## Steps

0. **Check that oxipng is installed:** `python -c "import oxipng"`. If that fails, run `python -m pip install --user pyoxipng`.

1. **Make sure no tile export is still running.** New tiles appeared during earlier runs. Check that the newest tile under `<tiles>` is more than 2 minutes old and that no `qgis` process is running. If either check fails, tell the user and ask before continuing.

2. **Estimate** on about 100 random tiles only. This writes nothing and takes a few seconds:
   ```
   python .claude/skills/compress_tiles/compress_tiles.py --sample 100
   ```
   Don't run a full `--dry-run` over all tiles (user rule): it takes as long as the real run (~3 min for 16k tiles) and tells little more than the sample.

3. **Compress.** When the user invoked the skill, that is the go-ahead:
   ```
   python .claude/skills/compress_tiles/compress_tiles.py
   ```
   `--level N` (0-6, default 2). On these tiles, level 4 was 5× slower than level 2 and saved only 0.1 MB more per 300 tiles, so keep the default. `--workers N` sets the number of parallel processes (default: CPU count).

4. **Report** to the user as a markdown table with one row per zoom level (and per `courses/<event>`) and the columns **Zoom | Total tiles | Compressed | MB before | MB after | MB saved**, plus a total row. Below it, give the overall size as a % of the original and the counts of already-optimal and skipped tiles. If any tile was skipped, list it and say it was kept unchanged.
