"""Render an OcdFile to SVG primitives per colour, in OCAD's drawing order."""
import math
import os
import random
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import overprint
from geo import Geo
from geom import (PL, intersect_ranges, line_pattern, offset, pieces_points, point_in_poly_many,
                  dist_to_rings, split_parts, subpath)
from simplify import clearance_tolerances, cost, mercator_tolerance, polyline, prepare_lines, simplify_prepared
from ocd_reader import (OT_AREA, OT_FTEXT, OT_LINE, OT_LTEXT, OT_POINT, OT_RECT, OT_UTEXT, SE_AREA,
                        SE_CIRCLE, SE_DOT, SE_LINE, ST_AREA, ST_LINE, ST_LTEXT, ST_POINT, ST_RECT,
                        ST_TEXT, X_AREA, X_LEFT, Y_CORNER, Y_DASH, Y_HOLE, Y_RIGHT, Pt)

# The coordinates of the vector tiles (svg_to_tiles.py num1) are rounded to this (Mercator metres)
TILE_STEP = 0.1
# The paths are simplified in this many processes (one per core), in batches of this many paths
WORKERS = os.cpu_count() or 1
BATCH = 400


def num(v, digits):
    s = "%.*f" % (digits, v)
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    if s in ("-0", ""):
        s = "0"
    return s


def simplify_batch(task):
    """Worker: [path] with path = [(start, segs, closed, prepared)] (local Mercator metres, prepared: see
    simplify_prepared, None: as it is) -> ([d], points before, after)."""
    paths, tol, digits = task
    out = []
    n_in = n_out = 0
    for subpaths in paths:
        done = []
        for start, segs, closed, prepared in subpaths:
            n_in += cost(segs)
            if prepared is not None:
                start, segs = simplify_prepared(start, segs, closed, prepared, tol)
            n_out += cost(segs)
            done.append((start, segs, closed))
        out.append(format_d(done, digits))
    return out, n_in, n_out


def format_d(subpaths, digits):
    """[(start, segs, closed)] -> SVG path data: absolute M, then relative l / c on the grid of 10^-digits."""
    q = 10 ** digits
    out = []

    def grid(p):
        return int(round(p[0] * q)), int(round(p[1] * q))

    for start, segs, closed in subpaths:
        cur = grid(start)
        out.append("M%s %s" % (num(cur[0] / q, digits), num(cur[1] / q, digits)))
        for s in segs:
            if s[0] == "C":
                c = [grid(p) for p in s[1:]]
                out.append("c%s %s %s %s %s %s" % tuple(
                    num(v / q, digits) for v in (c[0][0] - cur[0], c[0][1] - cur[1], c[1][0] - cur[0],
                                                 c[1][1] - cur[1], c[2][0] - cur[0], c[2][1] - cur[1])))
                cur = c[2]
                continue
            x, y = grid(s[1])
            if (x, y) != cur:
                out.append("l%s %s" % (num((x - cur[0]) / q, digits), num((y - cur[1]) / q, digits)))
            cur = (x, y)
        if closed:
            out.append("z")
    return "".join(out)

CAPS = {0: ("butt", "bevel"), 1: ("round", "round"), 2: ("butt", "bevel"), 3: ("round", "round"),
        4: ("butt", "miter"), 6: ("butt", "round")}


def style_of(line_style):
    if line_style & 2:  # pointed ends: OCAD always uses round joins
        return "butt", "round"
    return CAPS.get(line_style, ("butt", "bevel"))


def elem_style(flags):
    if flags == 1:
        return "round", "round"
    if flags == 4:
        return "butt", "miter"
    return "butt", "bevel"


class Path:
    """A path of Canvas.path_d, until Canvas.finish() has made it SVG path data."""
    __slots__ = ("index",)

    def __init__(self, index):
        self.index = index


class Canvas:
    """Collects primitives per colour. Geometry is given in paper space."""

    def __init__(self, geo, colors, digits=1, tolerance=0.5):
        self.geo, self.colors, self.digits = geo, colors, digits
        # content is written relative to a whole-metre origin (exact in float32)
        o = geo.xy([[geo.c0[0], geo.c0[1]]])[0]
        self.origin = np.array([round(o[0] / 1000.0) * 1000.0, round(o[1] / 1000.0) * 1000.0])
        # How far a point may move when the paths are simplified (simplify.py): `tolerance` metres on the ground, in
        # Mercator metres at the map, less what the rounding can add (this SVG and the 0.1 m of the vector tiles)
        rounding = math.sqrt(0.5) * (10.0 ** -digits + TILE_STEP)
        self.tol = mercator_tolerance(tolerance, -self.origin[1], rounding) if tolerance > 0 else 0.0
        self.points_in = 0                 # points before and after the simplification (a curve has three)
        self.points_out = 0
        self.paths = []                    # the paths to simplify (path_d), made SVG path data by finish()
        self.items = defaultdict(list)     # colour number -> [(kind, key, payload)]
        self.patterns = {}                 # id -> svg
        self.lo = np.array([np.inf, np.inf])
        self.hi = np.array([-np.inf, -np.inf])
        self.warnings = defaultdict(int)

    def warn(self, msg):
        self.warnings[msg] += 1

    def ok(self, color):
        return color in self.colors

    # --- coordinate output ---------------------------------------------------
    def _num(self, v):
        return num(v, self.digits)

    def path_d(self, subpaths, pad=0.0):
        """subpaths: [(pts, closed)] with pts [(x, y, kind)] or [(x, y)] -> a Path, made SVG path data by finish()
        (the paths are simplified within self.tol there, simplify.py), or None when there are no points."""
        flat = []
        for pts, _ in subpaths:
            flat.extend((p[0], p[1]) for p in pts)
        if not flat:
            return None
        xy = self.geo.xy(np.array(flat)) - self.origin
        self.lo = np.minimum(self.lo, xy.min(axis=0) + self.origin - pad)
        self.hi = np.maximum(self.hi, xy.max(axis=0) + self.origin + pad)
        path = []
        i = 0
        for pts, closed in subpaths:
            if not pts:
                continue
            start = xy[i]
            segs = []
            j = 1
            i += 1
            n = len(pts)
            while j < n:
                kind = pts[j][2] if len(pts[j]) > 2 else 0
                if kind == 1 and j + 2 < n:
                    segs.append(("C", xy[i], xy[i + 1], xy[i + 2]))
                    i += 3
                    j += 3
                    continue
                segs.append(("L", xy[i]))
                i += 1
                j += 1
            path.append((start, segs, closed))
        self.paths.append(path)
        return Path(len(self.paths) - 1)

    def finish(self, workers=None):
        """Simplify all paths (in `workers` processes, default one per core) and put their SVG path data in the
        items."""
        workers = WORKERS if workers is None else workers
        tol = self.tol
        paths = self.paths
        if tol > 0:
            # Every subpath as a polyline, and the tolerance along it from the distance to the other lines
            flags = [closed for path in paths for _, _, closed in path]
            lines = prepare_lines([polyline(start, segs, closed, tol) for path in paths for start, segs, closed in path],
                                  flags)
            groups = [k for k, path in enumerate(paths) for _ in path]
            along = clearance_tolerances([line[0] for line in lines], tol, flags, groups,
                                         [line[4] for line in lines], workers)
            prepared = iter([line + a for line, a in zip(lines, along)])
            done = []
            for path in paths:
                subs = []
                for start, segs, closed in path:
                    prep = next(prepared)          # one for every subpath, in the order of lines
                    subs.append((start, segs, closed, prep if len(segs) >= 2 else None))
                done.append(subs)
            paths = done
        else:
            paths = [[(start, segs, closed, None) for start, segs, closed in path] for path in paths]
        # Batches of about the same work (points), several per worker, so a big path doesn't keep the others waiting
        weight = [sum(len(prep[0]) if prep is not None else 1 for _, _, _, prep in path) for path in paths]
        target = max(1, sum(weight) // (max(1, workers) * 6))
        tasks, cur, w = [], [], 0
        for path, wt in zip(paths, weight):
            cur.append(path)
            w += wt
            if w >= target or len(cur) >= BATCH:
                tasks.append((cur, tol, self.digits))
                cur, w = [], 0
        if cur:
            tasks.append((cur, tol, self.digits))
        if workers > 1 and len(tasks) > 1:
            with ProcessPoolExecutor(min(workers, len(tasks))) as ex:
                results = list(ex.map(simplify_batch, tasks))
        else:
            results = [simplify_batch(t) for t in tasks]
        ds = []
        for d, n_in, n_out in results:
            ds.extend(d)
            self.points_in += n_in
            self.points_out += n_out
        self.paths = []
        for items in self.items.values():
            for i, (kind, key, d) in enumerate(items):
                if isinstance(d, Path):
                    items[i] = (kind, key, ds[d.index])

    # --- primitives ------------------------------------------------------------
    def stroke(self, color, width, subpaths, cap="butt", join="bevel"):
        if width <= 0 or not self.ok(color):
            return
        w = width * self.geo.k
        d = self.path_d(subpaths, w / 2)
        if d:
            self.items[color].append(("s", (self._num_w(w), cap, join), d))

    def fill(self, color, subpaths, pattern=None):
        if not self.ok(color):
            return
        d = self.path_d(subpaths)
        if d:
            self.items[color].append(("p" if pattern else "f", pattern, d))

    def circle(self, color, x, y, r, stroke_width=0.0):
        if not self.ok(color) or r <= 0:
            return
        k = self.geo.k
        c = self.geo.xy(np.array([[x, y]]))[0]
        pad = r * k + stroke_width * k / 2
        self.lo = np.minimum(self.lo, c - pad)
        self.hi = np.maximum(self.hi, c + pad)
        c = c - self.origin
        num = self._num
        if stroke_width > 0:
            self.items[color].append(("cs", self._num_w(stroke_width * k), (num(c[0]), num(c[1]), self._num_w(r * k))))
        else:
            self.items[color].append(("cf", None, (num(c[0]), num(c[1]), self._num_w(r * k))))

    def _num_w(self, v):
        s = "%.4g" % v
        return s

    # --- output ---------------------------------------------------------------
    def svg_body(self):
        out = []
        cols = sorted(self.colors.values(), key=lambda c: -c.order)  # bottom of the table first
        for col in cols:
            items = self.items.get(col.number)
            if not items:
                continue
            # data-overprint: over the lower purple of the course, bit 1 on a forest map, 2 on a sprint map (overprint.py)
            attrs = ' id="col%d" data-name="%s" data-overprint="%d"' % (col.number, esc(col.name), overprint.flags(col))
            if col.opacity < 0.999:
                attrs += ' opacity="%.3g"' % col.opacity
            out.append("<g%s>" % attrs)
            hexc = col.hex
            fills = [d for k, _, d in items if k == "f"]
            if fills:
                # one path per object: overlapping objects must not cancel out (even-odd)
                out.append('<g fill="%s">' % hexc)
                out.extend('<path d="%s"/>' % d for d in fills)
                out.append("</g>")
            pats = [(key, d) for k, key, d in items if k == "p"]
            for key, d in pats:
                out.append('<path fill="url(#%s)" d="%s"/>' % (key, d))
            dots = [p for k, _, p in items if k == "cf"]
            if dots:
                out.append('<g fill="%s">' % hexc)
                out.extend('<circle cx="%s" cy="%s" r="%s"/>' % p for p in dots)
                out.append("</g>")
            strokes = defaultdict(list)
            for k, key, d in items:
                if k == "s":
                    strokes[key].append(d)
            rings = defaultdict(list)
            for k, key, p in items:
                if k == "cs":
                    rings[key].append(p)
            for (w, cap, join), ds in strokes.items():
                extra = ""
                if cap != "butt":
                    extra += ' stroke-linecap="%s"' % cap
                if join != "miter":
                    extra += ' stroke-linejoin="%s"' % join
                out.append('<path fill="none" stroke="%s" stroke-width="%s"%s d="%s"/>' % (hexc, w, extra, "".join(ds)))
            for w, ps in rings.items():
                out.append('<g fill="none" stroke="%s" stroke-width="%s">' % (hexc, w))
                out.extend('<circle cx="%s" cy="%s" r="%s"/>' % p for p in ps)
                out.append("</g>")
            out.append("</g>")
        return "\n".join(out)


def esc(s):
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))


def rot(x, y, ca, sa):
    return x * ca - y * sa, x * sa + y * ca


class Renderer:
    def __init__(self, ocd, digits=1, tolerance=0.5):
        self.ocd = ocd
        self.sym = ocd.symbols
        self.colors = ocd.colors
        self.objects = self.visible_objects()
        ext = self.extent()
        self.geo = Geo(ocd.georef, ext)
        self.source_epsg = self.geo.epsg
        if not self.geo.mercator:
            self.to_mercator_paper()
            self.geo = Geo(self.merc_georef, self.extent())
        self.cv = Canvas(self.geo, self.colors, digits, tolerance)
        self.rng = random.Random(4760)
        self.text = None

    # --- object selection ------------------------------------------------------
    def visible_objects(self):
        out = []
        self.skipped = defaultdict(int)
        for o in self.ocd.objects:
            if o.status != 1:
                self.skipped["deleted or hidden object"] += 1
                continue
            if o.view_type == 1:
                self.skipped["course setting object"] += 1
                continue
            if o.sym == -2 or o.sym == -3:      # graphic object: own colour and width
                out.append(o)
                continue
            if o.sym < 0:
                self.skipped["layout/image object (no symbol)"] += 1
                continue
            s = self.sym.get(o.sym)
            if s is None:
                self.skipped["symbol missing in symbol table"] += 1
                continue
            if s.hidden:
                self.skipped["hidden symbol"] += 1
                continue
            out.append(o)
        return out

    def to_mercator_paper(self):
        """Maps in another CRS: project every object point to EPSG:3857 and continue as if
        the map had been switched to Google Mercator in OCAD (Map > Change coordinate system,
        keep real-world positions). Symbols then keep their nominal paper size with
        1 mm = scale/1000 Mercator metres, like the maps already set to Google Mercator."""
        g = self.geo
        s = g.scale / 100000.0
        J = g.J
        theta = math.degrees(math.atan2(-J[1, 0], J[0, 0]))   # paper x axis in Mercator, CCW
        allpts = [p for o in self.objects for p in o.coords]
        xy = g.xy(np.array([[p.x, p.y] for p in allpts], dtype=float))
        E0 = round(float(np.mean(xy[:, 0])) / 1000.0) * 1000.0
        N0 = round(float(-np.mean(xy[:, 1])) / 1000.0) * 1000.0
        for p, (e, n) in zip(allpts, xy):
            p.x = (e - E0) / s
            p.y = (-n - N0) / s
        for o in self.objects:
            o.angle = o.angle + int(round(theta * 10))
        self.merc_georef = {"m": g.scale, "x": E0, "y": N0, "a": 0.0, "i": 56000, "r": 1}

    def extent(self):
        xs, ys = [], []
        for o in self.objects:
            for p in o.coords:
                xs.append(p.x)
                ys.append(p.y)
        if not xs:
            raise ValueError("the map has no visible objects")
        return min(xs), min(ys), max(xs), max(ys)

    # --- main -------------------------------------------------------------------
    def run(self, progress=None):
        n = len(self.objects)
        for i, o in enumerate(self.objects):
            if progress and i % 5000 == 0:
                progress(i, n)
            try:
                self.draw_object(o)
            except Exception as e:  # keep going, report
                self.cv.warn("object %s failed: %s" % (o.sym / 1000, e))
        self.cv.finish()
        return self.cv

    def draw_object(self, o):
        if o.sym in (-2, -3):
            return self.draw_graphic(o)
        s = self.sym[o.sym]
        if s.type == ST_POINT:
            if o.coords:
                self.place(s.elements, o.coords[0].x, o.coords[0].y, o.angle / 10.0)
        elif s.type == ST_LINE:
            for part in split_parts(o.coords):
                self.draw_line(s, part)
        elif s.type == ST_AREA:
            self.draw_area(s, o)
        elif s.type in (ST_TEXT, ST_LTEXT):
            if self.text is None:
                from text import TextRenderer
                self.text = TextRenderer(self)
            self.text.draw(s, o)
        elif s.type == ST_RECT:
            self.draw_rect(s, o)
        else:
            self.cv.warn("unknown symbol type %d" % s.type)

    def draw_graphic(self, o):
        col = o.color
        if col not in self.colors:
            self.cv.warn("graphic object with non-palette colour skipped")
            return
        parts = split_parts(o.coords)
        if o.type == OT_AREA:
            self.cv.fill(col, [subpath(p, True) for p in parts])
        elif o.type == OT_LINE:
            cap, join = ("round", "round") if o.diam_flags & 1 else ("butt", "miter")
            for p in parts:
                self.cv.stroke(col, o.line_width, [subpath(p)], cap, join)

    # --- point symbols ----------------------------------------------------------
    def place(self, elements, x, y, angle_deg):
        a = math.radians(angle_deg)
        ca, sa = math.cos(a), math.sin(a)
        cv = self.cv
        for e in elements:
            if e.type in (SE_DOT, SE_CIRCLE):
                cx, cy = x, y
                if e.coords:
                    dx, dy = rot(e.coords[0].x, e.coords[0].y, ca, sa)
                    cx, cy = x + dx, y + dy
                if e.type == SE_DOT:
                    cv.circle(e.color, cx, cy, e.diameter / 2.0)
                else:
                    cv.circle(e.color, cx, cy, e.diameter / 2.0, e.width)
                continue
            pts = []
            for p in e.coords:
                dx, dy = rot(p.x, p.y, ca, sa)
                pts.append(Pt(x + dx, y + dy, p.fx, p.fy))
            if e.type == SE_LINE:
                cap, join = elem_style(e.flags)
                cv.stroke(e.color, e.width, [subpath(pts)], cap, join)
            elif e.type == SE_AREA:
                cv.fill(e.color, [subpath(p, True) for p in split_parts(pts)])

    # --- line symbols -------------------------------------------------------------
    def draw_line(self, s, part, closed_ring=False):
        if len(part) < 2:
            return
        pl = PL(part)
        if pl.L <= 0:
            return
        cv = self.cv
        whole = [subpath(part, closed_ring)]
        dashed = (s.main_gap > 0 or s.sec_gap > 0) and s.main_length > 0
        split = Y_CORNER | Y_DASH
        # segments starting at a point with the X_AREA flag are invisible gaps (OCAD "hide segment")
        vis = pl.ranges_without(lambda f: f[0] & X_AREA)
        gapped = not (len(vis) == 1 and vis[0][0] <= 1e-6 and vis[0][1] >= pl.L - 1e-6)

        def solid(a0=0.0, a1=None):
            a1 = pl.L if a1 is None else a1
            if not gapped and a0 <= 0 and a1 >= pl.L:
                return whole
            return [(pieces_points(pl, vp), False) for vp in intersect_ranges(vis, [(a0, a1)])]

        def clip(pieces):
            if not gapped:
                return [(pieces_points(pl, pc), False) for pc in pieces]
            return [(pieces_points(pl, vp), False) for pc in pieces for vp in intersect_ranges(vis, pc)]

        def shown(q):
            return not gapped or any(a - 1e-6 <= q <= b + 1e-6 for a, b in vis)

        # framing line (solid)
        if s.fr_width > 0:
            cap, join = CAPS.get(s.fr_style, ("butt", "bevel"))
            cv.stroke(s.fr_color, s.fr_width, solid(), cap, join)

        # double line
        if s.dbl_mode:
            self.draw_double(s, pl, solid, clip, split)

        # main line
        if s.line_width > 0 and cv.ok(s.line_color):
            cap, join = style_of(s.line_style)
            pointed = bool(s.line_style & 2)
            a0, a1 = 0.0, pl.L
            if not pointed:
                a0 = max(0, s.dist_from_start)
                a1 = pl.L - max(0, s.dist_to_end)
            if a1 > a0:
                if dashed:
                    pieces, _, _ = line_pattern(pl, s.end_length, s.main_length, s.main_gap, s.sec_gap,
                                                s.end_gap, split, a0, a1)
                    sp = clip(pieces)
                    if pointed:
                        cv.warn("pointed dashed line drawn without points")
                    cv.stroke(s.line_color, s.line_width, sp, cap, join)
                elif pointed and (s.dist_from_start > 0 or s.dist_to_end > 0):
                    self.draw_pointed(s, pl, join)
                else:
                    cv.stroke(s.line_color, s.line_width, solid(a0, a1), cap, join)

        # symbols along the line
        if s.prim or s.sec:
            if s.main_length > 0:
                _, prim, sec = line_pattern(pl, s.end_length, s.main_length, s.main_gap, s.sec_gap,
                                            s.end_gap, split)
                if s.prim:
                    n = max(1, s.n_prim_sym)
                    for pos in prim:
                        for j in range(n):
                            q = pos + (j - (n - 1) / 2.0) * s.prim_sym_dist
                            if not shown(q):
                                continue
                            x, y, a = pl.at(q)
                            self.place(s.prim, x, y, math.degrees(a))
                if s.sec:
                    for pos in sec:
                        if not shown(pos):
                            continue
                        x, y, a = pl.at(pos)
                        self.place(s.sec, x, y, math.degrees(a))
        if s.corner:
            for k in range(1, len(pl.p) - 1):
                if pl.vf[k] & Y_CORNER:
                    a1_ = pl.seg_angle(k - 1)
                    a2_ = pl.seg_angle(k)
                    a = math.atan2(math.sin(a1_) + math.sin(a2_), math.cos(a1_) + math.cos(a2_))
                    self.place(s.corner, pl.p[k][0], pl.p[k][1], math.degrees(a))
            if not (s.start or s.end) and not pl.closed:
                self.place(s.corner, pl.p[0][0], pl.p[0][1], math.degrees(pl.seg_angle(0)))
                self.place(s.corner, pl.p[-1][0], pl.p[-1][1], math.degrees(pl.seg_angle(len(pl.p) - 2)))
        if s.start:
            self.place(s.start, pl.p[0][0], pl.p[0][1], math.degrees(pl.seg_angle(0)))
        if s.end:
            self.place(s.end, pl.p[-1][0], pl.p[-1][1], math.degrees(pl.seg_angle(len(pl.p) - 2)))
        if s.dec_mode:
            self.cv.warn("line width decrease mode not supported (drawn at full width)")

    def draw_pointed(self, s, pl, join):
        """Main line with pointed ends: tapers drawn as filled polygons."""
        cv = self.cv
        w = s.line_width
        ts = min(max(0, s.dist_from_start), pl.L / 2)
        te = min(max(0, s.dist_to_end), pl.L / 2)
        mid0, mid1 = ts, pl.L - te
        if mid1 > mid0:
            cv.stroke(s.line_color, w, [(pl.sub(max(0, mid0 - 2), min(pl.L, mid1 + 2)), False)], "butt", join)

        def taper(a, b, w_at):
            steps = max(2, int((b - a) / 10) + 1)
            left, right = [], []
            for i in range(steps + 1):
                q = a + (b - a) * i / steps
                x, y, ang = pl.at(q)
                hw = w_at(q) / 2
                nx, ny = -math.sin(ang), math.cos(ang)
                left.append((x + hw * nx, y + hw * ny))
                right.append((x - hw * nx, y - hw * ny))
            cv.fill(s.line_color, [(left + right[::-1], True)])

        if ts > 0:
            taper(0, ts, lambda q: w * q / ts)
        if te > 0:
            taper(pl.L - te, pl.L, lambda q: w * (pl.L - q) / te)

    def draw_double(self, s, pl, solid, clip, split):
        cv = self.cv
        dw, lw, rw = s.dbl_width, s.dbl_left_width, s.dbl_right_width
        mode = s.dbl_mode
        dash_ok = s.dbl_length > 0 and s.dbl_gap > 0
        full = [[(0.0, pl.L)]]
        if dash_ok and mode in (2, 3, 4):
            dpieces, _, _ = line_pattern(pl, s.dbl_length, s.dbl_length, s.dbl_gap, 0, 0, split)
        else:
            dpieces = full
        if s.dbl_flags & 2 and cv.ok(s.dbl_bg_color):
            cv.stroke(s.dbl_bg_color, dw + lw + rw, solid(), "butt", "miter")
        if s.dbl_flags & 1 and dw > 0:
            if mode == 4 and dash_ok:
                cv.stroke(s.dbl_fill_color, dw, clip(dpieces), "butt", "miter")
            else:
                cv.stroke(s.dbl_fill_color, dw, solid(), "butt", "miter")
        for width, color, sign, flag_test, dashed in (
                (lw, s.dbl_left_color, 1, lambda f: f[0] & (X_LEFT | X_AREA), mode in (2, 3, 4)),
                (rw, s.dbl_right_color, -1, lambda f: (f[1] & Y_RIGHT) or (f[0] & X_AREA), mode in (3, 4))):
            if width <= 0 or not cv.ok(color):
                continue
            visible = pl.ranges_without(flag_test)
            pieces = dpieces if dashed else full
            out = []
            for pc in pieces:
                for vp in intersect_ranges(visible, pc):
                    pts = pieces_points(pl, vp)
                    closed = pl.closed and vp[0][0] <= 1e-6 and vp[-1][1] >= pl.L - 1e-6 and len(visible) == 1 and pieces is full
                    off = offset(pts[:-1] + [pts[0]] if closed else pts, sign * (dw / 2 + width / 2), closed)
                    if off:
                        out.append((off, closed))
            cv.stroke(color, width, out, "butt", "miter")

    # --- area symbols ---------------------------------------------------------------
    def draw_area(self, s, o):
        cv = self.cv
        parts = split_parts(o.coords)
        rings = [subpath(p, True) for p in parts]
        angle = o.angle / 10.0
        if s.fill_on and cv.ok(s.fill_color):
            cv.fill(s.fill_color, rings)
        if s.hatch_mode and s.hatch_width > 0 and s.hatch_dist > 0 and cv.ok(s.hatch_color):
            angles = [s.hatch_angle1] + ([s.hatch_angle2] if s.hatch_mode == 2 else [])
            for ha in angles:
                pid = self.hatch_pattern(s, ha / 10.0 + angle)
                cv.fill(s.hatch_color, rings, pattern=pid)
        if s.struct_mode and s.elements and s.struct_width > 0 and s.struct_height > 0:
            sa = s.struct_angle / 10.0 + angle
            if s.struct_draw == 0 and not (s.var_x or s.var_y):
                for col in sorted({e.color for e in s.elements}):
                    if cv.ok(col):
                        pid = self.struct_pattern(s, sa, col)
                        cv.fill(col, rings, pattern=pid)
            else:
                self.struct_individual(s, parts, sa)
        if s.border_on and s.border_sym:
            b = self.sym.get(s.border_sym)
            if b is not None and b.type == ST_LINE and not b.hidden:
                for p in parts:
                    self.draw_border(b, p)

    def draw_border(self, b, part):
        # OCAD closes the border of an area also when the last point isn't the first one (the closing segment of
        # e.g. a building was missing, fixed 2026-12-11)
        if len(part) < 2:
            return
        if part[0].x != part[-1].x or part[0].y != part[-1].y:
            part = part + [Pt(part[0].x, part[0].y, 0, part[0].fy & ~Y_HOLE)]
        # drop segments flagged as "not drawn" (virtual area border)
        hidden = [i for i, p in enumerate(part[:-1]) if not p.ctl and p.fx & X_AREA]
        if not hidden:
            self.draw_line(b, part, closed_ring=len(part) > 2)
            return
        # start the ring at the end of a hidden segment, so no drawn run is cut at the start point
        j = hidden[-1] + 1
        while j < len(part) - 1 and part[j].ctl:
            j += 1
        if 0 < j < len(part) - 1:
            first = part[j]
            part = part[j:-1] + part[:j] + [Pt(first.x, first.y, 0, first.fy & ~Y_HOLE)]
        runs, cur = [], []
        i = 0
        n = len(part)
        while i < n:
            p = part[i]
            cur.append(p)
            if not p.ctl and p.fx & X_AREA:
                if len(cur) > 1:
                    runs.append(cur)
                cur = []
                # skip the hidden segment: next run starts at the segment's end point
                j = i + 1
                while j < n and part[j].ctl:
                    j += 1
                i = j
                continue
            i += 1
        if len(cur) > 1:
            runs.append(cur)
        for r in runs:
            self.draw_line(b, r)

    def hatch_pattern(self, s, angle):
        pid = "h%d_%d" % (s.number, round(angle * 10) % 3600)
        if pid not in self.cv.patterns:
            d = s.hatch_dist
            w = s.hatch_width
            tile = max(d, 1) * max(1, int(20000 // max(d, 1)))  # long tiles: no seams along the lines
            body = ('<rect x="0" y="%s" width="%s" height="%s"/><rect x="0" y="%s" width="%s" height="%s"/>'
                    % (-w / 2, tile, w, d - w / 2, tile, w))
            col = self.colors[s.hatch_color].hex
            self.cv.patterns[pid] = (
                '<pattern id="%s" patternUnits="userSpaceOnUse" width="%s" height="%s" patternTransform="%s">'
                '<g fill="%s">%s</g></pattern>' % (pid, tile, d, self.geo.matrix(0, 0, angle, self.cv.origin), col, body))
        return pid

    def struct_pattern(self, s, angle, color):
        pid = "s%d_%d_c%d" % (s.number, round(angle * 10) % 3600, color)
        if pid in self.cv.patterns:
            return pid
        W, H = s.struct_width, s.struct_height
        th = 2 * H if s.struct_mode == 2 else H
        lattice = [(0, 0)] + ([(W / 2, H)] if s.struct_mode == 2 else [])
        shapes = []
        els = [e for e in s.elements if e.color == color]
        for bx, by in lattice:
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    shapes.extend(self.elem_svg(els, bx + i * W, by + j * th))
        col = self.colors[color].hex
        self.cv.patterns[pid] = (
            '<pattern id="%s" patternUnits="userSpaceOnUse" width="%s" height="%s" patternTransform="%s">'
            '<g fill="%s" stroke="%s" stroke-width="0">%s</g></pattern>'
            % (pid, W, th, self.geo.matrix(0, 0, angle, self.cv.origin), col, col, "".join(shapes)))
        return pid

    def elem_svg(self, els, ox, oy):
        """Point-symbol elements as SVG in paper units (pattern space)."""
        out = []
        for e in els:
            cx, cy = ox, oy
            if e.coords:
                cx, cy = ox + e.coords[0].x, oy + e.coords[0].y
            if e.type == SE_DOT:
                out.append('<circle cx="%g" cy="%g" r="%g"/>' % (cx, cy, e.diameter / 2))
            elif e.type == SE_CIRCLE:
                out.append('<circle cx="%g" cy="%g" r="%g" fill="none" stroke-width="%g"/>'
                           % (cx, cy, e.diameter / 2, e.width))
            else:
                pts = [Pt(ox + p.x, oy + p.y, p.fx, p.fy) for p in e.coords]
                d = pattern_d([subpath(p, e.type == SE_AREA) for p in split_parts(pts)])
                if e.type == SE_LINE:
                    cap, join = elem_style(e.flags)
                    out.append('<path d="%s" fill="none" stroke-width="%g" stroke-linecap="%s" stroke-linejoin="%s"/>'
                               % (d, e.width, cap, join))
                else:
                    out.append('<path d="%s"/>' % d)
        return out

    def struct_individual(self, s, parts, angle):
        """Structures drawn symbol by symbol (no clipping, random variation)."""
        W, H = float(s.struct_width), float(s.struct_height)
        rings = [PL(p).p for p in parts]
        allp = np.array([q for r in rings for q in r])
        if len(allp) < 3:
            return
        a = math.radians(angle)
        ca, sa = math.cos(a), math.sin(a)
        # area bbox in lattice space
        lx = allp[:, 0] * ca + allp[:, 1] * sa
        ly = -allp[:, 0] * sa + allp[:, 1] * ca
        ext = 0.0
        for e in s.elements:
            r = e.diameter / 2 if e.type in (SE_DOT, SE_CIRCLE) else max(
                (math.hypot(p.x, p.y) for p in e.coords), default=0) + e.width / 2
            ext = max(ext, r)
        i0, i1 = int(math.floor((lx.min() - ext) / W)) - 1, int(math.ceil((lx.max() + ext) / W)) + 1
        th = 2 * H if s.struct_mode == 2 else H
        j0, j1 = int(math.floor((ly.min() - ext) / H)) - 1, int(math.ceil((ly.max() + ext) / H)) + 1
        if (i1 - i0) * (j1 - j0) > 4_000_000:
            self.cv.warn("structure area too large for individual symbols")
            return
        I, J = np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1))
        I, J = I.ravel().astype(float), J.ravel().astype(float)
        px = I * W + (np.where(J.astype(int) % 2 == 1, W / 2, 0) if s.struct_mode == 2 else 0)
        py = J * H
        if s.var_x or s.var_y:
            rs = np.random.default_rng(s.number + len(allp))
            px = px + (rs.random(px.shape) - 0.5) * W * s.var_x / 100.0
            py = py + (rs.random(py.shape) - 0.5) * H * s.var_y / 100.0
        X = px * ca - py * sa
        Y = px * sa + py * ca
        inside = point_in_poly_many(X, Y, rings)
        if s.struct_draw in (1, 3) and ext > 0:
            dist = dist_to_rings(X, Y, rings)
            if s.struct_draw == 1:
                keep = inside & (dist >= ext)
            else:
                keep = inside | (dist < ext)
        else:
            keep = inside
        X, Y = X[keep], Y[keep]
        if s.min_dist and len(X) > 1 and (s.var_x or s.var_y):
            md = float(s.min_dist)
            kept = []
            grid = {}
            for x, y in zip(X, Y):
                gx, gy = int(x // md), int(y // md)
                if any(math.hypot(x - qx, y - qy) < md for ix in (-1, 0, 1) for iy in (-1, 0, 1)
                       for qx, qy in grid.get((gx + ix, gy + iy), [])):
                    continue
                grid.setdefault((gx, gy), []).append((x, y))
                kept.append((x, y))
            pts = kept
        else:
            pts = list(zip(X, Y))
        for x, y in pts:
            self.place(s.elements, float(x), float(y), angle)

    def draw_rect(self, s, o):
        pts = o.coords
        if len(pts) >= 4:
            self.cv.stroke(s.line_color, s.line_width, [subpath(pts[:4] + pts[:1], True)], "butt", "miter")
        self.cv.warn("rectangle symbol drawn as plain outline")


def pattern_d(subpaths):
    out = []
    for pts, closed in subpaths:
        if not pts:
            continue
        out.append("M%g %g" % (pts[0][0], pts[0][1]))
        j = 1
        while j < len(pts):
            if pts[j][2] == 1 and j + 2 < len(pts):
                out.append("C%g %g %g %g %g %g" % (pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1],
                                                   pts[j + 2][0], pts[j + 2][1]))
                j += 3
            else:
                out.append("L%g %g" % (pts[j][0], pts[j][1]))
                j += 1
        if closed:
            out.append("Z")
    return "".join(out)
