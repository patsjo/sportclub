"""Reader for OCAD map files (.ocd), file format versions 10, 11, 12 and 2018+.

OCAD 2018, 2019, 2020 and later write the "2018" layout (version field 2018 or
newer). Layout reference: OpenOrienteering Mapper src/fileformats/ocd_types_*.h
and the OCAD 12 file format description.

Units: coordinates and symbol lengths are 1/100 mm on paper, y axis pointing up.
"""
import struct

# --- coordinate flags ------------------------------------------------------
X_CTL1 = 0x01   # first Bezier control point
X_CTL2 = 0x02   # second Bezier control point
X_LEFT = 0x04   # double line: no left line from this point to the next
X_AREA = 0x08   # area border: line not drawn from this point to the next
Y_CORNER = 0x01
Y_HOLE = 0x02   # first point of a hole / new part
Y_RIGHT = 0x04  # double line: no right line from this point to the next
Y_DASH = 0x08

# --- object types (TElement.Otp) -------------------------------------------
OT_POINT, OT_LINE, OT_AREA, OT_UTEXT, OT_FTEXT, OT_LTEXT, OT_RECT = 1, 2, 3, 4, 5, 6, 7

# --- symbol types ----------------------------------------------------------
ST_POINT, ST_LINE, ST_AREA, ST_TEXT, ST_LTEXT, ST_RECT = 1, 2, 3, 4, 6, 7

# --- symbol element types ------------------------------------------------
SE_LINE, SE_AREA, SE_CIRCLE, SE_DOT = 1, 2, 3, 4


class Pt:
    """A map point (1/100 mm) with OCAD flags."""
    __slots__ = ("x", "y", "fx", "fy")

    def __init__(self, x, y, fx=0, fy=0):
        self.x, self.y, self.fx, self.fy = x, y, fx, fy

    @property
    def ctl(self):
        return self.fx & (X_CTL1 | X_CTL2)

    def __repr__(self):
        return f"Pt({self.x},{self.y},{self.fx},{self.fy})"


def read_coords(buf, off, n):
    raw = struct.unpack_from("<%di" % (2 * n), buf, off)
    out = []
    for i in range(n):
        x, y = raw[2 * i], raw[2 * i + 1]
        out.append(Pt(x >> 8, y >> 8, x & 0xFF, y & 0xFF))
    return out


class Element:
    """One element of a point symbol (line, area, circle or dot)."""

    def __init__(self, etype, flags, color, width, diameter, coords):
        self.type, self.flags, self.color = etype, flags, color
        self.width, self.diameter, self.coords = width, diameter, coords

    def __repr__(self):
        return f"Element(t={self.type},c={self.color},w={self.width},d={self.diameter},n={len(self.coords)})"


def read_elements(buf, off, size_units):
    """Read point-symbol elements; size_units counts 8-byte blocks."""
    out = []
    end = off + size_units * 8
    while off + 16 <= end:
        etype, flags, color, width, diam, n = struct.unpack_from("<HHHhhH", buf, off)
        coords = read_coords(buf, off + 16, n)
        out.append(Element(etype, flags, color, width, diam, coords))
        off += 16 + 8 * n
    return out


def utf16z(buf, off, nchars):
    s = buf[off:off + 2 * nchars].decode("utf-16-le", "replace")
    return s.split("\x00", 1)[0]


def pascal(buf, off, maxlen, enc="utf-8"):
    n = min(buf[off], maxlen)
    return buf[off + 1:off + 1 + n].decode(enc, "replace")


# --- symbols ---------------------------------------------------------------
class Symbol:
    def __init__(self):
        self.elements = []

    @property
    def hidden(self):
        return bool(self.status & 2)

    def __repr__(self):
        return f"Symbol({self.number / 1000:.3f} t={self.type} '{self.name}' st={self.status})"


BASE_V11 = 796  # size of TBaseSym, versions 11, 12, 2018+
BASE_V9 = 4 + 4 + 8 + 4 + 4 + 2 + 2 + 28 + 32 + 484  # 572


def parse_symbol(buf, pos, version):
    s = Symbol()
    (s.size, s.number, s.type, s.flags, s.selected, s.status, s.tool, s.cs_mode, s.cs_type,
     s.cd_flags, s.extent, s.file_pos) = struct.unpack_from("<IIBBBBBBBBiI", buf, pos)
    ncol = struct.unpack_from("<h", buf, pos + 26)[0]
    s.colors = list(struct.unpack_from("<14H", buf, pos + 28))[:max(0, ncol)]
    if version >= 11:
        s.name = utf16z(buf, pos + 56, 64)
        p = pos + BASE_V11
        enc = "utf-8"
    else:
        s.name = pascal(buf, pos + 56, 31, "cp1252")
        p = pos + BASE_V9
        enc = "cp1252"
    s.rotatable = bool(s.flags & 1)

    if s.type == ST_POINT:
        data_size = struct.unpack_from("<H", buf, p)[0]
        s.elements = read_elements(buf, p + 4, data_size)
    elif s.type == ST_LINE:
        f = struct.unpack_from("<37H", buf, p)
        signed = struct.unpack_from("<37h", buf, p)
        (s.line_color, s.line_width, s.line_style) = f[0], signed[1], f[2]
        (s.dist_from_start, s.dist_to_end, s.main_length, s.end_length, s.main_gap, s.sec_gap,
         s.end_gap, s.min_sym, s.n_prim_sym, s.prim_sym_dist) = signed[3:13]
        (s.dbl_mode, s.dbl_flags, s.dbl_fill_color, s.dbl_left_color, s.dbl_right_color) = f[13:18]
        (s.dbl_width, s.dbl_left_width, s.dbl_right_width, s.dbl_length, s.dbl_gap) = signed[18:23]
        s.dbl_bg_color = f[23]
        s.dec_mode, s.dec_last = f[26], f[27]
        s.fr_color, s.fr_width, s.fr_style = f[29], signed[30], f[31]
        sizes = f[32:37]
        s.active_symbols = buf[p + 74]
        q = p + 76
        s.prim, s.sec, s.corner, s.start, s.end = [], [], [], [], []
        for name, sz in zip(("prim", "sec", "corner", "start", "end"), sizes):
            setattr(s, name, read_elements(buf, q, sz))
            q += sz * 8
    elif s.type == ST_AREA:
        if version >= 9:
            s.border_sym = struct.unpack_from("<i", buf, p)[0]
            p += 4
        (s.fill_color, s.hatch_mode, s.hatch_color, s.hatch_width, s.hatch_dist) = struct.unpack_from("<5H", buf, p)
        s.hatch_angle1, s.hatch_angle2 = struct.unpack_from("<hh", buf, p + 10)
        s.fill_on, s.border_on, s.struct_mode, s.struct_draw = struct.unpack_from("<4B", buf, p + 14)
        s.struct_width, s.struct_height = struct.unpack_from("<HH", buf, p + 18)
        s.struct_angle = struct.unpack_from("<h", buf, p + 22)[0]
        p += 24
        if version >= 12:
            s.var_x, s.var_y, s.min_dist = struct.unpack_from("<BBH", buf, p)
            p += 6
        else:
            s.var_x = s.var_y = s.min_dist = 0
            p += 2
        data_size = struct.unpack_from("<H", buf, p)[0]
        s.elements = read_elements(buf, p + 2, data_size)
    elif s.type in (ST_TEXT, ST_LTEXT):
        s.font = pascal(buf, p, 31, enc)
        p += 32
        (s.font_color, s.font_size, s.weight, s.italic, _cs, s.char_space, s.word_space,
         s.alignment) = struct.unpack_from("<HHHBBhhH", buf, p)
        p += 14
        if s.type == ST_TEXT:
            (s.line_space, s.para_space, s.indent_first, s.indent_other, s.n_tabs) = struct.unpack_from("<HhHHH", buf, p)
            s.tabs = struct.unpack_from("<32i", buf, p + 10)
            (s.lb_on, s.lb_color, s.lb_width, s.lb_dist) = struct.unpack_from("<4H", buf, p + 138)
            p += 146 + 2
        else:
            s.line_space = 100
            s.lb_on = 0
        fr = p
        s.fr_mode, s.fr_line_style, s.fr_ps_on = struct.unpack_from("<BBB", buf, fr)
        s.fr_ps_number = struct.unpack_from("<I", buf, fr + 3)[0]
        (s.fr_left, s.fr_bottom, s.fr_right, s.fr_top, s.fr_color, s.fr_width, s.fr_weight,
         s.fr_italic) = struct.unpack_from("<8H", buf, fr + 26)
        s.fr_dx, s.fr_dy = struct.unpack_from("<hh", buf, fr + 42)
    elif s.type == ST_RECT:
        (s.line_color, s.line_width, s.radius, s.grid_flags, s.cell_width,
         s.cell_height) = struct.unpack_from("<6H", buf, p)
    return s


# --- objects ---------------------------------------------------------------
class Obj:
    def __repr__(self):
        return f"Obj(sym={self.sym} t={self.type} n={len(self.coords)})"


def parse_object_v12(buf, pos, idx):
    o = Obj()
    (o.sym, o.type, _cust, o.angle, o.color, o.line_width, o.diam_flags) = struct.unpack_from("<iBBhiHH", buf, pos)
    n_items, n_text = struct.unpack_from("<IH", buf, pos + 44)
    o.coords = read_coords(buf, pos + 56, n_items)
    o.text = ""
    if n_text:
        o.text = utf16z(buf, pos + 56 + 8 * n_items, n_text * 4)
    o.status, o.view_type, o.idx = idx["status"], idx["view_type"], idx["n"]
    return o


def parse_object_v9(buf, pos, idx, version):
    o = Obj()
    (o.sym, o.type, _cust, o.angle, n_items, n_text) = struct.unpack_from("<iBBhIH", buf, pos)
    o.color, o.line_width, o.diam_flags = struct.unpack_from("<IHH", buf, pos + 16)
    o.coords = read_coords(buf, pos + 40, n_items)
    o.text = ""
    if n_text:
        raw = pos + 40 + 8 * n_items
        o.text = utf16z(buf, raw, n_text * 4)
    o.status, o.view_type, o.idx = idx["status"], idx["view_type"], idx["n"]
    return o


# --- parameter strings -----------------------------------------------------
def parse_param(s):
    """'first\tkval\tkval' -> (first, [(k, val), ...])."""
    parts = s.split("\t")
    return parts[0], [(p[0], p[1:]) for p in parts[1:] if p]


class Color:
    def __init__(self, number, name, cmyk, opacity, overprint, order):
        self.number, self.name, self.cmyk = number, name, cmyk
        self.opacity, self.overprint, self.order = opacity, overprint, order

    @property
    def rgb(self):
        c, m, y, k = (v / 100.0 for v in self.cmyk)
        # OCAD's own (uncalibrated) CMYK -> RGB, matches its SVG export.
        return tuple(int(round(255 * (1 - v) * (1 - k))) for v in (c, m, y))

    @property
    def hex(self):
        return "#%02x%02x%02x" % self.rgb

    def __repr__(self):
        return f"Color({self.number} '{self.name}' {self.cmyk} {self.hex} op={self.opacity})"


class OcdFile:
    def __init__(self, path):
        with open(path, "rb") as f:
            self.buf = buf = f.read()
        mark, self.file_type, self.file_status, self.version, self.subversion, self.subsubversion = \
            struct.unpack_from("<hBBhBB", buf, 0)
        if mark != 0x0CAD:
            raise ValueError("not an OCAD file")
        if self.version < 10:
            raise ValueError(f"OCAD file version {self.version} is too old (need 10 or newer)")
        sym_block, obj_block = struct.unpack_from("<II", buf, 8)
        str_block = struct.unpack_from("<I", buf, 32)[0]
        self.strings = self._read_strings(str_block)
        self.colors = self._read_colors()
        self.symbols = self._read_symbols(sym_block)
        self.objects = self._read_objects(obj_block)
        self.georef = self._read_georef()

    # strings
    def _read_strings(self, block):
        out = []
        buf = self.buf
        seen = set()
        while block and block not in seen and block < len(buf):
            seen.add(block)
            nxt = struct.unpack_from("<I", buf, block)[0]
            for i in range(256):
                pos, ln, typ, obj = struct.unpack_from("<iiii", buf, block + 4 + 16 * i)
                if pos <= 0 or ln <= 0 or typ == 0:
                    continue
                raw = buf[pos:pos + ln].split(b"\x00", 1)[0]
                enc = "utf-8" if self.version >= 11 else "cp1252"
                out.append((typ, raw.decode(enc, "replace"), obj))
            block = nxt
        return out

    def strings_of(self, typ):
        return [s for t, s, _ in self.strings if t == typ]

    def _read_colors(self):
        cols = []
        for order, s in enumerate(self.strings_of(9)):
            name, kv = parse_param(s)
            d = {}
            for k, v in kv:
                d.setdefault(k, v)
            try:
                num = int(d.get("n"))
            except (TypeError, ValueError):
                continue
            cmyk = tuple(float(d.get(ch, "0") or 0) for ch in "cmyk")
            try:
                opacity = float(d.get("t", "100")) / 100.0
            except ValueError:
                opacity = 1.0
            cols.append(Color(num, name, cmyk, opacity, d.get("o", "0") == "1", order))
        return {c.number: c for c in cols}

    def _read_symbols(self, block):
        syms = {}
        buf = self.buf
        seen = set()
        while block and block not in seen:
            seen.add(block)
            nxt = struct.unpack_from("<I", buf, block)[0]
            for pos in struct.unpack_from("<256I", buf, block + 4):
                if pos:
                    s = parse_symbol(buf, pos, self.version)
                    s.order = len(syms)
                    syms[s.number] = s
            block = nxt
        return syms

    def _read_objects(self, block):
        objs = []
        buf = self.buf
        seen = set()
        n = 0
        while block and block not in seen:
            seen.add(block)
            nxt = struct.unpack_from("<I", buf, block)[0]
            for i in range(256):
                e = block + 4 + 40 * i
                pos, size, sym, otype, _enc, status, view_type, color = struct.unpack_from("<IIiBBBBH", buf, e + 16)
                n += 1
                if pos == 0 or size == 0:
                    continue
                idx = {"status": status, "view_type": view_type, "n": n}
                if self.version >= 12:
                    o = parse_object_v12(buf, pos, idx)
                else:
                    o = parse_object_v9(buf, pos, idx, self.version)
                objs.append(o)
            block = nxt
        return objs

    def _read_georef(self):
        g = {"m": 15000.0, "x": 0.0, "y": 0.0, "a": 0.0, "i": 0, "r": 0}
        for s in self.strings_of(1039)[:1]:
            _, kv = parse_param(s)
            for k, v in kv:
                try:
                    if k in "mxya":
                        g[k] = float(v)
                    elif k in "ir":
                        g[k] = int(float(v))
                except ValueError:
                    pass
        return g
