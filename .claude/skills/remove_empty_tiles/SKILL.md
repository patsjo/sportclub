---
name: remove_empty_tiles
description: Delete all completely empty map tiles (100% transparent PNGs, no content at all) from the tile folder (the QGIS export) and all its subfolders (zoom levels, courses\...), remove all empty folders, then losslessly compress the remaining tiles (compress_tiles). Use when the user says remove_empty_tiles, or asks to clean out / delete empty or transparent tiles.
---

# remove_empty_tiles

**Folders** are per computer, remembered in `.claude/skills/map_paths.local.json` (not in git). `python .claude/skills/map_paths.py` prints them; below, `<tiles>` is the folder `tiles`. When one isn't set (or no longer exists), `map_paths.py get <key>` and the scripts stop with exit code 2: ask the user for the folder (AskUserQuestion), save it with `python .claude/skills/map_paths.py set <key> "<folder>"` and go on. It is asked only once per computer. Paths in the commands below are relative to the repo root.

Folder: `<tiles>` (XYZ tile tree `<z>\<x>\<y>.png`, plus `courses\<event>\...`). Every subfolder is included.
Script: `.claude/skills/remove_empty_tiles/remove_empty_tiles.py` (needs Python with `pillow`; `python -m pip install --user pillow` if missing).

A tile counts as empty **only** if every pixel has alpha = 0. A tile with even one partly visible pixel is kept. So is a tile with no transparency at all (no alpha channel), and so is any file that can't be read.

## Steps

0. **Make sure no tile export is still running.** New tiles appeared during earlier runs. Check that the newest tile under `<tiles>` is more than 2 minutes old and that no `qgis` process is running. If either check fails, tell the user and ask before continuing. This check also covers the compression in step 4.

1. **Dry run** (deletes nothing), to see how many tiles would go:
   ```
   python .claude/skills/remove_empty_tiles/remove_empty_tiles.py --dry-run
   ```
   It prints a table per zoom level (and per `courses/<event>`) with **Total**, **Content** and **Empty** tiles and **Freed MB** (size of that level's empty tiles), plus a total row and how many empty folders would be removed.

2. **Delete.** When the user invoked the skill, that is the go-ahead: run it without `--dry-run`. If the dry-run numbers look odd, e.g. almost all tiles of a zoom level would be removed, show them and ask first.
   ```
   python .claude/skills/remove_empty_tiles/remove_empty_tiles.py
   ```
   **All empty folders** under the root are removed too (never `Out` itself): folders left empty once the tiles are gone, and folders that were already empty before the run (QGIS creates some `x` folders without writing any tile, e.g. under `courses\...\wgs84\<z>\`). Parent folders that hold nothing but empty folders go as well. Add `--keep-dirs` to keep them.

3. **Report** to the user as a markdown table with one row per zoom level (and per `courses/<event>`) and the columns **Zoom | Total tiles | Content tiles | Empty tiles | MB freed**, plus a total row. Below it, give the tiles and folders removed, the total MB freed and any unreadable files that were skipped.

4. **Compress the remaining tiles** by running the `compress_tiles` skill (`.claude/skills/compress_tiles/SKILL.md`) on the same root folder. Follow its steps 0, 2, 3 and 4: check oxipng, estimate on about 100 tiles only, compress, report. Skip its step 1, the export check, because step 0 here already did it. Report its own table (**Zoom | Total tiles | Compressed | MB before | MB after | MB saved**) as a second table under the first one. Finish with one line giving the total saved by both steps together.
   Skip this step only if the user asks for empty-tile removal without compression.

Options: a different root folder can be passed as the first argument (e.g. only `<tiles>/courses`). `--workers N` sets the number of parallel processes (default: CPU count).
