---
name: ocad_to_qgis
description: Prepare an OCAD-exported orienteering map PNG (with .pgw world file) in the map sources folder for QGIS - make the surroundings transparent and build the purple "RedOnly" coverage overlay. Use when the user says ocad_to_qgis, or asks to clean up / crop a map PNG and make its RedOnly/purple version.
---

# ocad_to_qgis

**Folders** are per computer, remembered in `.claude/skills/map_paths.local.json` (not in git). `python .claude/skills/map_paths.py` prints them; below, `<mapSources>` is the folder `mapSources`. When one isn't set (or no longer exists), `map_paths.py get <key>` and the scripts stop with exit code 2: ask the user for the folder (AskUserQuestion), save it with `python .claude/skills/map_paths.py set <key> "<folder>"` and go on. It is asked only once per computer. The scripts take whole paths, so get the folder first: `python .claude/skills/map_paths.py get mapSources`. Paths in the commands below are relative to the repo root.

Folder: `<mapSources>` (each map = `<name>.png` + `<name>.pgw`; overlays go in `RedOnly\`).
Script: `.claude/skills/ocad_to_qgis/ocad_to_qgis.py` (needs Python with `pillow numpy scipy`; `python -m pip install --user pillow numpy scipy` if missing).

## Steps

0. **Pick the file.** If the user didn't name one, list the `*.png` files in `<mapSources>` (top level, newest first) and ask which one to process (AskUserQuestion: the newest files as options; the user can type another name). Continue with exactly one file. Check its `.pgw` exists.

1. **Find the map area and preview it** (no files change):
   ```
   python .claude/skills/ocad_to_qgis/ocad_to_qgis.py "<mapSources>/<name>.png" --preview "<scratchpad>/preview.png"
   ```
   Read the preview image. Red areas become transparent; the magenta line is the cut. Check:
   - the whole map is inside, including edge features like lakes and building areas
   - white surroundings, stray line stubs and other things outside the map are cut
   Tune if needed (radii are in 1/4-scale pixels):
   - `--closing N` (default 10): raise it if the map edge zig-zags into the map, lower it if bays outside the map get filled
   - `--opening N` (default 5): raise it to cut thicker protrusions, lower it if thin parts of the map get cut
   - `--min-part F` (default 0.001): raise it to drop detached pieces, lower it to keep small detached pieces
   - `--margin N` (default 2): how far beyond the rough outline the exact-edge step looks for map ink. This is **not** a white border: the final edge is cut exactly at the ink.
   - `--white N` (default 235): background threshold; lower it if a faint background tint is detected as map
   If a detached piece is unclear (does it belong to the map?), show the preview path and ask the user.
   The preview shows only the rough 1/4-scale outline. The final edge is refined at full resolution in step 2.

   **Edge quality (user requirement):** the cut must be **exact**, with no thin white strip left along the edge, and **smooth and even**, with no jagged steps or zigzags. The script does this in `refine_edge`. OCAD clips area fills along the map boundary line, so the outermost ink *is* the boundary. Along the edge, at full resolution, it closes the ink with a large disk (`--reach`, default 150 px), which hugs the ink and bridges white-forest gaps with near-straight lines. It then removes thin stubs (`--open-full`, default 4 px) and smooths the line (`--smooth`, gaussian sigma, default 3 px). Always zoom on the result at 4× along a few edges and check for a white rim or bumps:
   - Bumpy edge where white forest meets the edge (only contour ends mark it): raise `--reach` (e.g. 250) or `--smooth`.
   - A bay outside the map gets filled with white: lower `--reach`.

   More edge rules from the user:
   - **Smooth first; never dig into the map.** An edge that cuts notches or bays into finished map, even into white forest, is worse than a little white left in a concave bend. The user rated the plain version (tight closing plus smoothing) "10 times better" than attempts to remove white pockets behind lines or fills, because those dug notches into the map. Don't reintroduce pocket/sealed-white removal.
   - **Even white strip along boundary lines (user rule 2026-11-23):** when a road, path, vegetation boundary or other line object (anything except brown contours) is the natural boundary, with at most a few contours just outside it, the edge runs an **even, smooth ~10 px** (`line_gap`) outside the line. White beyond that is cut (`cut_outside_lines`); where the closing hugged the line tighter, the strip is filled out to ~10 px (`even_line_band`). Band pieces shorter than 100 px are dropped, so a road crossing the edge gets no white blob. Wherever the line rule cuts, the ~10 px strip is kept whole (`keep_strip`), so the rough outline can't nibble it into a thin, ragged strip.
   - **Streams count as boundary lines too (user rule 2026-11-23):** a stream (thin blue line) running along the edge gets the same even ~10 px strip outside it. The script treats streams as line objects. Hand-drawn `+` keep polygons along a stream must also stay ~10 px outside it.
   - **What counts as a line** (`line_objects`): non-brown thin ink plus all black, minus isolated dots (≤ 9 px). Anything within 2 px of brown also counts as brown. Contour edges are anti-aliased into green or yellow, and those rim pixels would otherwise become tiny "lines" whose ends cut notches where contours cross a road. Black is never counted as brown rim, so black dots on an orange field stay map content. Area fills (`solid`) are never brown, even though orange and yellow pass the brown colour test. Before this fix (Persmala-Losen, 2026-11-24), an orange field strip outside a road counted as "only contours" and was chopped back to the 10 px strip, with square notches.
   - **Road casings are lines (user rule, Trummenäs 2026-11-25):** a brown/orange filled road with a thin dark border (casing) at the map edge gets the even ~10 px white strip outside the casing, like any other boundary line. The casing is often a 1 px dark-brown or grey line, e.g. (109,81,60), (114,101,90) or (120,120,120), anti-aliased to (169,125,93) or (187,187,187). The black test (max < 110) misses most of it, and the dot filter drops the short pieces left. So `line_objects` also counts thin (opening r 2), low-saturation (max−min < 80), darkish (max < 200) ink as line. Contours are strongly saturated brown, so they stay out. Without this the road counted as a plain fill and the edge hugged the casing with no white outside it. Where such a road leaves the map through a clipped end face (no casing on the face), the strip must not run across the face: cut flush along the face with a polygon, and let the strips beside it end square (`RE-` polygons).
   - **Symbol gap beside a road at the image border** (Ramdala 2026-11-28): the thin white gap between a road casing and the fill beside it can be trimmed when it runs out to the image border. The road then looked like a lone line with no map behind it, and got no outside strip (edge flush on the casing). `even_line_band` now bridges white gaps of up to ~6 px (closing r 3) when it tests for map behind the line.
   - **Road/line ends at the edge are cut sharp (user rule 2026-11-23):** where a road, path or other line ends at the map edge, the edge is cut **flush and square with the line end**. No white is left beyond the end: no rounded cap, no white bump. The even strip beside the line stays. `cut_line_ends` does this:
     - White near the edge counts as *beside* the line if walking along the line's normal hits the line. The direction comes from the main axis of the line mass, σ 15, so a line end's own face doesn't tilt it.
     - All other white near the line is a cap and is removed, corners included, plus 2 px of anti-alias rest.
     - Caps narrower than ~5 px are not removed. Neither are pockets with a narrow mouth, where < 20 % of the piece touches the outside (e.g. between a fence end and a path close by), because removing them would dig notches into the map.
     - Dash gaps are bridged (12 px), so paths aren't notched.
     Check every road end on the edge at 4× zoom. The same applies to hand-drawn `+` keep polygons that run along a line: end them square at the line end.
   - **Leftover sliver beside a user cut:** when a cut polygon stops near a line (e.g. dotted yellow cut on the far side of a road), the thin leftover (≤ 60 px from the line) is cut to the even ~10 px strip, whatever fill it holds. This is automatic (remnant rule in `cut_outside_lines`). Without it, the half-dots along the polygon edge give a scalloped edge. For the same reason the fill-rim trim (`tight`) never touches white next to a cut polygon, so a cut straight through a dot pattern stays straight.
   - **No extra bump outwards just to reach a contour end.** Contours cut by the boundary are broken anyway. `--bump` (default 6, gaussian sigma) trims the small "tents" the closing builds out to protruding contour ends. It never cuts area fills. Don't raise it much: σ=20 cut into white forest and marsh.
   - **Thin white crescents** (Trummenäs, 2026-11-25): where there is no line along the edge, a contour hook outside a fill left a thin white crescent once the bump step had removed the contour itself; `--bump 10` didn't help. After the bump step, white in non-fill pieces thinner than 2×`open_r` that connects to the outside is now dropped. White behind a line, such as the inside of a double-line road, is not reached. Along a line, the even strip is added back afterwards.
   - `road_ends.py` only finds black lines, so it finds nothing on maps whose roads are brown with grey edges. Check those road ends by eye.
   - Beyond the rough outline, only real ink (e.g. the clipped corner of a fill) is added, never white. This keeps fill corners sharp without adding a white rim in concave bends.
   - **Fill rim trim** (`tight`, 10 px): the rough outline lies ~11 px outside the ink. Where the closing bridges a span, it would leave a white rim along area fills, so white within 10 px of the rough outline *and* next to a fill is dropped. Only white next to fills is affected; contours and lines are not (trimming them sliced contours running along the edge).
   - **Boulder dots are content, not lines:** in the line-along-edge rule, isolated black dots (≤ 9 px across) are not barriers. Otherwise the white between boulders outside a path looked "empty" and was cut in ragged patches (Bussevik east edge).
   - Tried and rejected again (Bussevik, 2026-11): cutting empty white pockets sealed by fills/lines left notches next to dashed roads. Keep the rule above.
   - **Known limitation:** where the edge runs through sparse white forest (no ink for over 80 px), the image gives no hint of the boundary, so the cut follows the rough outline and may form a bay into the map. A bigger `--closing` trades this for white arcs in concave bends elsewhere (tested: worse). If such a bay clearly belongs to the map, add a `+` keep polygon and show it to the user.
   - Every run starts from the original: `Backup\<name>.png`, or the top-level png if it has no transparent pixels. That means a **new export** from OCAD: the script uses it and moves the old backup to `Backup\old\`. Never patch an already processed png.
   - **Don't cut so much that islands form (user rule, Torhamns udde 2026-11-28):** the user said the skill had "started cutting away too much of the map". Three automatic rules now guard against it:
     - **Map clipped at the image border** (`--border-gap`, default 200 = 800 px full res): where the map touches an image border on both sides of a gap, the export frame clipped it and the map goes on. The white enclosed between the map and that border is map, so it is filled up to the border. Before this, bays between fields along the east border were cut away and left the fields as islands.
     - **No islands** (`--bridge`, default 200 px): a piece of map that the edge steps cut loose within 200 px of the main map is joined again with the white between them (the lens inside their convex hull). Nothing is dropped. The result should be **one piece**, unless the export itself has separate parts far apart.
     - **No holes:** transparent holes inside the map are filled at the end (cut polygons are re-applied after).
     When a check sheet shows a bay of white cut out between map parts, or a small piece floating outside the edge, the answer is to keep more, not to cut the piece away.
   - **World file:** when the script rebuilds from `Backup\<name>.png`, it also restores the backup's `.pgw`. After map_on_map, the top-level `.pgw` belongs to the padded composite, and keeping it misplaced the map (Torhamns udde 2026-11-28).

   **Check the edge:** sample 16–24 points round the whole edge as 2× crops (400 px boxes) and compare suspicious spots side by side with `Backup\<name>.png`. Look for a white rim, bumps, rounded fill corners, map cut away (white forest with contours), and straight seams at multiples of 2048 px (tile borders).

1b. **Cut away unfinished areas.** OCAD maps often have edge areas where the mapper only drew area fills (dotted yellow, plain green, orange) with **no detail**: no contours, rocks, knolls, paths or streams. These are unfinished and must be removed.
   - **Keep lakes** (solid blue water), even when they sit at the edge with no detail.
   - **Keep roads and paths** that run along an unfinished area: cut on the unfinished side, about 15 px away from the line.
   - Keep areas with fences, buildings or contours. Only cut what is *clearly* unfinished; ask the user if unsure.
   - **Don't over-cut (user rejected this, Bussevik 2026-11):** a dotted-yellow (rough open) strip along the edge is usually **finished map**, e.g. a shore meadow or verge outside a fence or road. This holds especially when the strip is bounded by a blue shoreline or ditch, or holds water, marsh symbols or white areas with blue outlines. "Only an area fill" is not enough reason to cut. Suggest a cut only when the area is plainly a placeholder fill with nothing mapped in or around it. If none qualifies, skip 1b and say so rather than inventing candidates.
   - Look for them with gridded 1:1 crops, which show full-resolution pixel coordinates (bold lines every 500 px, thin lines every 100 px):
     ```
     python .claude/skills/ocad_to_qgis/zoom.py "<scratchpad>" "<mapSources>/Backup/<name>.png" N,2100,300,7700,5200 Z1,x0,y0,x1,y1 ...
     ```
     It writes `<scratchpad>/z_<label>.png` per box. Scan the map edge at about 1:5 first, then zoom to 1:1 (box ≤ 1100 px) to place cut lines. Use the original in `Backup\` if it exists.
   - Write polygons (full-res px, one per line, `x,y x,y ...`, `#` comments) to `<mapSources>\Backup\<name>.exclude.txt` (create `Backup\` if needed). The script reads this file automatically on every run, so the cuts are kept and can be re-run. A polygon may extend into the already-transparent outside. Leftover thin road stubs are trimmed automatically.
   - After the run, zoom on the result at 1:1 along each cut and fix any slivers by adjusting the polygon.
   - **Roads ending near the edge:** when a road or path, including big double-line roads and branches at a junction, stops a little short of the map edge (within about 100 m), move the edge in so the road end touches it. Don't cut the road itself. Label these polygons `RD-<area>`.
     - **How to cut (user's preferred style):** don't cut straight across the map. Draw the new edge **tight along the mapped areas next to the road end** (settlement blocks, fields, vegetation edges), then **into the gap or notch at the road end** so the road's end line lies on the edge. Only the white or unmapped margin and the notch beyond the road end are removed; the shapes of the surrounding areas stay as they are.
     - Work at 4× zoom with a 10 px grid on the original (`Backup\`) to trace the area edges and the road-end corners exactly (±2 px). Cut polygons are applied exactly at full resolution, with no margin growing back over them.
     - Don't cut into a settlement or remove buildings just to make a short driveway or track reach the edge. The user rejected that, so leave such road ends alone. Accepted cases: a double-line road branch ending in a notch between blocks, and a track ending with only white margin or marsh beyond it.
     - Measure the current edge from the output's alpha channel (row and column min/max near the road end) to see how far the map sticks out.
     - **Go round the whole edge** after the area cuts are done: run the detector on the processed png, then review its contact sheet:
       ```
       python .claude/skills/ocad_to_qgis/road_ends.py "<mapSources>/<name>.png" "<scratchpad>/re"
       ```
       It lists black-line ends 15–150 px from the edge that point towards it, and draws a 1:1 crop of each into `re/road_ends.png`. Split the sheet into pages of 12 to view it. Most hits are false: roads that only pass by, buildings, lake shores, the dotted pattern of cultivated land, or road outlines running along the edge. Zoom to 1:1 on the real ones before drawing a cut.
     - If the cut would remove finished map (buildings, settlement, contours), it's a suggestion: show it with `suggest.py ... --current "<mapSources>/<name>.png"`, which draws it on the current output.
   - **Purple border lines:** some maps have a purple line drawn as a project border (not map content). When the user says to use it as the border, cut just outside it so the line itself is not in the map. Where it has to stay inside the map (along a road that is kept, or as a seam between two kept parts), list polygons around it in `Backup\<name>.erase.txt` (same format). Each run paints over purple pixels inside them: blends with black lines become black, the rest takes the nearest non-purple colour (white or the fill beside it, never grey, black or brown road). Other purple lines inside the map (e.g. trail networks drawn in purple) are not map content either. The user wants them removed too, so cover them with an erase polygon (a rectangle is fine). Check afterwards that no purple pixels are left. Example tools for tracing the border (component inside the purple line + road strip → `+` keep polygon, rest → cut): `Backup\Kartdatabas_Högasand_Brömsebro_2026.keepsw.py` and `.snap.py` (snaps loose cut polygons to the finished map's fills and roads).
   - **Keep polygons:** a line starting with `+` (e.g. `+x,y x,y ...`) forces that area into the map. Auto-detection treats white forest that opens to the outside as "outside", so a cut can leave a bay of finished white map transparent behind it. Add a `+` polygon to fill that bay up to the cut line. Keep polygons also win over the water-edge trim (Trossö 2026-11-25: white land on a small island behind a grey, not black, shoreline was removed as "white outside water" and became a hole). After each run, check for transparent holes inside the map (`binary_fill_holes(alpha) & ~alpha`).
     Keep polygons are also OR-ed in after the rough 1/4-scale opening, so a thin keep survives, e.g. a road plus its 10 px strips running off the image border (Ramdala 2026-11-28: after a cut beside such a road, the opening had dropped it).
   - **Clip polygons** (`Backup\<name>.clip.txt`, `+` lines): the map is limited to the inside of *every* clip polygon (they are intersected), cut exactly along it, applied last. Use one when the user draws the wanted edge by hand, e.g. a red line on a screenshot (Jamjo 2026-11-29): register the screenshot to the output (scale and offset by NCC on the output composited on the screenshot's background), extract the red pixels, skeletonize, smooth along the path, close the polygon round the side to keep, and append it. Then check for pockets where the auto edge cut inside the clip line (`clips & ~alpha`) and fill them with a `+` keep polygon in exclude.txt.
   - Distances: the `.pgw` gives metres per pixel (usually 1.0), so "50 m" = 50 px when pixel size is 1.0.
   - **When unsure about an area, don't cut it. Show the user suggestions part by part (never the whole map at once):**
     1. Write each candidate polygon to `Backup\<name>.suggest.txt` (same format as exclude.txt; put a `# LABEL: short description` line above each polygon).
     2. Render one before/after image per part:
        ```
        python .claude/skills/ocad_to_qgis/suggest.py "<mapSources>/Backup/<name>.png" "<mapSources>/Backup/<name>.suggest.txt" "<mapSources>/Backup/suggestions/<ascii-name>"
        ```
        Use an ASCII-only folder name (no å/ä/ö or spaces) so the chat links work. Read each image to check it before showing it.
     3. In the chat, show each part separately: a heading with the label, one line saying what it is and why it may be unfinished, the image embedded as `![LABEL](Backup/suggestions/<ascii-name>/LABEL.png)`, and a clickable link to the same file.
     4. Ask which parts to remove. Move only the approved polygons into `exclude.txt`, re-run step 2, and remove the approved lines from `suggest.txt`.
     5. When the user changes a suggestion (e.g. "also remove east of it"), apply it and show the new example. Render it with `--result "<mapSources>/<name>.png"` so the right panel shows the **actual** output, not a simulation.
     Also show areas you already cut on your own initiative, i.e. ones the user didn't mark, and label them as already removed so the user can undo them.

2. **Steps 1 to 5 in one go**: run the same command without `--preview`. It:
   - always reads from `Backup\<name>.png` if it exists, so re-running is safe, **unless** the top-level png has no transparency: then it is a new OCAD export, it is used, and the old backup is moved to `Backup\old\`
   - backs up the original png and pgw to `MapSources\Backup\` (only the first time)
   - applies `Backup\<name>.exclude.txt` polygons, if present
   - refines the edge at full resolution so it is exact and smooth (see "Edge quality" above). It works in 2048 px tiles and only along the edge, so very large maps are fine.
   - **lakes at the map edge:** where water reaches the edge with **no black shoreline**, nothing white may be left outside it. The script floods out from the water through white pixels near the edge (within 25 px of both the edge and the water), stopped by black lines and by thin blue lines such as marsh hatching and streams. It removes all white it reaches, **all the way to the black border**, including the white patches at the corners where a black shoreline ends at the edge and the white just outside that shoreline near the edge. White between marsh lines is map content and is never removed. This runs automatically (it prints `water edges: removed N white px`). Afterwards, zoom on each lake that touches the edge and check it.
   - makes everything outside the map 100% transparent (RGBA) and saves over the original
   - copies the png and pgw to `RedOnly\<name>.png` / `.pgw`
   - **Map at the image border (user rule, Ramsö 2026-11-28, important):** where the map reaches the image border, or comes within half a stroke (10 px) of it, the RedOnly stroke would be missing along that side. The erosion sees no outside there, and the outer half of the stroke would fall off the canvas. The script extends the RedOnly canvas on those sides by one stroke width (20 px) of transparent pixels and shifts the RedOnly `.pgw` to match (it prints `RedOnly extent extended ...`). The main png keeps its size and pgw. Always check that the stroke runs the whole way round, including along every image border.
   - turns the RedOnly copy into the purple overlay, matching the user's GIMP recipe:
     Colors > Contrast −127, then Color Balance magenta −100, then Color to alpha (white, opacity threshold 0.015), then Select by color, then Edit > Stroke 20px rgb(132,0,142).
     Contrast −127 makes every map pixel the same grey, so the recipe always gives fill `(255,4,255, alpha 67)` and a solid 20px stroke `(132,0,142)` centred on the map edge. The script writes these values directly; GIMP batch mode isn't used because it hangs here.
   - saves

3. **Verify**: make small previews of both outputs and look at them. The RedOnly png should have exactly 3 colours (transparent, fill, stroke), and the stroke must close all the way round the map, also where the map met the image border (see the border rule in step 2). If the extent was extended, check that the RedOnly pgw origin moved by pad × pixel size. Report the paths to the user.
