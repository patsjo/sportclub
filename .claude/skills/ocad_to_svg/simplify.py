"""Fewer points in the paths of the SVG, without a visible change.

Every point of the result is at most `tol` (Mercator metres) from the original line, and the original line at most
`tol` from the result. The Bezier curves of OCAD are followed by points close together, so a subpath is a polyline
(a run). The run becomes a chain of straight segments and cubic Bezier curves between some of
its points, greedily from the start: from each point the piece that reaches furthest along the run,
  - a straight segment, when all the points between are within tol of it,
  - a cubic Bezier curve, fitted by least squares with free control points (Schneider's method with Newton
    reparameterisation), when it is within tol of all the points between and of the segments between them.
A corner can't be within tol of a smooth curve, so the pieces end at corners. Where two curves meet almost in line,
their tangents are made one (no kink) when both curves stay within tol.
The result replaces the subpath only when it has fewer points (a curve counts as three).
A small shape (a symbol, a dash) gets at most SMALL_FRACTION of its size as tolerance, so it keeps its form.
"""
import math

import numpy as np

EARTH_RADIUS = 6378137.0
# A shape smaller than tol / SMALL_FRACTION gets SMALL_FRACTION of its size (bounding box diagonal) as tolerance
SMALL_FRACTION = 0.05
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


def unit(v):
    ln = math.hypot(v[0], v[1])
    return None if ln < 1e-12 else v / ln


def curve_within(q, u, p0, c1, c2, p3, tol):
    """Is the curve within tol of the polyline q (dense, its parameters u) and q within tol of the curve: each point
    of q against its point on the curve, and the curve at a quarter, the middle and three quarters between two points
    against the segment between them."""
    if np.any(np.hypot(*(bezier(p0, c1, c2, p3, u) - q).T) > tol):
        return False
    a, b = q[:-1], q[1:]
    d = b - a
    l2 = np.maximum((d * d).sum(axis=1), 1e-18)
    du = u[1:] - u[:-1]
    for f in (0.25, 0.5, 0.75):
        m = bezier(p0, c1, c2, p3, u[:-1] + f * du)
        t = np.clip(((m - a) * d).sum(axis=1) / l2, 0.0, 1.0)
        if np.any(np.hypot(*(m - (a + t[:, None] * d)).T) > tol):
            return False
    return True


def fit_curve(q, cum, tol):
    """One cubic Bezier from q[0] to q[-1] within tol of the polyline q (dense: no segment longer than tol; cum its
    length up to each point), or None. Returns (c1, c2). The fit uses at most FIT_POINTS of the points, the check
    all of them."""
    p0, p3 = q[0], q[-1]
    chord = float(np.hypot(*(p3 - p0)))
    if chord < 1e-9 or len(q) < 3 or cum[-1] > 3 * chord:
        return None                               # a loop or a hairpin: not one curve
    u = cum / cum[-1]
    sel = None
    qs, us = q, u
    if len(q) > FIT_POINTS:
        sel = np.unique(np.linspace(0, len(q) - 1, FIT_POINTS).round().astype(int))
        qs, us = q[sel], u[sel]
    c1 = c2 = None
    for it in range(FIT_ROUNDS):
        c1, c2 = least_squares(qs, us, p0, p3)
        if it < FIT_ROUNDS - 1:
            nu, err = newton(qs, us, p0, c1, c2, p3)
            if err > GIVE_UP[it] * tol:
                return None                       # too far off to come within tol in the rounds left
            if nu is None:
                break
            us = nu
    if max(np.hypot(*(c1 - p0)), np.hypot(*(c2 - p3))) > 2 * chord:
        return None
    if np.any(np.hypot(*(bezier(p0, c1, c2, p3, us) - qs).T) > tol):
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


def least_squares(q, u, p0, p3):
    """The control points that bring the curve closest (least squares) to the points q at the parameters u."""
    mu = 1.0 - u
    b0, b1, b2, b3 = mu ** 3, 3 * mu * mu * u, 3 * mu * u * u, u ** 3
    r = q - b0[:, None] * p0 - b3[:, None] * p3
    a11, a12, a22 = float(b1 @ b1), float(b1 @ b2), float(b2 @ b2)
    det = a11 * a22 - a12 * a12
    if abs(det) <= 1e-9 * max(a11 * a22, 1e-30):
        return p0 + (p3 - p0) / 3, p3 - (p3 - p0) / 3      # too few points to tell: the chord, checked like any curve
    x1 = b1 @ r
    x2 = b2 @ r
    return (x1 * a22 - x2 * a12) / det, (a11 * x2 - a12 * x1) / det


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


def simplify_run(p, tol):
    """A polyline p (N x 2, Mercator metres) -> segments after p[0]: ('L', point) or ('C', c1, c2, point)."""
    n = len(p)
    if n < 3 or tol <= 0:
        return [("L", x) for x in p[1:]]
    size = float(np.hypot(*(p.max(axis=0) - p.min(axis=0))))
    tol = min(tol, SMALL_FRACTION * size)
    if tol <= 0:
        return [("L", x) for x in p[1:]]
    dense, idx = densify(p, tol)
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*(dense[1:] - dense[:-1]).T))])

    def piece(j, k):
        a, b = idx[j], idx[k] + 1
        return dense[a:b], cum[a:b] - cum[a]

    def line(j, k):
        return True if k == j + 1 or np.all(seg_dist(p[j + 1:k], p[j], p[k]) <= tol) else None

    def curve(j, k):
        return fit_curve(*piece(j, k), tol)

    last = n - 1
    pieces = []                                    # (j, k, None) straight, (j, k, (c1, c2)) curve
    j = 0
    gl = gc = 2
    while j < last:
        kl, _ = furthest(lambda k: line(j, k), j, last, j + 1, gl)
        kc, cc = (None, None)
        if j + 2 <= last:
            kc, cc = furthest(lambda k: curve(j, k), j, last, j + 2, gc)
        if kc is not None and kc > kl:
            gc = kc - j
            pieces.append((j, kc, cc))
            j = kc
        else:
            gl = kl - j
            pieces.append((j, kl, None))
            j = kl
    smooth_joins(piece, pieces, tol)
    return [("L", p[k]) if c is None else ("C", c[0], c[1], p[k]) for _, k, c in pieces]


def smooth_joins(piece, pieces, tol):
    """Where two curves meet at a small angle, turn both tangents to the mean direction (keeping their lengths), when
    both curves stay within tol. piece(j, k): the dense polyline from point j to k and its length up to each point."""
    cos_lim = math.cos(math.radians(SMOOTH_DEG))
    for i in range(len(pieces) - 1):
        (j0, k0, a), (j1, k1, b) = pieces[i], pieces[i + 1]
        if a is None or b is None:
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
        if check_curve(*qa, a2, tol) and check_curve(*qb, b2, tol):
            pieces[i] = (j0, k0, a2)
            pieces[i + 1] = (j1, k1, b2)


def check_curve(q, cum, c, tol):
    """Is the curve q[0] - c - q[-1] within tol of the dense polyline q (and q of the curve)."""
    p0, p3 = q[0], q[-1]
    u = cum / cum[-1]
    for _ in range(3):
        nu = newton(q, u, p0, c[0], c[1], p3)[0]
        if nu is None:
            break
        u = nu
    return curve_within(q, u, p0, c[0], c[1], p3, tol)


def sample_curve(p0, c1, c2, p3, step):
    """Points along a cubic Bezier (after p0, up to and with p3), no two further apart than about step."""
    poly = float(np.hypot(*(c1 - p0)) + np.hypot(*(c2 - c1)) + np.hypot(*(p3 - c2)))
    k = max(2, int(math.ceil(poly / step)))
    pts = bezier(p0, c1, c2, p3, np.arange(1, k + 1) / k)
    pts[-1] = p3
    return pts


def cost(segs):
    """The points of the segments: a curve has three."""
    return sum(3 if s[0] == "C" else 1 for s in segs)


def simplify_subpath(start, segs, closed, tol):
    """A subpath: the start point and its segments ('L', p) / ('C', c1, c2, p) in Mercator metres -> the same with
    fewer points. The Bezier curves of OCAD are followed by points (CURVE_STEP of tol apart), so a chain of short
    curves and straight segments can become one longer curve; the original is kept when that gives no fewer points.
    A closed subpath keeps its start point."""
    if tol <= 0 or len(segs) < 2:
        return segs
    closing = False
    if closed and segs and np.hypot(*(segs[-1][-1] - start)) > 1e-9:
        segs = segs + [("L", start)]               # the closing segment of z is part of the last run
        closing = True
    pts = [start[None, :]]
    cur = start
    for s in segs:
        if s[0] == "L":
            pts.append(s[1][None, :])
        else:
            pts.append(sample_curve(cur, s[1], s[2], s[3], CURVE_STEP * tol))
        cur = s[-1]
    out = simplify_run(np.vstack(pts), tol)
    if closing:
        if out and out[-1][0] == "L":
            out.pop()                              # z draws it
        segs = segs[:-1]
    return out if cost(out) < cost(segs) else segs
