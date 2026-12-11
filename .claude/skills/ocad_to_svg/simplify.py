"""Fewer points in the paths of the SVG, without a visible change (the user's rules, see SKILL.md: Simplification).

Every point of the result is at most its tolerance (Mercator metres) from the original line, and the original line at
most that from the result. The Bezier curves of OCAD are followed by points close together, so a subpath is a polyline.
  - Corners stay exactly where they are: a point where the line turns more than CORNER_DEG (the angle between the
    three points is less than 180 - CORNER_DEG) splits the polyline into runs, also at the nodes of OCAD's curves.
  - Borders: a point of one line that lies on a segment of another (node_lines) is put in that one too, so a border
    two areas share gets the same points in both; such a shared stretch is a run of its own, simplified the same way
    on both sides (no gap between the areas).
  - Where another line crosses or touches the line, it stays where it is (LOCKED, clearance_tolerances), so crossings
    and joins don't move. A line on the same points (the fill and the border line of one area) is the same line.
  - The tolerance is at most WIDTH_FRACTION of the distance to the other side of the same object, so narrow areas
    keep their width.
  - Along OCAD's own Bezier curves (already few points) the tolerance is CURVE_TOL of it, so they keep their shape;
    lines drawn point by point get all of it.
  - Straight, round, free (the user's order): a run (from a corner to the next) becomes one straight line when it
    is within the tolerance of it (buildings stay straight); a whole ring that is an ellipse or a circle (OCAD's
    circle and ellipse tools) that ellipse; else a chain of pieces, greedily from the start, from each point the one
    that reaches furthest along the run:
      - a straight segment, when all the points between are within the tolerance of it (taken when it reaches as far),
      - an arc of a circle through both ends, when all points lie on that circle (ROUND_FIT of the radius, at most
        ROUND_TOL of the tolerance; taken when it reaches at least half as far as a free curve),
      - a cubic Bezier curve, fitted by least squares (Schneider's method with Newton reparameterisation), when it
        is within the tolerance of all the points between and of the segments between.
    Arcs and ellipses are drawn as Bezier curves of at most 90 degrees each (exact to 0.03 % of the radius).
  - No kinks inside a run: a curve starts in the direction the piece before ends in and ends in the direction of the
    line there; only the corners are free. Two curves that still meet at an angle get one tangent when both fit.
The result replaces the subpath only when it has fewer points (a curve counts as three).
A small shape (a symbol, a dash) gets at most SMALL_FRACTION of its size as tolerance, so it keeps its form.
"""
import itertools
import math
import os

import numpy as np

EARTH_RADIUS = 6378137.0
# A shape smaller than tol / SMALL_FRACTION gets SMALL_FRACTION of its size (bounding box diagonal) as tolerance
SMALL_FRACTION = 0.05
# A point where the line turns more than this (degrees) is a corner, kept where it is (the user: 165 degrees between
# the three points is the least for a curve to go on)
CORNER_DEG = 15.0
# The turn at a point is also measured over at least this part of tol on each side of it: OCAD's lines have segments of
# a few millimetres or centimetres where two nodes lie almost on each other, and the corner is split between them
CORNER_SPAN = 0.2
# A segment shorter than this part of tol has no direction of its own (the tangents at curve nodes)
TINY = 0.05
# The tolerance of a point is at most this part of the distance to the other side of the same object (narrow areas)
WIDTH_FRACTION = 0.1
# clearance_tolerances works on this many points at a time (in several processes when there are many)
CLEAR_CHUNK = 100000
# Two lines closer than this (Mercator metres) touch
SAME_LINE = 0.02
# node_lines looks for the points near a segment in pieces of it this long (Mercator metres)
NODE_PIECE = 5.0
# The tolerance (Mercator metres) where another line crosses or touches: the crossing stays where it is
LOCKED = 0.1
# The lines are followed by points this many tol apart to find the nearest other line, with this many neighbours
INDEX_STEP = 2.0
INDEX_NEIGHBOURS = 32
# Two curves that meet at an angle smaller than this (degrees) get one common tangent there, when they still fit
SMOOTH_DEG = 40.0
# Least squares and Newton rounds of a curve fit
FIT_ROUNDS = 4
# A fit is given up when the curve is further than this many tol from the points after the first, second, third round
# (measured: the curves that came within tol were at most 3.7, 2.2 and 1.4 tol off then)
GIVE_UP = (5.0, 3.0, 2.0)
# A curve is fitted to at most this many of its points (evenly spread), and checked against all
FIT_POINTS = 40
# The Bezier curves of OCAD are followed by points this part of tol apart
CURVE_STEP = 0.5
# Where the line is one of OCAD's Bezier curves (already few points), the tolerance is this part of tol, so curves
# drawn as curves keep their shape (the user: no visible change) and only lines drawn point by point get all of it
CURVE_TOL = 0.25
# Circles and ellipses (the user: what is round becomes a circle or a part of one, an ellipse an ellipse): points
# closer than this part of the radius (at least ROUND_MIN Mercator metres, at most ROUND_TOL of the tolerance) to a
# circle or an ellipse lie on it, when there are at least ROUND_POINTS of them
ROUND_FIT = 0.01
ROUND_MIN = 0.02
ROUND_TOL = 0.25
ROUND_POINTS = 5
# An arc of a circle turns at least this much (degrees): round things, not the gentle bends of a contour
ROUND_SWEEP = 30.0


def mercator_tolerance(ground_m, northing, rounding):
    """The tolerance in Mercator metres at the northing: ground metres scaled by 1 / cos(latitude), less what the
    rounding of the coordinates (the SVG and the vector tiles) can move a point."""
    lat = 2 * math.atan(math.exp(northing / EARTH_RADIUS)) - math.pi / 2
    return max(0.0, ground_m / math.cos(lat) - rounding)


def seg_dist(q, a, b):
    """Distances from the points q (N x 2) to the segment a-b."""
    d = b - a
    l2 = float(d @ d)
    if l2 <= 1e-18:
        return np.hypot(q[:, 0] - a[0], q[:, 1] - a[1])
    t = np.clip(((q - a) @ d) / l2, 0.0, 1.0)
    p = a + t[:, None] * d
    return np.hypot(q[:, 0] - p[:, 0], q[:, 1] - p[:, 1])


def bezier(p0, c1, c2, p3, u):
    mu = 1.0 - u
    return ((mu * mu * mu)[:, None] * p0 + (3 * mu * mu * u)[:, None] * c1 + (3 * mu * u * u)[:, None] * c2
            + (u * u * u)[:, None] * p3)


def densify(q, step):
    """The polyline q with points added so no segment is longer than step, and the index of each point of q in it."""
    seg = q[1:] - q[:-1]
    n = np.maximum(1, np.ceil(np.hypot(seg[:, 0], seg[:, 1]) / step).astype(int))
    idx = np.concatenate([[0], np.cumsum(n)])
    if n.max() == 1:
        return q, idx
    k = np.repeat(np.arange(len(n)), n)
    t = (np.arange(k.size) - np.repeat(np.cumsum(n) - n, n) + 1) / n[k]
    return np.vstack([q[:1], q[k] + t[:, None] * seg[k]]), idx


def arc_length(q):
    return np.concatenate([[0.0], np.cumsum(np.hypot(*(q[1:] - q[:-1]).T))])


def unit(v):
    ln = math.hypot(v[0], v[1])
    return None if ln < 1e-12 else v / ln


# --- the polyline of a subpath ---------------------------------------------------------------------------------------

def sample_curve(p0, c1, c2, p3, step):
    """Points along a cubic Bezier (after p0, up to and with p3), no two further apart than about step."""
    poly = float(np.hypot(*(c1 - p0)) + np.hypot(*(c2 - c1)) + np.hypot(*(p3 - c2)))
    k = max(2, int(math.ceil(poly / step)))
    pts = bezier(p0, c1, c2, p3, np.arange(1, k + 1) / k)
    pts[-1] = p3
    return pts


def polyline(start, segs, closed, tol):
    """A subpath as one polyline: (points, along, closing, kink, pos). OCAD's curves are followed by points
    CURVE_STEP of tol apart (along: such a point); a closed subpath gets its closing segment (closing: it was added),
    so it ends where it starts. kink: at a node of the subpath the directions of the segments (the tangents of the
    curves) in and out turn more than CORNER_DEG (the points next to it along a curve turn less), or the line turns
    that much from the point CORNER_SPAN of tol before it (along the line) to the one CORNER_SPAN of tol after it, so a
    corner split by a short segment is one (both its ends are corners; a segment shorter than TINY of tol has no
    direction of its own). pos: where each
    point is on the subpath, the segment's number plus its parameter there (original_stretch)."""
    closing = bool(closed and segs and np.hypot(*(segs[-1][-1] - start)) > 1e-9)
    if closing:
        segs = segs + [("L", start)]
    pts = [start[None, :]]
    along = [False]
    pos = [0.0]
    t_in, t_out = [None], [None]
    cur = start
    short = TINY * tol

    def nonzero(*vs):
        """The first direction not shorter than `short`, else the first one not zero."""
        for v in vs:
            if np.hypot(*v) >= short:
                return v
        for v in vs:
            if np.hypot(*v) > 1e-9:
                return v
        return None

    for i, s in enumerate(segs):
        if s[0] == "L":
            pts.append(s[1][None, :])
            along.append(False)
            pos.append(i + 1.0)
            d = s[1] - cur
            small = np.hypot(*d) < short
            if not small:
                t_out[-1] = d
            t_in.append(None if small else d)
            t_out.append(None)
        else:
            c = sample_curve(cur, s[1], s[2], s[3], max(CURVE_STEP * tol, 1e-3))
            pts.append(c)
            along.extend([True] * (len(c) - 1) + [False])
            pos.extend(list(i + np.arange(1, len(c)) / len(c)) + [i + 1.0])
            d0 = nonzero(s[1] - cur, s[2] - cur, s[3] - cur)
            t_out[-1] = d0 if d0 is not None else t_out[-1]
            t_in.extend([None] * (len(c) - 1) + [nonzero(s[3] - s[2], s[3] - s[1], s[3] - cur)])
            t_out.extend([None] * len(c))
        cur = s[-1]
    p = np.vstack(pts)
    along = np.array(along)
    pos = np.array(pos)
    if closed and len(p) > 2 and np.hypot(*(p[-1] - p[0])) <= 1e-6:
        t_in[0], t_out[-1] = t_in[-1], t_out[0]
    cos_lim = math.cos(math.radians(CORNER_DEG))
    kink = np.zeros(len(p), dtype=bool)
    for i, (a, b) in enumerate(zip(t_in, t_out)):
        if a is not None and b is not None:
            kink[i] = float(a @ b) < cos_lim * math.hypot(*a) * math.hypot(*b)
    keep = np.concatenate([[True], np.hypot(*(p[1:] - p[:-1]).T) > 1e-6])
    keep[-1] = True
    p, along, kink, pos = p[keep], along[keep], kink[keep], pos[keep]
    if len(p) > 1 and np.hypot(*(p[-1] - p[-2])) <= 1e-6:
        p, along, kink, pos = np.delete(p, -2, axis=0), np.delete(along, -2), np.delete(kink, -2), np.delete(pos, -2)
    if len(p) > 2:
        # The turn from the point at least `span` before to the one at least `span` after (along the line)
        span = CORNER_SPAN * tol
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(*(p[1:] - p[:-1]).T))])
        i = np.arange(1, len(p) - 1)
        a = np.searchsorted(cum, cum[i] - span, side="right") - 1
        b = np.searchsorted(cum, cum[i] + span, side="left")
        ok = (a >= 0) & (b < len(p)) & ~along[i]
        i, a, b = i[ok], a[ok], b[ok]
        v1, v2 = p[i] - p[a], p[b] - p[i]
        turn = (v1 * v2).sum(axis=1) < cos_lim * np.hypot(*v1.T) * np.hypot(*v2.T)
        kink[i[turn]] = True
    return p, along, closing, kink, pos


def grid_keys(p):
    """One int64 per point: its coordinates to 0.1 mm."""
    r = np.round(p * 10000).astype(np.int64)
    return r[:, 0] * (1 << 32) + r[:, 1]


def node_lines(lines):
    """lines: (points, along, closing) of all subpaths -> the same with the points of the other lines that lie on a
    segment (closer than SAME_LINE, not at its ends) put in it, so a border two areas share without the same points
    gets them in both (a vertex where a line ends on another one too) and prepare_lines sees it as shared."""
    from scipy.spatial import cKDTree
    if len(lines) < 2:
        return lines
    keys = np.unique(np.array([str(geometry_key(ln[0])) for ln in lines]), return_inverse=True)[1]
    n_each = np.array([len(ln[0]) for ln in lines])
    pts = np.vstack([ln[0] for ln in lines])
    kid = np.repeat(keys, n_each)
    first = np.cumsum(n_each) - n_each
    # The segments: from each point to the next one of its line
    seg = np.concatenate([np.arange(f, f + n - 1) for f, n in zip(first, n_each) if n > 1] or [np.zeros(0, int)])
    if not len(seg):
        return lines
    a, b = pts[seg], pts[seg + 1]
    # The points near each segment: around the middles of pieces of it at most NODE_PIECE long (a ball around a long
    # segment would hold far too many points)
    seg_len = np.hypot(*(b - a).T)
    k = np.maximum(1, np.ceil(seg_len / NODE_PIECE).astype(int))
    sub = np.repeat(np.arange(len(seg)), k)
    f = (np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k) + 0.5) / k[sub]
    found = cKDTree(pts).query_ball_point(a[sub] + f[:, None] * (b - a)[sub], seg_len[sub] / (2 * k[sub]) + SAME_LINE)
    cnt = np.fromiter((len(x) for x in found), dtype=np.int64, count=len(found))
    si = np.repeat(sub, cnt)
    vi = np.fromiter(itertools.chain.from_iterable(found), dtype=np.int64, count=int(cnt.sum()))
    ok = kid[vi] != kid[seg[si]]
    si, vi = si[ok], vi[ok]
    d = b[si] - a[si]
    l2 = np.maximum((d * d).sum(axis=1), 1e-18)
    t = ((pts[vi] - a[si]) * d).sum(axis=1) / l2
    off = np.hypot(*(pts[vi] - (a[si] + t[:, None] * d)).T)
    ln = np.sqrt(l2)
    ok = (off < SAME_LINE) & (t * ln > 1e-3) & ((1 - t) * ln > 1e-3)
    si, vi, t = si[ok], vi[ok], t[ok]
    if not len(si):
        return lines
    # Once per point and segment (the fill and the border of an area have the same points), in order along it
    g = grid_keys(pts[vi])
    order = np.lexsort((g, t, si))
    si, vi, g = si[order], vi[order], g[order]
    keep = np.concatenate([[True], (si[1:] != si[:-1]) | (g[1:] != g[:-1])])
    si, vi = si[keep], vi[keep]
    line_of = np.repeat(np.arange(len(lines)), np.maximum(n_each - 1, 0))[si]
    out = list(lines)
    cut = np.searchsorted(line_of, np.arange(len(lines) + 1))
    for i in np.nonzero(cut[1:] > cut[:-1])[0]:
        p, along, closing, cv, kink, pos = lines[i]
        sl = slice(cut[i], cut[i + 1])
        at = seg[si[sl]] - first[i] + 1
        q = pts[vi[sl]]
        # where it is on the original: between the positions of the segment's ends, as far as it is along it
        a0, a1 = p[at - 1], p[at]
        d = a1 - a0
        f = np.clip(((q - a0) * d).sum(axis=1) / np.maximum((d * d).sum(axis=1), 1e-18), 0.0, 1.0)
        pa, pb = pos[at - 1], pos[at]
        pb = np.where(pb < pa, pb + np.floor(pa) + 1, pb)          # the end of a ring (0 again): not before
        # a point put in a segment: along a curve (never a corner by its angle), and both halves are of its kind
        out[i] = (np.insert(p, at, q, axis=0), np.insert(along, at, True), closing,
                  np.insert(cv, at, cv[at - 1]), np.insert(kink, at, False), np.insert(pos, at, pa + f * (pb - pa)))
    return out


def prepare_lines(lines, closed):
    """lines: (points, along, closing, kink, pos) of all subpaths of a map (polyline()) -> (points, corners, closing,
    ring, curved, start_kink, shared, pos) each, curved: the segment from the point to the next is (a part of) one of
    OCAD's curves, start_kink: a ring turns at its start, shared: the point lies on another line too.
    Points that lie on another line (a different one, not the same points: the fill and border of one area are one)
    are shared; where a stretch of shared points begins or ends is a corner, so a border two areas share is a run of
    its own in both and they get the same result (runs are simplified in a fixed direction, see simplify_prepared).
    A closed ring starts at a point that isn't shared (when it has one), so no shared stretch is cut by its start.
    Corners: the ends, and the points of the line (not those along a curve) where it turns more than CORNER_DEG
    (at a node of OCAD's curves: their directions there, polyline() kink).
    First node_lines: a border without the same points in both gets them."""
    lines = [(p, along, closing, np.concatenate([along[:-1] | along[1:], [False]]) if len(p) > 1
              else np.zeros(len(p), dtype=bool), kink, pos) for p, along, closing, kink, pos in lines]
    lines = node_lines(lines)
    keys = [geometry_key(ln[0]) for ln in lines]
    kid = np.unique(np.array([str(k) for k in keys]), return_inverse=True)[1]
    n_each = np.array([len(ln[0]) for ln in lines])
    gk = grid_keys(np.vstack([ln[0] for ln in lines])) if len(lines) else np.zeros(0, np.int64)
    pk = np.unique(np.column_stack([gk, np.repeat(kid, n_each)]), axis=0)
    uk, count = np.unique(pk[:, 0], return_counts=True)
    shared_all = count[np.searchsorted(uk, gk)] >= 2
    cos_lim = math.cos(math.radians(CORNER_DEG))
    out = []
    at = 0
    for (p, along, closing, cv, kink, pos), c in zip(lines, closed):
        shared = shared_all[at:at + len(p)]
        at += len(p)
        ring = bool(c and len(p) > 3 and np.hypot(*(p[-1] - p[0])) <= 1e-6)
        if ring:
            # Start where no shared stretch is cut: a point that isn't shared, else the smallest point
            free = np.nonzero(~shared[:-1])[0]
            if len(free):
                r = int(free[0])
            else:
                g = np.round(p[:-1] * 10000).astype(np.int64)
                r = int(np.lexsort((g[:, 1], g[:, 0]))[0])
            if r:
                p = np.vstack([p[r:-1], p[:r + 1]])
                along = np.concatenate([along[r:-1], along[:r + 1]])
                cv = np.concatenate([cv[r:-1], cv[:r + 1]])
                kink = np.concatenate([kink[r:-1], kink[:r + 1]])
                pos = np.concatenate([pos[r:-1], pos[:r + 1]])
                shared = np.concatenate([shared[r:-1], shared[:r + 1]])
        corner = np.ones(len(p), dtype=bool)
        if len(p) > 2:
            v1, v2 = p[1:-1] - p[:-2], p[2:] - p[1:-1]
            cos = (v1 * v2).sum(axis=1) / np.maximum(np.hypot(*v1.T) * np.hypot(*v2.T), 1e-18)
            sh = shared[1:-1] & (~shared[:-2] | ~shared[2:])
            corner[1:-1] = (((cos < cos_lim) | kink[1:-1]) & ~along[1:-1]) | sh
        # a ring whose start is a corner of its own (not only where it is cut open)
        out.append((p, corner, closing, ring, cv, bool(ring and len(p) > 3 and kink[0]), shared, pos))
    return out


# --- the tolerance of each point: the distance to the other lines ------------------------------------------------------

def geometry_key(p):
    """The same for two polylines with the same points (either way along), to the centimetre."""
    r = np.round(p * 100).astype(np.int64)
    return min(hash(r.tobytes()), hash(r[::-1].copy().tobytes()))


def seg_seg_dist(a0, a1, b0, b1):
    """Distances between the segments a0-a1 and b0-b1 (N x 2 each): 0 where they cross."""
    def point_seg(p, s0, s1):
        d = s1 - s0
        l2 = np.maximum((d * d).sum(axis=1), 1e-18)
        t = np.clip(((p - s0) * d).sum(axis=1) / l2, 0.0, 1.0)
        return np.hypot(*(p - (s0 + t[:, None] * d)).T)

    def side(p, s0, s1):
        return np.sign((s1[:, 0] - s0[:, 0]) * (p[:, 1] - s0[:, 1]) - (s1[:, 1] - s0[:, 1]) * (p[:, 0] - s0[:, 0]))

    cross = (side(a0, b0, b1) * side(a1, b0, b1) < 0) & (side(b0, a0, a1) * side(b1, a0, a1) < 0)
    d = np.minimum(np.minimum(point_seg(a0, b0, b1), point_seg(a1, b0, b1)),
                   np.minimum(point_seg(b0, a0, a1), point_seg(b1, a0, a1)))
    return np.where(cross, 0.0, d)


_CLEAR = {}


def free_memory():
    """The free physical memory in bytes, or None when it can't be told."""
    try:
        if os.name == "nt":
            import ctypes

            class Status(ctypes.Structure):
                _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong),
                            ("free", ctypes.c_ulonglong), ("page_total", ctypes.c_ulonglong),
                            ("page_free", ctypes.c_ulonglong), ("virtual_total", ctypes.c_ulonglong),
                            ("virtual_free", ctypes.c_ulonglong), ("extended", ctypes.c_ulonglong)]
            st = Status()
            st.length = ctypes.sizeof(Status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
                return int(st.free)
            return None
        return int(os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE"))
    except (OSError, ValueError, AttributeError):
        return None


def _clear_init(data):
    """clearance_tolerances: the arrays of all lines and their KD tree, in this process."""
    from scipy.spatial import cKDTree
    _CLEAR.clear()
    _CLEAR.update(data)
    _CLEAR["tree"] = cKDTree(data["pts"])


def _clear_chunk(ab):
    """clearance_tolerances for the points a to b -> (a, their tolerances before the rules for whole lines)."""
    a, b = ab
    c = _CLEAR
    pts, arc, sid, seg_reach, tree = c["pts"], c["arc"], c["sid"], c["seg_reach"], c["tree"]
    first, last, gid, kid, length, ring = c["first"], c["last"], c["gid"], c["kid"], c["length"], c["ring"]
    step, reach, tol, npoly = c["step"], c["reach"], c["tol"], c["npoly"]
    n = len(pts)
    dist, nb = tree.query(pts[a:b], k=min(INDEX_NEIGHBOURS, n), distance_upper_bound=reach)
    dist = dist.reshape(b - a, -1)
    nb = nb.reshape(b - a, -1)
    valid = nb < n
    nbc = np.where(valid, nb, 0)
    qi = np.arange(a, b)[:, None]
    q_sid = sid[a:b][:, None]
    n_sid = sid[nbc]
    own = valid & (n_sid == q_sid)
    # The other side of the same object: much further along the line than across, or another subpath of it
    da = np.abs(arc[nbc] - arc[qi])
    da = np.where(ring[q_sid], np.minimum(da, length[q_sid] - da), da)
    width = (own & (da > 2.0 * dist + step)) | (valid & ~own & (gid[n_sid] == gid[q_sid]))
    clear = np.where(width, WIDTH_FRACTION * dist, np.inf).min(axis=1)
    # Other lines next to the point: crossing or touching, or on the same border
    rows, cols = np.nonzero(valid & ~own & (dist <= 1.5 * step) & (kid[n_sid] != kid[q_sid]))
    if len(rows):
        # A border shared point for point (the same index points) gets the same result on both sides: no lock
        same = dist[rows, cols] < 1e-6
        pair = rows.astype(np.int64) * npoly + sid[nb[rows, cols]]
        shared_pair = np.isin(pair, pair[same])
        rows, cols = rows[~shared_pair], cols[~shared_pair]
    if len(rows):
        # Segments that can't come closer than SAME_LINE: further apart than they reach
        j = nb[rows, cols]
        close = dist[rows, cols] - seg_reach[a + rows] - seg_reach[j] < SAME_LINE
        rows, cols = rows[close], cols[close]
    if len(rows):
        i = a + rows
        j = nb[rows, cols]
        fi, li, fj, lj = first[sid[i]], last[sid[i]], first[sid[j]], last[sid[j]]
        near = np.full(len(j), np.inf)
        for oi in (-1, 0):
            i0 = np.clip(i + oi, fi, li)
            i1 = np.clip(i + oi + 1, fi, li)
            for oj in (-1, 0):
                j0 = np.clip(j + oj, fj, lj)
                j1 = np.clip(j + oj + 1, fj, lj)
                near = np.minimum(near, seg_seg_dist(pts[i0], pts[i1], pts[j0], pts[j1]))
        hit = near < SAME_LINE
        lock = np.zeros(b - a, dtype=bool)
        lock[rows[hit]] = True
        clear = np.where(lock, LOCKED, clear)
    return a, np.minimum(tol, clear)


def clearance_tolerances(polys, tol, closed, groups, curved=None, workers=1):
    """polys: the polylines of all subpaths (one map, prepare_lines), closed: their closed flags, groups: the path
    (object) of each, curved: per polyline its curved segments (prepare_lines).
    -> per polyline (arc, tols): the tolerance at points along it (arc: their distance along the line, INDEX_STEP of
    tol apart):
      - LOCKED (10 cm, about 5 cm on the ground) where another line crosses or touches it (in the two segments next to the point), so crossings and joins
        stay where they are; also along a border it shares with another area without the same points (closer than
        SAME_LINE), so no gap opens between them. A border shared point for point gets the same result on both sides
        (prepare_lines), and a line on the same points (the fill and the border line of one area) is the same line,
      - at most WIDTH_FRACTION of the distance to the other side of the same object (a part of the same subpath that
        isn't next to the point along the line, another subpath of the same path, e.g. a hole), so narrow areas keep
        their width,
      - at most SMALL_FRACTION of the size of a small shape (a symbol, a dash),
      - CURVE_TOL of tol along OCAD's curves,
      - the smaller one where two lines have the same point."""
    step = INDEX_STEP * tol
    reach = max(tol / WIDTH_FRACTION, 2.5 * step)
    dense, arcs, on_curve = [], [], []
    for k, p in enumerate(polys):
        if len(p) > 1:
            d, ix = densify(p, step)
        else:
            d, ix = p, np.zeros(1, dtype=int)
        dense.append(d)
        arcs.append(arc_length(d))
        if curved is not None and len(p) > 1:
            seg = np.clip(np.searchsorted(ix, np.arange(len(d)), side="right") - 1, 0, len(p) - 2)
            on_curve.append(curved[k][seg])
        else:
            on_curve.append(np.zeros(len(d), dtype=bool))
    n_each = np.array([len(d) for d in dense])
    if n_each.sum() == 0:
        return [(a, np.full(len(a), tol)) for a in arcs]
    keys = np.array([geometry_key(p) for p in polys], dtype=object)
    key_id = np.unique(keys.astype(str), return_inverse=True)[1]
    pts = np.vstack(dense)
    first_p = (np.cumsum(n_each) - n_each).astype(np.int64)
    sid = np.repeat(np.arange(len(dense), dtype=np.int32), n_each)
    n = len(pts)
    ar = np.arange(n)
    last_pt = (first_p + n_each - 1)[sid]
    nxt = np.minimum(ar + 1, last_pt)
    prv = np.maximum(ar - 1, first_p[sid])
    del ar, last_pt
    # How far the two segments next to a point reach from it (a quick bound before seg_seg_dist)
    seg_reach = np.maximum(np.hypot(*(pts[nxt] - pts).T), np.hypot(*(pts - pts[prv]).T))
    del nxt, prv
    data = {
        "pts": pts, "arc": np.concatenate(arcs), "sid": sid, "seg_reach": seg_reach,
        # per polyline
        "first": first_p, "last": first_p + n_each - 1, "gid": np.asarray(groups, dtype=np.int64),
        "kid": key_id.astype(np.int64), "length": np.array([a_[-1] if len(a_) else 0.0 for a_ in arcs]),
        "ring": np.asarray(closed, dtype=bool), "npoly": len(polys), "step": step, "reach": reach, "tol": tol,
    }
    out = np.full(n, tol)
    # Each process gets its own copy of the arrays and builds its own KD tree: about four times the arrays (with the
    # pickled copies on the way); no more processes than half the free memory holds (Torhamnslandet ran out of memory
    # with six)
    free = free_memory()
    if free is not None:
        need = 4 * sum(v.nbytes for v in data.values() if isinstance(v, np.ndarray))
        workers = min(workers, int(0.5 * free // max(need, 1)))
    if workers > 1 and n > 2 * CLEAR_CHUNK:
        from concurrent.futures import ProcessPoolExecutor
        size = max(CLEAR_CHUNK, -(-n // (workers * 4)))
        with ProcessPoolExecutor(workers, initializer=_clear_init, initargs=(data,)) as ex:
            for a, part in ex.map(_clear_chunk, [(a, min(n, a + size)) for a in range(0, n, size)]):
                out[a:a + len(part)] = part
    else:
        _clear_init(data)
        for a in range(0, n, CLEAR_CHUNK):
            out[a:min(n, a + CLEAR_CHUNK)] = _clear_chunk((a, min(n, a + CLEAR_CHUNK)))[1]
        _CLEAR.clear()
    # Small shapes (a symbol, a dash): at most SMALL_FRACTION of their size
    size = np.array([float(np.hypot(*(p.max(axis=0) - p.min(axis=0)))) if len(p) else 0.0 for p in polys])
    out = np.minimum(out, np.repeat(SMALL_FRACTION * size, n_each))
    # Along OCAD's curves: CURVE_TOL of tol
    out = np.where(np.concatenate(on_curve), np.minimum(out, CURVE_TOL * tol), out)
    # The same point of two lines (a shared border) gets the smaller tolerance on both
    _, inv = np.unique(grid_keys(pts), return_inverse=True)
    least = np.full(inv.max() + 1, np.inf)
    np.minimum.at(least, inv, out)
    out = least[inv]
    res = []
    at = 0
    for k, a_ in enumerate(arcs):
        res.append((a_, out[at:at + n_each[k]]))
        at += n_each[k]
    return res


# --- curves ------------------------------------------------------------------------------------------------------------

def curve_within(q, u, p0, c1, c2, p3, tol):
    """Is the curve within tol (per point) of the polyline q (dense, its parameters u) and q within tol of the curve:
    each point of q against its point on the curve, and the curve at a quarter, the middle and three quarters between
    two points against the segment between them (the smaller tolerance of the two)."""
    if np.any(np.hypot(*(bezier(p0, c1, c2, p3, u) - q).T) > tol):
        return False
    a, b = q[:-1], q[1:]
    d = b - a
    l2 = np.maximum((d * d).sum(axis=1), 1e-18)
    du = u[1:] - u[:-1]
    ts = np.minimum(tol[:-1], tol[1:])
    for f in (0.25, 0.5, 0.75):
        m = bezier(p0, c1, c2, p3, u[:-1] + f * du)
        t = np.clip(((m - a) * d).sum(axis=1) / l2, 0.0, 1.0)
        if np.any(np.hypot(*(m - (a + t[:, None] * d)).T) > ts):
            return False
    return True


def fit_curve(q, cum, tol, t0=None, t3=None):
    """One cubic Bezier from q[0] to q[-1] within tol (per point) of the polyline q (dense: no segment longer than the
    tolerance; cum its length up to each point), or None. Returns (c1, c2). The fit uses at most FIT_POINTS of the
    points, the check all of them. t0, t3: the directions it must start and end in (so it joins the pieces next to
    it without a kink), None: free."""
    p0, p3 = q[0], q[-1]
    chord = float(np.hypot(*(p3 - p0)))
    if chord < 1e-9 or len(q) < 3 or cum[-1] > 3 * chord:
        return None                               # a loop or a hairpin: not one curve
    top = float(tol.max())
    if top <= 0:
        return None
    u = cum / cum[-1]
    sel = None
    qs, us, ts = q, u, tol
    if len(q) > FIT_POINTS:
        sel = np.unique(np.linspace(0, len(q) - 1, FIT_POINTS).round().astype(int))
        qs, us, ts = q[sel], u[sel], tol[sel]
    c1 = c2 = None
    for it in range(FIT_ROUNDS):
        c1, c2 = least_squares(qs, us, p0, p3, t0, t3)
        if it < FIT_ROUNDS - 1:
            nu, err = newton(qs, us, p0, c1, c2, p3)
            if err > GIVE_UP[it] * top:
                return None                       # too far off to come within tol in the rounds left
            if nu is None:
                break
            us = nu
    if not (np.all(np.isfinite(c1)) and np.all(np.isfinite(c2))):
        return None
    if max(np.hypot(*(c1 - p0)), np.hypot(*(c2 - p3))) > 2 * chord:
        return None
    if np.any(np.hypot(*(bezier(p0, c1, c2, p3, us) - qs).T) > ts):
        return None
    if sel is not None:
        u = np.interp(cum, cum[sel], us)
        for _ in range(2):
            nu = newton(q, u, p0, c1, c2, p3)[0]
            if nu is None:
                break
            u = nu
    else:
        u = us
    return (c1, c2) if curve_within(q, u, p0, c1, c2, p3, tol) else None


def least_squares(q, u, p0, p3, t0=None, t3=None):
    """The control points that bring the curve closest (least squares) to the points q at the parameters u. t0, t3:
    the direction the curve must start and end in (c1 = p0 + a t0, c2 = p3 - b t3, a and b > 0), None: free."""
    mu = 1.0 - u
    b0, b1, b2, b3 = mu ** 3, 3 * mu * mu * u, 3 * mu * u * u, u ** 3
    r = q - b0[:, None] * p0 - b3[:, None] * p3
    if t0 is not None or t3 is not None:
        return least_squares_tangents(r, b1, b2, p0, p3, t0, t3)
    a11, a12, a22 = float(b1 @ b1), float(b1 @ b2), float(b2 @ b2)
    det = a11 * a22 - a12 * a12
    if abs(det) <= 1e-9 * max(a11 * a22, 1e-30):
        return p0 + (p3 - p0) / 3, p3 - (p3 - p0) / 3      # too few points to tell: the chord, checked like any curve
    x1 = b1 @ r
    x2 = b2 @ r
    return (x1 * a22 - x2 * a12) / det, (a11 * x2 - a12 * x1) / det


def least_squares_tangents(r, b1, b2, p0, p3, t0, t3):
    """least_squares with one or both end directions given (unit vectors): the unknowns are the lengths of the given
    ones and the free control points; solved by the normal equations, written out (2 or 3 unknowns)."""
    s11, s12, s22 = float(b1 @ b1), float(b1 @ b2), float(b2 @ b2)
    chord = float(np.hypot(*(p3 - p0)))
    if t0 is not None and t3 is not None:
        rr = r - b1[:, None] * p0 - b2[:, None] * p3
        g01 = -s12 * float(t0 @ t3)
        y0, y1 = float(b1 @ (rr @ t0)), -float(b2 @ (rr @ t3))
        det = s11 * s22 - g01 * g01
        if abs(det) > 1e-12 * max(s11 * s22, 1e-300):
            x0, x1 = (y0 * s22 - y1 * g01) / det, (s11 * y1 - g01 * y0) / det
        else:                                      # too few points to tell: the smallest solution
            x0, x1 = np.linalg.lstsq(np.array([[s11, g01], [g01, s22]]), np.array([y0, y1]), rcond=None)[0]
        a = x0 if np.isfinite(x0) and x0 > 1e-6 * chord else chord / 3
        b = x1 if np.isfinite(x1) and x1 > 1e-6 * chord else chord / 3
        return p0 + a * t0, p3 - b * t3
    if t0 is not None:                             # c1 = p0 + a t0, c2 free
        rr = r - b1[:, None] * p0
        G = np.array([[s11, s12 * t0[0], s12 * t0[1]], [s12 * t0[0], s22, 0.0], [s12 * t0[1], 0.0, s22]])
        y = np.array([b1 @ (rr @ t0), b2 @ rr[:, 0], b2 @ rr[:, 1]])
    else:                                          # c1 free, c2 = p3 - b t3
        rr = r - b2[:, None] * p3
        G = np.array([[s11, 0.0, -s12 * t3[0]], [0.0, s11, -s12 * t3[1]], [-s12 * t3[0], -s12 * t3[1], s22]])
        y = np.array([b1 @ rr[:, 0], b1 @ rr[:, 1], -(b2 @ (rr @ t3))])
    if abs(np.linalg.det(G)) > 1e-12 * max(float(np.prod(np.diag(G))), 1e-300):
        x = np.linalg.solve(G, y)
    else:                                          # too few points to tell: the smallest solution
        x = np.linalg.lstsq(G, y, rcond=None)[0]
    if t0 is not None:
        a = x[0] if np.isfinite(x[0]) and x[0] > 1e-6 * chord else chord / 3
        c2 = x[1:3] if np.all(np.isfinite(x[1:3])) else p3 - (p3 - p0) / 3
        return p0 + a * t0, c2
    b = x[2] if np.isfinite(x[2]) and x[2] > 1e-6 * chord else chord / 3
    c1 = x[0:2] if np.all(np.isfinite(x[0:2])) else p0 + (p3 - p0) / 3
    return c1, p3 - b * t3


def newton(q, u, p0, c1, c2, p3):
    """One Newton-Raphson step of each parameter towards the closest point of the curve -> (the new parameters or
    None if they would no longer be in order, the largest distance from a point to its point on the curve before)."""
    mu = 1.0 - u
    b = bezier(p0, c1, c2, p3, u)
    d1 = (3 * mu * mu)[:, None] * (c1 - p0) + (6 * mu * u)[:, None] * (c2 - c1) + (3 * u * u)[:, None] * (p3 - c2)
    d2 = (6 * mu)[:, None] * (c2 - 2 * c1 + p0) + (6 * u)[:, None] * (p3 - 2 * c2 + c1)
    diff = b - q
    err = float(np.sqrt((diff * diff).sum(axis=1).max()))
    num = (diff * d1).sum(axis=1)
    den = (d1 * d1).sum(axis=1) + (diff * d2).sum(axis=1)
    ok = np.abs(den) > 1e-12
    step = np.where(ok, num / np.where(ok, den, 1.0), 0.0)
    nu = np.clip(u - step, 0.0, 1.0)
    nu[0], nu[-1] = 0.0, 1.0
    if np.any(nu[1:] < nu[:-1]):
        return None, err
    return nu, err


def furthest(test, j, last, first, guess):
    """The largest k (first <= k <= last) for which test(k) holds and its result, (None, None) if test(first) fails.
    Tried first at j + guess (the length of the piece before), then doubled until it fails or halved back (a piece
    that fits up to k almost always fits up to any point before k)."""
    k = min(last, max(first, j + guess))
    r = test(k)
    if r is None:
        if k == first:
            return None, None
        bad = k
        r = test(first)
        if r is None:
            return None, None
        good, best = first, r
    else:
        good, best, bad = k, r, None
        step = k - j
        while good < last:
            step *= 2
            k = min(last, j + step)
            r = test(k)
            if r is None:
                bad = k
                break
            good, best = k, r
    if bad is not None:
        a, b = good, bad
        while b - a > 1:
            m = (a + b) // 2
            r = test(m)
            if r is None:
                b = m
            else:
                a, best = m, r
        good = a
    return good, best


# --- circles and ellipses --------------------------------------------------------------------------------------------

def ellipse_beziers(c, axes, t0, t1, start, end):
    """The ellipse c + axes @ (cos t, sin t) from t0 to t1 as cubic Beziers of at most 90 degrees -> segments; the
    first starts at start, the last ends at end (the points of the line, a hair from the ellipse)."""
    n = max(1, int(math.ceil(abs(t1 - t0) / (math.pi / 2) - 1e-9)))
    dt = (t1 - t0) / n
    k = 4.0 / 3.0 * math.tan(dt / 4)
    out = []
    for i in range(n):
        ta, tb = t0 + i * dt, t0 + (i + 1) * dt
        pa = c + axes @ np.array([math.cos(ta), math.sin(ta)])
        pb = end if i == n - 1 else c + axes @ np.array([math.cos(tb), math.sin(tb)])
        c1 = (start if i == 0 else pa) + k * (axes @ np.array([-math.sin(ta), math.cos(ta)]))
        c2 = pb - k * (axes @ np.array([-math.sin(tb), math.cos(tb)]))
        out.append(("C", c1, c2, pb))
    return out


def round_eps(r, tols, sweep):
    """How far the points may be from a circle or ellipse (radius r, the smaller one) to lie on it: ROUND_FIT of r, at
    least ROUND_MIN, at most ROUND_TOL of the smallest tolerance less the error of the Bezier curves (2.7e-4 of the
    radius for 90 degrees, growing with the sixth power of the angle), or None when that leaves nothing."""
    n = max(1, math.ceil(abs(sweep) / (math.pi / 2) - 1e-9))
    bez = 2.8e-4 * r * (abs(sweep) / n / (math.pi / 2)) ** 6
    top = ROUND_TOL * float(tols.min()) - bez
    if top <= 0:
        return None
    return min(top, max(ROUND_MIN, ROUND_FIT * r))


def round_off(q, axes):
    """q: points in the unit circle of the ellipse c + axes @ (cos t, sin t) -> about their distances from the ellipse
    (the radius error times the radius in that direction)."""
    rq = np.hypot(*q.T)
    u = q / np.maximum(rq, 1e-12)[:, None]
    return np.abs(rq - 1) * np.hypot(*(u @ axes.T).T)


def round_angles(q, d, axes, tols):
    """q: the points in the unit circle of the ellipse c + axes @ (cos t, sin t), d: the dense points there, tols:
    their tolerances -> unwrapped angles of q when they go one way round in steps under 90 degrees, all points of q
    are on the ellipse (round_eps) and the dense points within ROUND_TOL of their tolerance of it, else None."""
    a = np.unwrap(np.arctan2(q[:, 1], q[:, 0]))
    step = np.diff(a)
    if not (np.all(step > 1e-9) or np.all(step < -1e-9)) or np.abs(step).max() >= math.pi / 2:
        return None
    if abs(a[-1] - a[0]) > 2 * math.pi + 1e-6:
        return None
    r = float(np.linalg.svd(axes, compute_uv=False).min())
    eps = round_eps(r, tols, a[-1] - a[0])
    if eps is None or np.any(round_off(q, axes) > eps) or np.any(round_off(d, axes) > ROUND_TOL * tols):
        return None
    return a


def fit_circle(q):
    """The circle through q[0] and q[-1] closest to the other points (least squares of |x - c|^2 - r^2, linear in
    the place of the centre on the perpendicular bisector) -> (centre, radius) or None."""
    m = (q[0] + q[-1]) / 2
    h = q[-1] - m
    hl = float(np.hypot(*h))
    if hl < 1e-9:
        return None
    nrm = np.array([-h[1], h[0]]) / hl
    x = q[1:-1] - m
    g = x @ nrm
    gg = float(g @ g)
    if gg < 1e-18:
        return None                               # all on the chord: a straight line
    s = float(((x * x).sum(axis=1) - hl * hl) @ g) / (2 * gg)
    if not np.isfinite(s):
        return None
    return m + s * nrm, math.hypot(hl, s)


def round_arc(p, dense, tols):
    """A piece (its points p and the dense points) on a circle -> its segments as an arc of that circle, or None."""
    if len(p) < ROUND_POINTS:
        return None
    fit = fit_circle(p)
    if fit is None:
        return None
    c, r = fit
    a = round_angles((p - c) / r, (dense - c) / r, np.eye(2) * r, tols)
    if a is None or abs(a[-1] - a[0]) < math.radians(ROUND_SWEEP):
        return None
    return ellipse_beziers(c, np.eye(2) * r, a[0], a[-1], p[0], p[-1])


def round_ring(p, dense, tols):
    """A closed run (p[0] == p[-1]) that is an ellipse (or a circle) -> its segments as that ellipse, or None."""
    if len(p) < 2 * ROUND_POINTS:
        return None
    m = p.mean(axis=0)
    sc = float(np.abs(p - m).max()) or 1.0
    x = (p - m) / sc
    D = np.column_stack([x[:, 0] ** 2, x[:, 0] * x[:, 1], x[:, 1] ** 2, x[:, 0], x[:, 1], np.ones(len(x))])
    A, B, C, Dx, Ey, F = np.linalg.svd(D, full_matrices=False)[2][-1]
    M = np.array([[A, B / 2], [B / 2, C]])
    try:
        cen = np.linalg.solve(2 * M, -np.array([Dx, Ey]))
    except np.linalg.LinAlgError:
        return None
    f0 = F + (Dx * cen[0] + Ey * cen[1]) / 2
    lam, V = np.linalg.eigh(M)
    if f0 == 0 or np.any(np.abs(lam) < 1e-12) or np.any(-f0 / lam <= 0):
        return None
    axes = V @ np.diag(np.sqrt(-f0 / lam)) * sc
    c = m + cen * sc
    if np.linalg.det(axes) < 0:
        axes = axes[:, ::-1]
    inv = np.linalg.inv(axes)
    a = round_angles((p - c) @ inv.T, (dense - c) @ inv.T, axes, tols)
    if a is None or abs(abs(a[-1] - a[0]) - 2 * math.pi) > 1e-3:
        return None
    return ellipse_beziers(c, axes, a[0], a[-1], p[0], p[-1])


def simplify_run(p, dense, idx, tols, cum, smooth_ring=False):
    """A run (a polyline p without corners inside, N x 2, Mercator metres) -> segments after p[0]: ('L', point) or
    ('C', c1, c2, point). dense: p with points added (no segment longer than the tolerance), idx: the index of each
    point of p in it, tols: the tolerance at each dense point, cum: the length along dense. smooth_ring: the run is a
    whole ring without a corner at its start (it starts and ends there in the same direction).
    Inside a run the pieces join without a kink: a curve starts in the direction the piece before ends in and ends
    in the direction of the line there (Schneider), only the ends of the run (corners) are free."""
    n = len(p)
    if n < 3 or tols.max() <= 0:
        return [("L", x) for x in p[1:]]

    def piece(j, k):
        a, b = idx[j], idx[k] + 1
        return dense[a:b], cum[a:b] - cum[a], tols[a:b]

    def line(j, k):
        if k == j + 1:
            return True
        a, b = idx[j] + 1, idx[k]
        return True if np.all(seg_dist(dense[a:b], p[j], p[k]) <= tols[a:b] + 1e-9) else None

    last = n - 1

    def tangent(k):
        """The direction of the line at p[k]: from two dense points before it to two after it."""
        a = idx[k]
        if smooth_ring and (k == 0 or k == last):
            d = dense[min(2, len(dense) - 1)] - dense[max(len(dense) - 3, 0)]
        else:
            d = dense[min(a + 2, len(dense) - 1)] - dense[max(a - 2, 0)]
        return unit(d)

    def curve(j, k, t0):
        t3 = tangent(k) if (k < last or smooth_ring) else None
        return fit_curve(*piece(j, k), t0, t3)

    def arc(j, k):
        q, _, t = piece(j, k)
        return round_arc(p[j:k + 1], q, t)

    # One straight line from corner to corner when it is within the tolerance (the user: buildings stay straight)
    if line(0, last):
        return [("L", p[last])]
    # A whole ellipse or circle (OCAD's ellipse and circle tools)
    if np.hypot(*(p[0] - p[last])) <= 1e-9:
        ring = round_ring(p, dense, tols)
        if ring is not None:
            return ring
    pieces = []                                    # (j, k, None) straight, (j, k, (c1, c2)) curve, (j, k, [segs]) arc
    j = 0
    gl = gc = ga = 2
    t_in = tangent(0) if smooth_ring else None     # the direction the piece before ends in (None: a corner)
    while j < last:
        kl, _ = furthest(lambda k: line(j, k), j, last, j + 1, gl)
        kc, cc = (None, None)
        ka, ca = (None, None)
        if j + ROUND_POINTS - 1 <= last and kl < last:
            ka, ca = furthest(lambda k: arc(j, k), j, last, j + ROUND_POINTS - 1, ga)
        if j + 2 <= last and kl < last and (ka is None or ka < last):
            kc, cc = furthest(lambda k: curve(j, k, t_in), j, last, j + 2, gc)
        # Round before free: an arc when it reaches at least half as far as a free curve (which could follow the
        # round part only within the tolerance)
        if ka is not None and ka > kl and (kc is None or 2 * (ka - j) >= kc - j):
            ga = ka - j
            pieces.append((j, ka, ca))
            t_in = unit(ca[-1][3] - ca[-1][2])
            j = ka
        elif kc is not None and kc > kl:
            gc = kc - j
            pieces.append((j, kc, cc))
            t_in = unit(p[kc] - cc[1]) if np.hypot(*(p[kc] - cc[1])) > 1e-9 else unit(p[kc] - cc[0])
            j = kc
        else:
            gl = kl - j
            pieces.append((j, kl, None))
            t_in = unit(p[kl] - p[j])
            j = kl
    smooth_joins(piece, pieces)
    out = []
    for _, k, c in pieces:
        if c is None:
            out.append(("L", p[k]))
        elif isinstance(c, list):
            out.extend(c)
        else:
            out.append(("C", c[0], c[1], p[k]))
    return out


def smooth_joins(piece, pieces):
    """Where two curves meet at a small angle, turn both tangents to the mean direction (keeping their lengths), when
    both curves stay within the tolerance. piece(j, k): the dense polyline from point j to k, its length up to each
    point and the tolerances."""
    cos_lim = math.cos(math.radians(SMOOTH_DEG))
    for i in range(len(pieces) - 1):
        (j0, k0, a), (j1, k1, b) = pieces[i], pieces[i + 1]
        if a is None or b is None or isinstance(a, list) or isinstance(b, list):
            continue
        qa, qb = piece(j0, k0), piece(j1, k1)
        x = qa[0][-1]
        d_in, d_out = x - a[1], b[0] - x
        t_in, t_out = unit(d_in), unit(d_out)
        if t_in is None or t_out is None:
            continue
        cos = float(t_in @ t_out)
        if cos > 1 - 1e-9 or cos < cos_lim:
            continue
        t = unit(t_in + t_out)
        a2 = (a[0], x - math.hypot(*d_in) * t)
        b2 = (x + math.hypot(*d_out) * t, b[1])
        if check_curve(*qa, a2) and check_curve(*qb, b2):
            pieces[i] = (j0, k0, a2)
            pieces[i + 1] = (j1, k1, b2)


def check_curve(q, cum, tol, c):
    """Is the curve q[0] - c - q[-1] within tol of the dense polyline q (and q of the curve)."""
    p0, p3 = q[0], q[-1]
    u = cum / cum[-1]
    for _ in range(3):
        nu = newton(q, u, p0, c[0], c[1], p3)[0]
        if nu is None:
            break
        u = nu
    return curve_within(q, u, p0, c[0], c[1], p3, tol)


def cost(segs):
    """The points of the segments: a curve has three."""
    return sum(3 if s[0] == "C" else 1 for s in segs)


def reverse_run(p, dense, idx, tols, cum):
    return (p[::-1], dense[::-1], (len(dense) - 1) - idx[::-1], tols[::-1], cum[-1] - cum[::-1])


def backwards(p0, segs):
    """Segments after p0 -> the same line from its end back to p0 (segments after the end)."""
    nodes = [p0] + [s[-1] for s in segs]
    out = []
    for k in range(len(segs) - 1, -1, -1):
        s = segs[k]
        out.append(("L", nodes[k]) if s[0] == "L" else ("C", s[2], s[1], nodes[k]))
    return out


def forward_first(p):
    """Is the run simplified from its start (else from its end): the same direction for a border two areas share,
    whichever way they go round."""
    g = np.round(p * 10000).astype(np.int64)
    a, b = tuple(g[0]), tuple(g[-1])
    if a == b and len(g) > 2:
        a, b = tuple(g[1]), tuple(g[-2])
    return a <= b


def bezier_part(p0, c1, c2, p3, t0, t1):
    """The part of a cubic Bezier from t0 to t1 -> (c1, c2, end) (de Casteljau, exact)."""
    def split(a, b, c, d, t):                      # -> the part from t to 1
        ab, bc, cd = a + t * (b - a), b + t * (c - b), c + t * (d - c)
        abc, bcd = ab + t * (bc - ab), bc + t * (cd - bc)
        return abc + t * (bcd - abc), bcd, cd, d
    if t1 < 1.0:                                   # the part from 0 to t1: the reversed part from 1 - t1 of the reverse
        q = split(p3, c2, c1, p0, 1.0 - t1)
        p0, c1, c2, p3 = q[3], q[2], q[1], q[0]
        t0 = t0 / t1 if t1 > 0 else 0.0
    if t0 > 0.0:
        p0, c1, c2, p3 = split(p0, c1, c2, p3, t0)
    return c1, c2, p3


def original_stretch(start, segs, pa, pb, qa, qb):
    """The original line of a subpath (its start and segments, with its closing segment) from position pa to pb
    (polyline() pos: segment number plus parameter; past the end of a ring it goes on from its start), qa and qb the
    points there -> its segments after qa, exact (the parts of the segments at the ends cut out), ending at qb."""
    n = len(segs)
    if pb < pa - 1e-12:
        pb += n
    out = []
    cur = pa
    while cur < pb - 1e-9:
        i = int(math.floor(cur + 1e-9))
        end = min(pb, i + 1.0)
        k = i % n
        s = segs[k]
        p0 = start if k == 0 else segs[k - 1][-1]
        t0, t1 = max(0.0, cur - i), min(1.0, end - i)
        if s[0] == "L":
            out.append(("L", p0 + t1 * (s[1] - p0)))
        else:
            out.append(("C",) + bezier_part(p0, s[1], s[2], s[3], t0, t1))
        cur = end
    if out:
        last = out[-1]
        out[-1] = last[:-1] + (qb,)
    return out


def simplify_prepared(start, segs, closed, prepared, tol):
    """A subpath: the start point and its segments ('L', p) / ('C', c1, c2, p) in Mercator metres, prepared: its
    polyline with corners (prepare_lines) and the tolerances along it (clearance_tolerances: arc, tols) -> (start,
    segments) with fewer points; a closed ring may start at another point (prepare_lines). Each run (corner to
    corner) keeps its original segments (exact, the parts of the segments at its ends cut out) when they have no
    more points than the simplified ones; the whole subpath keeps them when that has no more points and every run of
    it shared with another line kept them anyway (so a border two areas share is the same on both sides)."""
    if tol <= 0 or len(segs) < 2:
        return start, segs
    p, corner, closing, ring, _, start_kink, shared, pos, arc_c, tol_c = prepared
    orig = segs + [("L", start)] if closing else segs
    if len(p) < 3:
        return start, segs
    dense, idx = densify(p, tol)                   # the same step everywhere: a shared border, the same points
    cum = arc_length(dense)
    # The tolerance at each dense point: the smaller one of the two index points around it
    if len(arc_c) > 1:
        c = np.clip(np.searchsorted(arc_c, cum + 1e-9, side="right") - 1, 0, len(arc_c) - 1)
        tols = np.minimum(tol_c[c], tol_c[np.minimum(c + 1, len(arc_c) - 1)])
    else:
        tols = np.full(len(dense), float(tol_c[0]) if len(tol_c) else tol)
    out = []
    borders_kept = True                            # every run shared with another line has its original
    cut = np.nonzero(corner)[0]
    # A ring without corners: no kink at its start either
    smooth = False
    if ring and len(cut) == 2 and len(p) > 3:
        v1, v2 = p[0] - p[-2], p[1] - p[0]
        cos = float(v1 @ v2) / max(float(np.hypot(*v1) * np.hypot(*v2)), 1e-18)
        smooth = cos >= math.cos(math.radians(CORNER_DEG)) and not start_kink
    for a, b in zip(cut[:-1], cut[1:]):
        da, db = idx[a], idx[b] + 1
        run = (p[a:b + 1], dense[da:db], idx[a:b + 1] - da, tols[da:db], cum[da:db] - cum[da])
        if forward_first(run[0]):
            new = simplify_run(*run, smooth_ring=smooth)
        else:
            rev = reverse_run(*run)
            new = backwards(rev[0][0], simplify_run(*rev, smooth_ring=smooth))
        # The original when it has no more points: exact, and the same on both sides of a border two areas share
        # with the same segments (a shared run is cut at the same points on both sides)
        old = original_stretch(start, orig, pos[a], pos[b], p[a], p[b])
        if old and cost(old) <= cost(new):
            new = old
        elif shared[a + 1:b].all() if b > a + 1 else (shared[a] and shared[b]):
            borders_kept = False
        out.extend(new)
    if ring and out and out[-1][0] == "L":
        out.pop()                                  # z draws it
    # The whole original when it has no more points, if that changes no border shared with another line
    if borders_kept and cost(out) >= cost(segs):
        return start, segs
    return (p[0] if ring else start), out


def simplify_subpath(start, segs, closed, tol):
    """One subpath on its own (no other lines around): simplify_prepared with the tolerance tol everywhere."""
    if tol <= 0 or len(segs) < 2:
        return start, segs
    line = prepare_lines([polyline(start, segs, closed, tol)], [closed])[0]
    p = line[0]
    size = float(np.hypot(*(p.max(axis=0) - p.min(axis=0))))
    t = np.full(1, min(tol, SMALL_FRACTION * size))
    return simplify_prepared(start, segs, closed, line + (np.zeros(1), t), tol)
