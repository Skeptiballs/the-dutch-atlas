"""Ranks, peers and the Gold rule (helper, no build()). Pure functions, tested in tests/test_cities.py."""

from __future__ import annotations

import math

PEERS = 5
RANK_KEYS = ["population", "food", "production", "gold", "science", "culture", "growth"]


def rank(values: list, populations: list) -> list:
    """Rank of every item, 1 = highest value; None where the value is None. The non-None ranks are a permutation of 1..n.
    Ties are broken by population (the larger first), then by position, so the result does not depend on sort stability."""
    order = sorted((i for i, v in enumerate(values) if v is not None), key=lambda i: (-values[i], -(populations[i] or 0), i))
    out = [None] * len(values)
    for r, i in enumerate(order, 1):
        out[i] = r
    return out


def add_ranks(rows: list[dict], value) -> None:
    """Fill rows[i]["ranks"] for RANK_KEYS. `value(row, key)` returns the number to rank by (or None)."""
    pops = [r["population"] for r in rows]
    for r in rows:
        r["ranks"] = {}
    for key in RANK_KEYS:
        for r, k in zip(rows, rank([value(r, key) for r in rows], pops)):
            r["ranks"][key] = k


def peers(populations: list[int], i: int, n: int = PEERS) -> list[int]:
    """Indices of the `n` other items whose population is nearest to item i's, by ratio (|log(p / q)|), nearest first."""
    lp = math.log(populations[i])
    return [j for _, j in sorted((abs(math.log(p) - lp), j) for j, p in enumerate(populations) if j != i)[:n]]


# ---------------------------------------------------------------- the Gold rule


def smallest_region(gm: dict, gdp_regions: dict) -> dict | None:
    """The GDP region of a gemeente: its COROP-plus area if CBS publishes a GDP for that code, else its COROP area.

    `gm` is the gemeente's row of cbs_indeling ({corop, corop_name, cp, cp_name}); `gdp_regions` is cbs_bbp_regio's regions
    ({code: {name, type, gdp_eur}}). The COROP-plus code is listed for every gemeente, but only 19 of them have a GDP, so
    a code absent from the table (or without a published value) does not count."""
    for code in (gm.get("cp"), gm.get("corop")):
        reg = gdp_regions.get(code)
        if reg and reg.get("gdp_eur") is not None:
            return {"code": code, "name": reg["name"], "type": reg["type"], "gdp": reg["gdp_eur"]}
    return None


def assign_gold(cities: list[dict], regions: list[dict | None]) -> list[dict | None]:
    """Who carries each region's Gold. `cities` are sorted by population, largest first (the rows only need `id`);
    `regions[i]` is city i's smallest region (see `smallest_region`) or None.

    The most populous city of a region carries it: its gold = the region's GDP. The others get gold None and name the carrier.
    Returns, per city, {"region": ..., "gold": number|None, "carried_by": id} (None where the city has no region)."""
    carrier: dict[str, str] = {}
    for c, reg in zip(cities, regions):
        if reg is not None:
            carrier.setdefault(reg["code"], c["id"])  # first = most populous
    out = []
    for c, reg in zip(cities, regions):
        if reg is None:
            out.append(None)
            continue
        by = carrier[reg["code"]]
        out.append({"region": reg, "gold": reg["gdp"] if by == c["id"] else None, "carried_by": by})
    return out
