"""OCAD-export PNG -> QGIS-ready PNG + purple "RedOnly" coverage overlay.

Usage:
  python ocad_to_qgis.py "<map>.png" --preview <out.png>   # only write a mask preview
  python ocad_to_qgis.py "<map>.png"                        # do the full job

Full job:
  1. Detect the map area (everything not connected to the white surroundings),
     make the rest 100% transparent.
  2. Save over the original (original is first backed up to <folder>/Backup/).
  3. Copy png + pgw to <folder>/RedOnly/ with the same name.
  4. Turn the RedOnly copy into the purple overlay. This reproduces the GIMP chain
       Contrast -127 -> Color Balance magenta -100 -> Color to alpha (white, 0.015)
       -> Select by color -> Stroke 20px rgb(132,0,142)
     Contrast -127 flattens every map pixel to the same grey, so the chain always
     yields one fill colour (255,4,255,a=67) inside the map, plus a hard 20px
     stroke centred on the map edge (10px in, 10px out). Constants were measured
     from an earlier GIMP-made RedOnly file.
  5. Save.
"""
import argparse
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

Image.MAX_IMAGE_PIXELS = None

FILL = (255, 4, 255, 67)
STROKE = (132, 0, 142, 255)


def disk(r):
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    return xx * xx + yy * yy <= r * r


def is_processed(path):
    """True if the png already has transparent pixels (= output of this script, not a raw OCAD export)."""
    im = Image.open(path)
    if im.mode not in ("RGBA", "LA", "PA") and "transparency" not in im.info:
        return False
    return im.convert("RGBA").getchannel("A").getextrema()[0] == 0


def load_excludes(path):
    """Polygons (full-res px) from a text file: one polygon per line, 'x,y x,y ...'; '#' = comment.
    A line starting with '+' is a KEEP polygon (forced into the map, e.g. white forest the
    auto-detection treated as outside). Returns (cut_polys, keep_polys)."""
    cut, keep = [], []
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            target = keep if line.startswith("+") else cut
            target.append([tuple(float(v) for v in p.split(",")) for p in line.lstrip("+").split()])
    return cut, keep


def rasterize(polys, size, scale):
    im = Image.new("L", size, 0)
    d = ImageDraw.Draw(im)
    for poly in polys:
        d.polygon([(x / scale, y / scale) for x, y in poly], fill=255)
    return np.asarray(im) > 0


def close_border_gaps(m, pad, sh, sw, maxgap, depth=2):
    """Map touching the image border was clipped by the OCAD export frame: the map goes on beyond it.
    Where the map touches a border on both sides of a gap <= `maxgap` (downscaled px), wall the gap off
    along the border so the white enclosed between map and border becomes map (fill_holes). User rule,
    Torhamns udde 2026-11-28: cutting those bays out left the fields along the border as islands."""
    m = m.copy()
    sides = {  # (profile of map within `depth` px of the border, function setting the wall for index range)
        "left": (m[pad:pad + sh, pad:pad + depth].any(1), lambda a, b: m[pad + a:pad + b, pad - 1:pad + depth].fill(True)),
        "right": (m[pad:pad + sh, pad + sw - depth:pad + sw].any(1),
                  lambda a, b: m[pad + a:pad + b, pad + sw - depth:pad + sw + 1].fill(True)),
        "top": (m[pad:pad + depth, pad:pad + sw].any(0), lambda a, b: m[pad - 1:pad + depth, pad + a:pad + b].fill(True)),
        "bottom": (m[pad + sh - depth:pad + sh, pad:pad + sw].any(0),
                   lambda a, b: m[pad + sh - depth:pad + sh + 1, pad + a:pad + b].fill(True)),
    }
    walls = 0
    for prof, setwall in sides.values():
        idx = np.nonzero(prof)[0]
        if len(idx) < 2:
            continue
        for a0, b0 in zip(idx[:-1], idx[1:]):
            if 1 < b0 - a0 <= maxgap:
                setwall(a0, b0 + 1)
                walls += 1
    if walls:
        m = ndi.binary_fill_holes(m)
    return m


def bridge_islands(mask, maxdist=200, slack=20):
    """No islands (user rule, Torhamns udde 2026-11-28): a piece of map cut loose from the main map by the
    edge steps is joined to it again with the white between them (the lens between the two pieces inside
    their convex hull), as long as the gap is <= `maxdist` px. Never drops anything."""
    from skimage.morphology import convex_hull_image
    lab, n = ndi.label(mask)
    if n < 2:
        return mask, 0
    sizes = ndi.sum(mask, lab, np.arange(1, n + 1))
    main = 1 + int(np.argmax(sizes))
    out = mask.copy()
    joined = 0
    H, W = mask.shape
    for i, sl in enumerate(ndi.find_objects(lab), start=1):
        if i == main or sl is None:
            continue
        e = maxdist + slack
        y0, x0 = max(0, sl[0].start - e), max(0, sl[1].start - e)
        y1, x1 = min(H, sl[0].stop + e), min(W, sl[1].stop + e)
        lc = lab[y0:y1, x0:x1]
        part, mn = lc == i, lc == main
        if not mn.any():
            continue
        dp = ndi.distance_transform_edt(~part)
        dmin = dp[mn].min()
        if dmin > maxdist:
            continue
        dm = ndi.distance_transform_edt(~mn)
        near = mn & (dp <= dmin + slack)
        lens = convex_hull_image(part | near) & (dp <= dmin + slack) & (dm <= dmin + slack)
        out[y0:y1, x0:x1] |= lens
        joined += 1
    return out, joined


def compute_mask(rgba, scale, white, closing, opening, min_part, margin, excludes=(), keeps=(), border_gap=200):
    """Boolean full-res mask of the map area. Radii are in downscaled pixels."""
    h, w = rgba.shape[:2]
    img = Image.fromarray(rgba)
    sw, sh = max(1, w // scale), max(1, h // scale)
    small = np.asarray(img.resize((sw, sh), Image.BOX)).astype(int)
    ink = (small[..., :3].min(axis=2) < white) & (small[..., 3] > 127)
    pad = closing + opening + margin + 5
    m = np.pad(ink, pad)
    m = ndi.binary_closing(m, disk(closing))
    m = ndi.binary_fill_holes(m)
    if border_gap > 0:
        m = close_border_gaps(m, pad, sh, sw, border_gap)
    if keeps:  # force-include areas
        m |= np.pad(rasterize(keeps, (sw, sh), scale), pad)
    if excludes:  # cut away unfinished areas, then let opening/min-part clean up leftovers
        m &= ~np.pad(rasterize(excludes, (sw, sh), scale), pad)
    if opening > 0:
        m = ndi.binary_opening(m, disk(opening))  # cuts thin road/line stubs
    lab, n = ndi.label(m)
    if n == 0:
        sys.exit("No map content found.")
    sizes = ndi.sum(m, lab, range(1, n + 1))
    keep_ids = 1 + np.nonzero(sizes >= min_part * sizes.max())[0]
    m = np.isin(lab, keep_ids)
    m = ndi.binary_fill_holes(m)
    if margin > 0:
        m = ndi.binary_dilation(m, disk(margin))
    m = m[pad:-pad, pad:-pad]
    print(f"parts kept: {len(keep_ids)} of {n}")
    # upscale smoothly to full resolution
    big = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)) > 127
    if keeps:  # keeps win over the opening too: a thin keep (e.g. a road + strips leaving the image) survives
        big |= rasterize(keeps, (w, h), 1)
    if excludes:  # apply cuts again at full res: cut lines are exact (no margin grows back over them)
        big = big & ~rasterize(excludes, (w, h), 1)
    return big, small, m


def refine_edge(rgba, rough, white, excludes=(), keeps=(), reach=150, core=14, open_r=4, sigma=3.0, tile=2048,
                bump=6, win=24, line_depth=120, line_gap=10, tight=10):
    """Exact, smooth full-res edge. `rough` (1/4-scale detection incl. margin) only says roughly where
    the map is. Along its boundary, tile by tile:
      A      = map ink inside `rough`  |  rough shrunk by `core` px (solid interior)
      close  = disk closing of A, radius `reach`: hugs the ink exactly (OCAD clips fills along the map
               boundary, so the outermost ink IS the boundary) and spans white-forest gaps up to
               2*reach with near-straight arcs -> no white rim outside the ink
      bumps  = closed & gaussian(closed, `bump`) > 0.5: no outward bumps just to reach a cut-off
               contour end (they are broken anyway); only cuts, never adds
      open   = disk opening, radius `open_r`: drops thin stubs/specks sticking out
      smooth = gaussian(sigma) > 0.5: removes pixel stairs and small zigzags
    Keep/cut polygons are re-applied exactly afterwards."""
    h, w = rough.shape
    pad = reach + core + win + open_r + int(4 * max(sigma, bump)) + 8
    out = rough.copy()
    edt = ndi.distance_transform_edt
    excl = rasterize(excludes, (w, h), 1) if excludes else None
    for y0 in range(0, h, tile):
        for x0 in range(0, w, tile):
            y1, x1 = min(h, y0 + tile), min(w, x0 + tile)
            py0, px0, py1, px1 = max(0, y0 - pad), max(0, x0 - pad), min(h, y1 + pad), min(w, x1 + pad)
            r = rough[py0:py1, px0:px1]
            if r.all() or not r.any():
                continue  # no boundary near this tile
            # look `win` px beyond the rough outline: its 1/4-scale opening rounds the map's corners
            rw = edt(~r) <= win
            if excl is not None:
                rw &= ~excl[py0:py1, px0:px1]
            sub = rgba[py0:py1, px0:px1]
            ink = (sub[..., :3].min(axis=2) < white) & (sub[..., 3] > 127) & rw
            solid = edt(edt(~ink) <= 2) > 2  # area fills: close dot/hatch patterns ...
            solid = edt(~(edt(solid) > 3)) <= 3  # ... drop thin lines (contours, paths) ...
            solid = (edt(~solid) <= 2) & ink  # ... back to the fill's own outline
            A = np.pad(ink | (edt(r) > core), reach + 1)  # False border = outside
            closed = (edt(edt(~A) <= reach) > reach)[reach + 1:-(reach + 1), reach + 1:-(reach + 1)]
            # The rough outline lies ~11 px outside the ink (1/4-scale margin + bilinear). Where the closing
            # bridges a span, that margin would stay as a white rim along fills -> bound it by the rough
            # outline pulled in by `tight` px instead; ink (fills, lines) beyond it is always kept.
            rt = r
            if tight > 0 and solid.any():  # only white next to area fills; contours/lines are untouched
                rim = ~ink & (edt(r) <= tight) & (edt(~solid) <= tight + 2)
                if excl is not None:  # a user cut through a dot pattern stays straight (no half-dot scallops)
                    rim &= edt(~excl[py0:py1, px0:px1]) > tight + 2
                rt = r & ~rim
            closed &= rt | ink  # beyond the (tightened) rough outline only ink, never extra white
            if open_r > 0:
                closed = edt(~(edt(closed) > open_r)) <= open_r
            # No outward bumps (user rule): the closing builds a 'tent' out to every cut-off contour end
            # that sticks out. Those contours are broken anyway, so cut them back: keep only what survives
            # a large-scale smoothing. Area fills are never cut by this, so their clipped corners stay exact.
            if bump > 0:
                closed &= (ndi.gaussian_filter(closed.astype(np.float32), bump) > 0.5) | solid
                # ... a contour hook outside a wide filled road (counts as a fill) leaves a thin white
                # crescent behind once the contour itself is gone (Trummenäs 2026-11-25). Drop white in
                # thin (< 2*open_r) non-fill pieces that is connected to the outside; white behind a line
                # (e.g. inside a double-line road) is not reached.
                if open_r > 0:
                    ns = closed & ~solid
                    ns = edt(~(edt(ns) > open_r)) <= open_r
                    thin_w = closed & ~ink & ~ns
                    closed &= ~ndi.binary_propagation(thin_w & (edt(closed) <= 1.5), mask=thin_w)
            # Line along the edge (user rule): where a line object (road, path, vegetation boundary,
            # stream, fence - anything except brown contours) is the natural boundary and only white and
            # contours lie outside it (near the edge), cut evenly `line_gap` px outside the line.
            band = False
            if line_depth > 0:
                ex_t = excl[py0:py1, px0:px1] if excl is not None else None
                closed, keep_strip = cut_outside_lines(sub, ink, solid, closed, line_depth, line_gap, ex_t)
                closed |= keep_strip
                # ... and the strip outside such a line is an even ~`line_gap` px wide (user rule, 2026-11-23:
                # "en jämn fin yta", ~10 px): fill it out where the closing hugged the line tighter.
                band = even_line_band(sub, ink, solid, closed, line_gap, r)
                closed |= band
                band = band | keep_strip
            sm = (ndi.gaussian_filter(closed.astype(np.float32), sigma) > 0.5) & (rt | ink | band)
            if line_depth > 0:  # road/path ending at the edge: cut flush with its end (user rule 2026-11-23)
                sm = cut_line_ends(sub, ink, solid, sm, line_gap)
            out[y0:y1, x0:x1] = sm[y0 - py0:y1 - py0, x0 - px0:x1 - px0]
    if keeps:
        out |= rasterize(keeps, (w, h), 1) & rough
    if excl is not None:
        out &= ~excl
    return out


def line_objects(sub, ink, solid):
    """Line objects (roads, paths, fences, streams, vegetation boundaries: anything but brown contours)
    and the brown mask. Brown includes a 2 px rim: the anti-aliased edges of contours (brown mixed with
    green/yellow/white) are not brown by colour, and as tiny 'lines' their ends gave notches."""
    edt = ndi.distance_transform_edt
    rr, g, b = (sub[..., i].astype(np.int16) for i in range(3))
    brown = (rr - b > 70) & (rr > g) & (g > b)
    # orange/yellow area fills match that colour test too: they are fills (map content), not contours.
    # Without this an orange field strip outside a road was cut back like empty white (Persmala 2026-11-24)
    brown &= ~solid
    dark = sub[..., :3].max(axis=2) < 110
    # (never black: the dots of a dot pattern on an orange field are map content, not contour rim)
    brown = ndi.binary_dilation(brown, structure=np.ones((3, 3), bool), iterations=2) & ink & ~dark
    line = ink & ~solid & ~brown
    line |= ink & dark  # black is always a line (roads with brown fill too)
    # Road casings: the thin dark border of a brown/orange-filled road is often a 1 px dark-brown/grey
    # line, anti-aliased into (169,125,93)-ish pixels, so the black test misses it and the road counted
    # as a plain fill with no white strip outside it (Trummenäs 2026-11-25). Low-saturation, darkish and
    # thin -> line. Contours are strongly saturated brown; wide grey (buildings) is dropped by the opening.
    mx, mn = sub[..., :3].max(axis=2).astype(np.int16), sub[..., :3].min(axis=2).astype(np.int16)
    casing = ink & (mx < 200) & (mx - mn < 80)
    casing &= ~(edt(~(edt(casing) > 2)) <= 2)
    line |= casing
    # ... except isolated dots (boulders, dot patterns): they are map content, not a boundary line.
    # Dots are small and round (<= 9 px across); path dashes are elongated, so they stay lines.
    lab0, n0 = ndi.label(line, structure=np.ones((3, 3)))
    if n0:
        objs = ndi.find_objects(lab0)
        dot_ids = [i + 1 for i, s in enumerate(objs) if s[0].stop - s[0].start <= 9 and s[1].stop - s[1].start <= 9]
        line &= ~np.isin(lab0, dot_ids)
    return line, brown


def cut_line_ends(sub, ink, solid, sm, gap, bridge=12, cap_expo=0.2):
    """Where a line object (road, path, fence: anything but brown contours) ends at the map edge, cut the
    edge sharply and flush with the line end: no white beyond the end (user rule 2026-11-23). White near
    the edge whose offset from the nearest line pixel points along the line (not across it) is removed;
    the even strip beside the line stays. Dash gaps are bridged (`bridge` px) so paths are not notched."""
    edt = ndi.distance_transform_edt
    line, brown = line_objects(sub, ink, solid)
    line &= sm
    if not line.any():
        return sm
    line = edt(edt(~line) <= bridge) > bridge  # double-line roads -> solid, dash gaps bridged
    cand = sm & ~ink & (edt(sm) <= gap + 4)  # white within ~gap px of the edge ...
    dq, (iy, ix) = edt(~line, return_indices=True)
    cand &= (dq > 0) & (dq <= gap + 6)  # ... next to a line
    if not cand.any():
        return sm
    # local line direction = main axis of the line mass in a gaussian window (sigma 15): at a line end
    # it still points along the line (a gradient tensor there is pulled sideways by the end face)
    yy, xx = np.nonzero(cand)
    qy, qx = iy[yy, xx], ix[yy, xx]
    sg = 15
    Lf = line.astype(np.float64)
    hh, ww = line.shape
    gyy, gxx = np.mgrid[0:hh, 0:ww].astype(np.float64)
    G = lambda a: ndi.gaussian_filter(a, sg)[qy, qx]
    m0 = G(Lf) + 1e-9
    gxx -= qx.mean() if len(qx) else 0
    gyy -= qy.mean() if len(qy) else 0
    mx, my = G(Lf * gxx) / m0, G(Lf * gyy) / m0
    cxx = G(Lf * gxx * gxx) / m0 - mx * mx
    cyy = G(Lf * gyy * gyy) / m0 - my * my
    cxy = G(Lf * gxx * gyy) / m0 - mx * my
    th = 0.5 * np.arctan2(2 * cxy, cxx - cyy) + np.pi / 2  # normal = main axis + 90 deg
    # 'beside' the line = walking from the pixel along the line's normal (either way) hits the line
    # within gap+3 px. Everything else near a line lies beyond its end -> removed, corners included,
    # so the edge is square and flush with the end.
    nx, ny = np.cos(th), np.sin(th)
    h, w = line.shape
    beside = np.zeros(len(yy), bool)
    kmax = dq[yy, xx] + 2  # walk only as far as the pixel is from the line (+2): a slightly tilted
    for k in range(1, gap + 9):  # normal can't reach back into the line from beyond its end
        ok = k <= kmax
        for sgn in (1, -1):
            sx = np.clip(np.rint(xx + sgn * k * nx).astype(int), 0, w - 1)
            sy = np.clip(np.rint(yy + sgn * k * ny).astype(int), 0, h - 1)
            beside |= line[sy, sx] & ok
    cap = ~beside
    capm = np.zeros_like(sm)
    capm[yy[cap], xx[cap]] = True
    # only real caps (>= ~5 px wide): thin spikes at a thin line's end or where a contour leaves a road
    # would cut narrow notches into the edge
    capm = edt(~(edt(capm) > 2)) <= 2
    # only white that opens to the outside (never holes inside the map, e.g. at a road junction)
    capm = ndi.binary_propagation(capm & (edt(sm) <= 1.5), mask=capm)
    # a cap is a thin crescent open to the outside; a deep pocket with a narrow mouth (e.g. between a
    # fence end and a path close by) would be a notch dug into the map -> keep only exposed pieces
    lab, n = ndi.label(capm)
    if n:
        ids = np.arange(1, n + 1)
        size = ndi.sum(capm, lab, ids)
        expo = ndi.sum(capm & (edt(sm) <= 1.5), lab, ids)
        capm = np.isin(lab, ids[expo >= cap_expo * size])
    # ... plus the 1-2 px of white left between the cap and the line end's anti-aliased pixels
    if capm.any():
        capm |= (edt(~capm) <= 2) & cand
    out = sm & ~capm
    # drop specks left loose outside
    lab, n = ndi.label(out)
    if n > 1:
        sizes = ndi.sum(out, lab, np.arange(1, n + 1))
        out &= np.isin(lab, 1 + np.nonzero(sizes >= 200)[0])
    return out


def even_line_band(sub, ink, solid, closed, gap, r, min_len=100):
    """Where a line object (anything but brown contours) IS the map boundary, return the white band
    (outside `closed`) that makes the strip outside it an even ~`gap` px wide. Pieces shorter than
    `min_len` px (e.g. around a road that crosses the edge) are dropped."""
    edt = ndi.distance_transform_edt
    line, brown = line_objects(sub, ink, solid)
    none = np.zeros_like(closed)
    if not line.any():
        return none
    line = (edt(edt(~line) <= 5) > 5) & closed
    # line pixels on the boundary, with map behind them (a lone line sticking out into the
    # surroundings has no interior next to it and gets no band)
    # (thin white gaps, e.g. the symbol gap between a road casing and the fill beside it, are bridged for
    # this test: otherwise a road whose gap was trimmed looks like a lone line -> no strip (Ramdala 2026-11-28))
    cc = edt(edt(~closed) <= 3) > 3
    lb = line & (edt(closed) <= 4) & (edt(~(edt(cc) > 8)) <= 14)
    if not lb.any():
        return none
    band = (edt(~lb) <= gap) & ~closed & (edt(~r) <= gap + 4)
    lab, n = ndi.label(band, structure=np.ones((3, 3)))
    if not n:
        return none
    objs = ndi.find_objects(lab)
    ok = [i + 1 for i, s in enumerate(objs) if max(s[0].stop - s[0].start, s[1].stop - s[1].start) >= min_len]
    return np.isin(lab, ok)


def cut_outside_lines(sub, ink, solid, closed, depth, gap, excl=None, seal=4, max_content=15, remnant=60):
    """Areas between the edge and a line object that runs along it -> cut `gap` px outside the line.
    Candidate = part of the map that touches the outside, is cut off from the interior by line pixels
    (gaps in dashed lines bridged by `seal` px) and never gets deeper than `depth` px from the edge.
    It is only cut if it holds nothing but white and brown contours (<= `max_content` other ink px).
    Remnant rule: a thin strip (<= `remnant` px from the line) left between a cut polygon (`excl`) and a
    line is cut too, whatever fill it holds (the user cut that fill; the leftover sliver only gives a
    scalloped edge of half dots). Returns (closed, keep_strip): keep_strip = the even `gap` px strip
    outside the line where such a cut was made, so the white of dot patterns in it is not trimmed."""
    edt = ndi.distance_transform_edt
    line, brown = line_objects(sub, ink, solid)
    none = np.zeros_like(closed)
    if not line.any():
        return closed, none
    line = edt(edt(~line) <= 5) > 5  # closing: double-line roads (black edges + fill) and dashes -> solid
    line &= closed
    dline = edt(~line)
    F = closed & (dline > seal)
    dist_out = edt(closed)
    # 'interior' = within `depth` px (walking through F) of the deep interior or of real map content
    # (fills, symbols: any non-brown ink that isn't a line). A long strip of only white + contours
    # along a road is then cut even if it joins mapped ground (a settlement beyond the road) further on.
    content = ink & ~brown & ~line & (dline > seal)
    near_x = None
    if excl is not None and excl.any():
        near_x = edt(~excl) <= remnant + 8  # next to a user cut: fills there don't anchor the interior
        content &= ~near_x
    seeds = F & ((dist_out > depth) | (edt(~content) <= 2))
    inner = ndi.binary_dilation(seeds, structure=np.ones((3, 3), bool), iterations=depth, mask=F) | seeds
    lab, n = ndi.label(F & ~inner)
    if not n:
        return closed, none
    ids = np.unique(lab[F & ~inner & (dist_out <= 1.5)])
    ids = ids[ids > 0]
    if not len(ids):
        return closed, none
    comp = np.isin(lab, ids)
    lab2, n2 = ndi.label(ndi.binary_fill_holes(comp))  # holes = objects enclosed by the area (dots...)
    ids2 = np.arange(1, n2 + 1)
    content = ndi.sum(ink & ~brown & (lab2 > 0), lab2, ids2)
    ok = content <= max_content
    rem = np.zeros(n2, bool)
    if near_x is not None:  # remnant rule: thin sliver between a user cut and a line
        touch = ndi.maximum(edt(~excl) <= 3, lab2, ids2).astype(bool)
        width = ndi.maximum(dline, lab2, ids2)
        rem = touch & (width <= remnant)
        ok |= rem
    acc = (lab2 > 0) & np.isin(lab2, ids2[ok])
    if not acc.any():
        return closed, none
    # also the sealing band on the outer side of the line, up to `gap` px from it
    zone = closed & ~line & (dline > gap) & (edt(~acc) <= seal + 4)
    cut = ndi.binary_propagation(acc & zone, mask=zone) | (acc & ~line)
    # the strip outside the line stays an even `gap` px wide wherever this cut was made (the rough
    # outline must not nibble it, and white of dot patterns in it is not trimmed)
    keep_strip = (dline <= gap) & ~line & (edt(~acc) <= seal + 2)
    if excl is not None:
        keep_strip &= ~excl
    return closed & ~(cut & (dline > gap)), keep_strip


def trim_water_edges(rgba, mask, reach=25):
    """Where lake water meets the map edge with no black shoreline, remove the white margin
    outside it so the edge is exactly the water. White near a black line (a drawn shoreline) is kept."""
    def grow(b, r):  # square dilation, fast (separable)
        s = 2 * r + 1
        return ndi.maximum_filter1d(ndi.maximum_filter1d(b.view(np.uint8), s, axis=0), s, axis=1).view(bool)

    def shrink(b, r):
        s = 2 * r + 1
        return ndi.minimum_filter1d(ndi.minimum_filter1d(b.view(np.uint8), s, axis=0), s, axis=1).view(bool)

    rgb = rgba[..., :3]
    band = mask & ~shrink(mask, reach)  # pixels within `reach` px of the edge
    if not band.any():
        return mask
    r, g, b = (rgb[..., i].astype(np.int16) for i in range(3))
    blue = np.ascontiguousarray((r < 90) & (g > 130) & (b > 150))
    water = grow(shrink(blue, 3), 3)  # solid water only
    marsh = blue & ~grow(water, 2)  # thin blue lines (marsh hatching, streams) -> barrier
    black = grow(np.ascontiguousarray(rgb.max(axis=2) < 110), 1)  # black lines, sealed against anti-alias gaps
    barrier = black | grow(np.ascontiguousarray(marsh), 2)
    white = rgb.min(axis=2) >= 235
    rim = (g > 150) & (b > 150) & (r < 200) & grow(water, 2)  # water + its anti-aliased rim
    near = band & grow(water, reach)
    passable = near & ~barrier & (white | rim)
    # flood from the water through white, stopped by black lines -> all white between water and the black border
    remove = np.zeros_like(mask)
    lab, _ = ndi.label(near)
    for sl in ndi.find_objects(lab):
        if sl is None:
            continue
        p = passable[sl]
        seed = water[sl] & p
        if seed.any():
            remove[sl] |= ndi.binary_propagation(seed, mask=p) & white[sl]
    n = int(remove.sum())
    if n:
        print(f"water edges: removed {n} white px outside lakes without black shoreline")
    return mask & ~remove


def erase_purple(rgba, polys):
    """Paint over purple marker lines inside `polys` with the nearest non-purple colour (white or the
    fill pattern beside it; never taken from black lines or brown roads, so those don't grow)."""
    h, w = rgba.shape[:2]
    pts = np.array([p for poly in polys for p in poly])
    x0, y0 = max(0, int(pts[:, 0].min()) - 20), max(0, int(pts[:, 1].min()) - 20)
    x1, y1 = min(w, int(pts[:, 0].max()) + 21), min(h, int(pts[:, 1].max()) + 21)
    er = rasterize([[(x - x0, y - y0) for x, y in poly] for poly in polys], (x1 - x0, y1 - y0), 1)
    sub = rgba[y0:y1, x0:x1]
    c = sub[..., :3].astype(np.int16)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    purple = er & (b - g >= 50) & (r - g >= 25) & (b >= 140)
    purple = ndi.binary_dilation(purple, iterations=2) & er  # + anti-aliased rim
    mx, mn = c.max(axis=2), c.min(axis=2)
    dark = purple & (c.mean(axis=2) < 110)  # purple blended into a black line -> black
    sub[dark, :3] = 0
    purple &= ~dark
    ok = ~purple & ~dark & (mx >= 110) & ((mx - mn >= 25) | (mn >= 200)) &         (np.abs(c - np.array([227, 171, 136])).sum(axis=2) >= 60)  # no greys, black or brown road
    _, (iy, ix) = ndi.distance_transform_edt(~ok, return_indices=True)
    sub[purple] = sub[iy[purple], ix[purple]]
    print(f"erase: painted over {int(purple.sum())} purple px")


def write_preview(small, m, path):
    prev = (small[..., :3] * 0.6 + np.where(m[..., None], 0, [255, 0, 0]) * 0.4).astype(np.uint8)
    edge = m ^ ndi.binary_erosion(m, iterations=2)
    prev[edge] = [255, 0, 255]
    p = Image.fromarray(prev)
    p.thumbnail((1600, 1600))
    p.save(path)
    print(f"preview: {path}  (red = will become transparent, magenta = cut line)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("png")
    ap.add_argument("--preview", help="write mask preview here and stop")
    ap.add_argument("--scale", type=int, default=4, help="downscale factor for mask detection")
    ap.add_argument("--white", type=int, default=235, help="pixels with min(R,G,B) >= this count as background")
    ap.add_argument("--closing", type=int, default=10, help="gap-bridging radius (downscaled px)")
    ap.add_argument("--opening", type=int, default=5, help="removes protrusions thinner than ~2x this (downscaled px)")
    ap.add_argument("--min-part", type=float, default=0.001, help="keep detached parts >= this fraction of the largest")
    ap.add_argument("--margin", type=int, default=2, help="extra margin around map (downscaled px)")
    ap.add_argument("--reach", type=int, default=150,
                    help="full-res edge: bridges white gaps along the edge up to 2x this (px)")
    ap.add_argument("--open-full", type=int, default=4, help="full-res edge: drop stubs thinner than 2x this (px)")
    ap.add_argument("--smooth", type=float, default=3.0, help="full-res edge: smoothing sigma (px), 0 = off")
    ap.add_argument("--bump", type=float, default=6,
                    help="cut outward bumps (e.g. to a lone contour end) narrower than ~this scale (px), 0 = off")
    ap.add_argument("--stroke", type=int, default=20, help="stroke width in px (full res)")
    ap.add_argument("--border-gap", type=int, default=200,
                    help="map touching the image border on both sides of a gap <= this (downscaled px): the white "
                         "enclosed between map and border is map (export frame clipped it), 0 = off")
    ap.add_argument("--bridge", type=int, default=200,
                    help="join pieces cut loose from the main map within this distance (px) instead of leaving "
                         "islands, 0 = off")
    ap.add_argument("--line-gap", type=int, default=10,
                    help="white strip kept outside a boundary line (px); 0 = cut flush at the line (map laid on top of another map)")
    a = ap.parse_args()

    src = Path(a.png).resolve()
    pgw = src.with_suffix(".pgw")
    backup = src.parent / "Backup" / src.name
    exclude_file = backup.with_suffix(".exclude.txt")
    # Always start from the untouched original -> reruns are repeatable. Normally that is Backup\<name>.png,
    # but if the top-level png has no transparent pixels it is a NEW export from OCAD: use it (never
    # overwrite a fresh original with a result built from an old backup).
    new_original = backup.exists() and not is_processed(src)
    use_backup = backup.exists() and not new_original
    rgba = np.array(Image.open(backup if use_backup else src).convert("RGBA"))
    print(f"{src.name}: {rgba.shape[1]}x{rgba.shape[0]} "
          f"(source: {'Backup' if use_backup else 'NEW original (top-level png)' if new_original else 'original'})")
    # Erase polygons (Backup\<name>.erase.txt, same format): purple marker lines (e.g. a drawn project
    # border that is not map content) inside them are painted over with the nearest non-purple colour.
    erases, _ = load_excludes(backup.with_suffix(".erase.txt"))
    if erases:
        erase_purple(rgba, erases)
    excludes, keeps = load_excludes(exclude_file)
    if excludes or keeps:
        print(f"polygons: {len(excludes)} cut, {len(keeps)} keep, from {exclude_file}")
    mask, small, m_small = compute_mask(rgba, a.scale, a.white, a.closing, a.opening, a.min_part, a.margin,
                                        excludes, keeps, border_gap=a.border_gap)

    if a.preview:
        write_preview(small, m_small, a.preview)
        return

    # 1-2. transparent surroundings, save over original (after backup)
    if new_original:  # keep the old original, the new one becomes the backup
        old = backup.parent / "old"
        old.mkdir(exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        for f in (backup, backup.with_suffix(".pgw")):
            if f.exists():
                shutil.move(str(f), str(old / f"{f.stem}.{stamp}{f.suffix}"))
        print(f"new original detected: old backup moved to {old}")
    if not backup.exists():
        backup.parent.mkdir(exist_ok=True)
        shutil.copy2(src, backup)
        if pgw.exists():
            shutil.copy2(pgw, backup.with_suffix(".pgw"))
        print(f"backup: {backup}")
    mask = refine_edge(rgba, mask, a.white, excludes, keeps, reach=a.reach, open_r=a.open_full, sigma=a.smooth,
                       bump=a.bump, line_gap=a.line_gap)
    trimmed = trim_water_edges(rgba, mask)
    if keeps:  # `+` keep polygons win over the water-edge trim (e.g. white land behind a grey shoreline)
        trimmed |= mask & rasterize(keeps, (rgba.shape[1], rgba.shape[0]), 1)
    mask = trimmed
    if a.bridge > 0:  # no islands (user rule 2026-11-28): re-join pieces the edge steps cut loose
        mask, joined = bridge_islands(mask, a.bridge)
        if joined:
            print(f"islands: joined {joined} piece(s) to the main map")
    # no transparent holes inside the map (slivers between a cut and a line, pockets behind fills)
    filled = ndi.binary_fill_holes(mask)
    if excludes:
        filled &= ~rasterize(excludes, (rgba.shape[1], rgba.shape[0]), 1)
    if (filled & ~mask).any():
        print(f"holes: filled {int((filled & ~mask).sum())} px")
    mask = filled
    # Clip polygon (Backup\<name>.clip.txt, same format): the map is limited to the inside of it, cut exactly
    # along the (smooth) polygon - e.g. an even inset edge for a map laid on top of a base map (Jamjo 2026-11-28).
    # Outside the clip the normal exact-at-ink edge applies (the clip reaches beyond the map there).
    _, clips = load_excludes(backup.with_suffix(".clip.txt"))
    if clips:  # several clip polygons are intersected (each one further limits the map, Jamjo 2026-11-29)
        for c in clips:
            mask &= rasterize([c], (rgba.shape[1], rgba.shape[0]), 1)
        lab, n = ndi.label(mask)
        if n > 1:  # drop specks cut loose by the clip
            sizes = ndi.sum(mask, lab, np.arange(1, n + 1))
            mask = np.isin(lab, 1 + np.nonzero(sizes >= 0.001 * sizes.max())[0])
        print(f"clip: {len(clips)} polygon(s) from {backup.with_suffix('.clip.txt')}")
    rgba[~mask] = 0
    Image.fromarray(rgba).save(src, optimize=False)
    print(f"saved: {src}")
    # The result has the backup's geometry, so the top-level world file must be the backup's too. After
    # map_on_map the top-level .pgw belongs to the (padded) composite - keeping it would misplace the map.
    bpgw = backup.with_suffix(".pgw")
    if use_backup and bpgw.exists() and (not pgw.exists() or pgw.read_text() != bpgw.read_text()):
        shutil.copy2(bpgw, pgw)
        print(f"world file restored from {bpgw}")

    # 3. copy to RedOnly (png + pgw)
    red_dir = src.parent / "RedOnly"
    red_dir.mkdir(exist_ok=True)
    red = red_dir / src.name
    del rgba

    # 4. purple overlay: fill + 20px stroke centred on the edge (square brush)
    half = a.stroke // 2
    size = 2 * half + 1
    # Where the map reaches (or comes within half a stroke of) the image border, the stroke would be lost:
    # the erosion sees no outside there and the outer half falls off the canvas. Extend the RedOnly canvas
    # with transparent pixels on those sides (one stroke width) and shift its world file to match.
    ys, xs = np.nonzero(mask)
    H, W = mask.shape
    dist = {"left": xs.min(), "right": W - 1 - xs.max(), "top": ys.min(), "bottom": H - 1 - ys.max()}
    pad = {k: (a.stroke if d <= half else 0) for k, d in dist.items()}
    if any(pad.values()):
        mask = np.pad(mask, ((pad["top"], pad["bottom"]), (pad["left"], pad["right"])))
        print("RedOnly extent extended (map at image border): "
              + ", ".join(f"{k} +{v}px" for k, v in pad.items() if v))
    if pgw.exists():
        A, D, B, E, X, Y = [float(v) for v in pgw.read_text().split()[:6]]
        X -= pad["left"] * A + pad["top"] * B
        Y -= pad["left"] * D + pad["top"] * E
        red.with_suffix(".pgw").write_text("\n".join(f"{v:.12f}" for v in (A, D, B, E)) + f"\n{X:.4f}\n{Y:.4f}\n")
    else:
        print("WARNING: no .pgw found next to the png")
    m8 = mask.astype(np.uint8)
    dil = ndi.maximum_filter1d(ndi.maximum_filter1d(m8, size, axis=0), size, axis=1)
    ero = ndi.minimum_filter1d(ndi.minimum_filter1d(m8, size, axis=0), size, axis=1)
    out = np.zeros(mask.shape + (4,), np.uint8)
    out[mask] = FILL
    out[(dil == 1) & (ero == 0)] = STROKE

    # 5. save
    Image.fromarray(out).save(red)
    print(f"saved: {red}")


if __name__ == "__main__":
    main()
