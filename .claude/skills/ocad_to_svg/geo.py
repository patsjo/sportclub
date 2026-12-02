"""Map (paper) coordinates -> SVG coordinates in EPSG:3857 (Google / Web Mercator).

SVG x = Mercator easting (m), SVG y = -(Mercator northing) (m), so the SVG y axis
points down like every SVG. A tile program maps SVG (x, y) to Mercator (x, -y).
"""
import json
import math
import os

import numpy as np

MERCATOR_CODES = {3857, 900913, 3785, 102100, 102113}


def grid_epsg(code):
    """OCAD grid/zone code (string 1039 field i) -> EPSG code or None."""
    if code in (0, 1000):
        return None
    table = json.load(open(os.path.join(os.path.dirname(__file__), "ocad_grid_epsg.json")))
    if str(code) in table:
        return table[str(code)]
    grid, zone = divmod(abs(code), 1000)
    if grid == 2 and 1 <= zone <= 60:          # UTM WGS84, negative = south
        return (32700 if code < 0 else 32600) + zone
    if grid == 8 and 2 <= zone <= 5:           # Germany DHDN Gauss-Krueger
        return 31464 + zone
    if grid == 63 and 1 <= zone <= 60:         # UTM ETRS89
        return 25800 + zone
    if grid == 62 and 1 <= zone <= 60:         # UTM NAD83
        return 26900 + zone
    return None


class Geo:
    """Paper units (1/100 mm, y up) -> SVG units (Mercator metres, y down)."""

    def __init__(self, georef, extent):
        self.scale = georef["m"]
        s = self.scale / 100000.0        # metres in the grid per paper unit
        a = math.radians(georef.get("a", 0.0) or 0.0)
        # OCAD angle = grid north -> paper up, positive clockwise (declination sense)
        self.A = np.array([[s * math.cos(a), s * math.sin(a)],
                           [-s * math.sin(a), s * math.cos(a)]])
        self.t = np.array([georef["x"], georef["y"]])
        self.epsg = grid_epsg(georef["i"]) if georef.get("r", 1) else None
        if georef["i"] and not self.epsg:
            raise ValueError(f"unknown OCAD coordinate system code {georef['i']}")
        if not self.epsg:
            raise ValueError("the map is not georeferenced (no coordinate system set in OCAD)")
        self.mercator = self.epsg in MERCATOR_CODES
        self.tr = None
        if not self.mercator:
            from pyproj import Transformer
            self.tr = Transformer.from_crs(self.epsg, 3857, always_xy=True)
        # local linear map at the extent centre: used for sizes, angles and patterns
        cx, cy = (extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2
        self.c0 = (cx, cy)
        d = 1000.0
        p = self.xy(np.array([[cx, cy], [cx + d, cy], [cx, cy + d]], dtype=float))
        ex = (p[1] - p[0]) / d
        ey = (p[2] - p[0]) / d
        # svg = J @ paper + c
        self.J = np.array([[ex[0], ey[0]], [ex[1], ey[1]]])
        self.c = p[0] - self.J @ np.array([cx, cy])
        self.k = math.sqrt(abs(np.linalg.det(self.J)))  # svg units per paper unit

    def xy(self, pts):
        """N x 2 array of paper coordinates -> N x 2 SVG coordinates."""
        pts = np.asarray(pts, dtype=float)
        g = pts @ self.A.T + self.t
        if self.tr is not None:
            x, y = self.tr.transform(g[:, 0], g[:, 1])
            g = np.column_stack([x, y])
        return np.column_stack([g[:, 0], -g[:, 1]])

    def matrix(self, ox=0.0, oy=0.0, angle_deg=0.0, origin=(0.0, 0.0)):
        """SVG matrix() for paper-space content placed at paper (ox, oy), rotated."""
        r = math.radians(angle_deg)
        R = np.array([[math.cos(r), -math.sin(r)], [math.sin(r), math.cos(r)]])
        M = self.J @ R
        o = self.xy([[ox, oy]])[0] - np.asarray(origin)
        return "matrix(%.9g %.9g %.9g %.9g %.3f %.3f)" % (M[0, 0], M[1, 0], M[0, 1], M[1, 1], o[0], o[1])
