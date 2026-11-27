"""Land cover and reclaimed land: the rules (pure functions, tested directly) and their tables. Used by world.py.

Land cover of a hex = the largest group among its land samples, with an urban override. The samples are the points of a
500 m lattice in RD New (about 73 per hex) read from CBS NBBG2022; the one category that lumps dunes and heath ("open droog
natuurlijk terrein", 61) is split with Top10NL terrein and the position of the hex. See docs/DATA_CONTRACTS.md.
"""

from __future__ import annotations

import math

NONE, WOODS, HEATH, DUNES, GRASSLAND, ARABLE, GLASSHOUSES, WETLAND, URBAN = range(9)

# (id, key, name, colour, NBBG2022 source categories, rule)
_CLASSES = [
    (NONE, "none", "None", None, [], "Water, foreign land or no data: the hex is not Dutch land (or has no land sample, which the check reports)."),
    (WOODS, "woods", "Woods", "#3f6b3a", ["60 Bos"], "NBBG forest: natural and production woods, wet woods, clear-fells."),
    (HEATH, "heath", "Heath and open dry nature", "#9a6f8e",
     ["61 Open droog natuurlijk terrein, not dunes"],
     "NBBG open dry natural terrain (dry heath, grassy nature, drift sand) that is not dunes. Dunes are told apart below."),
    (DUNES, "dunes", "Dunes and beach", "#e2d197",
     ["61 Open droog natuurlijk terrein, Top10NL duin or coastal"],
     "NBBG open dry natural terrain that Top10NL maps as duin, or, in a coastal hex (next to the North Sea or a tidal water), as zand or "
     "anything but heide: dunes, beach and coastal sand."),
    (GRASSLAND, "grassland", "Grassland and pasture", "#8fb55a",
     ["53 Agrarisch grasland", "51 Overig agrarisch terrein", "40 Stedelijk groen", "41 Sportterrein", "42 Volkstuin", "43 Dagrecreatief terrein"],
     "Pasture and hay land (BRP crop parcels), farmyards and the rest of agricultural land, and open green land inside settlements: "
     "parks, sports fields, allotments, day-recreation grounds. The default Dutch farmland."),
    (ARABLE, "arable", "Arable land", "#d9be62", ["52 Akker en meerjarige teelt"],
     "NBBG arable land and perennial crops (BRP crop parcels): cereals, potatoes, beets, maize, bulbs, orchards, tree nurseries."),
    (GLASSHOUSES, "glasshouses", "Glasshouses", "#9cc4d4", ["50 Glastuinbouw"], "NBBG greenhouse horticulture (the glass-covered part)."),
    (WETLAND, "wetland", "Wetland", "#6fa598", ["62 Open nat natuurlijk terrein"],
     "NBBG open wet natural terrain: reed, marsh, salt marsh, wet heath, bare tidal flats that are land at mean high water."),
    (URBAN, "urban", "Urban", "#b4a393",
     ["20 Woonterrein", "21 Detailhandel en horeca", "22 Openbare voorziening", "23 Sociaal-culturele voorziening", "24 Bedrijfsterrein",
      "12 Vliegveld", "30 Stortplaats", "33 Delfstofwinplaats", "34 Bouwterrein", "35 Semi-verhard overig terrein", "36 Zonnepark",
      "10 Spoorterrein", "11 Hoofdweg", "13 Metro en sneltram", "32 Begraafplaats", "44 Verblijfsrecreatief terrein"],
     "Built-up land and traffic land. The hex is urban when built-up land (the first eleven categories: housing, retail, public and "
     "social buildings, business and industry, airfields, landfills, mines, building sites, other paved land, solar parks) is 30% or more "
     "of its land samples (not where glasshouses are at least as common as built-up land); otherwise urban competes like any other class, with roads, "
     "rail, cemeteries and holiday parks added."),
]
COVER_TABLE = [
    {"id": i, "key": k, "name": n, **({"color": c} if c else {}), "sources": s, "rule": r} for i, k, n, c, s, r in _CLASSES
]
KEYS = [c[1] for c in _CLASSES]  # index = id
PCT_KEYS = KEYS[1:]
URBAN_OVERRIDE = 0.30

COVER_NOTE = (
    "Each hex takes the class that most of its land samples fall in, with one override: a hex that is 30% or more built-up is urban, unless glasshouses "
    "are at least as common there as built-up land (the Westland keeps its glass). "
    "The samples are the points of a 500 m lattice (about 73 per hex) read from the CBS Nieuw Bestand Bodemgebruik 2022; `pct` is the share of "
    "each class among them. NBBG's 'open dry natural terrain' is split into dunes and heath with Top10NL terrein and the coast. "
    "A hex is judged on its land samples only: ditches, lakes and canals do not count. Samples are land use as CBS maps it from "
    "parcels of 0.1 to 1 ha, so a small park or farm yard inside a town is absorbed by its surroundings."
)
RECLAIMED_NOTE = (
    "`reclaimed` is 1 for land reclaimed from water (droogmakerijen: Haarlemmermeer, the Beemster, Schermer and Purmer, the Wieringermeer, "
    "the Noordoostpolder, Oostelijk and Zuidelijk Flevoland and the older lake polders). It is the share of 19 sample points of the hex that "
    "lie inside a droogmakerij of the RCE Landschapsatlas: 50% or more makes the hex reclaimed. Land won from tidal flats by embanking "
    "(inpolderingen, Zeeland's and Groningen's polders) is not part of that dataset and is not flagged."
)
RECLAIMED_TABLE = {
    "key": "reclaimed",
    "name": "Reclaimed land",
    "source": "RCE Landschapsatlas 'droogmakerijen' (245 polygons; Geuze and Feddes, Polders! Gedicht Nederland, 2005)",
    "rule": "A Dutch land hex is reclaimed (1) when at least half of its 19 sample points lie inside a droogmakerij polygon, else 0.",
    "min_share": 0.5,
    "points": 19,
}

# --- NBBG2022 category -> class -------------------------------------------------------------------------------------

_BY_CODE: dict[int, int] = {}
for _id, _key, _n, _c, _src, _r in _CLASSES:
    for _s in _src:
        if _id not in (DUNES,):  # 61 is split by split_open_dry, the one category that maps to two classes
            _BY_CODE[int(_s.split()[0])] = _id
OPEN_DRY = 61
_BY_CODE[OPEN_DRY] = HEATH
BUILT_UP = {20, 21, 22, 23, 24, 12, 30, 33, 34, 35, 36}  # counts towards the 30% urban override
LAND_CODES = set(_BY_CODE)  # every other NBBG category is water (70-83) or foreign (90)


def nbbg_class(code: int, dunes: bool = False) -> int:
    """Class id of an NBBG category, or NONE for water, foreign land and unknown codes. `dunes` says whether a category-61
    sample is dunes (see split_open_dry)."""
    if code == OPEN_DRY:
        return DUNES if dunes else HEATH
    return _BY_CODE.get(code, NONE)


def split_open_dry(terrain_type: str | None, coastal: bool) -> bool:
    """True if an NBBG open-dry-nature sample is dunes (else heath). terrain_type: the Top10NL terrein type at the point
    ('duin', 'zand', 'heide') or None; coastal: the hex is next to the North Sea or a tidal water. Top10NL duin is dunes; heide is heath;
    anything else (zand, other, nothing) is dunes in a coastal hex (beach, dune grassland) and heath inland (drift sand)."""
    if terrain_type == "duin":
        return True
    if terrain_type == "heide":
        return False
    return coastal


def classify(counts: dict[int, int], built_up: int) -> int:
    """Cover class id from the sample counts per class id (NONE ignored) and the number of built-up samples.

    No samples -> NONE. Built-up share of the land samples >= 30% -> URBAN, except in a glasshouse district: where glasshouses
    are at least as common as built-up land (Westland, Aalsmeer: horticulture is the land use and the towns lie in it) the override
    does not apply. Else the largest class; ties go to the class listed first in TIE_ORDER (rare: it takes an exact split)."""
    total = sum(n for k, n in counts.items() if k != NONE)
    if total <= 0:
        return NONE
    if built_up >= URBAN_OVERRIDE * total and counts.get(GLASSHOUSES, 0) < built_up:
        return URBAN
    top = max(counts.get(k, 0) for k in TIE_ORDER)
    return next(k for k in TIE_ORDER if counts.get(k, 0) == top)


TIE_ORDER = [GLASSHOUSES, URBAN, WETLAND, WOODS, DUNES, HEATH, ARABLE, GRASSLAND]


def shares(counts: dict[int, int]) -> dict[str, int]:
    """Whole-number percentages per class key summing to exactly 100 (largest remainder), 0 for all without samples."""
    total = sum(counts.get(k, 0) for k in range(1, 9))
    if total <= 0:
        return {k: 0 for k in PCT_KEYS}
    raw = {k: counts.get(i, 0) * 100 / total for i, k in enumerate(KEYS) if i}
    out = {k: int(v) for k, v in raw.items()}
    left = 100 - sum(out.values())
    for k in sorted(raw, key=lambda k: (-(raw[k] - out[k]), TIE_ORDER.index(KEYS.index(k)))):
        if left <= 0:
            break
        out[k] += 1
        left -= 1
    return out


# --- reclaimed land ------------------------------------------------------------------------------------------------


def hex_lattice(radius: float, rings: int = 2) -> list[tuple[float, float]]:
    """A hexagonal lattice of 1 + 3 r (r + 1) points (19 for rings=2) that fills a hex of the given radius evenly: the
    spacing is chosen so that every point stands for an equal part of the hex (centre first)."""
    n = 1 + 3 * rings * (rings + 1)
    s = radius * math.sqrt(3.0 / n)
    pts = [(0.0, 0.0)]
    for i in range(-rings, rings + 1):
        for j in range(-rings, rings + 1):
            if (i or j) and max(abs(i), abs(j), abs(i + j)) <= rings:
                pts.append((s * (i + j / 2), s * j * math.sqrt(3) / 2))
    return pts


def is_reclaimed(hits: int, points: int, min_share: float = RECLAIMED_TABLE["min_share"]) -> int:
    """1 if at least `min_share` of a hex's sample points lie inside a droogmakerij."""
    return 1 if points and hits >= min_share * points else 0


# --- the builder part: samples -> hexes ----------------------------------------------------------------------------


def cover_cells(grid, proj, owner, water, nbbg, terrain, polders, *, coastal_water=(1, 2, 4), borrow_rings=2):
    """Land cover, shares and the reclaimed flag of every cell.

    nbbg: the interim of the nbbg source ({x0, y0, step, codes}); terrain: top10nl_terrein's polygons; polders: rce_droogmakerijen's.
    Only Dutch land cells (owner >= 0) are judged. Returns (cover, pct, reclaimed, stats). A land hex without any NBBG land sample
    borrows the cover and shares of the nearest sampled hex within `borrow_rings` hex steps (counted in stats["borrowed"]).
    """
    from ..core.geo import Shape, ShapeIndex

    def shape(rings):
        return Shape([[proj.rd(x, y) for x, y in r] for r in rings])

    terr_idx = ShapeIndex([shape(t["rings"]) for t in terrain], cell_km=20)
    terr_type = [t["type"] for t in terrain]
    coastal = [False] * grid.size
    for i in range(grid.size):
        if owner[i] >= 0:
            coastal[i] = any(water[j] in coastal_water for j in grid.neighbours(i))

    counts = [[0] * 9 for _ in range(grid.size)]
    built = [0] * grid.size
    x0, y0, step = nbbg["x0"], nbbg["y0"], nbbg["step"]
    for r, row in enumerate(nbbg["codes"]):
        for c, code in enumerate(row):
            if code not in LAND_CODES:
                continue
            x, y = proj.rd(x0 + (c + 0.5) * step, y0 - (r + 0.5) * step)
            i = grid.cell_at(x, y)
            if i < 0 or owner[i] < 0:
                continue
            dunes = False
            if code == OPEN_DRY:
                k = terr_idx.locate(x, y)
                dunes = split_open_dry(terr_type[k] if k >= 0 else None, coastal[i])
            counts[i][nbbg_class(code, dunes)] += 1
            built[i] += code in BUILT_UP

    cover = [NONE] * grid.size
    for i in range(grid.size):
        if owner[i] >= 0:
            cover[i] = classify(dict(enumerate(counts[i])), built[i])
    pct = {k: [0] * grid.size for k in PCT_KEYS}
    stats = {"samples": sum(sum(c) for c in counts), "borrowed": 0, "unsampled": 0}
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        src = i
        if cover[i] == NONE:  # nothing but water in the lattice: look at the neighbours, nearest ring first
            ring, seen = [i], {i}
            for _ in range(borrow_rings):
                ring = [j for k in ring for j in grid.neighbours(k) if j not in seen and not seen.add(j)]
                best = max((j for j in ring if owner[j] >= 0 and cover[j] != NONE), key=lambda j: sum(counts[j]), default=None)
                if best is not None:
                    src = best
                    break
            if src == i:
                stats["unsampled"] += 1
                continue
            stats["borrowed"] += 1
            cover[i] = cover[src]
        for k, v in shares(dict(enumerate(counts[src]))).items():
            pct[k][i] = v

    # reclaimed land: the share of a hex's 19 sample points inside a droogmakerij
    polder_idx = ShapeIndex([shape(p["rings"]) for p in polders], cell_km=30)
    offsets = hex_lattice(grid.radius, 2)
    reclaimed = [0] * grid.size
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        cx, cy = grid.center(*grid.col_row(i))
        hits = sum(polder_idx.locate(cx + dx, cy + dy) >= 0 for dx, dy in offsets)
        reclaimed[i] = is_reclaimed(hits, len(offsets))
    return cover, pct, reclaimed, stats
