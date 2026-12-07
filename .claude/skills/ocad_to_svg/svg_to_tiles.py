"""Cut the SVG maps of ocad_to_svg into vector tiles for the PDF map export of sportclub.

usage: python svg_to_tiles.py [svg files ...] [--src DIR] [--dst DIR] [--zoom 15]

Every SVG in --src (default: the folder 'svg' of .claude/skills/map_paths.py) is cut into the tiles of one zoom level (default 15: a tile
is 1 223 Mercator metres, about 0.7 km on the ground at 56 N) in the same {z}/{x}/{y} structure as the PNG tiles:
<dst>/<z>/<x>/<y>.mxv, dst default svg in the folder 'tiles' of map_paths (next to the zoom levels of the PNG
tiles). The server reads
only the tiles a PDF page needs (php/include/mapExport.php, mapExportDrawVectors).

A tile file (.mxv) is zlib compressed text: one line of JSON, a newline, then the PDF content operators.
  JSON: v (1), z, x, y, size (metres), full (the vector maps cover the whole tile), cover (when not full: the
        rings of the covered part, tile metres [x0, y0, x1, y1, ...], even-odd), cells (16 hex digits: the 8 x 8
        cells, the PNG tiles 3 zoom levels down, that the cover holds completely, a byte per row from the top, the
        highest bit left; the server doesn't read those PNG tiles), maps (the names),
        patterns (id => w, h: the cell in pattern space, m: matrix pattern space -> absolute EPSG:3857 with
        y = -northing, ops: the PDF operators of one cell)
  The operators are in tile metres, x right and y down from the upper left corner of the tile. They contain two
  kinds of placeholders the server replaces with the names of the page resources:
    /@P:<id>@   a pattern (use: /Pattern cs /@P:id@ scn)
    /@G:<a>@    a graphic state with fill and stroke opacity a (use: /@G:0.75@ gs)
index.json: the maps in drawing order and files: [x, y, kB, covered cells 0-64, covered percent 0-100] of every
tile (the web estimates the size of a PDF page and how much of it is vector graphics from it, CONFIG).
Where vector maps overlap, the newer map (the date in the name, a later date wins; then the larger scale) is drawn
over the older one, and the older is clipped away under the cover of the newer one.
"""
import argparse
import glob
import io
import json
import math
import os
import re
import shutil
import sys
import time
import xml.etree.ElementTree as ET
import zlib

import numpy as np

HALF_WORLD = math.pi * 6378137.0
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import map_paths  # noqa: E402  (.claude/skills/map_paths.py, the folders of this computer)
NS = "{http://www.w3.org/2000/svg}"
KAPPA = 0.5522847498
COVER_RES = 4.0        # metres per pixel of the cover mask
CELLS = 8              # cells across a tile in "cells" (the PNG tiles 3 zoom levels down)
FOOT_RES = 2.0         # metres per pixel of the footprint from the map's PNG
COVER_CLOSE = 8        # pixels: gaps closed in the cover (32 m)
COVER_MARGIN = 0       # pixels: the cover goes this far outside the ink (the map is clipped to its cover)


def num(v):
    s = "%.2f" % v
    s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def num1(v):
    """A coordinate of the map: 0.1 m (0.01 mm on the paper at 1:10 000, 0.025 mm at 1:4000), the PDF is smaller."""
    s = "%.1f" % v
    s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def num6(v):
    s = "%.6f" % v
    s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def rgb(hexcol):
    h = hexcol.lstrip("#")
    return "%s %s %s" % tuple(num6(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


TOKEN = re.compile(r"[MmLlCcZz]|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?")


def parse_d(d, ox, oy):
    """Path data of ocad_to_svg (M, l, c, z, or M L C Z) -> subpaths in absolute coordinates.
    Each subpath: (array of points, list of segment kinds 'M','L','C'(3 points),'Z')."""
    toks = TOKEN.findall(d)
    subs = []
    pts = []
    kinds = []
    i = 0
    n = len(toks)
    cx = cy = 0.0
    cmd = None
    while i < n:
        t = toks[i]
        if t.isalpha():
            cmd = t
            i += 1
            if cmd in "Zz":
                kinds.append("Z")
                if pts:
                    cx, cy = pts[0]
            continue
        if cmd == "M":
            if pts:
                subs.append((pts, kinds))
            cx, cy = float(toks[i]), float(toks[i + 1])
            pts, kinds = [(cx, cy)], ["M"]
            i += 2
            cmd = "L"
        elif cmd in ("l", "L"):
            x, y = float(toks[i]), float(toks[i + 1])
            if cmd == "l":
                x, y = cx + x, cy + y
            pts.append((x, y))
            kinds.append("L")
            cx, cy = x, y
            i += 2
        elif cmd in ("c", "C"):
            v = [float(t) for t in toks[i:i + 6]]
            if cmd == "c":
                v = [cx + v[0], cy + v[1], cx + v[2], cy + v[3], cx + v[4], cy + v[5]]
            pts.extend([(v[0], v[1]), (v[2], v[3]), (v[4], v[5])])
            kinds.append("C")
            cx, cy = v[4], v[5]
            i += 6
        else:
            i += 1
    if pts:
        subs.append((pts, kinds))
    out = []
    for pts, kinds in subs:
        a = np.array(pts, dtype=float)
        a[:, 0] += ox
        a[:, 1] += oy
        out.append((a, kinds))
    return out


def path_ops(a, kinds, dx, dy):
    """A subpath as PDF path operators, shifted by (dx, dy)."""
    xs = a[:, 0] - dx
    ys = a[:, 1] - dy
    out = []
    j = 0
    for k in kinds:
        if k == "M":
            out.append("%s %s m" % (num1(xs[j]), num1(ys[j])))
            j += 1
        elif k == "L":
            out.append("%s %s l" % (num1(xs[j]), num1(ys[j])))
            j += 1
        elif k == "C":
            out.append("%s %s %s %s %s %s c" % (num1(xs[j]), num1(ys[j]), num1(xs[j + 1]), num1(ys[j + 1]),
                                              num1(xs[j + 2]), num1(ys[j + 2])))
            j += 3
        else:
            out.append("h")
    return "\n".join(out)


def ellipse_ops(cx, cy, r):
    k = KAPPA * r
    return ("%s %s m\n%s %s %s %s %s %s c\n%s %s %s %s %s %s c\n%s %s %s %s %s %s c\n%s %s %s %s %s %s c\nh"
            % (num1(cx + r), num1(cy),
               num1(cx + r), num1(cy + k), num1(cx + k), num1(cy + r), num1(cx), num1(cy + r),
               num1(cx - k), num1(cy + r), num1(cx - r), num1(cy + k), num1(cx - r), num1(cy),
               num1(cx - r), num1(cy - k), num1(cx - k), num1(cy - r), num1(cx), num1(cy - r),
               num1(cx + k), num1(cy - r), num1(cx + r), num1(cy - k), num1(cx + r), num1(cy)))


CAPS = {"butt": 0, "round": 1, "square": 2}
JOINS = {"miter": 0, "round": 1, "bevel": 2}


# ---------------------------------------------------------------- patterns
def pattern_def(el, ox, oy):
    """An SVG <pattern> of ocad_to_svg -> dict(w, h, m, ops) in pattern space."""
    w = float(el.get("width"))
    h = float(el.get("height"))
    m = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?", el.get("patternTransform"))]
    # the content of the svg is in a group translated by the origin
    m[4] += ox
    m[5] += oy
    ops = []
    for g in el:
        fill = g.get("fill")
        stroke = g.get("stroke")
        if fill and fill.startswith("#"):
            ops.append(rgb(fill) + " rg")
        if stroke and stroke.startswith("#"):
            ops.append(rgb(stroke) + " RG")
        for c in g:
            tag = c.tag.replace(NS, "")
            if tag == "rect":
                ops.append("%s %s %s %s re f" % (num6(float(c.get("x"))), num6(float(c.get("y"))),
                                                  num6(float(c.get("width"))), num6(float(c.get("height")))))
            elif tag == "circle":
                cx, cy, r = float(c.get("cx")), float(c.get("cy")), float(c.get("r"))
                if c.get("fill") == "none":
                    ops.append("%s w\n%s\nS" % (num6(float(c.get("stroke-width", "0"))), ellipse_ops(cx, cy, r)))
                else:
                    ops.append(ellipse_ops(cx, cy, r) + "\nf")
            elif tag == "path":
                # all subpaths of the path at once: the holes (even-odd, as the SVG)
                p = "\n".join(path_ops(a, kinds, 0, 0) for a, kinds in parse_d(c.get("d"), 0, 0))
                if c.get("fill") == "none":
                    ops.append("%s w %d J %d j\n%s\nS" % (num6(float(c.get("stroke-width", "0"))),
                                                         CAPS.get(c.get("stroke-linecap", "butt"), 0),
                                                         JOINS.get(c.get("stroke-linejoin", "miter"), 0), p))
                else:
                    ops.append(p + "\nf*")
    return {"w": w, "h": h, "m": m, "ops": "\n".join(ops)}


# ---------------------------------------------------------------- one map
class MapSvg:
    def __init__(self, path):
        self.path = path
        self.name = os.path.splitext(os.path.basename(path))[0]
        tree = ET.parse(path)
        root = tree.getroot()
        self.viewbox = [float(v) for v in root.get("viewBox").split()]
        meta = root.find(NS + "metadata")
        self.meta = json.loads(meta.text) if meta is not None and meta.text else {}
        self.scale = float(root.get("data-scale", self.meta.get("map_scale", 15000)))
        mp = root.find(NS + "g[@id='map']")
        tr = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", mp.get("transform", "translate(0 0)"))]
        self.ox, self.oy = tr[0], tr[1] if len(tr) > 1 else 0.0
        self.patterns = {}
        defs = root.find(NS + "defs")
        if defs is not None:
            for p in defs:
                pid = "%s|%s" % (self.key(), p.get("id"))
                self.patterns[p.get("id")] = (pid, pattern_def(p, self.ox, self.oy))
        self.groups = list(mp)
        # Over the lower purple of the course (ocad_to_svg, overprint.py): bit 1 on a forest map, 2 on a sprint map,
        # None when an SVG made before doesn't tell (then the tiles of the map have no markers)
        flags = [g.get("data-overprint") for g in self.groups]
        self.overprint = [int(f) for f in flags] if flags and all(f is not None and f.isdigit() for f in flags) else None

    def key(self):
        return re.sub(r"[^A-Za-z0-9]+", "_", self.name)[:40]

    def date(self):
        """The newest date in the name: (yyyymmdd) for ordering."""
        best = 0
        for m in re.finditer(r"(19|20)\d\d([-_. ]?)(\d\d)\2(\d\d)", self.name):
            v = int(re.sub(r"\D", "", m.group(0)))
            if 19000101 <= v <= 20991231:
                best = max(best, v)
        if not best:
            ys = [int(y) for y in re.findall(r"(?<!\d)((?:19|20)\d\d)(?!\d)", self.name)]
            best = max(ys) * 10000 + 101 if ys else 0
        return best

    def items(self):
        """Yield (colour group index, colour/opacity info, kind, style, geometry) in drawing order."""
        ox, oy = self.ox, self.oy
        for gi, g in enumerate(self.groups):
            op = float(g.get("opacity", "1"))
            for c in g:
                tag = c.tag.replace(NS, "")
                if tag == "g":
                    fill = c.get("fill")
                    stroke = c.get("stroke")
                    if fill and fill != "none":
                        for e in c:
                            et = e.tag.replace(NS, "")
                            if et == "path":
                                # one object: all its subpaths in one fill, so its holes stay holes
                                yield gi, op, "fill", fill, parse_d(e.get("d"), ox, oy)
                            elif et == "circle":
                                yield gi, op, "dot", fill, (float(e.get("cx")) + ox, float(e.get("cy")) + oy,
                                                           float(e.get("r")))
                    elif stroke:
                        w = float(c.get("stroke-width"))
                        for e in c:
                            yield gi, op, "ring", (stroke, w), (float(e.get("cx")) + ox, float(e.get("cy")) + oy,
                                                               float(e.get("r")))
                elif tag == "path":
                    fill = c.get("fill")
                    if fill and fill.startswith("url("):
                        pid = fill[5:-1]
                        subs = parse_d(c.get("d"), ox, oy)
                        yield gi, op, "pattern", self.patterns[pid][0], subs
                    elif c.get("stroke"):
                        style = (c.get("stroke"), float(c.get("stroke-width")), c.get("stroke-linecap", "butt"),
                                 c.get("stroke-linejoin", "miter"))
                        for a, kinds in parse_d(c.get("d"), ox, oy):
                            yield gi, op, "stroke", style, (a, kinds)
                    elif fill and fill != "none":
                        yield gi, op, "fill", fill, parse_d(c.get("d"), ox, oy)

    def footprint(self, sources):
        """Where the map is in the PNG tiles: the opaque part of its PNG made by ocad_to_qgis in the map sources folder
        (surroundings and the exclude polygons cut away), so the vector map ends exactly where the PNG tiles have it.
        A map that map_on_map laid on a base map (Backup/<base>.layers.txt) has no PNG of its own: there it is where
        the composite differs from the base. Returns (mask, x0, y0, res, what, the PNG of its QGIS layer) or None."""
        from PIL import Image
        from scipy import ndimage
        Image.MAX_IMAGE_PIXELS = None
        own = os.path.join(sources, self.name + ".png")
        if os.path.isfile(own) and os.path.isfile(own[:-4] + ".pgw"):
            a, left, top, px = read_png_alpha(own)
            if a is not None and not a.all():
                return downsample(a, left, top, px) + (os.path.basename(own), own)
        for layers in glob.glob(os.path.join(sources, "Backup", "*.layers.txt")):
            names = [l.strip() for l in open(layers, encoding="utf-8") if l.strip() and not l.startswith("#")]
            if self.name + ".png" not in names:
                continue
            base = os.path.basename(layers)[:-len(".layers.txt")]
            comp_png = os.path.join(sources, base + ".png")
            base_png = os.path.join(sources, "Backup", base + ".base.png")
            if not (os.path.isfile(comp_png) and os.path.isfile(base_png)):
                continue
            # only the part of the composite over this map (its SVG, a little larger)
            vx, vy, vw, vh = self.viewbox
            comp, cl, ct, cpx = read_png_rgba(comp_png, (vx - 50, vy - 50, vx + vw + 50, vy + vh + 50))
            if comp is None:
                continue
            bas, bl, bt, bpx = read_png_rgba(base_png, (cl, ct, cl + comp.shape[1] * cpx, ct + comp.shape[0] * cpx))
            if bas is None or abs(cpx - bpx) > 1e-6 or comp.shape != bas.shape or abs(cl - bl) > cpx / 2 \
                    or abs(ct - bt) > cpx / 2:
                continue
            m = (comp[..., 3] > 0) & (comp != bas).any(axis=2)
            st = ndimage.generate_binary_structure(2, 1)
            m = ndimage.binary_closing(m, st, iterations=3)
            m = ndimage.binary_fill_holes(m) & (comp[..., 3] > 0)
            return downsample(m, cl, ct, cpx) + ("%s (map_on_map over %s)" % (os.path.basename(comp_png), base),
                                                 comp_png)
        return None

    def cover_mask(self):
        """Where the map is: alpha of the map at COVER_RES, gaps closed, holes filled, a small margin."""
        import resvg_py
        from PIL import Image
        from scipy import ndimage
        vx, vy, vw, vh = self.viewbox
        pad = COVER_CLOSE + COVER_MARGIN + 2
        W = int(math.ceil(vw / COVER_RES)) + 2 * pad
        H = int(math.ceil(vh / COVER_RES)) + 2 * pad
        x0, y0 = vx - pad * COVER_RES, vy - pad * COVER_RES
        s = open(self.path, encoding="utf-8").read()
        s = re.sub(r'viewBox="[^"]*"', 'viewBox="%f %f %f %f"' % (x0, y0, W * COVER_RES, H * COVER_RES), s, count=1)
        s = re.sub(r'(<svg[^>]*?) width="[^"]*" height="[^"]*"', r'\1 width="%d" height="%d"' % (W, H), s, count=1)
        png = resvg_py.svg_to_bytes(svg_string=s, dpi=96.0)
        alpha = np.asarray(Image.open(io.BytesIO(bytes(png))).getchannel("A")) > 0
        st = ndimage.generate_binary_structure(2, 1)
        m = ndimage.binary_dilation(alpha, st, iterations=COVER_CLOSE)
        m = ndimage.binary_erosion(m, st, iterations=COVER_CLOSE, border_value=0)
        m = ndimage.binary_fill_holes(m)
        m = ndimage.binary_dilation(m, st, iterations=COVER_MARGIN) | alpha
        return m, x0, y0


def qgis_layers(project, sources):
    """The PNG maps of the QGIS project that are shown in the PNG tiles, the top one first: the raster layers that
    are checked (and their groups) with a PNG at the top level of the map sources folder (not RedOnly, which only
    shows when zoomed out). Normalised paths."""
    import zipfile
    if project.lower().endswith(".qgz"):
        with zipfile.ZipFile(project) as z:
            text = z.read([n for n in z.namelist() if n.endswith(".qgs")][0])
    else:
        text = open(project, "rb").read()
    root = ET.fromstring(text)
    home = os.path.dirname(os.path.abspath(project))
    top = os.path.normcase(os.path.abspath(sources))
    out = []

    def walk(node):
        for c in node:
            if c.get("checked") == "Qt::Unchecked":
                continue
            if c.tag == "layer-tree-group":
                walk(c)
            elif c.tag == "layer-tree-layer":
                src = (c.get("source") or "").split("|")[0]
                if not src.lower().endswith(".png"):
                    continue
                path = os.path.normcase(os.path.abspath(os.path.join(home, src)))
                if os.path.dirname(path) == top and os.path.isfile(path):
                    out.append(path)
    tree = root.find("layer-tree-group")
    if tree is not None:
        walk(tree)
    return out


def png_overlaps(png, bounds):
    """Does the georeferenced PNG overlap the bounds (x0, y0, x1, y1, SVG coordinates)?"""
    from PIL import Image
    wf = read_world_file(png)
    if wf is None:
        return False
    left, top, px = wf
    with Image.open(png) as im:
        w, h = im.size
    return left < bounds[2] and left + w * px > bounds[0] and top < bounds[3] and top + h * px > bounds[1]


def read_world_file(png):
    """(left, top, pixel size) in SVG coordinates (y = -northing) from the .pgw next to the png."""
    a, _, _, e, c, f = [float(v) for v in open(os.path.splitext(png)[0] + ".pgw").read().split()[:6]]
    if abs(a + e) > a * 1e-6:
        return None
    return c - a / 2, -(f + a / 2), a


def read_png_alpha(png):
    """The alpha of a georeferenced PNG > 0, with (left, top, pixel size) in SVG coordinates."""
    from PIL import Image
    wf = read_world_file(png)
    if wf is None:
        return None, 0, 0, 0
    im = Image.open(png)
    if im.mode not in ("RGBA", "LA", "PA") and "transparency" not in im.info:
        return None, 0, 0, 0
    a = np.asarray(im.convert("RGBA").getchannel("A")) > 0
    im.close()
    return (a,) + wf


def read_png_rgba(png, box):
    """The part of a georeferenced PNG in box (x0, y0, x1, y1, SVG coordinates) as RGBA, with its left, top, pixel."""
    from PIL import Image
    wf = read_world_file(png)
    if wf is None:
        return None, 0, 0, 0
    left, top, px = wf
    im = Image.open(png)
    c0 = max(0, int((box[0] - left) // px))
    r0 = max(0, int((box[1] - top) // px))
    c1 = min(im.width, int(math.ceil((box[2] - left) / px)))
    r1 = min(im.height, int(math.ceil((box[3] - top) / px)))
    part = np.asarray(im.convert("RGBA").crop((c0, r0, c1, r1)))
    im.close()
    return part, left + c0 * px, top + r0 * px, px


def downsample(mask, left, top, px):
    """A mask to about FOOT_RES per pixel: a pixel is set when any pixel under it is."""
    k = max(1, int(round(FOOT_RES / px)))
    H, W = mask.shape
    m = np.zeros(((H + k - 1) // k * k, (W + k - 1) // k * k), bool)
    m[:H, :W] = mask
    m = m.reshape(m.shape[0] // k, k, m.shape[1] // k, k).any(axis=(1, 3))
    return m, left, top, px * k


def cover_polygon(mask, x0, y0, res):
    """Mask -> shapely (multi)polygon in absolute coordinates (row runs merged)."""
    from shapely.geometry import box
    from shapely.ops import unary_union
    boxes = []
    H, W = mask.shape
    # merge equal runs of consecutive rows into taller boxes
    open_runs = {}
    def runs(row):
        r = np.flatnonzero(np.diff(np.concatenate(([0], row.astype(np.int8), [0]))))
        return list(zip(r[0::2], r[1::2]))
    for y in range(H + 1):
        cur = set(runs(mask[y])) if y < H else set()
        for run in list(open_runs):
            if run not in cur:
                ys = open_runs.pop(run)
                boxes.append(box(x0 + run[0] * res, y0 + ys * res, x0 + run[1] * res, y0 + y * res))
        for run in cur:
            if run not in open_runs:
                open_runs[run] = y
    return unary_union(boxes).simplify(res * 0.75)


def rings_of(geom, dx, dy):
    """Exterior and interior rings of a (multi)polygon as flat lists in tile metres."""
    out = []
    polys = [geom] if geom.geom_type == "Polygon" else [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    for p in polys:
        for ring in [p.exterior] + list(p.interiors):
            cs = list(ring.coords)[:-1]
            if len(cs) >= 3:
                flat = []
                for x, y in cs:
                    flat += [round(x - dx, 2), round(y - dy, 2)]
                out.append(flat)
    return out


def rings_ops(rings):
    out = []
    for r in rings:
        out.append("%s %s m" % (num(r[0]), num(r[1])))
        for i in range(2, len(r), 2):
            out.append("%s %s l" % (num(r[i]), num(r[i + 1])))
        out.append("h")
    return "\n".join(out)


# ---------------------------------------------------------------- tiles
class Tiler:
    def __init__(self, zoom):
        self.zoom = zoom
        self.size = 2 * HALF_WORLD / 2 ** zoom
        self.tiles = {}      # (x, y) -> {map key: list of op strings}
        self.patterns = {}   # (x, y) -> set of pattern ids
        self.pattern_defs = {}
        self.layered = set()   # the maps with the markers of their colours

    def tile_range(self, x0, y0, x1, y1):
        s = self.size
        return (int(math.floor((x0 + HALF_WORLD) / s)), int(math.floor((y0 + HALF_WORLD) / s)),
                int(math.floor((x1 + HALF_WORLD) / s)), int(math.floor((y1 + HALF_WORLD) / s)))

    def origin(self, tx, ty):
        """Upper left corner of the tile in absolute svg coordinates (x, y = -northing)."""
        return tx * self.size - HALF_WORLD, ty * self.size - HALF_WORLD

    def add_map(self, m, mkey):
        """Collect the operators of the map per tile, in drawing order."""
        state = {}   # (tx, ty) -> dict(ops list, current colour group, open stroke batch...)
        n = 0
        for gi, op, kind, style, geom in m.items():
            n += 1
            if kind == "stroke":
                a = geom[0]
                pad = style[1] / 2
                bx0, by0 = a[:, 0].min() - pad, a[:, 1].min() - pad
                bx1, by1 = a[:, 0].max() + pad, a[:, 1].max() + pad
            elif kind in ("dot", "ring"):
                cx, cy, r = geom
                pad = r + (style[1] / 2 if kind == "ring" else 0)
                bx0, by0, bx1, by1 = cx - pad, cy - pad, cx + pad, cy + pad
            else:  # fill, pattern: all subpaths of one object
                if not geom:
                    continue
                xs = np.concatenate([a[:, 0] for a, _ in geom])
                ys = np.concatenate([a[:, 1] for a, _ in geom])
                bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max(), ys.max()
            tx0, ty0, tx1, ty1 = self.tile_range(bx0, by0, bx1, by1)
            for tx in range(tx0, tx1 + 1):
                for ty in range(ty0, ty1 + 1):
                    st = state.get((tx, ty))
                    if st is None:
                        st = state[(tx, ty)] = {"ops": [], "group": None, "batch": None, "batch_ops": []}
                    self.emit(st, tx, ty, gi, op, kind, style, geom, m.overprint)
        for (tx, ty), st in state.items():
            self.flush(st)
            if st["group"] is not None and st.get("opacity", 1) < 0.999:
                st["ops"].append("Q")
            if m.overprint is not None:
                st["ops"].append("%@E")
            self.tiles.setdefault((tx, ty), {})[mkey] = "\n".join(st["ops"])
        if m.overprint is not None:
            self.layered.add(mkey)
        return n

    def flush(self, st):
        b = st["batch"]
        if b is not None and st["batch_ops"]:
            kind, style = b
            if kind == "stroke":
                col, w, cap, join = style
                st["ops"].append("%s RG %s w %d J %d j" % (rgb(col), num(w), CAPS.get(cap, 0), JOINS.get(join, 0)))
                st["ops"].append("\n".join(st["batch_ops"]))
                st["ops"].append("S")
            elif kind == "dot":
                st["ops"].append("%s rg" % rgb(style))
                st["ops"].append("\n".join(st["batch_ops"]))
                st["ops"].append("f")
            elif kind == "ring":
                col, w = style
                st["ops"].append("%s RG %s w" % (rgb(col), num(w)))
                st["ops"].append("\n".join(st["batch_ops"]))
                st["ops"].append("S")
        st["batch"] = None
        st["batch_ops"] = []

    def emit(self, st, tx, ty, gi, op, kind, style, geom, overprint=None):
        dx, dy = self.origin(tx, ty)
        if st["group"] != gi:
            self.flush(st)
            if st["group"] is not None and st.get("opacity", 1) < 0.999:
                st["ops"].append("Q")
            st["group"] = gi
            if overprint is not None:
                # A colour begins (a PDF comment): the server draws the colours over the lower purple after the course
                st["ops"].append("%@L:" + str(overprint[gi]))
            st["opacity"] = op
            if op < 0.999:
                st["ops"].append("q /@G:%s@ gs" % num6(op))
        if kind in ("stroke", "dot", "ring"):
            if st["batch"] != (kind, style):
                self.flush(st)
                st["batch"] = (kind, style)
            if kind == "stroke":
                st["batch_ops"].append(path_ops(geom[0], geom[1], dx, dy))
            else:
                cx, cy, r = geom
                st["batch_ops"].append(ellipse_ops(cx - dx, cy - dy, r))
            return
        self.flush(st)
        if kind == "fill":
            st["ops"].append("%s rg\n%s\nf*" % (rgb(style), "\n".join(path_ops(a, k, dx, dy) for a, k in geom)))
        elif kind == "pattern":
            self.patterns.setdefault((tx, ty), set()).add(style)
            st["ops"].append("/Pattern cs /@P:%s@ scn\n%s\nf*" % (style, "\n".join(path_ops(a, k, dx, dy) for a, k in geom)))


def cover_cells(cov, ox, oy, size, full):
    """The 8 x 8 cells of the tile (the PNG tiles 3 zoom levels down) that the cover holds completely: 16 hex digits,
    a byte per row from the top, the highest bit is the left cell. The server doesn't read the PNG tiles there."""
    if full:
        return "f" * 16
    from shapely.geometry import box
    from shapely.prepared import prep
    p = prep(cov)
    c = size / CELLS
    rows = []
    for r in range(CELLS):
        bits = 0
        for col in range(CELLS):
            # a hair smaller, the cover rings are rounded to cm
            if p.contains(box(ox + col * c + 0.05, oy + r * c + 0.05, ox + (col + 1) * c - 0.05, oy + (r + 1) * c - 0.05)):
                bits |= 0x80 >> col
        rows.append("%02x" % bits)
    return "".join(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("svgs", nargs="*")
    ap.add_argument("--src", help="default: the folder 'svg' of map_paths")
    ap.add_argument("--dst", help="default: svg in the folder 'tiles' of map_paths")
    ap.add_argument("--zoom", type=int, default=15)
    a = ap.parse_args()
    if a.src is None and not a.svgs:
        a.src = map_paths.require("svg")
    if a.dst is None:
        a.dst = os.path.join(map_paths.require("tiles"), "svg")
    files = a.svgs or sorted(glob.glob(os.path.join(a.src, "*.svg")))
    if not files:
        sys.exit("no SVG maps found")
    t0 = time.time()
    maps = [MapSvg(f) for f in files]
    tiler = Tiler(a.zoom)
    from shapely.geometry import box
    from shapely.ops import unary_union
    sources = map_paths.require("mapSources")
    # The layers of the QGIS project the PNG tiles are made from, the top one first
    layers = qgis_layers(map_paths.require("qgisProject"), sources)
    covers, layer_of, what_of, own_layers = {}, {}, {}, set()
    for m in maps:
        # Where the map is: the footprint of its PNG (as the PNG tiles have it), else its own ink
        k = m.key()
        fp = m.footprint(sources)
        if fp is not None:
            mask, x0, y0, res, what_of[k], png = fp
            covers[k] = cover_polygon(mask, x0, y0, res)
            del mask
            layer_of[k] = os.path.normcase(os.path.abspath(png))
            if os.path.basename(png) == m.name + ".png":
                own_layers.add(layer_of[k])
        else:
            mask, x0, y0 = m.cover_mask()
            covers[k] = cover_polygon(mask, x0, y0, COVER_RES)
            what_of[k] = "NO PNG in %s, the cover is the ink of the map (not cut as in the PNG tiles)" % sources
            layer_of[k] = None
        if layer_of[k] not in layers:
            what_of[k] += ", NOT in the QGIS project (drawn under the maps that are, by the date in the name)"

    # The drawing order of the QGIS project (bottom first), the maps that aren't in it under them by date
    def order(m):
        lp = layer_of[m.key()]
        if lp in layers:
            return (1, -layers.index(lp), 0, m.name)
        return (0, m.date(), -m.scale, m.name)
    maps.sort(key=order)

    # A PNG map above a vector map in QGIS (that isn't a vector map itself) is on top in the PNG tiles: the vector
    # map is cut away under it, so the PNG tiles show it there
    png_covers = {}
    for m in maps:
        k = m.key()
        if layer_of[k] not in layers:
            continue
        cut = []
        for png in layers[:layers.index(layer_of[k])]:
            if png in own_layers or not png_overlaps(png, covers[k].bounds):
                continue
            if png not in png_covers:
                alpha, left, top, px = read_png_alpha(png)
                png_covers[png] = cover_polygon(*downsample(alpha, left, top, px)) if alpha is not None else None
                del alpha
            if png_covers[png] is not None and png_covers[png].intersects(covers[k]):
                cut.append(png_covers[png])
                what_of[k] += ", under %s" % os.path.splitext(os.path.basename(png))[0]
        if cut:
            covers[k] = covers[k].difference(unary_union(cut))

    for m in maps:
        t1 = time.time()
        n = tiler.add_map(m, m.key())
        tiler.pattern_defs.update({pid: d for pid, d in m.patterns.values()})
        print("%s: %d elements, cover %.2f km2 from %s (%.0f s)" % (m.name, n, covers[m.key()].area / 1e6,
                                                                   what_of[m.key()], time.time() - t1), flush=True)
    # tiles also where the cover is but nothing is drawn (white forest), so the raster is clipped there too
    for k, cov in covers.items():
        bx0, by0, bx1, by1 = cov.bounds
        tx0, ty0, tx1, ty1 = tiler.tile_range(bx0, by0, bx1, by1)
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                ox, oy = tiler.origin(tx, ty)
                if cov.intersects(box(ox, oy, ox + tiler.size, oy + tiler.size)):
                    tiler.tiles.setdefault((tx, ty), {}).setdefault(k, "")
    order = [m.key() for m in maps]
    names = {m.key(): m.name for m in maps}
    out = a.dst + ".tmp"
    if os.path.isdir(out):
        shutil.rmtree(out)
    total = 0
    files = []
    S = tiler.size
    for (tx, ty), per_map in sorted(tiler.tiles.items()):
        ox, oy = tiler.origin(tx, ty)
        tb = box(ox, oy, ox + S, oy + S)
        keys = [k for k in order if k in per_map]
        parts = []
        union = []
        for i, k in enumerate(keys):
            cov_k = covers[k].intersection(tb)
            union.append(cov_k)
            above = [covers[u].intersection(tb) for u in keys[i + 1:]]
            above = unary_union([g for g in above if not g.is_empty]) if above else None
            ops = per_map[k]
            if not ops:
                continue
            # The map only inside its cover (the PNG tiles are drawn outside it, so they meet exactly), and not under
            # the newer maps
            region = cov_k if above is None or above.is_empty else cov_k.difference(above)
            if region.is_empty or region.area < 0.01:
                continue
            if region.area >= S * S - 1:
                parts.append(ops)
            else:
                parts.append("q\n%s\nW* n\n%s\nQ" % (rings_ops(rings_of(region, ox, oy)), ops))
        cov = unary_union([g for g in union if not g.is_empty]) if union else None
        if cov is None or cov.is_empty:
            continue
        full = cov.area >= S * S - 1
        cells = cover_cells(cov, ox, oy, S, full)
        pats = sorted(tiler.patterns.get((tx, ty), ()))
        head = {"v": 1, "z": a.zoom, "x": tx, "y": ty, "size": round(S, 6), "full": full,
                "cells": cells, "maps": [names[k] for k in keys]}
        # Every map in the tile marks its colours (%@L:<flags> where a colour begins, %@E where the map ends), so the
        # server can draw the course between them
        if all(k in tiler.layered for k in keys):
            head["overprint"] = True
        if not full:
            head["cover"] = rings_of(cov, ox, oy)
        if pats:
            head["patterns"] = {p: {"w": tiler.pattern_defs[p]["w"], "h": tiler.pattern_defs[p]["h"],
                                    "m": [round(v, 9) for v in tiler.pattern_defs[p]["m"]],
                                    "ops": tiler.pattern_defs[p]["ops"]} for p in pats}
        data = json.dumps(head, ensure_ascii=False, separators=(",", ":")) + "\n" + "\n".join(parts) + "\n"
        d = os.path.join(out, str(a.zoom), str(tx))
        os.makedirs(d, exist_ok=True)
        packed = zlib.compress(data.encode("utf-8"), 9)
        with open(os.path.join(d, "%d.mxv" % ty), "wb") as f:
            f.write(packed)
        files.append([tx, ty, int(math.ceil(len(packed) / 1024.0)), bin(int(cells, 16)).count("1"),
                      100 if full else min(99, int(round(100 * cov.area / (S * S))))])
        total += 1
    index = {"zoom": a.zoom, "tileSize": S, "tiles": total, "made": time.strftime("%Y-%m-%d %H:%M"),
             "maps": [{"name": m.name, "scale": m.scale, "date": m.date()} for m in maps],
             "files": files}
    with open(os.path.join(out, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    if os.path.isdir(a.dst):
        shutil.rmtree(a.dst)
    os.replace(out, a.dst)
    size = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(a.dst) for f in fs)
    print("wrote %d tiles of zoom %d to %s (%.1f MB, %.0f s)" % (total, a.zoom, a.dst, size / 1e6, time.time() - t0))


if __name__ == "__main__":
    main()
