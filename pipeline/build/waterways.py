"""Rivers and canals for world.json: the NWB fairway stretches strung into named, continuous lines.

Not a builder (no build()): `world` calls `rivers()`. Each entry of SPEC names a waterway, how to select its stretches
(by fairway name `names`, or by a substring of the route name `vrt`), and where it starts and ends (lon/lat, upstream
to downstream; canals: roughly inland to the coast). The shortest path through the stretches between the two points is
the line. JOINS then snap the start or end of a branch onto the line it branches from, inserting an exact shared
vertex into the parent, so confluences and bifurcations are watertight. Simplification keeps every join vertex.

The selection, the widths (`w`) and the priorities (`prio`: 1 = main rivers and canals, 2 = smaller ones) were worked
out in the design prototype (docs/design/data/rivers.json); this module reproduces them from the live NWB data
without any GIS library.
"""

from __future__ import annotations

import heapq
import math
from collections import defaultdict

from ..core.geo import douglas_peucker, wgs84_to_rd

NM_RIJN = ['Pannerdensch Kanaal, Neder-Rijn en Lek', 'Stuwkanaal Driel', 'Stuwkanaal Amerongen', 'Stuwkanaal Hagestein']
PK = (6.0497268, 51.8698788)
A = (4.8917159, 51.8193274)
# name, kind, w, prio, selector, start, end [, bridges over weirs and locks missing from the fairway data]
SPEC = [
    ("Bovenrijn", "river", 1.2, 1, dict(names={'Boven-Rijn', 'Bijlandsch Kanaal, Boven-Rijn'}), (6.1743, 51.8385), PK),
    ("Waal", "river", 1.4, 1, dict(names={'Waal'}), PK, (5.0018475, 51.8209734)),
    ("Pannerdensch Kanaal", "canal", 0.8, 1, dict(names={'Pannerdensch Kanaal'}), PK, (5.9931294, 51.9091579)),
    ("Nederrijn", "river", 1.0, 1, dict(vrt=NM_RIJN), (5.9931294, 51.9091579), (5.3479718, 51.9674591)),
    ("Lek", "river", 1.0, 1, dict(vrt=NM_RIJN), (5.3479718, 51.9674591), (4.6190073, 51.8893724)),
    ("IJssel", "river", 1.0, 1, dict(vrt=['Geldersche IJssel, Keteldiep en Ketelmeer']), (5.9560887, 51.9482695), (5.8353966, 52.5829354)),
    ("Boven-Merwede", "river", 1.3, 1, dict(names={'Boven-Merwede'}), (5.0018475, 51.8209734), A),
    ("Beneden-Merwede", "river", 1.3, 1, dict(vrt=['Boven-Rijn, Waal, Boven-Merwede']), A, (4.6710226, 51.8220891)),
    ("Nieuwe Merwede", "river", 1.3, 1, dict(vrt=['Nieuwe Merwede en Hollandsch Diep']), A, (4.6827505, 51.7260176)),
    ("Noord", "river", 1.0, 1, dict(names={'Noord'}), (4.6710226, 51.8220891), (4.6190073, 51.8893724)),
    ("Oude Maas", "river", 1.3, 1, dict(names={'Oude Maas'}), (4.6710226, 51.8220891), (4.3200407, 51.8944456)),
    ("Nieuwe Maas", "river", 1.4, 1, dict(vrt=['Nieuwe Maas, Nieuwe Waterweg']), (4.6190073, 51.8893724), (4.3200407, 51.8944456)),
    ("Het Scheur", "river", 1.4, 1, dict(names={'Het Scheur'}), (4.3200407, 51.8944456), (4.1657268, 51.9534751)),
    ("Nieuwe Waterweg", "river", 1.5, 1, dict(names={'Nieuwe Waterweg'}), (4.1657268, 51.9534751), (4.0835512, 51.9839636)),
    ("Hollandsch Diep", "estuary", 1.5, 1, dict(vrt=['Nieuwe Merwede en Hollandsch Diep', 'Dordtsche Kil']), (4.6827505, 51.7260176), (4.4362, 51.7023)),
    ("Maas", "river", 1.2, 1,
     dict(names={'Maas', 'Bergsche Maas', 'Amer', 'Benedenstrooms Stuwkanaal te Roermond', 'Bovenstrooms Stuwkanaal te Roermond', 'Hollandsch Diep'}),
     (5.6936, 50.8104), (4.6599412, 51.7212372),
     [((5.6992512, 50.868252), (5.6942, 50.8711)), ((5.9783, 51.2206), (5.9881, 51.2277))]),
    ("Noordzeekanaal", "canal", 1.2, 1, dict(vrt=['Noordzeekanaal, Afgesloten-IJ']), (5.0144, 52.3701), (4.6225, 52.466)),
    ("Amsterdam-Rijnkanaal", "canal", 1.1, 1, dict(vrt=['Amsterdam-Rijnkanaal']), (5.4611, 51.8886), (4.9523, 52.3819)),
    # ---- prio 2
    ("Overijsselse Vecht", "river", 0.6, 2, dict(vrt=['Overijsselsche Vecht']), (6.6996, 52.6209), (6.101, 52.5631)),
    ("Zwarte Water", "river", 0.7, 2, dict(vrt=['Zwolle-IJsselkanaal, Zwarte Water']), (6.046, 52.5039), (5.6994, 52.5966)),
    ("Utrechtse Vecht", "river", 0.6, 2, dict(names={'Vecht', 'Buitenhaven Muiden, Vecht'}), (5.1159, 52.0965), (5.0861, 52.365)),
    ("Amstel", "river", 0.6, 2, dict(names={'Amstel', 'Nieuwe Herengracht'}), (4.7343, 52.2065), (4.9107, 52.3697)),
    ("Eem", "river", 0.6, 2, dict(vrt=['Eem en havens van Amersfoort']), (5.3851, 52.159), (5.3399, 52.2879)),
    ("Spaarne", "river", 0.6, 2, dict(vrt=['Vaarweg Noordzeekanaal-Spaarne']), (4.6395, 52.3397), (4.7216, 52.4336)),
    ("Oude IJssel", "river", 0.6, 2, dict(vrt=['Oude IJssel']), (6.3881, 51.8874), (6.1274, 52.0127)),
    ("Twentekanaal", "canal", 0.7, 2, dict(vrt=['Kanaal Zutphen-Enschede']), (6.1916, 52.1681), (6.8575, 52.2215)),
    ("Dordtsche Kil", "river", 0.9, 2, dict(vrt=['Dordtsche Kil']), (4.6212977, 51.8000045), (4.6202886, 51.7141741)),
    ("Spui", "river", 0.9, 2, dict(vrt=['Spui en Beningen']), (4.4320162, 51.836738), (4.171, 51.8012)),
    ("Hollandsche IJssel", "river", 0.8, 2, dict(vrt=['Hollandsche IJssel']), (5.0919, 52.033), (4.5536, 51.9058)),
    ("Maas-Waalkanaal", "canal", 0.8, 2, dict(vrt=['Maas-Waalkanaal']), (5.8645, 51.7581), (5.827, 51.8658)),
    ("Julianakanaal", "canal", 0.8, 2, dict(names={'Julianakanaal'}), (5.6992512, 50.868252), (5.8969003, 51.1639107)),
    ("Merwedekanaal", "canal", 0.7, 2, dict(vrt=['Merwedekanaal (benoorden', 'Merwedekanaal (bezuiden']), (5.0776, 52.0966), (4.9617, 51.8249),
     [((5.0915, 52.0019), (5.0948, 52.0025))]),
    ("Noordhollandsch Kanaal", "canal", 0.8, 2, dict(vrt=['Noordhollandsch Kanaal']), (4.9019, 52.3809), (4.7828, 52.9495)),
    ("Schelde-Rijnverbinding", "canal", 0.9, 2, dict(vrt=['Schelde-Rijnverbinding']), (4.4362, 51.7023), (4.3008, 51.3499)),
    ("Kanaal door Walcheren", "canal", 0.7, 2, dict(vrt=['Kanaal door Walcheren']), (3.675, 51.5496), (3.6024, 51.4329)),
    ("Kanaal door Zuid-Beveland", "canal", 0.7, 2, dict(vrt=["Kanaal door Zuid-Beveland"]), (4.0071, 51.5283), (4.0069, 51.4346)),
    ("Kanaal Gent-Terneuzen", "canal", 0.9, 2, dict(vrt=['Kanaal van Gent naar Terneuzen']), (3.7371, 51.0745), (3.8136, 51.3458)),
]
# child, which end, parent, tolerance in metres
JOINS = [
    ("Waal", "start", "Bovenrijn", 50), ("Pannerdensch Kanaal", "start", "Bovenrijn", 50),
    ("Nederrijn", "start", "Pannerdensch Kanaal", 50), ("IJssel", "start", "Nederrijn", 50),
    ("Lek", "start", "Nederrijn", 50), ("Boven-Merwede", "start", "Waal", 50),
    ("Beneden-Merwede", "start", "Boven-Merwede", 50), ("Nieuwe Merwede", "start", "Boven-Merwede", 50),
    ("Noord", "start", "Beneden-Merwede", 50), ("Oude Maas", "start", "Beneden-Merwede", 50),
    ("Nieuwe Maas", "start", "Lek", 50), ("Noord", "end", "Lek", 50),
    ("Het Scheur", "start", "Nieuwe Maas", 50), ("Oude Maas", "end", "Nieuwe Maas", 50),
    ("Nieuwe Waterweg", "start", "Het Scheur", 50), ("Hollandsch Diep", "start", "Nieuwe Merwede", 50),
    ("Maas", "end", "Hollandsch Diep", 50),
    ("Dordtsche Kil", "start", "Oude Maas", 50), ("Dordtsche Kil", "end", "Hollandsch Diep", 300),
    ("Spui", "start", "Oude Maas", 50), ("Schelde-Rijnverbinding", "start", "Hollandsch Diep", 50),
    ("Julianakanaal", "start", "Maas", 50), ("Julianakanaal", "end", "Maas", 50),
    ("Overijsselse Vecht", "end", "Zwarte Water", 900), ("Zwarte Water", "start", "IJssel", 500),
    ("Oude IJssel", "end", "IJssel", 500), ("Twentekanaal", "start", "IJssel", 700),
    ("Maas-Waalkanaal", "start", "Maas", 600), ("Maas-Waalkanaal", "end", "Waal", 600),
    ("Hollandsche IJssel", "end", "Nieuwe Maas", 600), ("Merwedekanaal", "end", "Boven-Merwede", 800),
    ("Noordhollandsch Kanaal", "start", "Noordzeekanaal", 1000), ("Spaarne", "end", "Noordzeekanaal", 800),
    ("Amsterdam-Rijnkanaal", "start", "Waal", 900), ("Amsterdam-Rijnkanaal", "end", "Noordzeekanaal", 1500),
]

SIMPLIFY_M = 120.0  # Douglas-Peucker tolerance
ROUND_KM = 0.01  # output precision: 10 m


def _stretches(stretches, names=None, vrt=None):
    out = []
    for s in stretches:
        if names is not None and s["name"] not in names:
            continue
        if vrt is not None and not any(v in (s["route"] or "") for v in vrt):
            continue
        out.extend(s["lines"])
    return out


class Graph:
    """Stretches as edges between their end points (RD metres, so equal ends are equal tuples)."""

    def __init__(self, lines):
        self.lines = [[tuple(p) for p in ln] for ln in lines]
        self.adj = defaultdict(list)
        for i, ln in enumerate(self.lines):
            a, b = ln[0], ln[-1]
            length = sum(math.dist(ln[j], ln[j + 1]) for j in range(len(ln) - 1))
            self.adj[a].append((b, i, False, length))
            self.adj[b].append((a, i, True, length))

    def nearest(self, pt):
        return min(self.adj, key=lambda k: math.dist(k, pt))

    def path(self, start, end):
        """Points of the shortest chain of stretches from the node nearest `start` to the one nearest `end`."""
        a, b = self.nearest(start), self.nearest(end)
        dist, prev, heap = {a: 0.0}, {}, [(0.0, a)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == b:
                break
            if d > dist[u]:
                continue
            for v, i, rev, length in self.adj[u]:
                if d + length < dist.get(v, math.inf):
                    dist[v] = d + length
                    prev[v] = (u, i, rev)
                    heapq.heappush(heap, (d + length, v))
        if b not in dist:
            raise ValueError(f"no chain of stretches from {start} to {end} (snapped {a} -> {b})")
        seq, u = [], b
        while u != a:
            pu, i, rev = prev[u]
            seq.append((i, rev))
            u = pu
        pts = []
        for i, rev in reversed(seq):
            ln = self.lines[i][::-1] if rev else self.lines[i]
            pts += ln[1:] if pts else ln
        return pts


def _rd(lonlat):
    x, y = wgs84_to_rd(*lonlat)
    return round(x), round(y)


def simplify_keep(pts, tol, pins):
    """Douglas-Peucker on RD points, never dropping a point in `pins`."""
    cuts = [0] + [i for i, p in enumerate(pts) if p in pins and 0 < i < len(pts) - 1] + [len(pts) - 1]
    out = []
    for a, b in zip(cuts, cuts[1:]):
        seg = douglas_peucker(pts[a:b + 1], tol)
        out += seg if not out else seg[1:]
    return out


def _snap_onto(pt, poly):
    """(distance, segment index, t) of the closest point of polyline `poly` to `pt`."""
    best = (math.inf, 0, 0.0)
    px, py = pt
    for i in range(len(poly) - 1):
        (ax, ay), (bx, by) = poly[i], poly[i + 1]
        dx, dy = bx - ax, by - ay
        dd = dx * dx + dy * dy
        t = 0.0 if dd == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / dd))
        d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
        if d < best[0]:
            best = (d, i, t)
    return best


def rivers(stretches, project, spec=SPEC, joins=JOINS):
    """The waterways as ([{name, kind, w, prio, pts: [x0, y0, x1, y1, ...]}], problems).

    `stretches` are the nwb_vaarwegen interim's stretches, `project` maps RD metres to map km. Coordinates are
    rounded to 10 m. `problems` lists joins that could not be made (it should be empty).
    """
    lines, meta = {}, {}
    for item in spec:
        name, kind, w, prio, sel, start, end = item[:7]
        bridges = item[7] if len(item) > 7 else []
        segs = _stretches(stretches, **sel)
        if bridges:
            base = Graph(segs)
            segs = segs + [[base.nearest(_rd(a)), base.nearest(_rd(b))] for a, b in bridges]
        lines[name] = Graph(segs).path(_rd(start), _rd(end))
        meta[name] = (kind, w, prio)
    problems = []
    for child, end, parent, tol in joins:
        c, par = lines[child], lines[parent]
        pt = c[0] if end == "start" else c[-1]
        d, i, t = _snap_onto(pt, par)
        if d > tol:
            problems.append(f"join {child}.{end} -> {parent} is {d:.0f} m away (tolerance {tol})")
            continue
        a, b = par[i], par[i + 1]
        if t <= 1e-9:
            q = a
        elif t >= 1 - 1e-9:
            q = b
        else:
            q = (round(a[0] + t * (b[0] - a[0])), round(a[1] + t * (b[1] - a[1])))
            if q not in (a, b):
                par.insert(i + 1, q)
        if pt != q:
            if end == "start":
                c.insert(0, q)
            else:
                c.append(q)
    ends = {n: (ln[0], ln[-1]) for n, ln in lines.items()}
    out = []
    for item in spec:
        name = item[0]
        pins = {p for o, es in ends.items() if o != name for p in es}
        simp = simplify_keep(lines[name], SIMPLIFY_M, pins)
        pts, last = [], None
        for p in simp:
            x, y = project(*p)
            q = (round(round(x / ROUND_KM) * ROUND_KM, 2), round(round(y / ROUND_KM) * ROUND_KM, 2))
            if q != last:
                pts += [q[0], q[1]]
            last = q
        kind, w, prio = meta[name]
        out.append({"name": name, "kind": kind, "w": w, "prio": prio, "pts": pts})
    return out, problems
