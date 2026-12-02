"""Paper-space geometry helpers (units 1/100 mm, y up)."""
import bisect
import math

from ocd_reader import X_CTL1, X_CTL2, Y_HOLE


def split_parts(coords):
    """Split an OCAD coordinate list into parts at hole/part-start flags."""
    parts, cur = [], []
    for p in coords:
        if (p.fy & Y_HOLE) and cur and not p.ctl:
            parts.append(cur)
            cur = []
        cur.append(p)
    if cur:
        parts.append(cur)
    return parts


def bez(p0, c1, c2, p3, n):
    out = []
    for i in range(1, n + 1):
        t = i / n
        mt = 1 - t
        a, b, c, d = mt * mt * mt, 3 * mt * mt * t, 3 * mt * t * t, t * t * t
        out.append((a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0],
                    a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]))
    return out


def subpath(coords, closed=False):
    """OCAD points of one part -> (pts, closed) with pts = [(x, y, kind)], kind 0 = on-curve,
    1/2 = first/second Bezier control point. Malformed control points become plain points."""
    pts = []
    n = len(coords)
    i = 0
    while i < n:
        p = coords[i]
        if p.fx & X_CTL1 and i + 2 < n and pts and coords[i + 1].fx & X_CTL2 and not coords[i + 2].ctl:
            pts.append((p.x, p.y, 1))
            pts.append((coords[i + 1].x, coords[i + 1].y, 2))
            pts.append((coords[i + 2].x, coords[i + 2].y, 0))
            i += 3
            continue
        pts.append((p.x, p.y, 0))
        i += 1
    return pts, closed


class PL:
    """Flattened polyline of one part, with flags per vertex and per segment."""

    def __init__(self, coords, tol=15.0):
        pts, vf, sf = [], [], []
        n = len(coords)
        i = 0
        cur_sf = 0
        while i < n:
            p = coords[i]
            if not pts:
                pts.append((float(p.x), float(p.y)))
                vf.append(p.fy)
                cur_sf = (p.fx, p.fy)
                i += 1
                continue
            if p.fx & X_CTL1 and i + 2 < n and coords[i + 1].fx & X_CTL2 and not coords[i + 2].ctl:
                c1, c2, p3 = coords[i], coords[i + 1], coords[i + 2]
                p0 = pts[-1]
                ln = (math.dist(p0, (c1.x, c1.y)) + math.dist((c1.x, c1.y), (c2.x, c2.y))
                      + math.dist((c2.x, c2.y), (p3.x, p3.y)))
                k = max(2, min(96, int(ln / tol) + 1))
                seg = bez(p0, (c1.x, c1.y), (c2.x, c2.y), (p3.x, p3.y), k)
                for j, q in enumerate(seg):
                    last = j == len(seg) - 1
                    self._add(pts, vf, sf, q, p3.fy if last else 0, cur_sf)
                cur_sf = (p3.fx, p3.fy)
                i += 3
                continue
            if p.ctl:  # stray control point: treat as a normal point
                pass
            self._add(pts, vf, sf, (float(p.x), float(p.y)), p.fy, cur_sf)
            cur_sf = (p.fx, p.fy)
            i += 1
        self.p, self.vf, self.sf = pts, vf, sf
        cum = [0.0]
        for k in range(len(pts) - 1):
            cum.append(cum[-1] + math.dist(pts[k], pts[k + 1]))
        self.cum = cum
        self.L = cum[-1]
        self.closed = len(pts) > 2 and math.dist(pts[0], pts[-1]) < 0.5

    @staticmethod
    def _add(pts, vf, sf, q, vflag, segflag):
        if math.dist(pts[-1], q) < 1e-6:
            vf[-1] |= vflag
            return
        pts.append(q)
        vf.append(vflag)
        sf.append(segflag)

    def at(self, s):
        """(x, y, angle_rad) at arc length s."""
        cum, p = self.cum, self.p
        if len(p) < 2:
            return p[0][0], p[0][1], 0.0
        s = min(max(s, 0.0), self.L)
        k = min(max(bisect.bisect_right(cum, s) - 1, 0), len(p) - 2)
        seg = cum[k + 1] - cum[k]
        t = (s - cum[k]) / seg if seg > 0 else 0.0
        a, b = p[k], p[k + 1]
        return a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), math.atan2(b[1] - a[1], b[0] - a[0])

    def seg_angle(self, k):
        a, b = self.p[k], self.p[k + 1]
        return math.atan2(b[1] - a[1], b[0] - a[0])

    def sub(self, a, b):
        """Points of the polyline between arc lengths a < b."""
        cum, p = self.cum, self.p
        a = max(0.0, a)
        b = min(self.L, b)
        if b <= a:
            return []
        x, y, _ = self.at(a)
        out = [(x, y)]
        k0 = bisect.bisect_right(cum, a)
        k1 = bisect.bisect_left(cum, b)
        for k in range(k0, k1):
            out.append(p[k])
        x, y, _ = self.at(b)
        if math.dist(out[-1], (x, y)) > 1e-6:
            out.append((x, y))
        return out

    def split_points(self, mask):
        """Arc lengths of interior vertices whose flags match mask."""
        return [self.cum[k] for k in range(1, len(self.p) - 1) if self.vf[k] & mask]

    def ranges_without(self, test):
        """Arc-length ranges whose segments do not satisfy test(segflag)."""
        out = []
        start = None
        for k, f in enumerate(self.sf):
            if test(f):
                if start is not None:
                    out.append((start, self.cum[k]))
                    start = None
            elif start is None:
                start = self.cum[k]
        if start is not None:
            out.append((start, self.L))
        return out


def offset(pts, d, closed=False, miter_limit=4.0):
    """Offset a polyline by d to the left (y-up coordinates)."""
    n = len(pts)
    if n < 2:
        return []
    normals = []
    for k in range(n - 1):
        dx, dy = pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]
        ln = math.hypot(dx, dy) or 1e-9
        normals.append((-dy / ln, dx / ln))
    out = []

    def join(p, n1, n2):
        mx, my = n1[0] + n2[0], n1[1] + n2[1]
        ml = math.hypot(mx, my)
        if ml < 1e-9:
            return [(p[0] + d * n1[0], p[1] + d * n1[1]), (p[0] + d * n2[0], p[1] + d * n2[1])]
        mx, my = mx / ml, my / ml
        cos = mx * n1[0] + my * n1[1]
        if cos < 1.0 / miter_limit:
            return [(p[0] + d * n1[0], p[1] + d * n1[1]), (p[0] + d * n2[0], p[1] + d * n2[1])]
        m = d / cos
        return [(p[0] + m * mx, p[1] + m * my)]

    if closed:
        out.extend(join(pts[0], normals[-1], normals[0])[-1:])
    else:
        out.append((pts[0][0] + d * normals[0][0], pts[0][1] + d * normals[0][1]))
    for k in range(1, n - 1):
        out.extend(join(pts[k], normals[k - 1], normals[k]))
    if closed:
        out.extend(join(pts[0], normals[-1], normals[0])[:1])
    else:
        out.append((pts[-1][0] + d * normals[-1][0], pts[-1][1] + d * normals[-1][1]))
    return out


def rnd(x):
    return math.floor(x + 0.5)


def section_pattern(s0, P, E, M, G, SG, EG):
    """OCAD dash layout of one section [s0, s0+P].

    A section is: end segment E, then n main segments M, then end segment E, with a
    main gap G between all segments. n is rounded to the nearest whole number, gaps
    keep their length and E and M are scaled to fit. A secondary gap SG splits each
    main segment in the middle, the end gap EG each end segment. Primary symbols sit
    on the segment boundaries (centre of each main gap), secondary symbols in the
    middle of each main segment. Verified against OCAD 2020's own SVG export.

    Returns (dashes, prim_positions, sec_positions) or None if the section is too short.
    """
    if M <= 0:
        return None
    n = rnd((P - 2 * E - G) / (M + G))
    if n < 0:
        return None
    tot = 2 * E + n * M
    if tot <= 0:
        return None
    f = (P - (n + 1) * G) / tot
    if f <= 0:
        return None
    dashes, prim, sec = [], [], []
    pos = s0

    def seg(length, gap):
        nonlocal pos
        if length <= 0:
            return
        if 0 < gap < length:
            h = (length - gap) / 2
            dashes.append((pos, pos + h))
            dashes.append((pos + h + gap, pos + length))
        elif gap <= 0:
            dashes.append((pos, pos + length))
        pos += length

    seg(f * E, EG)
    for _ in range(n):
        prim.append(pos + G / 2)
        pos += G
        sec.append(pos + f * M / 2)
        seg(f * M, SG)
    prim.append(pos + G / 2)
    pos += G
    seg(f * E, EG)
    return dashes, prim, sec


def line_pattern(pl, E, M, G, SG, EG, split_mask, a0=0.0, a1=None):
    """Dash pieces and symbol positions for a whole part, split into sections at
    vertices matching split_mask (corner points). Returns (pieces, prim, sec, dashed)
    where each piece is a list of (a, b) arc-length ranges to join."""
    if a1 is None:
        a1 = pl.L
    cuts = [a0] + [s for s in pl.split_points(split_mask) if a0 < s < a1] + [a1]
    dashes, prim, sec = [], [], []
    for s0, s1 in zip(cuts[:-1], cuts[1:]):
        r = section_pattern(s0, s1 - s0, E, M, G, SG, EG)
        if r is None:
            dashes.append((s0, s1))
            continue
        d, p, s = r
        dashes.extend(d)
        prim.extend(p)
        sec.extend(s)
    # merge dashes that touch (across corner points)
    pieces = []
    for a, b in dashes:
        if b - a <= 1e-6:
            continue
        if pieces and abs(pieces[-1][-1][1] - a) < 1e-6:
            pieces[-1][-1] = (pieces[-1][-1][0], b)
        else:
            pieces.append([(a, b)])
    if pl.closed and a0 == 0 and a1 == pl.L and len(pieces) > 1:
        if abs(pieces[0][0][0]) < 1e-6 and abs(pieces[-1][-1][1] - pl.L) < 1e-6:
            last = pieces.pop()
            pieces[0] = last + pieces[0]
    return pieces, prim, sec


def pieces_points(pl, piece):
    pts = []
    for a, b in piece:
        q = pl.sub(a, b)
        if pts and q and math.dist(pts[-1], q[0]) < 1e-6:
            q = q[1:]
        pts.extend(q)
    return pts


def intersect_ranges(ranges, piece):
    """Intersect a piece (list of ranges) with visible ranges -> list of pieces."""
    out = []
    for a, b in piece:
        for c, d in ranges:
            lo, hi = max(a, c), min(b, d)
            if hi - lo > 1e-6:
                if out and abs(out[-1][-1][1] - lo) < 1e-6:
                    out[-1].append((lo, hi))
                else:
                    out.append([(lo, hi)])
    return out


def point_in_poly_many(xs, ys, rings):
    """Even-odd point-in-polygon for numpy arrays xs, ys against flattened rings."""
    import numpy as np
    inside = np.zeros(xs.shape, dtype=bool)
    for ring in rings:
        r = np.asarray(ring, dtype=float)
        if len(r) < 3:
            continue
        x1, y1 = r[:, 0], r[:, 1]
        x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
        for k in range(len(r)):
            ya, yb = y1[k], y2[k]
            cond = (ya > ys) != (yb > ys)
            if not cond.any():
                continue
            xa, xb = x1[k], x2[k]
            xint = xa + (ys - ya) * (xb - xa) / ((yb - ya) if yb != ya else 1e-12)
            inside ^= cond & (xs < xint)
    return inside


def dist_to_rings(xs, ys, rings):
    import numpy as np
    best = np.full(xs.shape, np.inf)
    for ring in rings:
        r = np.asarray(ring, dtype=float)
        for k in range(len(r) - 1):
            ax, ay = r[k]
            bx, by = r[k + 1]
            dx, dy = bx - ax, by - ay
            l2 = dx * dx + dy * dy or 1e-12
            t = np.clip(((xs - ax) * dx + (ys - ay) * dy) / l2, 0, 1)
            d = np.hypot(xs - (ax + t * dx), ys - (ay + t * dy))
            best = np.minimum(best, d)
    return best
