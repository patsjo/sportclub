"""Text objects as glyph outlines (paths), so the SVG/PDF never depends on installed fonts."""
import math
import os

from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTCollection, TTFont

from geom import PL
from ocd_reader import OT_FTEXT, OT_LTEXT, ST_LTEXT

PT = 2540.0 / 72.0  # one point in paper units (1/100 mm)


def font_files():
    """Registered Windows fonts: {registry name lower: path}."""
    out = {}
    try:
        import winreg
    except ImportError:
        return out
    for root, sub, base in ((winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts",
                             os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")),
                            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts", "")):
        try:
            k = winreg.OpenKey(root, sub)
        except OSError:
            continue
        i = 0
        while True:
            try:
                name, val, _ = winreg.EnumValue(k, i)
            except OSError:
                break
            i += 1
            path = val if os.path.isabs(val) else os.path.join(base, val)
            for nm in name.split(" & "):
                out[nm.replace("(TrueType)", "").replace("(OpenType)", "").strip().lower()] = path
    return out


class Outline(BasePen):
    def __init__(self, glyphset):
        super().__init__(glyphset)
        self.subpaths, self.cur = [], None

    def _moveTo(self, p):
        self.cur = [(p[0], p[1], 0)]
        self.subpaths.append(self.cur)

    def _lineTo(self, p):
        self.cur.append((p[0], p[1], 0))

    def _curveToOne(self, a, b, c):
        self.cur.extend([(a[0], a[1], 1), (b[0], b[1], 2), (c[0], c[1], 0)])

    def _qCurveToOne(self, a, b):
        p0 = self.cur[-1]
        c1 = (p0[0] + 2 / 3 * (a[0] - p0[0]), p0[1] + 2 / 3 * (a[1] - p0[1]))
        c2 = (b[0] + 2 / 3 * (a[0] - b[0]), b[1] + 2 / 3 * (a[1] - b[1]))
        self.cur.extend([(c1[0], c1[1], 1), (c2[0], c2[1], 2), (b[0], b[1], 0)])

    def _closePath(self):
        pass


class Font:
    def __init__(self, path, index=0):
        self.f = TTCollection(path).fonts[index] if path.lower().endswith(".ttc") else TTFont(path)
        self.upm = self.f["head"].unitsPerEm
        self.cmap = self.f.getBestCmap()
        self.gs = self.f.getGlyphSet()
        self.hmtx = self.f["hmtx"]
        hhea = self.f["hhea"]
        self.ascent, self.descent = hhea.ascent, hhea.descent
        self.cache = {}

    def glyph(self, ch):
        if ch in self.cache:
            return self.cache[ch]
        name = self.cmap.get(ord(ch))
        if name is None or ch in "\t\r\n":  # characters the font lacks are skipped
            r = (0, [])
        else:
            pen = Outline(self.gs)
            self.gs[name].draw(pen)
            r = (self.hmtx[name][0], [sp for sp in pen.subpaths if len(sp) > 1])
        self.cache[ch] = r
        return r


class TextRenderer:
    def __init__(self, renderer):
        self.r = renderer
        self.cv = renderer.cv
        self.files = font_files()
        self.fonts = {}

    def font(self, family, bold, italic):
        key = (family.lower(), bold, italic)
        if key in self.fonts:
            return self.fonts[key]
        style = (" bold" if bold else "") + (" italic" if italic else "")
        cands = [family.lower() + style]
        if bold and italic:
            cands.append(family.lower() + " bold oblique")
        if italic:
            cands.append(family.lower() + style.replace("italic", "oblique"))
        cands += [family.lower(), "arial" + style, "arial"]
        f = None
        synth_italic = False
        for i, c in enumerate(cands):
            p = self.files.get(c)
            if p and os.path.exists(p):
                f = Font(p)
                synth_italic = italic and ("italic" not in c and "oblique" not in c)
                if i >= len(cands) - 2 and c != family.lower():
                    self.cv.warn("font '%s' not installed, using Arial" % family)
                break
        self.fonts[key] = (f, synth_italic)
        return self.fonts[key]

    def draw(self, s, o):
        if not o.text or not o.coords:
            return
        font, synth = self.font(s.font, s.weight >= 600, bool(s.italic))
        if font is None:
            self.cv.warn("no font found for text")
            return
        em = s.font_size / 10.0 * PT
        if s.type == ST_LTEXT or o.type == OT_LTEXT:
            return self.draw_on_line(s, o, font, em, synth)
        lines = o.text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        if o.type == OT_FTEXT and len(o.coords) >= 4:
            lines = self.wrap(lines, s, font, em, o)
        halign = s.alignment & 3
        valign = s.alignment & 12
        ang = math.radians(o.angle / 10.0)
        ca, sa = math.cos(ang), math.sin(ang)
        lsp = em * (s.line_space or 100) / 100.0
        asc = font.ascent / font.upm * em
        x0, y0 = o.coords[0].x, o.coords[0].y
        if o.type == OT_FTEXT and len(o.coords) >= 4:
            # formatted text: box; text starts at the top left inside the box
            left, top, width = self.box(o)
            x0, y0 = left
            ll, lr = o.coords[0], o.coords[1]
            ang = math.atan2(lr.y - ll.y, lr.x - ll.x)   # text runs along the box
            ca, sa = math.cos(ang), math.sin(ang)
            first = -asc
            box_w = width
        else:
            box_w = 0.0
            if valign == 8:
                first = -asc
            elif valign == 4:
                first = (len(lines) - 1) * lsp / 2 - (asc / 2)
            else:
                first = 0.0
        glyphs = []
        for i, line in enumerate(lines):
            w = self.width(line, s, font, em)
            if box_w:
                dx = {0: 0, 1: (box_w - w) / 2, 2: box_w - w}.get(halign, 0)
            else:
                dx = {0: 0, 1: -w / 2, 2: -w}.get(halign, 0)
            by = first - i * lsp
            glyphs.extend(self.layout(line, s, font, em, dx, by))
        self.emit(s, glyphs, font, em, lambda gx, gy: (x0 + gx * ca - gy * sa, y0 + gx * sa + gy * ca), synth)

    def box(self, o):
        p = [(c.x, c.y) for c in o.coords[:4]]
        # OCAD: lower left, lower right, upper right, upper left (rotated with the object)
        ll, lr, ur, ul = p[0], p[1], p[2], p[3]
        width = math.dist(ll, lr)
        return ul, ul, width

    def wrap(self, lines, s, font, em, o):
        width = math.dist((o.coords[0].x, o.coords[0].y), (o.coords[1].x, o.coords[1].y))
        out = []
        for line in lines:
            words = line.split(" ")
            cur = ""
            for w in words:
                t = (cur + " " + w) if cur else w
                if cur and self.width(t, s, font, em) > width:
                    out.append(cur)
                    cur = w
                else:
                    cur = t
            out.append(cur)
        return out

    def advance(self, ch, s, font, em):
        adv, _ = font.glyph(ch)
        a = adv / font.upm * em
        if ch == " ":
            a *= (s.word_space or 100) / 100.0
        return a + s.char_space / 100.0 * em

    def width(self, line, s, font, em):
        if not line:
            return 0.0
        g = self.layout(line, s, font, em, 0.0, 0.0)
        if not g:
            return 0.0
        ch, x, _, _ = g[-1]
        return x + self.advance(ch, s, font, em) - s.char_space / 100.0 * em

    def tab_stop(self, x, s, x0, em):
        stops = [t for t in (getattr(s, "tabs", ()) or ())[:getattr(s, "n_tabs", 0)] if t > 0]
        rel = x - x0
        for t in stops:
            if t > rel + 1e-6:
                return x0 + t
        step = 4 * em
        return x0 + (int(rel // step) + 1) * step

    def layout(self, line, s, font, em, x, y):
        out = []
        x0 = x
        for ch in line:
            if ch == "\t":
                x = self.tab_stop(x, s, x0, em)
                continue
            out.append((ch, x, y, 0.0))
            x += self.advance(ch, s, font, em)
        return out

    def emit(self, s, glyphs, font, em, place, synth, angle_of=None):
        sc = em / font.upm
        sk = 0.2 if synth else 0.0
        subpaths = []
        for ch, gx, gy, ga in glyphs:
            _, outline = font.glyph(ch)
            cg, sg = math.cos(ga), math.sin(ga)
            for sp in outline:
                pts = []
                for (u, v, kind) in sp:
                    u, v = u * sc + v * sc * sk, v * sc
                    u, v = u * cg - v * sg, u * sg + v * cg
                    X, Y = place(gx + u, gy + v)
                    pts.append((X, Y, kind))
                subpaths.append((pts, True))
        if not subpaths:
            return
        if s.fr_mode == 1 and self.cv.ok(s.fr_color):        # shadow
            dx, dy = s.fr_dx, s.fr_dy
            self.cv.fill(s.fr_color, [([(x + dx, y + dy, k) for x, y, k in pts], c) for pts, c in subpaths])
        elif s.fr_mode == 2 and s.fr_width > 0:              # outline / halo
            self.cv.stroke(s.fr_color, 2 * s.fr_width, subpaths, "round", "round")
        elif s.fr_mode == 3:
            self.cv.warn("text framing rectangle not supported")
        self.cv.fill(s.font_color, subpaths)

    def draw_on_line(self, s, o, font, em, synth):
        pl = PL(o.coords)
        if pl.L <= 0:
            return
        text = o.text.replace("\r\n", " ").replace("\n", " ")
        w = self.width(text, s, font, em)
        halign = s.alignment & 3
        start = {0: 0.0, 1: (pl.L - w) / 2, 2: pl.L - w}.get(halign, 0.0)
        extra = 0.0
        if halign == 3 and len(text) > 1:
            extra = (pl.L - w) / (len(text) - 1)
            start = 0.0
        glyphs = []
        pos = start
        for ch in text:
            adv = self.advance(ch, s, font, em)
            x, y, a = pl.at(pos + adv / 2)
            # glyph origin is half an advance back along the tangent
            gx = x - math.cos(a) * adv / 2
            gy = y - math.sin(a) * adv / 2
            glyphs.append((ch, gx, gy, a))
            pos += adv + extra
        self.emit(s, glyphs, font, em, lambda gx, gy: (gx, gy), synth)
