"""Helpers for line features (rail, motorways): node clustering, merging end to end, generalising and joining leaf ends.

Not a builder (no build()). All coordinates are metres in one flat plane (RD New metres or map km * 1000). An *edge* is a dict with
`pts` (list of (x, y)) and a `key` (the class or road number; only edges with the same key are merged). Nothing here knows about hexes.
"""

from __future__ import annotations

import math
from collections import defaultdict

from ..core.geo import douglas_peucker


def dist(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def seg_dist(p, a, b) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def path_length(pts) -> float:
    return sum(dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def cluster_nodes(edges: list[dict], tol: float) -> dict[int, tuple[float, float]]:
    """Give every edge `n0` and `n1` (node ids): end points closer than `tol` share a node, and the edge's end vertices move to the node's mean
    position. Returns node id -> (x, y)."""
    ends = []
    for i, e in enumerate(edges):
        ends.append((i, 0, e["pts"][0]))
        ends.append((i, 1, e["pts"][-1]))
    parent = list(range(len(ends)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    grid = defaultdict(list)
    for k, (_, _, q) in enumerate(ends):
        grid[(int(q[0] // tol), int(q[1] // tol))].append(k)
    for k, (_, _, q) in enumerate(ends):
        cx, cy = int(q[0] // tol), int(q[1] // tol)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for k2 in grid.get((cx + dx, cy + dy), ()):
                    if k2 > k and dist(q, ends[k2][2]) <= tol:
                        parent[find(k2)] = find(k)
    groups = defaultdict(list)
    for k in range(len(ends)):
        groups[find(k)].append(k)
    node_of, xy = {}, {}
    for nid, ks in enumerate(groups.values()):
        xy[nid] = (sum(ends[k][2][0] for k in ks) / len(ks), sum(ends[k][2][1] for k in ks) / len(ks))
        for k in ks:
            node_of[(ends[k][0], ends[k][1])] = nid
    for i, e in enumerate(edges):
        e["n0"], e["n1"] = node_of[(i, 0)], node_of[(i, 1)]
        e["pts"] = [xy[e["n0"]], *e["pts"][1:-1], xy[e["n1"]]] if len(e["pts"]) > 2 else [xy[e["n0"]], xy[e["n1"]]]
    return xy


def merge_chains(edges: list[dict]) -> list[dict]:
    """Join edges end to end where exactly two edges of the same `key` meet at a node. Returns chains {key, pts, n0, n1, length, parts}
    (`parts` = how many edges went in). Edges need `n0`/`n1` from cluster_nodes()."""
    adj = defaultdict(list)
    for i, e in enumerate(edges):
        adj[e["n0"]].append(i)
        adj[e["n1"]].append(i)

    def joinable(n, key):
        a = adj[n]
        return len(a) == 2 and a[0] != a[1] and edges[a[0]]["key"] == edges[a[1]]["key"] == key

    def oriented(e, start):
        return list(e["pts"]) if e["n0"] == start else list(reversed(e["pts"]))

    seen: set[int] = set()
    chains = []
    for i0, e0 in enumerate(edges):
        if i0 in seen:
            continue
        seen.add(i0)
        pts, parts, key = list(e0["pts"]), 1, e0["key"]
        start_node, cur, last = e0["n0"], e0["n1"], i0
        while joinable(cur, key):
            nxt = [j for j in adj[cur] if j != last][0]
            if nxt in seen:
                break
            seen.add(nxt)
            e = edges[nxt]
            pts += oriented(e, cur)[1:]
            parts += 1
            cur = e["n1"] if e["n0"] == cur else e["n0"]
            last = nxt
        end_node = cur
        cur, last = start_node, i0
        while joinable(cur, key):
            nxt = [j for j in adj[cur] if j != last][0]
            if nxt in seen:
                break
            seen.add(nxt)
            e = edges[nxt]
            pts = list(reversed(oriented(e, cur)))[:-1] + pts
            parts += 1
            cur = e["n1"] if e["n0"] == cur else e["n0"]
            last = nxt
        start_node = cur
        chains.append({"key": key, "pts": pts, "n0": start_node, "n1": end_node, "length": path_length(pts), "parts": parts})
    return chains


def generalise(pts: list, tol: float) -> list:
    """Douglas-Peucker with fixed ends; a closed loop is split in two halves first so the start vertex does not matter."""
    if len(pts) > 3 and dist(pts[0], pts[-1]) < 1.0:
        m = len(pts) // 2
        return douglas_peucker(pts[: m + 1], tol)[:-1] + douglas_peucker(pts[m:], tol)
    return douglas_peucker(pts, tol)


def snap_leaves(lines: list[dict], max_d: float, only_key=None, dec: int = 1) -> int:
    """Connect each leaf end (an end point no other line shares) that stops within `max_d` of another line to the nearest point of that line,
    inserting that point into the other line too, so the two share a vertex. Lines are dicts with `key` and `pts`; returns how many ends moved."""
    cnt: dict = defaultdict(int)
    for l in lines:
        cnt[tuple(l["pts"][0])] += 1
        cnt[tuple(l["pts"][-1])] += 1
    n = 0
    for i, l in enumerate(lines):
        for end in (0, -1):
            p = tuple(l["pts"][end])
            if cnt[p] != 1 or (only_key is not None and l["key"] != only_key):
                continue
            best = (max_d, None, None, None)
            for j, m in enumerate(lines):
                if j == i:
                    continue
                for k in range(len(m["pts"]) - 1):
                    a, b = m["pts"][k], m["pts"][k + 1]
                    if max(a[0], b[0]) < p[0] - max_d or min(a[0], b[0]) > p[0] + max_d or max(a[1], b[1]) < p[1] - max_d or min(a[1], b[1]) > p[1] + max_d:
                        continue
                    d = seg_dist(p, a, b)
                    if d < best[0]:
                        dx, dy = b[0] - a[0], b[1] - a[1]
                        l2 = dx * dx + dy * dy
                        t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
                        best = (d, j, k, (round(a[0] + t * dx, dec), round(a[1] + t * dy, dec)))
            if best[1] is None or best[0] < 0.5:
                continue
            _, j, k, pt = best
            m = lines[j]
            if pt not in (tuple(m["pts"][k]), tuple(m["pts"][k + 1])):
                m["pts"].insert(k + 1, pt)
            if end == 0:
                l["pts"].insert(0, pt)
            else:
                l["pts"].append(pt)
            n += 1
    return n


def drop_orphans(lines: list[dict], min_length: float) -> tuple[list[dict], list[dict]]:
    """Remove groups of lines that touch nothing else (share no vertex) and total less than `min_length`. Returns (kept, dropped)."""
    par: dict = {}

    def find(a):
        while par.setdefault(a, a) != a:
            par[a] = par[par[a]]
            a = par[a]
        return a

    for i, l in enumerate(lines):
        for p in l["pts"]:
            par[find(("v", *p))] = find(("l", i))
    comp = defaultdict(list)
    for i in range(len(lines)):
        comp[find(("l", i))].append(i)
    drop = set()
    for members in comp.values():
        if sum(path_length(lines[i]["pts"]) for i in members) < min_length:
            drop |= set(members)
    return [l for i, l in enumerate(lines) if i not in drop], [lines[i] for i in sorted(drop)]


def flat(pts, nd: int = 1) -> list:
    """[(x, y), ...] -> [x0, y0, x1, y1, ...], consecutive duplicates removed after rounding."""
    out: list = []
    last = None
    for x, y in pts:
        q = (round(x, nd), round(y, nd))
        if q != last:
            out += [q[0], q[1]]
            last = q
    return out
