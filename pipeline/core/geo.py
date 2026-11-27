"""Small, dependency-free geometry helpers.

Everything on the map lives in "map km": RD New (EPSG:28992) metres divided by 1000, shifted so the top-left
corner of the frame is (0, 0) and y points *down* (like screen coordinates). Both the hex grid and the browser
use this space.
"""

from __future__ import annotations

import json
import math
from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable

# --- RD New (EPSG:28992) ------------------------------------------------------------------------
# Rijksdriehoeksmeting, the Dutch national grid, in metres. These are the published approximation formulas
# (Schreutelkamp & Strang van Hees, 1992; the form given by Kadaster/Geonovum): polynomials around the
# Amersfoort reference point, good to about 1 m inside the Netherlands and a little beyond. They fold in the
# Bessel -> WGS84 datum shift, so inputs and outputs are plain WGS84 lon/lat.
RD_X0, RD_Y0 = 155000.0, 463000.0  # Amersfoort in RD metres
RD_LAT0, RD_LON0 = 52.15517440, 5.38720621  # Amersfoort, WGS84 degrees

_RD_R = ((0, 1, 190094.945), (1, 1, -11832.228), (2, 1, -114.221), (0, 3, -32.391), (1, 0, -0.705),
         (3, 1, -2.340), (1, 3, -0.608), (0, 2, -0.008), (2, 3, 0.148))  # x: (p, q, R) for dphi^p dlam^q
_RD_S = ((1, 0, 309056.544), (0, 2, 3638.893), (2, 0, 73.077), (1, 2, -157.984), (3, 0, 59.788),
         (0, 1, 0.433), (2, 2, -6.439), (1, 1, -0.032), (0, 4, 0.092), (1, 4, -0.054))  # y
_RD_K = ((0, 1, 3235.65389), (2, 0, -32.58297), (0, 2, -0.24750), (2, 1, -0.84978), (0, 3, -0.06550),
         (2, 2, -0.01709), (1, 0, -0.00738), (4, 0, 0.00530), (2, 3, -0.00039), (4, 1, 0.00033),
         (1, 1, -0.00012))  # latitude: (p, q, K) for dx^p dy^q, arc seconds
_RD_L = ((1, 0, 5260.52916), (1, 1, 105.94684), (1, 2, 2.45656), (3, 0, -0.81885), (1, 3, 0.05594),
         (3, 1, -0.05607), (0, 1, 0.01199), (3, 2, -0.00256), (1, 4, 0.00128), (0, 2, 0.00022),
         (2, 0, -0.00022), (5, 0, 0.00026))  # longitude, arc seconds


def wgs84_to_rd(lon: float, lat: float) -> tuple[float, float]:
    """WGS84 lon/lat (degrees) -> RD New (x, y) in metres."""
    dphi, dlam = 0.36 * (lat - RD_LAT0), 0.36 * (lon - RD_LON0)
    x = RD_X0 + sum(r * dphi**p * dlam**q for p, q, r in _RD_R)
    y = RD_Y0 + sum(s * dphi**p * dlam**q for p, q, s in _RD_S)
    return x, y


def rd_to_wgs84(x: float, y: float) -> tuple[float, float]:
    """RD New (x, y) in metres -> WGS84 (lon, lat) in degrees."""
    dx, dy = (x - RD_X0) * 1e-5, (y - RD_Y0) * 1e-5
    lat = RD_LAT0 + sum(k * dx**p * dy**q for p, q, k in _RD_K) / 3600
    lon = RD_LON0 + sum(l * dx**p * dy**q for p, q, l in _RD_L) / 3600
    return lon, lat


@dataclass
class MapProjection:
    """RD metres -> map km: origin at the top-left corner of the frame, y down.

    `origin_x`/`origin_y` are the RD metres of that corner (west edge, north edge). Map km are RD km from there.
    """

    origin_x: float
    origin_y: float

    def rd(self, x: float, y: float) -> tuple[float, float]:
        """RD metres -> map km."""
        return (x - self.origin_x) / 1000.0, (self.origin_y - y) / 1000.0

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        """WGS84 lon/lat -> map km."""
        return self.rd(*wgs84_to_rd(lon, lat))

    def inverse_rd(self, x: float, y: float) -> tuple[float, float]:
        """map km -> RD metres."""
        return self.origin_x + x * 1000.0, self.origin_y - y * 1000.0

    def inverse(self, x: float, y: float) -> tuple[float, float]:
        """map km -> (lon, lat)."""
        return rd_to_wgs84(*self.inverse_rd(x, y))

    def to_dict(self) -> dict:
        return {"origin_x": self.origin_x, "origin_y": self.origin_y}


# The map frame (decision, Phase 1): lon 2.70-7.40, lat 50.70-53.75. It takes in the Netherlands, about 30 km of
# Belgium and Germany, the North Sea out to the Borssele wind zone (2.72 E) and keeps Gemini (54.0 N) outside.
FRAME_LON = (2.70, 7.40)
FRAME_LAT = (50.70, 53.75)


def frame_rd(lon=FRAME_LON, lat=FRAME_LAT) -> tuple[float, float, float, float]:
    """(min_x, min_y, max_x, max_y) in RD metres of the lon/lat frame: the bounding box of its corners, rounded
    outward to whole kilometres (RD is a conformal projection, so the frame's edges are slightly curved)."""
    pts = [wgs84_to_rd(lo, la) for lo in lon for la in lat]
    pts += [wgs84_to_rd(lon[0] + (lon[1] - lon[0]) * t / 4, la) for t in range(1, 4) for la in lat]  # edge midpoints
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (math.floor(min(xs) / 1000) * 1000.0, math.floor(min(ys) / 1000) * 1000.0,
            math.ceil(max(xs) / 1000) * 1000.0, math.ceil(max(ys) / 1000) * 1000.0)


def frame_projection() -> tuple[MapProjection, float, float]:
    """(projection, width km, height km) of the map frame."""
    x0, y0, x1, y1 = frame_rd()
    return MapProjection(x0, y1), (x1 - x0) / 1000.0, (y1 - y0) / 1000.0


def ring_contains(ring: list[tuple[float, float]], x: float, y: float) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


class Shape:
    """A (multi)polygon as a bag of rings; even-odd rule handles holes."""

    def __init__(self, rings: Iterable[list[tuple[float, float]]]):
        self.rings = [r for r in rings if len(r) >= 3]
        xs = [p[0] for r in self.rings for p in r] or [0]
        ys = [p[1] for r in self.rings for p in r] or [0]
        self.bbox = (min(xs), min(ys), max(xs), max(ys))

    def contains(self, x: float, y: float) -> bool:
        x0, y0, x1, y1 = self.bbox
        if x < x0 or x > x1 or y < y0 or y > y1:
            return False
        inside = False
        for r in self.rings:
            if ring_contains(r, x, y):
                inside = not inside
        return inside


class ShapeIndex:
    """Bucket shapes by coarse grid square so point lookups only test a few shapes."""

    def __init__(self, shapes: list[Shape], cell_km: float = 100.0):
        self.shapes = shapes
        self.cell = cell_km
        self.buckets: dict[tuple[int, int], list[int]] = defaultdict(list)
        for k, s in enumerate(shapes):
            x0, y0, x1, y1 = s.bbox
            for gx in range(int(x0 // cell_km), int(x1 // cell_km) + 1):
                for gy in range(int(y0 // cell_km), int(y1 // cell_km) + 1):
                    self.buckets[(gx, gy)].append(k)

    def locate(self, x: float, y: float) -> int:
        for k in self.buckets.get((int(x // self.cell), int(y // self.cell)), ()):
            if self.shapes[k].contains(x, y):
                return k
        return -1


# --- file formats -----------------------------------------------------------


def geojson_rings(geom: dict) -> list[list[tuple[float, float]]]:
    t, c = geom["type"], geom["coordinates"]
    polys = [c] if t == "Polygon" else c if t == "MultiPolygon" else []
    return [[(round(x, 5), round(y, 5)) for x, y, *_ in ring] for poly in polys for ring in poly]


def geojson_lines(geom: dict) -> list[list[tuple[float, float]]]:
    t, c = geom["type"], geom["coordinates"]
    lines = [c] if t == "LineString" else c if t == "MultiLineString" else []
    return [[(round(x, 5), round(y, 5)) for x, y, *_ in line] for line in lines]


def load_geojson(path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


def bbox_intersects(points: Iterable[tuple[float, float]], bbox: tuple[float, float, float, float]) -> bool:
    x0, y0, x1, y1 = bbox
    return any(x0 <= x <= x1 and y0 <= y <= y1 for x, y in points)


# --- simplification and clipping (map km) ----------------------------------------------------------


def douglas_peucker(pts: list, tol: float) -> list:
    """Douglas-Peucker on an open polyline of (x, y) tuples; the end points always stay."""
    n = len(pts)
    if n < 3:
        return list(pts)
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        (ax, ay), (bx, by) = pts[i], pts[j]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        far, k = -1.0, i + 1
        for m in range(i + 1, j):
            px, py = pts[m]
            d = math.hypot(px - ax, py - ay) if length == 0 else abs((px - ax) * dy - (py - ay) * dx) / length
            if d > far:
                far, k = d, m
        if far > tol:
            keep[k] = True
            stack += [(i, k), (k, j)]
    return [p for p, kp in zip(pts, keep) if kp]


def simplify_ring(ring: list, tol: float) -> list:
    """Douglas-Peucker for a closed ring (no repeated end vertex): split at the vertex farthest from the first one,
    then drop the two split vertices if they turn out to be redundant, so the start does not matter. Returns [] if fewer than 3 vertices remain."""
    if len(ring) < 4:
        return list(ring) if len(ring) == 3 else []
    x0, y0 = ring[0]
    far = max(range(len(ring)), key=lambda k: (ring[k][0] - x0) ** 2 + (ring[k][1] - y0) ** 2)
    a = douglas_peucker(ring[: far + 1], tol)
    b = douglas_peucker(ring[far:] + [ring[0]], tol)
    out = a[:-1] + b[:-1]
    # the two split vertices were fixed ends: drop them again if they sit on the chord of their neighbours
    k = len(a) - 1  # index of the far vertex in `out`
    for idx in sorted((k, 0), reverse=True):
        if len(out) > 3:
            p0, p1, p2 = out[idx - 1], out[idx], out[(idx + 1) % len(out)]
            dx, dy = p2[0] - p0[0], p2[1] - p0[1]
            length = math.hypot(dx, dy)
            d = math.hypot(p1[0] - p0[0], p1[1] - p0[1]) if length == 0 else abs((p1[0] - p0[0]) * dy - (p1[1] - p0[1]) * dx) / length
            if d <= tol:
                del out[idx]
    return out if len(out) >= 3 else []


def ring_area(ring: list) -> float:
    """Signed area of a ring (positive when counter-clockwise in a y-up frame)."""
    return sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring))) / 2


def clip_ring_to_rect(ring: list, x0: float, y0: float, x1: float, y1: float) -> list:
    """Sutherland-Hodgman: the part of a ring inside the rectangle (a ring clipped to a convex window)."""
    def clip(pts, inside, cross):
        out = []
        for i, p in enumerate(pts):
            q = pts[i - 1]
            if inside(p):
                if not inside(q):
                    out.append(cross(q, p))
                out.append(p)
            elif inside(q):
                out.append(cross(q, p))
        return out

    def at_x(x):
        return lambda q, p: (x, q[1] + (p[1] - q[1]) * (x - q[0]) / (p[0] - q[0]))

    def at_y(y):
        return lambda q, p: (q[0] + (p[0] - q[0]) * (y - q[1]) / (p[1] - q[1]), y)

    pts = list(ring)
    for inside, cross in ((lambda p: p[0] >= x0, at_x(x0)), (lambda p: p[0] <= x1, at_x(x1)),
                          (lambda p: p[1] >= y0, at_y(y0)), (lambda p: p[1] <= y1, at_y(y1))):
        if not pts:
            break
        pts = clip(pts, inside, cross)
    return pts if len(pts) >= 3 else []

def ring_centroid(ring: list) -> tuple[float, float, float]:
    """(x, y, area) of a ring: its centroid and its unsigned area. A degenerate ring gets the mean of its vertices and area 0."""
    a = cx = cy = 0.0
    n = len(ring)
    for i in range(n):
        x0, y0 = ring[i]
        x1, y1 = ring[(i + 1) % n]
        w = x0 * y1 - x1 * y0
        a += w
        cx += (x0 + x1) * w
        cy += (y0 + y1) * w
    if abs(a) < 1e-9:
        return sum(p[0] for p in ring) / n, sum(p[1] for p in ring) / n, 0.0
    return cx / (3 * a), cy / (3 * a), abs(a) / 2


def multipolygon_centroid(polygons: list[list[list]]) -> tuple[float, float, float] | None:
    """Area centroid and area of a multipolygon given as [polygon -> [outer ring, hole rings...]] (the holes are cut out).
    None if the total area is not positive."""
    ax = ay = area = 0.0
    for rings in polygons:
        for k, ring in enumerate(rings):
            x, y, a = ring_centroid(ring)
            sign = 1.0 if k == 0 else -1.0
            ax += sign * a * x
            ay += sign * a * y
            area += sign * a
    return (ax / area, ay / area, area) if area > 0 else None
