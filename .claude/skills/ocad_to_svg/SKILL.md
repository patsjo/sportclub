---
name: ocad_to_svg
description: Convert OCAD orienteering maps (.ocd, OCAD 2018/2019/2020 and newer, also 11/12) to SVG, georeferenced in EPSG:3857 (Google/Web Mercator) for later PDF making and mixing with tiles. Only visible symbols, OCAD's drawing order, true symbol sizes, transparent background, paths simplified (straight lines, circles and ellipses, fitted Bézier curves, also over OCAD's curves; corners, crossings and shared borders kept, no point moves more than 0.5 m on the ground). Also cuts the SVGs into vector tiles (.mxv) for the PDF map export of sportclub (svg_to_tiles.py). Use when the user says ocad_to_svg, or asks to make/export SVGs from OCAD maps or vector tiles for the map export.
---

# ocad_to_svg

**Folders** are per computer, remembered in `.claude/skills/map_paths.local.json` (not in git). `python .claude/skills/map_paths.py` prints them; below, `<ocadFolder>` is the folder `ocad`, `<svgFolder>` is the folder `svg`, `<mapSources>` is the folder `mapSources`, `<tiles>` is the folder `tiles`; svg_to_tiles also needs `qgisProject` (the .qgz the PNG tiles are made from). When one isn't set (or no longer exists), `map_paths.py get <key>` and the scripts stop with exit code 2: ask the user for the folder (AskUserQuestion), save it with `python .claude/skills/map_paths.py set <key> "<folder>"` and go on. It is asked only once per computer. Paths in the commands below are relative to the repo root.

Source: `<ocadFolder>\*.ocd`. Destination: `<svgFolder>\<name>.svg`.
Scripts: `.claude/skills/ocad_to_svg/` (Python with `numpy pyproj fonttools`, plus `resvg-py pillow` for previews and checks: `python -m pip install --user numpy pyproj fonttools resvg-py pillow`).
OCAD itself is **not** needed: the script reads the .ocd file directly.

## Steps

1. **Pick the maps.** If the user named one, use it (a part of the name is enough). Otherwise list the .ocd files with their dates and ask: all of them, or which ones (AskUserQuestion).
2. **Convert:**
   ```
   python .claude/skills/ocad_to_svg/ocad_to_svg.py "<name>" ["<name2>" ...]
   python .claude/skills/ocad_to_svg/ocad_to_svg.py            # every map in the source folder
   ```
   Options: `--out FILE` (single map, e.g. into the scratchpad for tests), `--preview PNG` (also a white-background PNG preview), `--dst DIR`, `--digits N` (coordinate decimals, default 1 = dm), `--tolerance M` (metres on the ground a point may move when the paths are simplified, default 0.5, 0 = off, see _Simplification_), `--force`.
   - It never overwrites an SVG it didn't make (such as an export from OCAD). It says SKIPPED instead. Ask the user before using `--force`, and never delete or move their file.
   - Per map it prints the OCAD version, scale, source CRS, objects, size, how much the simplification kept (`simplified: N points -> M`, a curve counts as three), and what was skipped or unsupported. Pass these lines on to the user. Torhamnslandet (149 000 objects) takes about 24 min and gives 31.4 MB (36 s and 43 MB without simplification and with cm).
3. **Check** at least one map by eye: render a `--preview` and Read it. When an OCAD PNG export with `.pgw` exists in `<mapSources>\Backup\`, compare against it:
   ```
   python .claude/skills/ocad_to_svg/compare_png.py "<svg>" "<mapSources>/Backup/<name>.png" "<scratchpad>/cmp" [--tiles 6] [--x X --y Y --size 150]
   ```
   It writes side-by-side crops (left: SVG, right: OCAD) at the PNG's own resolution. Read them.
   - Colours differ on purpose: OCAD's PNG export uses colour-managed CMYK, so cyan looks darker. The SVG uses OCAD's plain CMYK→RGB, the same as OCAD's own SVG export.
   - Structure patterns and random structures have a different phase.
   - The Backup PNGs are often older than the .ocd, so a later map edit also shows up as a difference.

4. **Vector tiles for the PDF map export** (sportclub, the high quality): after the SVGs are made, cut all of them into tiles:
   ```
   python .claude/skills/ocad_to_svg/svg_to_tiles.py            # every SVG in <svgFolder> -> <tiles>\svg
   ```
   The output is `<tiles>\svg\15\{x}\{y}.mxv`, next to the zoom levels of the PNG tiles, plus `index.json` (the maps in drawing order, and `files`: [x, y, kB, covered cells 0-64, covered percent] per tile; the server sends it to the web, which shows the size of a page and how much of it is vector graphics). Zoom 15 means a tile is 1 223 Mercator metres, about 0.7 km on the ground. All 14 maps take about 2 minutes and give 63.8 MB in 671 tiles (95 MB before the simplification). Converting all 14 maps to SVG takes about 47 minutes (Torhamnslandet alone 24, Persmala 7). Zoom levels 17 and 18 of the PNG tiles take 1.6 GB.
   - The folder is rebuilt from all the SVGs every time: it is written to `svg.tmp`, then swapped in. Always run it on all the SVGs, not on a few, or the other maps disappear from the tiles.
   - The user uploads the folder `svg` next to the zoom levels on the server and sets `chmod 600` on the files and `700` on the folders. Only PHP reads them.
   - The server: `php/include/mapExport.php` (`mapExportDrawMap`, `mapExportDrawVectors`) and `$cMAP_EXPORT_VECTORS` in `php/mapExport/mapExport.php`. README "Buy maps" describes it.

## Simplification (the user's rules, 2026-12-08, 2026-12-10 and 2026-12-11)

The SVG is made as small as possible **without a visible change**: zoomed in to 1:1000 the difference must not be seen, so **no point of a line or area moves more than 0.5 m on the ground** (`--tolerance`, `simplify.py`). Lines drawn with lots of points instead of Bézier curves lose most of them; what OCAD already draws as curves keeps its shape. The user checks the PDF closely: rounded corners, moved crossings, narrow areas of the wrong width, wobbly circles and white seams were all reported, so quality comes before size.
- The tolerance is in ground metres, in Mercator metres it is 0.5 / cos(latitude) (about 0.9 at 56° N), less what the rounding can add: half a step of the SVG coordinates (`--digits`) and of the vector tiles (0.1 m), both diagonally (0.14 m with `--digits 1`). So the PDF from the tiles is within 0.5 m too.
- **Every subpath is one polyline:** the Bézier curves of OCAD are followed by points a half tolerance apart (`CURVE_STEP`). Each point knows where it is on the original (segment number + parameter, `pos`), so any stretch can get its original segments back exactly.
- **Corners stay exactly where they are** (the user: an angle under 165° between three points is a sharp corner, and a curve must not go on through it): a point where the line turns more than 15° (`CORNER_DEG`) splits it into runs. At a node of OCAD's curves the angle between their tangents counts (`polyline` kink); the sampled points next to a node turn less, and corners of 16-20° were rounded off before. The turn is also measured from the point 20 % of the tolerance (`CORNER_SPAN`, about 8 cm on the ground) before to the one as far after: OCAD's lines have segments of a few millimetres or centimetres where two nodes almost coincide, and a corner split between them turned less than 15° at each (corners of 18-23° in Persmala and Torhamnslandet were smoothed away). Both ends of such a segment are corners now. A smooth line drawn with points a centimetre apart gets no corners from it (only bends of a radius under about 0.3 m); it costs 0.2 % more points on Trossö. A segment shorter than 5 % of the tolerance (`TINY`) has no direction of its own at a curve node.
- **Crossings and joins stay where they are:** where another line crosses or touches the line (in the segments next to the point), its tolerance is 10 cm Mercator, about 5 cm on the ground (`LOCKED`).
- **Shared borders, no seams:** a point of one line that lies on a segment of another (closer than 2 cm, `SAME_LINE`) is put in that line too (`node_lines`), so a border two areas share has the same points in both. A stretch of shared points is a run of its own, simplified in one fixed direction with the smaller tolerance of the two, so both sides get exactly the same result. Without this the areas got white seams between them (even the unsimplified SVG had a hairline along some houses).
- **Narrow areas keep their width:** the tolerance is at most 10 % (`WIDTH_FRACTION`) of the distance to the other side of the same object (a part of the same subpath further along it, a hole).
- **OCAD's own curves keep their shape:** along them the tolerance is a quarter (`CURVE_TOL`, about 12 cm on the ground). Lines drawn point by point get all of it. With the whole tolerance, round shapes drawn with a few curves (the green ring in the park north on Trossö) got visible bumps; 0.5 still showed a little.
- **Straight, round, free (the user's order):**
  - a run becomes **one straight line** when it is within the tolerance of it (houses and buildings stay straight),
  - a whole ring that is an **ellipse or a circle** (OCAD's circle and ellipse tools; a conic fitted to the points, all within 1 % of the radius, `ROUND_FIT`, at most a quarter of the tolerance, `ROUND_TOL`) becomes that ellipse,
  - else pieces greedily from the start, each the one that reaches furthest along the run: a **straight segment** (when it reaches as far), an **arc of a circle** through both ends (on the circle as above, turning at least 30°, `ROUND_SWEEP`, so not the gentle bends of a contour; when it reaches at least half as far as a free curve), or a **cubic Bézier** (least squares, Schneider's method with Newton reparameterisation, at most `FIT_POINTS` points in the fit, checked both ways against all points; a fit still far off after a round is given up, `GIVE_UP`).
  - Arcs and ellipses are drawn as Bézier curves of at most 90° each, exact to 0.03 % of the radius.
- **No kinks inside a run:** each curve starts in the direction the piece before ends in and ends in the direction of the line there (Schneider's tangents); only corners are free. With free ends the lines got small kinks, e.g. where a contour crossed a house wall (locked there). Two curves that still meet at an angle under 40° (`SMOOTH_DEG`) get one tangent when both fit.
- **The original when it has no more points** (a curve counts as three): each run keeps its original segments when they have no more points than the simplified ones (exact; a curve cut by a run end is split with de Casteljau). The whole subpath keeps its original when that has no more points and every run of it on a shared border kept its original anyway, so the two sides of a border never differ. **Small shapes** (a symbol, a short dash) get at most 5 % of their size as tolerance (`SMALL_FRACTION`).
- **Speed:** `Canvas.path_d` only collects the paths; `Canvas.finish()` (end of `Renderer.run`) prepares all lines together (corners, shared points, tolerances) and simplifies them in one process per core (`WORKERS`, batches of `BATCH` paths, `ProcessPoolExecutor`, so the script needs its `if __name__ == "__main__"` guard on Windows). The workers import `simplify.py` again when they start: don't change it while a conversion runs. The tolerances (`clearance_tolerances`) are computed in pieces of `CLEAR_CHUNK` points, in several processes for a big map, but only as many as half the free memory holds (each has its own copy of the points and its own KD tree; with six, Torhamnslandet ran out of memory and a worker died).
- **Checked 2026-12-11** (all 14 maps against unsimplified SVGs, `--tolerance 0 --digits 2`): the largest distance between a path and its original is 0.418-0.460 m on the ground (no path over 0.5 m); no corner (turning more than 16° by its tangents, measured over 6 cm) is more than 6 cm from a vertex, except a handful of 16-19° turns where the check's cm rounding of the reference overestimates the turn (checked with the exact points: 13.9° and 14.9°). The places the user pointed out (the houses and the green ring north on Trossö, Senoren) match the original in side-by-side crops.
  | map | points kept | SVG | time |
  |---|---|---|---|
  | Gnetteryd | 65 % | 4.9 MB | 179 s |
  | Hästholmen | 95 % | 1.7 MB | 58 s |
  | Högasand | 61 % | 4.2 MB | 117 s |
  | Persmala | 61 % | 11.8 MB | 416 s |
  | Porsgöl | 69 % | 6.8 MB | 287 s |
  | Ramdala | 56 % | 0.2 MB | 9 s |
  | Ramsö | 82 % | 0.8 MB | 29 s |
  | Senoren | 81 % | 1.0 MB | 39 s |
  | Skogskallan | 83 % | 1.7 MB | 16 s |
  | Sturkö | 86 % | 5.1 MB | 35 s |
  | Torhamnslandet | 79 % | 31.4 MB | 1455 s |
  | Tjurkö | 65 % | 2.8 MB | 108 s |
  | Trossö | 85 % | 1.5 MB | 34 s |
  | trummenäs | 67 % | 1.4 MB | 42 s |
- **What the rules cost** (Senoren, points kept, before each run could keep its original): `CURVE_TOL` 1.0 (the whole tolerance along OCAD's curves) 67 %, 0.5 72 %, 0.25 76 % (only 0.25 kept the green ring on Trossö round by eye); without `ROUND_SWEEP` round pieces cost 3.4 % more in forests (gentle contour bends became arcs). Keeping the original of a run when it has no more points: Senoren 81 %, Trossö 85 % (94 % without). The corner window (`CORNER_SPAN`) costs 0.2 %. The vector tiles grew from 46 MB (the first, looser rules) to 63.8 MB.
- **Staircase outlines** (areas traced from a raster, e.g. the vegetation of Sturkö: 84 % of its points, steps about 1 m) stay: a smooth line is further than 0.5 m from their corners. Skogskallan is already drawn with few points (7 m apart).
- When the user changes the rules, change `simplify.py` and this section, and check the same way: convert maps with `--tolerance 0 --digits 2` and with the rules into the scratchpad, and measure (1) the largest distance between the paths (Hausdorff per path, both ways), (2) that the corners of the original (turning more than 16° by their tangents) are vertices of the result, (3) side-by-side crops of the places the user pointed out. Copy `simplify.py` before editing it: it isn't committed while the work goes on, and an edit script that fails after opening the file for writing empties it.

## Vector tile format (.mxv), shared with sportclub PHP

- zlib-compressed UTF-8: one line of JSON, a newline, then PDF content operators in **tile metres** (x right, y down from the tile's upper-left corner), **one operator a line** (PHP `mapExportCullOperators` reads them line by line to leave out what no page shows). The path coordinates are 0.1 m (`num1`, 0.01 mm on the paper at 1:10 000; 13 % smaller than cm), widths and the cover rings cm. PHP makes each tile a Form XObject (in the PDF once, shared by the pages) and draws it with `q <tile matrix> cm 0 0 S S re W n /Fx Do Q`.
- JSON fields:
  - `v`, `z`, `x`, `y`, `size`
  - `full`: the vector maps cover the whole tile, so PHP reads no PNG tiles there
  - `cover`: when not full, the rings (even-odd, tile metres) of the covered part. PHP clips the PNG tiles away there.
  - `cells`: 16 hex digits, the 8 × 8 cells (the PNG tiles of zoom 18) that the cover holds completely, a byte per row from the top, the highest bit left. PHP doesn't read those PNG tiles.
  - `maps`
  - `patterns`: id → `w`, `h`, `m` (pattern space → absolute EPSG:3857 with y = −northing), `ops`
- Placeholders in the operators: `/@P:<id>@` (pattern, used as `/Pattern cs /@P:id@ scn ... f*`) and `/@G:<opacity>@` (ExtGState). PHP replaces them with page resource names. The PDF pattern matrix is `m` × (Mercator → page mm) × (mm → pt).
- **Colour markers** (the IOF order of the colours): a line `%@L:<flags>` where a colour of a map begins and `%@E` where the map ends (PDF comments, harmless for a server that doesn't know them). `flags` is `data-overprint` of the colour in the SVG: bit 1 = over the lower purple of a forest course, bit 2 = of a sprint course (1:4000, 1:3000). The JSON has `overprint: true` when every map in the tile has the markers (an SVG made before `overprint.py` has no `data-overprint`, then its maps get no markers). PHP (`mapExportSplitOverprint`) draws the colours under the lower purple, then the lower purple of the course, then the colours over it. Each colour keeps its own `q /@G@ gs ... Q`, so both halves stay balanced.
- Fills are drawn one object per `f*`, so overlaps don't cancel, with **all subpaths of the object in the same `f*`** (even-odd, as the SVG), so islands in lakes and the holes of letters stay holes. Drawing each subpath as its own fill filled them all (fixed 2026-12-02). Dots of one colour are batched into one `f` path, strokes of one style into one `S`.
- **Cover = where the PNG tiles have the map**: the opaque part of the map's PNG made by ocad_to_qgis in `<mapSources>` (surroundings and the exclude polygons cut away), at 2 m/px. A map that map_on_map laid on a base map (listed in `Backup\<base>.layers.txt`, no PNG of its own, e.g. Hästholmen in Ostra Skärgården) is where the composite differs from `Backup\<base>.base.png`. Only a map without any PNG falls back to its own ink (4 m/px, gaps up to 32 m closed, holes filled); the script says so.
- **Each map is clipped to its cover** in every tile, and the PNG tiles are clipped away inside it, so the two meet exactly. An earlier 8 m margin outside the ink left a white line around the vector maps, and the uncut SVG (e.g. the sea in the OCAD frame of trummenäs and Sturkö) covered the PNG maps beside it (fixed 2026-12-02).
- **Drawing order = the layer order of the QGIS project** (`qgisProject` in map_paths, the checked raster layers with a PNG at the top of `<mapSources>`; RedOnly is skipped). Where a PNG-only map lies above a vector map in QGIS (e.g. Ostra Skärgården, Olsäng), the vector map is cut away under it, so the PDF shows what the PNG tiles show. Maps that aren't in the project go under the others, ordered by the date in the name (`YYYYMMDD`, `YYYY-MM-DD`, `YYYY.MM.DD` or a year).
- Colours: the vector maps use OCAD's plain CMYK→RGB, the PNG tiles OCAD's colour-managed PNG export, so the same blue is a little lighter in the vector map (sea 73,188,255 against 67,166,225). It shows where a vector map meets a PNG map.
- Verified by building a PDF page the same way and rendering it with PyMuPDF: it is identical to the SVG, patterns included. An A4 page at 1:10 000 is 1.3 MB (Trossö) to 3 MB (forest).

## Output format (what later programs can rely on)

- `viewBox` is in **EPSG:3857 metres**: x = Mercator easting, **y = −northing** (SVG y points down). The values are whole metres. A tile program maps SVG (x, y) to Mercator (x, −y).
- Paths use only `M`, `l`, `c` and `z` (relative, `--digits` decimals, simplified, see _Simplification_); `svg_to_tiles.py` reads exactly these.
- All content sits in `<g id="map" transform="translate(E0 −N0)">` with small local coordinates. **Keep this:** renderers that use 32-bit floats (resvg, many PDF viewers) lose detail with absolute coordinates around 1.7e6. Before this rule, symbols vanished in tests.
- `width`/`height` are the paper size in mm at the map scale (1 mm = scale/1000 Mercator metres), so a PDF at 100 % prints at the map's scale.
- `<metadata>` holds JSON: source, OCAD version, scale, source CRS, extent in EPSG:3857, content origin.
- No background: everything outside the map ink is transparent.
- One `<g id="col<n>" data-name="..." data-overprint="<flags>">` per OCAD colour, in OCAD's drawing order (bottom of the colour table first). `data-overprint` (`overprint.py`): bit 1 = the colour is printed over the lower purple of a forest course (ISOM 2017-2: black 100 %, blue, brown and green 100 % point symbols, blue and brown 100 % line symbols, dark green lines, the white of the railway, purple), bit 2 = of a sprint course (ISSprOM 2019-2: black 100 %, green 100 % point symbols, the white of the railway, purple). Told by CMYK and name (Swedish and English IOF template names), not by the place in the colour table: Gnetteryd and Sturkö have the lower purple at the top of the table, Torhamnslandet and Skogskallan have none. Checked against the tables of the maps that have it in the right place (all used colours agree). Colour transparency becomes group `opacity`. Text becomes glyph outlines (fontTools, Windows fonts), so the PDF step needs no fonts.

## How it renders (verified against OCAD 2020's own SVG export of Trossö: 0.18 % differing pixels at 1 m/px, and that is pattern phase)

- **Visible only:** object status 1, symbol not hidden (status **bit** 2: status 3 = protected + hidden). Layout objects (sym −4), image objects (−1) and course-setting objects are skipped. Graphic objects (−2/−3) are drawn with their own colour.
- **Draw order:** OCAD draws colour by colour, not object by object. Each area object is its own `<path>`: merging same-colour fills into one even-odd path made overlaps cancel into white holes.
- **Coordinates:** paper units are 1/100 mm, y up. Grid = (x, y) offset + rotation by the angle `a` + scale `m` (string 1039). The grid code `i` maps to an EPSG code through `ocad_grid_epsg.json` (from OpenOrienteering Mapper). Grid code 56000 is Google Mercator and gives an exact affine transform.
  - Maps in another CRS (e.g. Porsgöl in SWEREF99 TM, code 13002): every object point is reprojected, and symbols keep their nominal paper size in Mercator metres. This is what OCAD's "change coordinate system" does, and it matches the user's OCAD exports. Scaling symbols by Mercator's 1/cos(lat) made them 1.8× too big.
- **Dashes and symbols along lines (OCAD's rule, measured):** the line is split at corner and dash points. Each section is: end segment E, then n main segments M, then end segment E, with a main gap G between all of them. n = round((P − 2E − G)/(M + G)). Gaps keep their length, and E and M are scaled to fit. If n < 0, the section is solid with no symbols. Dashes that meet at a corner join into one dash. A secondary gap splits each main segment in the middle, and the end gap splits each end segment. Primary symbols (n per spot, prim_sym_dist apart) sit on the segment boundaries. Secondary symbols sit in the middle of main segments. Corner symbols go at corner points, and at the line ends if there are no start/end symbols.
- **Double lines:** the fill is a stroke `dbl_width` wide. The borders are offset ±(dbl_width/2 + border/2) with the same dash rule (E = M = dbl_length). X flag 4 hides the left border on a segment, Y flag 4 the right border.
- **Hidden segments:** X flag 8 on a line point means the segment after it is not drawn (OCAD's line gaps, e.g. power lines across roads). On area borders it marks segments without a border line.
- **Area borders are closed** like the area, also when OCAD stored the area open (its last point isn't the first): the segment from the last point back to the first gets the border line too, unless X flag 8 hides it. Before 2026-12-11 it was missing: 635 of the 1 242 bordered areas of Trossö (e.g. a side of many houses), 129 in trummenäs, some in most maps.
- **Point symbols:** a circle's radius is diameter/2, with the stroke centred on it (not (d−w)/2 as Mapper has it). The object angle applies to points and area patterns.
- **Areas:** fill, hatch and structure become SVG patterns anchored at map origin (0,0) and rotated by symbol angle + object angle. Structures with "full symbols" or random placement (struct_draw ≠ 0) are placed one by one with a seeded random jitter and minimum distance. They match OCAD's density but not its exact positions.
- **Pointed line ends** taper over dist_from_start/dist_to_end. Otherwise those distances shorten the main line.

## Known limits

- Line width decrease mode, rectangle symbols (drawn as a plain outline) and the text framing rectangle are approximations. The script prints a warning when it meets one.
- Random structures (e.g. 113 broken ground, 210 stony ground) are not point-for-point identical to OCAD.
- Fonts come from the Windows font registry. A missing font falls back to Arial, with a warning.
- Not yet tested: a map with a non-zero grid angle `a` (none of the current maps have one). The sign convention is declination-like (positive = paper up points east of grid north). If such a map looks rotated the wrong way, flip the sign in `geo.py`.

## Files

- `ocad_to_svg.py`: CLI, SVG writing.
- `ocd_reader.py`: .ocd parser (header, strings, colours, symbols, objects).
- `render.py`: symbols to primitives per colour, and SVG body.
- `geom.py`: Bezier flattening, dash layout, offsets, point-in-polygon.
- `simplify.py`: fewer points within the tolerance (straight lines, circles and ellipses, fitted Bézier curves; corners, crossings, shared borders and narrow areas kept).
- `geo.py`: paper to EPSG:3857.
- `text.py`: text to glyph outlines.
- `compare_png.py`: comparison with OCAD PNG exports.
- `svg_to_tiles.py`: the SVGs as vector tiles (.mxv) for the PDF map export.
- `overprint.py`: which colours are over the lower purple of the course (IOF).
