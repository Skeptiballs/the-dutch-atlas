"""Where a city banner sits (helper, no build()): the main town of the gemeente, and the land hex that carries the banner.

Position, in this order:

1. **Top10NL place.** The built-up core (woonkern) with the gemeente's name (`ALIASES` adds the everyday name of two of
   them: Top10NL writes Den Haag where CBS writes 's-Gravenhage), whose centroid lies inside the gemeente. The centroid of the
   built-up area, not a point of its own: the PDOK service has no point layer with data. Several of the same name: the one with the most inhabitants.
2. **Urban hexes.** A gemeente with no place of its name (Haarlemmermeer, Zaanstad, Westland ...): the mean of the centres of
   its urban land hexes (cover `urban`), or of all its land hexes if it has none.

The banner hex (`cell`) is the land hex containing the position, if that hex belongs to the gemeente. Otherwise it is the
gemeente's urban hex nearest to the position (any land hex of the gemeente if it has no urban hex). Hexes belong to exactly
one gemeente, so two cities never share one.
"""

from __future__ import annotations

import math
import unicodedata

URBAN = 8  # world.json cover id of urban hexes

# CBS gemeente name -> other names Top10NL may use for its main place
ALIASES = {"'s-Gravenhage": ["Den Haag"], "'s-Hertogenbosch": ["Den Bosch"]}


def norm(name: str | None) -> str:
    """Lower-case letters and digits only, accents folded: "'s-Hertogenbosch" and "’s-Hertogenbosch" compare equal."""
    s = unicodedata.normalize("NFKD", name or "")
    return "".join(ch for ch in s.lower() if ch.isalnum())


def find_place(gemeente: str, places: list[dict], shape) -> dict | None:
    """The woonkern named like the gemeente whose centroid lies in `shape` (a core.geo.Shape in RD metres); most inhabitants wins."""
    wanted = {norm(n) for n in [gemeente, *ALIASES.get(gemeente, [])]}
    cands = [
        p for p in places
        if p.get("type") == "woonkern" and {norm(p.get("name")), norm(p.get("official"))} & wanted and shape.contains(*p["centroid"])
    ]
    return max(cands, key=lambda p: (p.get("inhabitants") or 0, p["id"])) if cands else None


def urban_pool(footprint: list[int], cover: list[int]) -> list[int]:
    return [c for c in footprint if cover[c] == URBAN] or list(footprint)


def centroid_of_cells(grid, cells: list[int]) -> tuple[float, float]:
    pts = [grid.center(*grid.col_row(c)) for c in cells]
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)


def banner_cell(grid, county: list[int], cover: list[int], footprint: list[int], gi: int, x: float, y: float) -> tuple[int, bool]:
    """(cell, nudged): the hex under (x, y) if it belongs to gemeente `gi`, else the nearest urban hex of the gemeente."""
    c = grid.cell_at(x, y)
    if 0 <= c < len(county) and county[c] == gi:
        return c, False

    def dist(cell: int) -> tuple[float, int]:
        cx, cy = grid.center(*grid.col_row(cell))
        return math.hypot(cx - x, cy - y), cell

    return min(urban_pool(footprint, cover), key=dist), True
