"""The map itself: hex grid, land and water, height, relief, provinces, gemeenten and the vector layers.

Netherlands edition (contract v3, see docs/DATA_CONTRACTS.md). Also saves interim "_world" (grid + projection +
per-cell province/gemeente/water) so the other builders can drop their data onto the same hexes.

Every hex is decided by 7 sample points (its centre and six points 60% of the way to its corners), as in the
original. Naming: the JSON keys `states` and `counties` are kept so the browser keeps working, but they now mean
provinces and gemeenten (`owner` = province index, `county` = gemeente index).
"""

from __future__ import annotations

import math
from collections import Counter

from ..core.geo import (FRAME_LAT, FRAME_LON, Shape, ShapeIndex, clip_ring_to_rect, frame_rd, frame_projection,
                        ring_area, simplify_ring)
from ..core.hexgrid import SQRT3, HexGrid
from ..core.store import load_interim, save_interim, write_web
from . import landcover, waterclean, waterways

REQUIRES = ["cbs_gebieden", "natural_earth", "top10nl_water", "ahn", "emodnet_bathymetry", "nwb_vaarwegen", "nbbg", "top10nl_terrein",
            "rce_droogmakerijen"]
PRODUCES = ["_world", "world.json"]

# Product decision: 4.6 km across the flats (the hex width W = sqrt(3) * radius).
HEX_WIDTH_KM = 4.6
HEX_RADIUS_KM = HEX_WIDTH_KM / SQRT3

# Cell owner codes (besides the province index >= 0)
WATER, FOREIGN = -1, -2

# --- tables (written to world.json so the frontend and Almanac read one definition) ---------

LAND, SEA, COAST, LAKE, ESTUARY = range(5)
COAST_DEPTH_M = -20  # sea shallower than this is coastal water (usaciv used 200 m: the whole North Sea coast)
WATER_TABLE = [
    {"id": LAND, "name": "Land", "rule": "At least 4 of the hex's 7 sample points fall on a Dutch gemeente (CBS) or on neighbouring land "
     "(Natural Earth), and not in a large lake or tidal water."},
    {"id": SEA, "name": "Open sea", "color": "#1b4266", "rule": "North Sea hex that is not next to land and where the mean depth is 20 m or more."},
    {"id": COAST, "name": "Coast", "color": "#2d6d97", "rule": "Sea hex next to a land hex, or shallower than 20 m (EMODnet mean depth)."},
    {"id": LAKE, "name": "Lake", "color": "#3a80b0", "rule": "Water hex whose sample points are mostly in a large inland water of Top10NL: IJsselmeer, Markermeer, the Randmeren, "
     "Grevelingen, Veerse Meer, Lauwersmeer and others."},
    {"id": ESTUARY, "name": "Estuary / tidal water", "color": "#4f8fa0", "rule": "Water hex whose sample points are mostly in tidal water of Top10NL: Wadden Sea, Eems, Dollard, "
     "Westerschelde, Oosterschelde, Haringvliet, Hollandsch Diep, Volkerak and Krammer. Tidal flats that fall dry belong to it."},
]
WATER_NOTE = (
    "Land is decided by the CBS gemeenten (generalised, 2026) and Natural Earth's neighbouring countries; large inland and tidal waters "
    "by Top10NL polygons, which win where they overlap the gemeente outlines. Water that is none of these is the North Sea, "
    "split into open sea and coast by distance to land and by depth. Dams (Afsluitdijk, Houtribdijk, Delta Works) are about "
    "100 m wide and never carry a land hex. A water hex's elevation is its mean depth from EMODnet (at most 0)."
)

# Water clean-up (rules A, B and C): the hex mask is the truth and the renderer draws water as the smoothed outline of the mask, so a
# water narrower than a hex must not show up as scattered ponds. Pure rules in waterclean.py.
WATER_CLEANUP_TABLE = [
    {"id": "A", "name": "Close border gaps", "rule": "A water component of the open map that no Top10NL large water covers (no sample point of any of its hexes lies "
     "in one) and that is not part of the open sea is a gap between the CBS outline and Natural Earth. It becomes land, owned by the "
     "province and gemeente most of its land neighbours have, or foreign (-2) when more neighbours are foreign than Dutch (a tie goes to Dutch)."},
    {"id": "B", "name": "Keep narrow waters continuous", "rule": "The named large waters Randmeren (Ketelmeer to Gooimeer and Zwarte Meer), Haringvliet with "
     "Hollandsch Diep, Volkerak and Krammer, Grevelingen and Lauwersmeer are chained: where the 4-of-7 rule left their hexes in separate "
     "pieces, the cheapest paths of hexes whose centre lies within one hex radius (2.66 km) of the Top10NL polygon join them into one "
     "continuous chain (the Randmeren chain is also joined to the IJsselmeer and Markermeer water). The land hexes on the path become "
     "water of the water's class with owner -1, county -1, cover 0. Never taken: foreign land, a city hex, the last land hex of a gemeente."},
    {"id": "C", "name": "Remove specks", "rule": "After A and B, an inland water component (not part of the open sea) of a single hex that is not a hex "
     "of rule B's chains becomes land like rule A."},
]
WATER_CLEANUP_NOTE = (
    "A, B and C run after the 4-of-7 and islands rules and before heights and cover. Land made by A and C inherits from its land neighbours: elev "
    "(rounded mean), elev_max (highest), relief and cover (most common, the neighbour holding the most of it supplies pct), reclaimed (most common). "
    "Foreign land from A or C has cover 0. Water made by B takes the EMODnet depth like every water hex."
)

FLAT, HILLS, HIGH_HILLS = range(3)
# Thresholds on the AHN heights (250 m samples) inside a hex: spread = standard deviation, in metres.
HILLS_STD_M = 5.0
HIGH_HILLS_STD_M = 25.0
RELIEF_TABLE = [
    {"id": FLAT, "name": "Flat", "rule": f"Height spread (standard deviation of AHN heights) inside the hex under {HILLS_STD_M:g} m: polders, river clay, sand plains and dunes. Polders lie below 0 m NAP (see elev)."},
    {"id": HILLS, "name": "Hills", "rule": f"Height spread of {HILLS_STD_M:g} m or more: Veluwe, Utrechtse Heuvelrug, Nijmegen and Montferland ridges, Salland, the Limburg plateau edges."},
    {"id": HIGH_HILLS, "name": "High hills", "rule": f"Height spread of {HIGH_HILLS_STD_M:g} m or more, or a mean height of 100 m or more: the South Limburg upland (up to 322 m)."},
]
RELIEF_NOTE = (
    "From AHN4 terrain heights resampled to 250 m (about 300 per hex); foreign land uses EMODnet heights (about 1 km). Water hexes are always flat. "
    "There is no mountains class, and dunes come from land cover, not relief."
)

COVER_TABLE, COVER_NOTE, PCT_KEYS = landcover.COVER_TABLE, landcover.COVER_NOTE, landcover.PCT_KEYS
COVER_KEYS = landcover.KEYS

# Island gemeenten that must keep at least one land hex, even when the 4-of-7 rule would drop them.
ISLANDS = {
    "GM0448": "Texel", "GM0096": "Vlieland", "GM0093": "Terschelling", "GM0060": "Ameland", "GM0088": "Schiermonnikoog",
    "GM0569": "Noord-Beveland", "GM0716": "Tholen", "GM1676": "Schouwen-Duiveland", "GM1924": "Goeree-Overflakkee",
}
ISLANDS_NOTE = (
    "Every island gemeente keeps at least one land hex: where the 4-of-7 rule would make it all water, the water hex "
    "with most sample points inside the gemeente (else the one at its label point) becomes land of that gemeente."
)

# Vector layers: tolerance (km) of the simplification, and the smallest island or hole that is kept (km2).
NL_TOL, NEIGHBOUR_TOL, WATER_TOL, PROVINCE_TOL = 0.1, 0.25, 0.12, 0.08
MIN_HOLE_KM2 = 0.15


# --- pure helpers (tested directly) -------------------------------------------------------------------


def classify_relief(mean: float, std: float) -> int:
    """Relief class from the mean and standard deviation (metres) of a land hex's heights."""
    if std >= HIGH_HILLS_STD_M or mean >= 100:
        return HIGH_HILLS
    if std >= HILLS_STD_M:
        return HILLS
    return FLAT


def water_id(kind: str, depth: float | None, next_to_land: bool) -> int:
    """Water table id of a water hex. kind: 'lake', 'estuary' or 'sea'; depth in metres (<= 0) or None if unknown."""
    if kind == "lake":
        return LAKE
    if kind == "estuary":
        return ESTUARY
    shallow = depth is not None and depth > COAST_DEPTH_M
    return COAST if next_to_land or shallow else SEA


def majority(values: list, centre) -> object:
    """Most common value; ties go to `centre` if it is among the tied, else to the first seen."""
    counts = Counter(values)
    top = max(counts.values())
    tied = [v for v in counts if counts[v] == top]
    return centre if centre in tied else tied[0]


def assign_sea_classes(grid, water, elev, has_depth) -> None:
    """Split the plain sea hexes (water == SEA on entry) into open sea and coast, in place.

    A sea hex is coast when a neighbour is land (Dutch or foreign) or its mean depth is under 20 m; has_depth[i] says
    whether elev[i] is a measured depth. Lakes and tidal water keep their class. Decided from the land/sea map as it
    stands on entry, so one hex's new class never influences its neighbour.
    """
    land = [w == LAND for w in water]
    for i in range(grid.size):
        if water[i] != SEA:
            continue
        water[i] = water_id("sea", elev[i] if has_depth[i] else None, any(land[j] for j in grid.neighbours(i)))


def hex_offsets(radius: float) -> list[tuple[float, float]]:
    """The 7 sample offsets: the centre, then six points 60% of the way to each corner."""
    return [(0.0, 0.0)] + [
        (0.6 * radius * math.cos(math.radians(60 * k - 30)), 0.6 * radius * math.sin(math.radians(60 * k - 30))) for k in range(6)
    ]


def ensure_islands(grid, owner, county, water, cell_gemeenten, islands, gemeente_province, labels) -> list[tuple[int, int]]:
    """The islands rule. Mutates owner/county/water so that every gemeente index in `islands` owns a land hex.

    cell_gemeenten[i]: the gemeente index of each of cell i's 7 sample points (-1 = none), centre first.
    labels[g]: (x, y) map km of the gemeente's label point, used when no hex has a sample inside it.
    Returns [(cell, gemeente)] for the hexes it turned into land.
    """
    fixed = []
    for g in islands:
        if any(county[i] == g and water[i] == LAND for i in range(grid.size)):
            continue
        best, best_key = -1, None
        for i in range(grid.size):
            if water[i] == LAND:
                continue
            n = sum(1 for k in cell_gemeenten[i] if k == g)
            if n:
                key = (n, cell_gemeenten[i][0] == g)
                if best_key is None or key > best_key:
                    best, best_key = i, key
        if best < 0 and labels.get(g):
            best = grid.cell_at(*labels[g])
            if best >= 0 and water[best] == LAND:
                best = -1
        if best >= 0:
            owner[best], county[best], water[best] = gemeente_province[g], g, LAND
            fixed.append((best, g))
    return fixed


def inherit_cells(grid, owner, water, relief, elev, elev_max, cells) -> None:
    """Elev, elev_max and relief of cells made land by rules A and C: from the land neighbours of the same kind (Dutch or foreign)."""
    for i in cells:
        kin = [j for j in grid.neighbours(i) if water[j] == LAND and (owner[j] >= 0) == (owner[i] >= 0) and j not in cells]
        kin = kin or [j for j in grid.neighbours(i) if water[j] == LAND and (owner[j] >= 0) == (owner[i] >= 0)]
        if kin:
            elev[i] = round(sum(elev[j] for j in kin) / len(kin))
            elev_max[i] = max(elev_max[j] for j in kin)
            relief[i] = majority([relief[j] for j in kin], relief[kin[0]])


def inherit_cover(grid, owner, water, cover, pct, reclaimed, cells) -> None:
    """Cover, shares and reclaimed flag of Dutch cells made land by rules A and C: from their Dutch land neighbours."""
    for i in cells:
        if owner[i] < 0:
            continue
        kin = [j for j in grid.neighbours(i) if owner[j] >= 0 and water[j] == LAND and j not in cells and cover[j]]
        kin = kin or [j for j in grid.neighbours(i) if owner[j] >= 0 and water[j] == LAND and cover[j]]
        if not kin:
            continue
        top = majority([cover[j] for j in kin], cover[kin[0]])
        src = max((j for j in kin if cover[j] == top), key=lambda j: pct[COVER_KEYS[top]][j])
        cover[i] = top
        for k in pct:
            pct[k][i] = pct[k][src]
        reclaimed[i] = majority([reclaimed[j] for j in kin], reclaimed[src])


# --- build -------------------------------------------------------------------------------------------


def _flat(ring):
    return [round(v, 2) for p in ring for v in p]


def _shape_rd(rings, proj):
    return Shape([[proj.rd(x, y) for x, y in r] for r in rings])


def _rings_out(rings, tol, proj=None, rect=None, min_hole_km2=MIN_HOLE_KM2):
    """RD rings -> simplified flat map-km rings (outer rings first as given; holes under min_hole_km2 dropped)."""
    out = []
    for k, r in enumerate(rings):
        pts = [proj.rd(x, y) for x, y in r] if proj else list(r)
        if rect:
            pts = clip_ring_to_rect(pts, *rect)
        if len(pts) < 3:
            continue
        pts = simplify_ring(pts, tol)
        if len(pts) >= 3 and abs(ring_area(pts)) >= (min_hole_km2 if k else 0.0):
            out.append(_flat(pts))
    return out


def clean_water(grid, proj, owner, county, water, water_kind, t10_waters, offsets, abbrs) -> dict:
    """Apply rules A, B and C to the cell lists in place; returns {"A": cells, "B": {chain name: result}, "C": cells}."""
    def rings_of(w):
        out = (simplify_ring([proj.rd(x, y) for x, y in r], 0.15) for r in w["rings"])
        return [r for r in out if len(r) >= 3]

    def shape_of(w):
        return Shape([[proj.rd(x, y) for x, y in r] for r in w["rings"]])

    def samples(i):
        cx, cy = grid.center(*grid.col_row(i))
        return [(cx + dx, cy + dy) for dx, dy in offsets]

    # A: which water cells does a Top10NL large water (of any kind) cover?
    all_idx = ShapeIndex([shape_of(w) for w in t10_waters], cell_km=30)
    covered = [owner[i] == WATER and any(all_idx.locate(x, y) >= 0 for x, y in samples(i)) for i in range(grid.size)]
    a = waterclean.close_border_gaps(grid, owner, county, water, covered)
    for i in a:
        water_kind[i] = ""
    print(f"    water clean-up A: {len(a)} border-gap hexes became land: " + ", ".join(f"{grid.col_row(i)}->{owner[i]}" for i in a))

    # B: chains
    reach = waterclean.REACH_HEX_RADII * HEX_RADIUS_KM
    b = {}
    for chain in waterclean.CHAINS:
        names = set(chain["waters"])
        ws = [w for w in t10_waters if w["name"] in names]
        missing = sorted(names - {w["name"] for w in ws})
        if not ws:
            continue
        shapes = [shape_of(w) for w in ws]
        rings = [r for w in ws for r in rings_of(w)]
        by_name = [(n, [r for w in ws if w["name"] == n for r in rings_of(w)]) for n in chain["waters"] if n not in missing]
        links = [waterclean.bridge(a, b, waterclean.BRIDGE_KM) for (_, a), (_, b) in zip(by_name, by_name[1:])]
        rings += [k for k in links if k]
        boxes = [(min(p[0] for p in r) - reach, min(p[1] for p in r) - reach, max(p[0] for p in r) + reach, max(p[1] for p in r) + reach) for r in rings]
        kind = Counter(w["kind"] for w in ws).most_common(1)[0][0]
        inside = lambda x, y: any(s.contains(x, y) for s in shapes)  # noqa: E731
        zone, seeds = {}, set()
        for i in range(grid.size):
            if owner[i] == FOREIGN:
                continue
            cx, cy = grid.center(*grid.col_row(i))
            near = [r for r, bx in zip(rings, boxes) if bx[0] <= cx <= bx[2] and bx[1] <= cy <= bx[3]]
            if not near:
                continue
            d = waterclean.distance_to_rings(cx, cy, near, inside)
            if d <= reach:
                zone[i] = d
            if owner[i] == WATER and any(inside(x, y) for x, y in samples(i)):
                seeds.add(i)
        res = waterclean.connect_water(grid, owner, county, water, {"lake": LAKE, "estuary": ESTUARY}[kind], zone, reach, seeds, attach=chain["attach"],
                                    separate=[(abbrs.index(a), abbrs.index(b)) for a, b in chain.get("separate", [])])
        for i in res["cells"]:
            water_kind[i] = kind
        res["missing"] = missing
        res["gaps"] = [f"{a} - {b}" for ((a, _), (b, _)), k in zip(zip(by_name, by_name[1:]), links) if not k]
        b[chain["name"]] = res
        print(f"    water clean-up B {chain['name']}: {res['fragments']} fragments, {len(res['cells'])} hexes became water ({'joined' if res['joined'] else 'NOT joined'})"
              + (f"; {len(res['sealed'])} of them seal a far-shore hex" if res["sealed"] else "")
              + (f"; refused (last hex of a gemeente): {res['refused']}" if res["refused"] else "")
              + (f"; no polygon of its own: {', '.join(missing)}" if missing else "")
              + (f"; NOT bridged: {res['gaps']}" if res["gaps"] else ""))

    # C: specks
    keep = {i for r in b.values() for i in r["cells"]}
    c = waterclean.remove_specks(grid, owner, county, water, keep)
    for i in c:
        water_kind[i] = ""
    print(f"    water clean-up C: {len(c)} single-hex inland waters became land: " + ", ".join(f"{grid.col_row(i)}" for i in c))
    return {"A": a, "B": b, "C": c}


def build() -> None:
    cbs = load_interim("cbs_gebieden")
    ne = load_interim("natural_earth")
    t10 = load_interim("top10nl_water")
    ahn = load_interim("ahn")
    emo = load_interim("emodnet_bathymetry")
    nwb = load_interim("nwb_vaarwegen")
    bbg = load_interim("nbbg")
    terrain = load_interim("top10nl_terrein")["terrain"]
    polders = load_interim("rce_droogmakerijen")["polders"]

    proj, width, height = frame_projection()
    grid = HexGrid.covering(width, height, HEX_RADIUS_KM)
    print(f"    frame {width:g} x {height:g} km, grid {grid.cols}x{grid.rows} = {grid.size} hexes of {HEX_WIDTH_KM} km across the flats")

    provinces, gemeenten = cbs["provinces"], cbs["gemeenten"]
    prov_idx = ShapeIndex([_shape_rd(p["rings"], proj) for p in provinces], cell_km=60)
    gem_idx = ShapeIndex([_shape_rd(g["rings"], proj) for g in gemeenten], cell_km=30)
    gemeente_province = []
    for g in gemeenten:
        lab = g["label"] and proj.rd(*g["label"])
        p = prov_idx.locate(*lab) if lab else -1
        if p < 0:  # label outside every province polygon: vote with the outline's vertices
            votes = [prov_idx.locate(*proj.rd(x, y)) for x, y in g["rings"][0][::7]]
            p = Counter(v for v in votes if v >= 0).most_common(1)[0][0]
        gemeente_province.append(p)
    foreign_shapes = []
    for c in ne["countries"]:
        foreign_shapes.append(Shape([[proj(lon, lat) for lon, lat in ring] for ring in c["rings"]]))
    foreign_idx = ShapeIndex(foreign_shapes, cell_km=100)
    wet = [w for w in t10["waters"] if w["kind"] in ("lake", "estuary")]  # the North Sea is simply what is left over
    wet_idx = ShapeIndex([_shape_rd(w["rings"], proj) for w in wet], cell_km=30)

    # --- ownership: majority of 7 sample points -------------------------------------------------
    offsets = hex_offsets(HEX_RADIUS_KM)
    owner = [WATER] * grid.size
    county = [-1] * grid.size
    water = [SEA] * grid.size
    cell_gemeenten: list[list[int]] = []
    water_kind = [""] * grid.size  # the kind of water hex (lake, estuary, sea)
    for i in range(grid.size):
        cx, cy = grid.center(*grid.col_row(i))
        kinds, gems = [], []
        for dx, dy in offsets:
            x, y = cx + dx, cy + dy
            g = gem_idx.locate(x, y)
            gems.append(g)
            if (w := wet_idx.locate(x, y)) >= 0:
                kinds.append(wet[w]["kind"])
            elif g >= 0:
                kinds.append(("nl", g))
            elif foreign_idx.locate(x, y) >= 0:
                kinds.append(("foreign", -1))
            else:
                kinds.append("sea")
        cell_gemeenten.append(gems)
        land = [k for k in kinds if isinstance(k, tuple)]
        if len(land) * 2 > len(kinds):
            nl = [k[1] for k in land if k[0] == "nl"]
            if len(nl) > len(land) - len(nl) or (len(nl) == len(land) - len(nl) and isinstance(kinds[0], tuple) and kinds[0][0] == "nl"):
                gm = majority(nl, kinds[0][1] if isinstance(kinds[0], tuple) and kinds[0][0] == "nl" else None)
                prov = majority([gemeente_province[k] for k in nl], gemeente_province[gm])
                same = [k for k in nl if gemeente_province[k] == prov]  # the gemeente must lie in the owner province
                county[i] = gm if gm in same else majority(same, None)
                owner[i] = prov
            else:
                owner[i] = FOREIGN
            water[i] = LAND
        else:
            wets = [k for k in kinds if isinstance(k, str)]
            water_kind[i] = majority(wets, kinds[0] if isinstance(kinds[0], str) else wets[0]) if wets else "sea"
            water[i] = {"lake": LAKE, "estuary": ESTUARY}.get(water_kind[i], SEA)

    # --- the islands rule ------------------------------------------------------------------------
    code_idx = {g["code"]: k for k, g in enumerate(gemeenten)}
    island_idx = [code_idx[c] for c in ISLANDS if c in code_idx]
    labels = {code_idx[g["code"]]: proj.rd(*g["label"]) for g in gemeenten if g["label"]}
    fixed = ensure_islands(grid, owner, county, water, cell_gemeenten, island_idx, gemeente_province, labels)
    for i, g in fixed:
        water_kind[i] = ""
    print(f"    islands rule: {[(gemeenten[g]['name'], i) for i, g in fixed]} turned into land")

    # --- water clean-up: rules A, B and C (waterclean.py) --------------------------------------------------
    cleanup = clean_water(grid, proj, owner, county, water, water_kind, t10["waters"], offsets, [p["abbr"] for p in provinces])
    inherited = set(cleanup["A"]) | set(cleanup["C"])

    # --- height: AHN (NL land), EMODnet (depth of water, height of foreign land) --------------------
    acc = [[0, 0.0, 0.0, -1e9] for _ in range(grid.size)]  # AHN: n, sum, sum of squares, max (m)
    x0, y0, cell = ahn["x0"], ahn["y0"], ahn["cell"]
    nodata = ahn["nodata"]
    for r, row in enumerate(ahn["rows_dm"]):
        y = y0 - (r + 0.5) * cell
        for c, v in enumerate(row):
            if v == nodata:
                continue
            i = grid.cell_at(*proj.rd(x0 + (c + 0.5) * cell, y))
            if i >= 0:
                m = v / 10.0
                a = acc[i]
                a[0] += 1
                a[1] += m
                a[2] += m * m
                if m > a[3]:
                    a[3] = m
    neg = [[0, 0.0] for _ in range(grid.size)]  # EMODnet cells below 0 m: n, sum (depth)
    pos = [[0, 0.0, 0.0, -1e9] for _ in range(grid.size)]  # EMODnet cells at or above 0 m: n, sum, sum of squares, max
    lon_lo, lon_hi = FRAME_LON[0] - 0.1, FRAME_LON[1] + 0.1
    lat_lo, lat_hi = FRAME_LAT[0] - 0.1, FRAME_LAT[1] + 0.1
    for b in emo["blocks"]:
        for r in range(b["rows"]):
            lat = b["lat0"] + (r + 0.5) * b["dlat"]
            if not lat_lo <= lat <= lat_hi:
                continue
            for c in range(b["cols"]):
                v = b["values_dm"][r * b["cols"] + c]
                lon = b["lon0"] + (c + 0.5) * b["dlon"]
                if v is None or not lon_lo <= lon <= lon_hi:
                    continue
                i = grid.cell_at(*proj(lon, lat))
                if i < 0:
                    continue
                m = v / 10.0
                if m < 0:
                    neg[i][0] += 1
                    neg[i][1] += m
                else:
                    p = pos[i]
                    p[0] += 1
                    p[1] += m
                    p[2] += m * m
                    if m > p[3]:
                        p[3] = m

    elev = [0] * grid.size
    elev_max = [0] * grid.size
    relief = [FLAT] * grid.size
    no_height = 0
    spreads = []
    for i in range(grid.size):
        if water[i] == LAND:
            n, s1, s2, mx = acc[i] if (acc[i][0] and owner[i] >= 0) else pos[i]
            if not n and neg[i][0]:  # a land hex whose only samples are below sea level (a polder at the coast)
                n, s1, mx = neg[i][0], neg[i][1], 0.0
                s2 = s1 * s1 / n  # no spread known: a single level
            if not n:
                no_height += 1
                continue
            mean = s1 / n
            std = math.sqrt(max(0.0, s2 / n - mean * mean))
            elev[i], elev_max[i] = round(mean), max(0, round(mx))
            relief[i] = classify_relief(mean, std)
            if owner[i] >= 0:
                spreads.append(std)
        elif neg[i][0]:
            elev[i] = min(0, round(neg[i][1] / neg[i][0]))  # mean depth of the samples under water
        # a water hex without any sample below 0 m (a tidal flat) stays at 0
    inherit_cells(grid, owner, water, relief, elev, elev_max, inherited)
    # --- water classes by depth and by distance to land ---------------------------------------------------
    assign_sea_classes(grid, water, elev, [bool(neg[i][0]) for i in range(grid.size)])
    print(f"    {no_height} land hexes without a height; relief: " + ", ".join(f"{t['name']} {sum(1 for i in range(grid.size) if water[i] == LAND and relief[i] == t['id'])}" for t in RELIEF_TABLE))

    # --- land cover (NBBG2022 lattice, Top10NL for dunes) and reclaimed land (RCE droogmakerijen) ----------
    cover, pct, reclaimed, cstats = landcover.cover_cells(grid, proj, owner, water, bbg, terrain, polders)
    inherit_cover(grid, owner, water, cover, pct, reclaimed, inherited)
    nl_land = [i for i in range(grid.size) if owner[i] >= 0]
    print(f"    land cover: {cstats['samples']} lattice samples, {cstats['borrowed']} hexes borrowed from a neighbour, {cstats['unsampled']} without cover; "
          + ", ".join(f"{k} {sum(1 for i in nl_land if cover[i] == n)}" for n, k in enumerate(landcover.KEYS) if n) + f"; reclaimed {sum(reclaimed)}")

    # --- vector layers ---------------------------------------------------------------------------------
    rect = (0.0, 0.0, width, height)
    nl_rings = _rings_out(cbs["outline"], NL_TOL, proj, rect)
    neighbours = []
    for c in ne["countries"]:
        rings = []
        for ring in c["rings"]:
            pts = clip_ring_to_rect([proj(lon, lat) for lon, lat in ring[:-1]], *rect)
            pts = simplify_ring(pts, NEIGHBOUR_TOL) if pts else []
            if len(pts) >= 3 and abs(ring_area(pts)) >= 0.5:
                rings.append(_flat(pts))
        if rings:
            neighbours.append({"name": c["name"], "rings": rings})
    waters = []
    for w in t10["waters"]:
        if w["kind"] == "sea":
            continue  # the sea is the background; its shore is the outline
        rings = _rings_out(w["rings"], WATER_TOL, proj)
        if rings:
            waters.append({"name": w["name"], "kind": w["kind"], "dry": w["dry"], "rings": rings})
    province_out = [{"code": p["code"], "abbr": p["abbr"], "name": p["name"], "rings": _rings_out(p["rings"], PROVINCE_TOL, proj)} for p in provinces]
    rivers, problems = waterways.rivers(nwb["stretches"], lambda x, y: proj.rd(x, y))
    for msg in problems:
        print(f"    ! {msg}")
    for r in rivers:
        r["rank"] = r["prio"]

    x_min, y_min, x_max, y_max = frame_rd()
    tables = {
        "water": WATER_TABLE, "water_cleanup": WATER_CLEANUP_TABLE, "relief": RELIEF_TABLE, "cover": COVER_TABLE, "reclaimed": landcover.RECLAIMED_TABLE,
        "islands": [{"code": c, "name": n} for c, n in ISLANDS.items()],
        "notes": {"water": WATER_NOTE, "water_cleanup": WATER_CLEANUP_NOTE, "relief": RELIEF_NOTE, "cover": COVER_NOTE, "reclaimed": landcover.RECLAIMED_NOTE, "islands": ISLANDS_NOTE},
    }
    write_web(
        "world.json",
        {
            "version": 3,
            "grid": {"radius": round(HEX_RADIUS_KM, 6), "cols": grid.cols, "rows": grid.rows},
            "width": round(width, 1), "height": round(height, 1), "margin": 0,
            "projection": {"crs": "EPSG:28992", "origin_x": proj.origin_x, "origin_y": proj.origin_y,
                           "frame_rd": [x_min, y_min, x_max, y_max], "lon": list(FRAME_LON), "lat": list(FRAME_LAT)},
            "owner": owner, "county": county, "elev": elev, "elev_max": elev_max,
            "water": water, "relief": relief, "cover": cover, "pct": pct, "reclaimed": reclaimed,
            "tables": tables,
            "states": [{"code": p["code"], "abbr": p["abbr"], "name": p["name"]} for p in provinces],
            "counties": [{"code": g["code"], "name": g["name"]} for g in gemeenten],
            "rivers": rivers,
            "outline": {"nl": nl_rings, "neighbours": neighbours},
            "waters": waters,
            "provinces": province_out,
        },
    )
    save_interim(
        "_world",
        {
            "grid": grid.to_dict(),
            "projection": proj.to_dict(),
            "owner": owner,
            "county": county,
            "county_samples": [cell_gemeenten[i] if owner[i] >= 0 else [] for i in range(grid.size)],
            "states": [p["code"] for p in provinces],
            "counties": [g["code"] for g in gemeenten],
            "water": water,
            "cover": cover,
            "pct": pct,
            "reclaimed": reclaimed,
        },
    )
