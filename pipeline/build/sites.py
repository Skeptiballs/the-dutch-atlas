"""Helpers shared by the resources, infrastructure and wonders builders: placing a point on the hex map, thinning, attributing a site to a
province, gemeente and city. Not a builder (no build()).

Placing (the same rule for every file): `x`/`y` are the true position in map km. A site that belongs on land (a plant, a mill, a station,
a university) takes the Dutch land hex at its point, or the nearest Dutch land hex within `rings` rings when the point falls on a water hex
(a quay, a dike, a harbour wall). A site that belongs on water (offshore wind, a port basin, a storm-surge barrier) keeps the hex at its
point, land or water. `settle()` then makes sure x/y lie inside their cell (a moved site goes to the cell's centre).
"""

from __future__ import annotations

import json
from collections import defaultdict

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA


def dist2(a, b) -> float:
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2


class Placer:
    def __init__(self, world: dict):
        self.proj = MapProjection(**world["projection"])
        self.grid = HexGrid(**world["grid"])
        self.owner = world["owner"]
        self.county = world["county"]
        self.counties = world["counties"]
        self.states = world["states"]  # province codes

    def km(self, lon: float, lat: float) -> tuple[float, float]:
        return self.proj(lon, lat)

    def km_rd(self, x: float, y: float) -> tuple[float, float]:
        """RD metres -> map km."""
        return self.proj.rd(x, y)

    def center(self, cell: int) -> tuple[float, float]:
        return self.grid.center(*self.grid.col_row(cell))

    def land_cell(self, x: float, y: float, rings: int = 2) -> int:
        """The Dutch land cell at x/y, else the nearest one (by centre distance) in the first ring up to `rings` holding any; -1 if none."""
        cell = self.grid.cell_at(x, y)
        if cell < 0:
            return -1
        if self.owner[cell] >= 0:
            return cell
        seen, frontier = {cell}, [cell]
        for _ in range(rings):
            ring = []
            for c in frontier:
                for n in self.grid.neighbours(c):
                    if n not in seen:
                        seen.add(n)
                        ring.append(n)
            land = [n for n in ring if self.owner[n] >= 0]
            if land:
                return min(land, key=lambda n: dist2(self.center(n), (x, y)))
            frontier = ring
        return -1

    def site(self, x: float, y: float, *, land: bool, rings: int = 2) -> int:
        """Cell for a site at map km x/y: see the module docstring. -1 when the point is outside the frame (or, for land sites, no land near)."""
        if land:
            c = self.land_cell(x, y, rings)
            return c if c >= 0 else self.grid.cell_at(x, y)
        return self.grid.cell_at(x, y)

    def province_cell(self, cell: int, rings: int = 2) -> int:
        """The Dutch land cell whose province names this site: the cell itself, else the nearest land cell within `rings`; -1 if none."""
        if cell < 0:
            return -1
        if self.owner[cell] >= 0:
            return cell
        return self.land_cell(*self.center(cell), rings)

    def settle(self, items: list[dict]) -> int:
        """Round x/y to 0.1 km; an item whose rounded point is not in its cell goes to the cell's centre. Items without a cell are skipped.
        Returns how many moved."""
        moved = 0
        for it in items:
            if it.get("cell") is None:
                it["x"], it["y"] = round(it["x"], 1), round(it["y"], 1)
                continue
            x, y = round(it["x"], 1), round(it["y"], 1)
            if self.grid.cell_at(x, y) != it["cell"]:
                x, y = (round(v, 1) for v in self.center(it["cell"]))
                moved += 1
            it["x"], it["y"] = x, y
        return moved

    def gemeente_at(self, x: float, y: float) -> str | None:
        """CBS code of the gemeente whose boundary contains map-km point x/y, or None (water, abroad, outside the frame).
        Uses the cbs_gebieden interim polygons, so a site just across a border from its hex's majority gemeente still lands in the right one
        (Utrecht University's campus sits in a hex that is mostly De Bilt)."""
        if not hasattr(self, "_gem_idx"):
            from ..core.geo import Shape, ShapeIndex
            from ..core.store import load_interim

            gems = load_interim("cbs_gebieden")["gemeenten"]
            self._gem_codes = [g["code"] for g in gems]
            self._gem_idx = ShapeIndex([Shape([[self.proj.rd(px, py) for px, py in r] for r in g["rings"]]) for g in gems], cell_km=30)
        k = self._gem_idx.locate(x, y)
        return self._gem_codes[k] if k >= 0 else None

    def locate(self, items: list[dict], city_ids: set[str]) -> None:
        """Add `province` (abbr of the province of the cell's land, else null), `gemeente` and `city` (the cities.json id, which is the
        gemeente code, when that gemeente is one of the 40 cities). `gemeente` is the gemeente at the site's own point (x/y) when that point
        is inside one; otherwise the gemeente of the site's land cell."""
        abbrs = province_abbrs(self.states)
        for it in items:
            c = it.get("cell")
            land = self.province_cell(c) if c is not None else -1
            it["province"] = abbrs[self.owner[land]] if land >= 0 else None
            code = self.gemeente_at(it["x"], it["y"]) if it.get("x") is not None and it.get("y") is not None else None
            if code is None:
                code = self.counties[self.county[land]] if land >= 0 and self.county[land] >= 0 else None
            it["gemeente"] = code
            it["city"] = code if code in city_ids else None


def province_abbrs(state_codes: list[str]) -> list[str]:
    """Province abbreviations in world `states` order, from states.json when built, else from the cbs_gebieden interim."""
    from ..core.store import load_interim

    by_code = {p["code"]: p["abbr"] for p in load_interim("cbs_gebieden")["provinces"]}
    return [by_code[c] for c in state_codes]


def city_ids() -> set[str]:
    path = WEB_DATA / "cities.json"
    return {c["id"] for c in json.loads(path.read_text(encoding="utf-8"))} if path.exists() else set()


def on_lattice(grid: HexGrid, cell: int, step: int = 2) -> bool:
    """Regular 1-in-step^2 pattern: axial q and r both multiples of `step` (no two lattice hexes touch for step >= 2)."""
    col, row = grid.col_row(cell)
    q = col - (row - (row & 1)) // 2  # odd-r offset -> axial
    return q % step == 0 and row % step == 0


def thin_cells(grid: HexGrid, cells_of: dict, step: int = 2) -> set[int]:
    """Choose the hexes that carry an icon. `cells_of`: key (a field, a play) -> the cells it covers, keys in priority order. Lattice hexes keep
    their icon; a key with no lattice hex gets one icon on its most central hex that touches no other icon (if every hex touches one, it is
    left to the neighbours' tooltips, unless it is named nowhere)."""
    cover = defaultdict(list)
    for k, cells in cells_of.items():
        for c in cells:
            cover[c].append(k)
    keep = {c for c in cover if on_lattice(grid, c, step)}
    for k, cells in cells_of.items():
        if keep.intersection(cells):
            continue
        free = [c for c in cells if not keep.intersection(grid.neighbours(c))]
        if not free and any(k in cover[c] for c in keep):
            continue
        pts = [grid.center(*grid.col_row(c)) for c in cells]
        mid = (sum(x for x, _ in pts) / len(pts), sum(y for _, y in pts) / len(pts))
        keep.add(min(free or cells, key=lambda c: dist2(grid.center(*grid.col_row(c)), mid)))
    return keep


def thin_points(points: list[tuple[float, float]], spacing: float) -> list[int]:
    """Indices of a subset of `points` with no two closer than `spacing` (greedy, in input order, so the result is reproducible)."""
    kept: list[int] = []
    grid: dict = defaultdict(list)
    for i, (x, y) in enumerate(points):
        cx, cy = int(x // spacing), int(y // spacing)
        if any(dist2((x, y), points[j]) < spacing * spacing for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in grid.get((cx + dx, cy + dy), ())):
            continue
        kept.append(i)
        grid[(cx, cy)].append(i)
    return kept


def point_in_rings(x: float, y: float, rings: list[list]) -> bool:
    """Even-odd test of a point against rings given as [[x, y], ...]."""
    inside = False
    for ring in rings:
        j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i][0], ring[i][1]
            xj, yj = ring[j][0], ring[j][1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
            j = i
    return inside
