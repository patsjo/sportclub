---
name: map_on_map
description: Lay one or more processed orienteering map PNGs (with .pgw) on top of a base map in the map sources folder so they merge seamlessly into one png - exact placement from the world files plus fine alignment, white edge rims removed, RedOnly rebuilt. Use when the user says map_on_map, or asks to put/merge/stack maps on top of another map.
---

# map_on_map

**Folders** are per computer, remembered in `.claude/skills/map_paths.local.json` (not in git). `python .claude/skills/map_paths.py` prints them; below, `<mapSources>` is the folder `mapSources`. When one isn't set (or no longer exists), `map_paths.py get <key>` and the scripts stop with exit code 2: ask the user for the folder (AskUserQuestion), save it with `python .claude/skills/map_paths.py set <key> "<folder>"` and go on. It is asked only once per computer. The scripts take whole paths, so get the folder first: `python .claude/skills/map_paths.py get mapSources`. Paths in the commands below are relative to the repo root.

Folder: `<mapSources>`. Script: `.claude/skills/map_on_map/map_on_map.py` (Python with `pillow numpy scipy scikit-image`).

## Steps

0. **Pick the maps.** Ask for the base map (bottom) if the user didn't name it. Then ask for the maps to put on top, one at a time, in order; the **last one ends up on top**. Use AskUserQuestion with the newest pngs in `<mapSources>` as options. Every map needs its `.pgw`.
   - Each overlay must already be processed with **ocad_to_qgis** (transparent outside). The base too. If one isn't (no transparent pixels), run ocad_to_qgis on it first.
   - The overlays' own `RedOnly` files are not used, because they lie inside the base. Leave them alone.

1. **Run** in the background (`run_in_background`; a large base takes about 10 min because saving the png is slow):
   ```
   python .claude/skills/map_on_map/map_on_map.py "<mapSources>/<base>.png" "<mapSources>/<overlay1>.png" "<mapSources>/<overlay2>.png" --check "<mapSources>/Backup/map_on_map/<ascii-name>"
   ```
   - **The first run** copies the finished single base map to `Backup\<base>.base.png` (+ `.pgw`). Every run starts from that copy, so re-running is safe. The order of overlays is saved in `Backup\<base>.layers.txt`. Running with only the base re-uses that list.
   - **If the base was re-processed** with ocad_to_qgis (which writes a fresh single map to `<base>.png`), re-run map_on_map with `--refresh-base` so the new single map becomes the base copy.
   - **The composite** is saved over `<base>.png`, so QGIS keeps using the same layer. `RedOnly\<base>.png` is rebuilt from the composite outline: the same purple fill + 20 px stroke as ocad_to_qgis.

   What it does per overlay:
   - **Placement:** from the world files (pixel size, rotation and origin).
   - **Fine alignment:** phase correlation on 256 px patches against the base, sub-pixel. The log prints the correction, the share of patches that agree, and the scale/rotation error.
     - If the result is within 0.3 px of a whole pixel and there's no scale/rotation, the overlay is pasted unchanged, so lines stay crisp.
     - Otherwise it is resampled.
     - Patches that disagree are real map changes (redrawn contours, new buildings). They are ignored as outliers.
     - If under 30 % agree, it falls back to the world file and warns.
     - In that fallback the world file's exact sub-pixel position is kept, so a fractional grid offset (e.g. 0.35, 0.5 px) is resampled. **Don't snap to whole pixels.** The user rejected that on 2026-11-28: "behåll pixlarna där de är och låt förskjutningen vara" (keep the pixels where they are and leave the offset alone).
     - `--shrink` only trims where the base has map under the overlay's edge. Elsewhere, trimming left transparent slivers along the join.
   - **Seam:** ocad_to_qgis leaves a white rim on purpose, e.g. the even ~10 px strip outside boundary roads. On top of a base map that rim would show as a white stripe. White overlay pixels connected to the outside within `--rim` px (default 16) of the overlay edge are therefore dropped **where the base has map underneath**, so the base shows up to the overlay's outermost ink. Where the base has no map, the overlay is kept as it is.
   - **Edge trim:** OCAD's export blends the overlay's outermost pixel half with white (e.g. lake blue 10,147,214 becomes 127,200,235). Across area fills that shows as a light hairline. `--shrink` (default 2 px) trims the overlay edge where the base has map on the other side, so the base's own fill shows there instead.
   - **Canvas extension (user choice 2026-11-24):** if an overlay's map reaches beyond the base canvas, the canvas is padded with transparency first (overlay footprint from the world file + 8 px). The composite `.pgw` (and RedOnly's) gets the new origin when padding is on the left/top. `Backup\<base>.base.png` stays unpadded; the padding is recomputed on every run. The log prints `canvas extended by ...`.

   - **Saving while QGIS shows the file:** QGIS keeps the png it displays memory-mapped, and Windows then refuses to overwrite it (`OSError 22 Invalid argument`). The script writes `<name>.new.png` and swaps it in, retrying for 20 s. If that still fails, it stops and leaves the result in `.new.png`: ask the user to remove the layer (or close QGIS) and re-run.
   - **Maps that only meet edge to edge** (no overlap, e.g. Torhamns udde + TORHAMNSLANDET) give 0 alignment patches, so the world file is used. That's expected, not an error.
   - **Gaps between the maps:** where the two maps only meet, check the composite for transparent holes or strips along the join (`binary_fill_holes(alpha) & ~alpha`). Those are white land that the ocad_to_qgis edge cut removed from one of the maps. Fix them with `+` keep polygons in that map's `exclude.txt` (label `GAP-`), re-run ocad_to_qgis on it and then map_on_map with `--refresh-base`.

2. **Check the seams.** `--check` writes sheets per overlay, with 12 points round each seam. Each tile has 3 panels:
   - base only
   - composite
   - composite with the seam in cyan

   Read them and zoom at 2–4× on anything suspicious:
   - **Double lines or a step:** a road or contour that jumps at the seam means misalignment. Check the alignment numbers in the log.
   - **Light hairline in fills:** raise `--shrink` to 3.
   - **White stripe:** a white strip left along the seam where the base has content. Raise `--rim`.
   - **Base content eaten into the overlay:** white forest at the overlay edge replaced by old base detail. Lower `--rim`.
   - **Differences that can't be fixed:** where the two maps really differ (newer mapping, a different symbol set or colours), the seam shows those differences. Point them out; don't hide them.

3. **Verify and report.**
   - Make a small preview of the whole composite and of `RedOnly\<base>.png`. The RedOnly should have exactly 3 colours.
   - Report the paths and the alignment numbers.
   - Show the check sheets.
