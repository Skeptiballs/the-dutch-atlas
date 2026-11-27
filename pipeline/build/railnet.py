"""The passenger rail network at hex scale: ProRail route sections -> classed, merged and generalised lines, plus the stations worth showing.

Not a builder (no build()); `infrastructure.py` calls build_rail(). Ported from the one-off design script (docs/design/data/rail.json),
now reproducible from the cached ProRail files. Everything is in RD New metres.

What ProRail's `trace` layer is: one centre line per route section (parallel tracks are already one line), tagged with the route number
`geocode`. Numbers of 500 and up are *emplacements* (station areas, yards) that connect the lines.

Steps: leave out foreign sections, heritage lines, yards and industrial sidings (by geocode); give every route a class; join end points
closer than 120 m into nodes; prune dangling station-area spurs; give station-area links the lowest class of the lines they join; drop
near-duplicate overlaps; merge sections end to end where two of the same class meet; generalise (Douglas-Peucker); connect leaf ends that
stop short of another line; drop small orphan fragments.
"""

from __future__ import annotations

import collections
import re
import unicodedata

from . import linework as L

# ---- classification by ProRail geocode (hand-picked, approximate: ProRail publishes no "intercity" flag) -----------------
FOREIGN = set(range(775, 791))  # sections beyond the border points
HERITAGE = {435, 209, 305, 463, 68, 69, 400, 405, 437}  # museum and steam lines, sidings
FREIGHT = {152, 155, 158, 165, 167, 950, 129, 130, 131, 22, 213, 228, 61, 58, 433, 451}  # Betuweroute, Havenspoorlijn, Zeeland branches ...
MAIN = {2, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20, 21, 23, 24, 25, 26, 28, 27, 50, 96, 128, 87, 88, 92, 89, 90, 93, 94, 80, 97, 98,
        100, 101, 105, 106, 107, 134, 112, 163, 114, 104, 146, 84, 139, 78, 75, 74, 73, 35, 108, 36, 32, 117, 46, 47,
        116, 119, 121, 120, 122, 127, 123, 125, 53, 51, 54, 55, 60, 57, 59, 62, 64, 63, 135, 161, 133, 144, 145, 164, 166, 38, 39, 41, 44, 124}
PRI = {"main": 2, "regional": 1, "freight": 0}
NON_REGULAR = {"Amsterdam Arena", "Utrecht Maliebaan", "Rotterdam Stadion"}  # event or museum stations

NODE_TOL = 120.0
OVERLAP_RADIUS, OVERLAP_FRACTION = 45.0, 0.85


def is_excluded(g: int) -> bool:
    if g in FOREIGN or g in HERITAGE:
        return True
    if 467 <= g <= 490:  # Rotterdam / Amsterdam port yards
        return True
    if 800 <= g <= 899:  # industrial raccordementen
        return True
    return 900 <= g <= 999 and g != 950  # yards, depots, workshops, Kijfhoek, Botlektunnel ...


def base_class(g: int) -> str | None:
    if g >= 500:
        return None  # emplacement: takes the class of the lines it joins
    return "freight" if g in FREIGHT else "main" if g in MAIN else "regional"


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("a/d", "aan den")
    return re.sub(r"[^a-z0-9]", "", s)


def _dens(pts, step=25.0):
    out = []
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        n = max(1, int(L.dist(a, b) / step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    out.append(pts[-1])
    return out


class _Net:
    def __init__(self, edges):
        self.edges = edges

    def degrees(self):
        d = collections.Counter()
        for e in self.edges:
            if e["alive"]:
                d[e["n0"]] += 1
                d[e["n1"]] += 1
        return d

    def prune(self):
        """Remove loops under 400 m and dangling station-area traces (yard spurs) unless they pass through a station (terminals)."""
        changed, n = True, 0
        while changed:
            changed = False
            d = self.degrees()
            for e in self.edges:
                if not e["alive"]:
                    continue
                if e["n0"] == e["n1"] and e["len"] < 400:
                    e["alive"], changed, n = False, True, n + 1
                elif e["emp"] and not e["stn"] and (d[e["n0"]] == 1 or d[e["n1"]] == 1):
                    e["alive"], changed, n = False, True, n + 1
        return n

    def classify(self):
        """A station-area link gets the lowest of its two end classes (the best class among the classed lines at each end); a leaf end takes
        the class of the other end. Links that stay unclassed are dropped."""
        for e in self.edges:
            if e["emp"]:
                e["cls"] = None
        name = {v: k for k, v in PRI.items()}
        for final in (False, True):
            for _ in range(80):
                best = collections.defaultdict(lambda: -1)
                d = self.degrees()
                for e in self.edges:
                    if e["alive"] and e["cls"]:
                        for n in (e["n0"], e["n1"]):
                            best[n] = max(best[n], PRI[e["cls"]])
                changed = False
                for e in self.edges:
                    if e["alive"] and e["emp"] and e["cls"] is None:
                        a, b = best[e["n0"]], best[e["n1"]]
                        la, lb = d[e["n0"]] == 1, d[e["n1"]] == 1
                        if a >= 0 and b >= 0:
                            m = min(a, b)
                        elif a >= 0 and (lb or final):
                            m = a
                        elif b >= 0 and (la or final):
                            m = b
                        else:
                            continue
                        e["cls"], changed = name[m], True
                if not changed:
                    break
        n = 0
        for e in self.edges:
            if e["alive"] and e["emp"] and e["cls"] is None:
                e["alive"] = False
                n += 1
        return n

    def dedupe(self):
        """Drop an edge whose middle runs within 45 m of already kept (better class first) edges for 85 percent of its length."""
        acc = collections.defaultdict(list)
        rejected = 0
        order = sorted((e for e in self.edges if e["alive"]), key=lambda e: (-PRI[e["cls"]], e["emp"], -e["len"]))
        for e in order:
            d = _dens(e["pts"])
            mid = [q for q in d if L.dist(q, e["pts"][0]) > 120 and L.dist(q, e["pts"][-1]) > 120]
            if len(mid) >= 4:
                cov = 0
                for q in mid:
                    cx, cy = int(q[0] // 60), int(q[1] // 60)
                    cov += any(L.dist(q, qq) < OVERLAP_RADIUS for dx in (-1, 0, 1) for dy in (-1, 0, 1) for qq in acc.get((cx + dx, cy + dy), ()))
                if cov / len(mid) >= OVERLAP_FRACTION:
                    e["alive"] = False
                    rejected += 1
                    continue
            for q in d:
                acc[(int(q[0] // 60), int(q[1] // 60))].append(q)
        return rejected


def select_stations(raw: list[dict]) -> tuple[list[dict], dict]:
    """Stations that can be on a passenger line: not foreign, run by ProRail (not heritage railways), not event-only or museum stations."""
    kept, skipped = [], collections.defaultdict(list)
    for s in raw:
        n = s["name"]
        if n.endswith("(D)") or n.endswith("(B)"):
            skipped["foreign"].append(n)
        elif s["manager"] != "ProRail":
            skipped["heritage line (not ProRail)"].append(n)
        elif s["event"] != "Nee":
            skipped["event-only"].append(n)
        elif n in NON_REGULAR:
            skipped["no regular service (event/museum)"].append(n)
        else:
            kept.append(s)
    return kept, dict(skipped)


def build_rail(traces: list[dict], stations: list[dict], *, simplify_tol: float, project) -> dict:
    """`traces`: {geocode, name, pts: [[lon, lat]...]}; `stations`: {name, lon, lat, ...} (already select_stations()). `project(lon, lat)` -> metres.
    Returns {"lines": [{class, pts (metres), length, geocodes}], "stations": [with xy], "log": {...}}."""
    edges, excluded = [], collections.Counter()
    for t in traces:
        g = t["geocode"]
        if is_excluded(g):
            excluded[g] += 1
            continue
        pts = [project(lo, la) for lo, la in t["pts"]]
        if len(pts) < 2:
            continue
        edges.append({"g": g, "pts": pts, "cls": base_class(g), "emp": g >= 500, "alive": True, "key": None})
    L.cluster_nodes(edges, NODE_TOL)
    for e in edges:
        e["len"] = L.path_length(e["pts"])
    sts = [dict(s, xy=project(s["lon"], s["lat"])) for s in stations]
    for e in edges:  # station-area traces that pass through a station are protected from pruning
        e["stn"] = False
        if e["emp"]:
            xs, ys = [p[0] for p in e["pts"]], [p[1] for p in e["pts"]]
            for s in sts:
                q = s["xy"]
                if min(xs) - 130 < q[0] < max(xs) + 130 and min(ys) - 130 < q[1] < max(ys) + 130 and \
                        any(L.seg_dist(q, e["pts"][i], e["pts"][i + 1]) < 120 for i in range(len(e["pts"]) - 1)):
                    e["stn"] = True
                    break
    net = _Net(edges)
    for _ in range(8):
        p, c, r = net.prune(), net.classify(), net.dedupe()
        if p == c == r == 0:
            break
    alive = [e for e in edges if e["alive"]]
    for e in alive:
        e["key"] = e["cls"]
    # the nodes are shared by alive edges only; merge end to end
    chains = L.merge_chains(alive)
    lines = []
    for c in chains:
        pts = L.generalise(c["pts"], simplify_tol)
        pts = [q for i, q in enumerate(pts) if i == 0 or q != pts[i - 1]]
        if len(pts) >= 2:
            lines.append({"key": c["key"], "pts": pts, "length": c["length"]})
    # a leaf end that stops short of another line is joined to it (T junctions, station throats); main corridors may bridge 2.5 km
    joined = L.snap_leaves(lines, 800.0 if simplify_tol <= 300 else 1500.0)
    joined += L.snap_leaves(lines, 2500.0, "main")
    lines, dropped = L.drop_orphans(lines, 2000.0)
    lines.sort(key=lambda l: (-PRI[l["key"]], -l["length"]))
    segs = [(a, b) for l in lines for a, b in zip(l["pts"], l["pts"][1:])]
    kept_st, off_line = [], []
    for s in sts:
        q = s["xy"]
        if any(min(a[0], b[0]) - 1000 < q[0] < max(a[0], b[0]) + 1000 and min(a[1], b[1]) - 1000 < q[1] < max(a[1], b[1]) + 1000
               and L.seg_dist(q, a, b) < 1000 for a, b in segs):
            kept_st.append(s)
        else:
            off_line.append(s["name"])
    return {"lines": [{"class": l["key"], "pts": l["pts"], "length": l["length"]} for l in lines], "stations": kept_st,
            "log": {"excluded_sections": sum(excluded.values()), "edges_alive": len(alive), "chains": len(chains), "leaf_ends_joined": joined,
                    "orphans_dropped": len(dropped), "stations_off_line": off_line}}
