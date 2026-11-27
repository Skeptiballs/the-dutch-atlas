"""Water clean-up of the hex mask (rules A, B and C of `tables.water_cleanup`, see docs/DATA_CONTRACTS.md).

Product rule: the hex is the truth, and the renderer draws every water body as a smoothed outline of the hex mask. A water
body narrower than a hex then shows up as a pond with rings round it. These pure functions (no I/O, tested in
tests/test_waterclean.py) tidy the mask before heights and land cover are added:

* A  `close_border_gaps`: a water component that no Top10NL large water covers and that is not part of the open sea is a gap between
  the CBS outline and Natural Earth. It becomes land (rule: `land_from_neighbours`).
* B  `connect_water`: a named large water that the 4-of-7 rule left in pieces (Randmeren, Haringvliet ...) is chained into one
  continuous string of water hexes along the water body: the cheapest path of cells whose centre lies within one hex radius of
  its Top10NL polygon, with the cost growing towards the edge of that reach.
* C  `remove_specks`: an inland water component of a single hex that is not part of a kept water becomes land.

Cells here use the world.json encoding: `owner` -1 water, -2 foreign land, >= 0 province; `county` gemeente or -1; `water` is the
class (0 land). Every function mutates those lists in place and returns the cells it changed.
"""

from __future__ import annotations

import heapq
import math
from collections import Counter

LAND, LAKE, ESTUARY = 0, 3, 4
WATER, FOREIGN = -1, -2

# Rule B: how far from a water's polygon a hex centre may lie to carry its chain, and how the cost grows towards that edge.
REACH_HEX_RADII = 1.0
EDGE_COST = 2.0  # a land cell costs 1 + EDGE_COST * (distance / reach): 1 inside the polygon, 3 at the edge of the reach
WET_COST = 0.01  # a hex that is already water is (nearly) free

# The named waters whose fragments rule B joins, in order along the water. `waters` are Top10NL names. Where the source has no polygon
# of its own (Wolderwijd, Eemmeer, Drontermeer, Vossemeer) or leaves a gap, the next polygons in the list are linked by a straight
# line of at most BRIDGE_KM, which the reach then widens into the corridor. `attach` = also join the chain to the open water (the
# largest water component) when that takes at most this many land hexes. `separate`: province abbreviations the chain must keep apart.
BRIDGE_KM = 15.0
CHAINS = [
    {"name": "Randmeren", "waters": ["Zwarte Meer", "Ketelmeer", "Vossemeer", "Drontermeer", "Veluwemeer", "Wolderwijd", "Nuldernauw", "Eemmeer", "Gooimeer"],
     "attach": 3, "separate": [("FL", "GE"), ("FL", "UT")]},
    {"name": "Haringvliet", "waters": ["Haringvliet", "Hollandsch Diep", "Volkerak", "Krammer"], "attach": 0},
    {"name": "Grevelingen", "waters": ["Grevelingenmeer"], "attach": 0},
    {"name": "Lauwersmeer", "waters": ["Lauwersmeer"], "attach": 0},
]


# --- components ------------------------------------------------------------------------------------


def water_components(grid, owner) -> list[list[int]]:
    """The connected groups (6-neighbour) of water cells, smallest first."""
    seen, comps = set(), []
    for i in range(grid.size):
        if owner[i] != WATER or i in seen:
            continue
        stack, comp = [i], []
        seen.add(i)
        while stack:
            a = stack.pop()
            comp.append(a)
            for b in grid.neighbours(a):
                if owner[b] == WATER and b not in seen:
                    seen.add(b)
                    stack.append(b)
        comps.append(sorted(comp))
    comps.sort(key=lambda c: (len(c), c[0]))
    return comps


def inland_components(grid, owner) -> list[list[int]]:
    """Every water component except the largest (the North Sea and all that hangs on it)."""
    return water_components(grid, owner)[:-1]


# --- turning water into land (A and C) --------------------------------------------------------------


def _top(values, first):
    """Most common value; ties go to the one seen first."""
    counts = Counter(values)
    best = max(counts.values())
    return next(v for v in first if counts[v] == best)


def land_from_neighbours(grid, owner, county, water, cells) -> list[int]:
    """Turn water cells into land that inherits from the land around it. Returns the cells in the order they were settled.

    Owner: the majority of the land neighbours; foreign (-2) when more of them are foreign than Dutch, Dutch on a tie. A Dutch cell
    takes the province that most of the Dutch neighbours have and, among those, their most common gemeente. A cell whose neighbours
    are all water waits until a neighbour has been settled (a component of several cells is filled from its edge inwards).
    """
    pending, done = set(cells), []
    while pending:
        step = []
        for i in sorted(pending):
            land = [j for j in grid.neighbours(i) if owner[j] != WATER]
            if not land:
                continue
            dutch = [j for j in land if owner[j] >= 0]
            if len(land) - len(dutch) > len(dutch):
                step.append((i, FOREIGN, -1))
                continue
            prov = _top([owner[j] for j in dutch], [owner[j] for j in dutch])
            same = [county[j] for j in dutch if owner[j] == prov]
            step.append((i, prov, _top(same, same)))
        if not step:
            break  # nothing but water around the rest: leave it
        for i, o, c in step:
            owner[i], county[i], water[i] = o, c, LAND
            pending.discard(i)
            done.append(i)
    return done


def close_border_gaps(grid, owner, county, water, covered) -> list[int]:
    """Rule A. covered[i]: some sample point of cell i lies in a Top10NL large water (any kind, the North Sea too).

    A water component other than the open sea without a covered cell is a gap between the two outlines: it becomes land.
    """
    gaps = [i for comp in inland_components(grid, owner) if not any(covered[i] for i in comp) for i in comp]
    return land_from_neighbours(grid, owner, county, water, gaps)


def remove_specks(grid, owner, county, water, keep=frozenset()) -> list[int]:
    """Rule C: every inland water component of a single cell, unless that cell is in `keep`, becomes land."""
    specks = [c[0] for c in inland_components(grid, owner) if len(c) == 1 and c[0] not in keep]
    return land_from_neighbours(grid, owner, county, water, specks)


# --- rule B: chains of water hexes along a water body --------------------------------------------------------


def _segment_distance(px, py, ax, ay, bx, by) -> float:
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def distance_to_rings(x, y, rings, inside) -> float:
    """Distance (km) from a point to the polygon `rings` ([[(x, y), ...], ...], map km); 0 when `inside(x, y)` says it is in it."""
    if inside(x, y):
        return 0.0
    best = math.inf
    for ring in rings:
        for k in range(len(ring)):
            ax, ay = ring[k - 1]
            bx, by = ring[k]
            d = _segment_distance(x, y, ax, ay, bx, by)
            if d < best:
                best = d
    return best


def bridge(rings_a, rings_b, max_km):
    """The shortest straight link between two polygons (lists of rings): a 2-point ring [(x, y), (x, y)], or None if they lie
    further than max_km apart. Joins two parts of one water that the source data leaves a gap between (Eemmeer, Drontermeer ...)."""
    best, link = max_km, None
    for ra in rings_a:
        for pa in ra:
            for rb in rings_b:
                for pb in rb:
                    d = math.hypot(pa[0] - pb[0], pa[1] - pb[1])
                    if d < best:
                        best, link = d, [pa, pb]
    return link


def _path(grid, wet, zone, reach, sources, targets, blocked) -> list[int] | None:
    """Cheapest path from any source to any target through zone cells (water is nearly free); the cells after the source."""
    heap = [(0.0, s) for s in sources]
    best = {s: 0.0 for s in sources}
    prev: dict[int, int] = {}
    heapq.heapify(heap)
    while heap:
        d, i = heapq.heappop(heap)
        if d > best.get(i, math.inf):
            continue
        if i in targets:
            out = [i]
            while out[-1] in prev:
                out.append(prev[out[-1]])
            return out[::-1][1:]
        for j in grid.neighbours(i):
            if j in blocked or j not in zone:
                continue
            step = WET_COST if wet[j] else 1.0 + EDGE_COST * zone[j] / reach
            if d + step < best.get(j, math.inf):
                best[j] = d + step
                prev[j] = i
                heapq.heappush(heap, (d + step, j))
    return None


def connect_water(grid, owner, county, water, kind, zone, reach, seeds, *, attach=0, separate=(), protected=frozenset()) -> dict:
    """Rule B for one named water. Turns land cells into water of class `kind` so that the water's fragments form one chain.

    zone: {cell: km from the cell centre to the water's polygons} for cells within `reach` km of them; seeds: the cells that belong to
    the water already (some sample point in its polygons). Fragments are the connected groups of water cells inside the zone that hold a
    seed. The two nearest fragments are joined by the cheapest path of zone cells, again and again, until one is left; with `attach` > 0
    the chain is then also joined to the largest water component when that costs at most that many land cells. Never converted: foreign
    land, a cell in `protected` (a city hex), and a cell that is the last land hex of its gemeente (reported under "refused").
    separate: pairs of province indexes (a, b) that the water must keep apart. Where a hex of a still touches a hex of b after the chain
    (a hex that lies beside the water but on the far shore), the one of the two nearer to the water (inside the zone) becomes water too.
    Returns {"cells": [...], "fragments": n before, "joined": bool, "refused": [(cell, gemeente)], "sealed": [cells], "touching": [(a cell, b cell)]}.
    """
    wet = [o == WATER for o in owner]
    left = Counter(county[i] for i in range(grid.size) if owner[i] >= 0 and county[i] >= 0)
    blocked = {i for i in range(grid.size) if owner[i] == FOREIGN or i in protected}
    refused: list[tuple[int, int]] = []

    def fragments():
        seen, out = set(), []
        for s in sorted(seeds):
            if not wet[s] or s in seen or s not in zone:
                continue
            stack, comp = [s], {s}
            seen.add(s)
            while stack:
                a = stack.pop()
                for b in grid.neighbours(a):
                    if wet[b] and b in zone and b not in comp:
                        comp.add(b)
                        seen.add(b)
                        stack.append(b)
            out.append(comp)
        return out

    def settle(path):
        """Convert the land cells of a path, unless that would take a gemeente's last hex (then block them and say so)."""
        take = Counter(county[i] for i in path if not wet[i])
        gone = {g for g, n in take.items() if g >= 0 and left[g] - n <= 0}
        if gone:
            for i in path:
                if not wet[i] and county[i] in gone:
                    blocked.add(i)
                    refused.append((i, county[i]))
            return False
        for i in path:
            if not wet[i]:
                left[county[i]] -= 1
                owner[i], county[i], water[i], wet[i] = WATER, -1, kind, True
                changed.append(i)
        return True

    changed: list[int] = []
    frags = fragments()
    n_before = len(frags)
    while len(frags) > 1:
        frags.sort(key=len, reverse=True)
        tree, rest = frags[0], frags[1:]
        targets = set().union(*rest)
        path = _path(grid, wet, zone, reach, tree, targets, blocked)
        if path is None:
            break
        if settle(path):
            frags = fragments()
    joined = len(frags) <= 1
    if joined and attach and frags:
        comps = water_components(grid, owner)
        sea = set(comps[-1])
        if not frags[0] & sea:
            wide = {**zone}
            for i in sea:  # the open water is a target even where it lies a little beyond the reach
                wide.setdefault(i, reach)
            path = _path(grid, wet, wide, reach, frags[0], sea, blocked)
            if path is not None and sum(1 for i in path if not wet[i]) <= attach:
                settle(path)
    sealed: list[int] = []
    touching: list[tuple[int, int]] = []
    for a, b in separate:
        while True:
            contacts = [(i, j) for i in range(grid.size) if owner[i] == a for j in grid.neighbours(i) if owner[j] == b]
            contacts = [(i, j) for i, j in contacts if (i in zone or j in zone) and not ({i, j} <= blocked)]
            if not contacts:
                break
            i, j = min(contacts, key=lambda c: min(zone.get(c[0], math.inf) if c[0] not in blocked else math.inf,
                                                   zone.get(c[1], math.inf) if c[1] not in blocked else math.inf))
            first = min((i, j), key=lambda c: zone.get(c, math.inf) if c not in blocked else math.inf)
            if first in blocked or first not in zone:
                blocked.add(first)
                continue
            if settle([first]):
                sealed.append(first)
    for a, b in separate:
        touching += [(i, j) for i in range(grid.size) if owner[i] == a for j in grid.neighbours(i) if owner[j] == b]
    return {"cells": changed, "fragments": n_before, "joined": joined, "refused": refused, "sealed": sealed, "touching": touching}
