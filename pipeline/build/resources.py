"""resources.json: the meaningful energy and heritage-industry sites of the Netherlands, placed on the hex map.

Like strategic resources on a Civ tile, but only meaningful sites: each type has a published threshold (in its `description` and
`threshold`). Types, in rank order (rarest first): nuclear, coal, gas and other power plants (Wikidata), gas fields (TNO INSPIRE), salt
(TNO INSPIRE), offshore wind parks (Rijkswaterstaat), onshore wind per hex (RIVM) and historic windmills per hex (RCE).
No military sites (decision D10). Unknown values are null, nothing is estimated.

Each item has `province` (abbr of the province of its hex, null at sea), `gemeente` (CBS code) and `city` (cities.json id when the gemeente
is one of the 40 cities, else null). `summary` totals the mapped sites per type, nationally and per province.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

from ..core.fetch import read_manifest
from ..core.geo import douglas_peucker, multipolygon_centroid, ring_area
from ..core.store import load_interim, write_web
from . import sites as S

REQUIRES = ["_world", "cbs_gebieden", "rws_windparken", "rivm_windturbines", "wikidata_centrales", "tno_gasvelden", "tno_zout", "rce_molens",
            "cities.json"]
PRODUCES = ["resources.json"]

# ---- thresholds: every number a rule uses is here, quoted in the type descriptions -------------------------------------------------
PLANT_MIN_MW = 500  # power plants: Wikidata capacity of at least this (Borssele nuclear whatever its size)
ONSHORE_MIN_MW = 50  # onshore wind: a hex with at least this many MW of turbines (about 36 hexes)
ONSHORE_STEP = 3  # onshore wind icons: about one per 3x3 block of qualifying hexes, at least one per cluster of touching hexes
MILL_MIN = 4  # windmills: a hex with at least this many existing windmills (about 31 hexes)
GAS_MIN_KM2 = 40.0  # gas fields: outline area of at least this
GAS_LATTICE = 3  # gas fields: about one hex in nine carries an icon
TURBINE_SPACING_KM = 1.3  # offshore turbines drawn: no two closer than this
OUTLINE_TOL_KM = 0.1  # offshore park outlines are simplified to this tolerance
GRONINGEN = "GRO"  # INSPIRE local id of the Groningen field
GRONINGEN_CLOSED = ("Production ended by law on 19 April 2024 (Wet sluiting Groningenveld); the field is shown as closed.")

STATUS_RANK = {"planned": 0, "under_construction": 1, "operational": 2}
STATUS_OF = {"In gebruik": "operational", "In ontwikkeling": "under_construction", "In ontwerp": "planned"}
# published polygon name -> wind farm family (the layer publishes the kavels (lots); the families are what the map shows)
FAMILY = {
    "Borssele Kavel I": "Borssele", "Borssele Kavel II": "Borssele", "Borssele Kavel III": "Borssele", "Borssele Kavel IV": "Borssele",
    "Borssele Kavel V": "Borssele",
    "HKZ Kavel I": "Hollandse Kust Zuid", "HKZ Kavel II": "Hollandse Kust Zuid", "HKZ Kavel III": "Hollandse Kust Zuid",
    "HKZ Kavel IV": "Hollandse Kust Zuid", "HKN Kavel V": "Hollandse Kust Noord",
    "HKW Kavel VI": "Hollandse Kust West", "HKW Kavel VII": "Hollandse Kust West",
    "Gemini I": "Gemini", "Gemini II": "Gemini",
    "NSW Offshore windpark Egmond aan Zee": "Egmond aan Zee", "Prinses Amalia Windparken": "Prinses Amalia", "Eneco Luchterduinen": "Luchterduinen",
    "IJmuiden Ver Alpha": "IJmuiden Ver", "IJmuiden Ver Beta": "IJmuiden Ver", "IJmuiden Ver Gamma-A": "IJmuiden Ver",
    "IJmuiden Ver Gamma-B": "IJmuiden Ver", "Nederwiek (zuid) kavel l-A": "Nederwiek",
}
ROMAN = {"1": "I", "2": "II", "3": "III", "4": "IV", "5": "V", "6": "VI", "7": "VII"}
TURBINE_NAME = {"Buitengaats / Gemini I": "Gemini I", "ZeeEnergie / Gemini II": "Gemini II", "Luchterduinen": "Eneco Luchterduinen"}

FORBIDDEN = re.compile(r"militar|militair|defensie|defence|army|navy|marine corps|air ?force|vliegbasis|kazerne|legerplaats|garrison|barracks|\bnato\b", re.I)


def _t(id, name, category, emoji, color, unit, threshold, description, source):
    return {"id": id, "name": name, "category": category, "emoji": emoji, "icon": f"r-{id}", "color": color, "unit": unit,
            "threshold": threshold, "description": description, "source": source}


NOTE_POWER = ("Wikidata's coordinate and capacity; there is no official Dutch register of power plants, so a plant that Wikidata lists without a "
              "capacity or a coordinate is not shown. Plants Wikidata marks as closed (dissolved, closed or retired) are left out.")
TYPES = [
    _t("nuclear", "Nuclear plant", "energy", "☢️", "#e8d44d", "MW", f"Borssele, whatever its size",
       f"The nuclear power plant of Borssele, shown whatever its capacity. Value is Wikidata's installed capacity. {NOTE_POWER}", "wikidata_centrales"),
    _t("coal_plant", "Coal power plant", "energy", "🏭", "#5a5a5a", "MW", f"{PLANT_MIN_MW} MW or more, Wikidata class coal-fired",
       f"Coal-fired power stations of at least {PLANT_MIN_MW} MW. Value is the installed capacity. {NOTE_POWER}", "wikidata_centrales"),
    _t("gas_plant", "Gas power plant", "energy", "⚡", "#f08a24", "MW", f"{PLANT_MIN_MW} MW or more, Wikidata class gas-fired or combined cycle",
       f"Gas-fired power stations (including combined-cycle plants) of at least {PLANT_MIN_MW} MW. Value is the installed capacity. {NOTE_POWER}",
       "wikidata_centrales"),
    _t("power_plant", "Power station (fuel not recorded)", "energy", "🔌", "#8a8f98", "MW", f"{PLANT_MIN_MW} MW or more, fuel unknown or mixed",
       f"Power stations of at least {PLANT_MIN_MW} MW whose Wikidata record names no single fuel (or names several). The fuel field is null "
       f"or lists them. Value is the installed capacity. {NOTE_POWER}", "wikidata_centrales"),
    _t("gas_field", "Natural gas field", "energy", "🔥", "#8fb3c9", "km² field area", f"outline of {GAS_MIN_KM2:.0f} km² or more",
       f"Gas fields with an outline of at least {GAS_MIN_KM2:.0f} km² (TNO's INSPIRE layer). Each field covers several hexes, so the icons are thinned "
       f"to about one hex in {GAS_LATTICE * GAS_LATTICE} on a regular lattice where no two icons touch; a field too small to hold a lattice hex gets one icon near "
       "its centre. Groningen is marked closed: production ended by law on 19 April 2024. The layer has no production or status figure, so "
       "value is the field's outline area, not what it produced; reserves as last determined (2012-2016) are in the item's detail.", "tno_gasvelden"),
    _t("salt", "Salt production", "mineral", "🧂", "#e9e4d8", "kt cumulative", "a salt field with at least one operating well",
       "Salt fields (brine production in solution-mined caverns) with at least one well that TNO lists as operating. One icon per field at the "
       "centre of its operating wells. Value is the cumulative salt production of all the field's wells, as published (thousand tonnes), "
       "not annual output.", "tno_zout"),
    _t("wind_offshore", "Offshore wind park", "energy", "🌬️", "#6fb3c9", "turbines", "every wind farm family in the Rijkswaterstaat layer",
       "Every offshore wind park of the permitted-wind-farms layer, one item per farm family (Borssele, Hollandse Kust Zuid / Noord / West, Egmond "
       "aan Zee, Prinses Amalia, Luchterduinen, IJmuiden Ver, Nederwiek, Gemini). Status is operational, under construction or planned (the layer's "
       "In gebruik / In ontwikkeling / In ontwerp); a family takes its most advanced part's status. Value is the number of turbines the layer "
       "lists (none yet for farms under development); the layer has no capacity. `outline` is the park outline and `turbine_pts` a thinned set of "
       f"turbine positions (no two within {TURBINE_SPACING_KM} km) for drawing. Gemini lies north of the map frame and is kept with offmap: true.",
       "rws_windparken"),
    _t("wind_onshore", "Onshore wind", "energy", "💨", "#9fd8cb", "MW", f"a hex with {ONSHORE_MIN_MW} MW or more",
       f"Hexes holding at least {ONSHORE_MIN_MW} MW of wind turbines on land or inland water (RIVM, rated power per turbine). Value is the sum of the "
       "hex's turbines; the item sits at the power-weighted centre of those turbines.", "rivm_windturbines"),
    _t("windmill", "Historic windmills", "heritage", "🌾", "#d9c9a0", "mills", f"a hex with {MILL_MIN} or more existing windmills",
       f"Hexes with at least {MILL_MIN} windmills that the RCE (Vereniging De Hollandsche Molen) lists as existing (bestaand); restored ruins and "
       "lost mills do not count, nor do water and horse mills. Value is the number of mills in the hex.", "rce_molens"),
]
RANK = {t["id"]: i for i, t in enumerate(TYPES)}
NOT_ADDITIVE = {"gas_field"}  # each item carries its field's whole area
SUMMARY_NOTE = ("Totals of the mapped sites only: each type has a threshold (see its description), so these are not the nation's or a province's "
                "full capacity or output. Gas-field values are outline areas and are not summed; offshore wind has no province.")


# ----------------------------------------------------------------------------- helpers (pure, tested)


def fuel_of(rec: dict) -> list[str]:
    """Fuels of a Wikidata power station from its classes (P31) and 'powered by' (P516): nuclear, coal, gas, biomass; [] if it names none."""
    text = " ".join(rec["classes"] + rec["powered_by"])
    out = []
    if "nuclear" in text or "uranium" in text:
        out.append("nuclear")
    if "coal" in text:
        out.append("coal")
    if re.search(r"\bgas\b|gas-fired|gas turbine|combined cycle|natural gas", text):
        out.append("gas")
    if "biomass" in text:
        out.append("biomass")
    return out


def is_closed(rec: dict, as_of: str) -> bool:
    """Wikidata says the plant ended: a dissolution, official closure or service-retirement date on or before `as_of` (ISO date)."""
    return any(d <= as_of for d in rec["dissolved"] + rec["closed"] + rec["retired"])


def plant_type(fuels: list[str]) -> str:
    return {"nuclear": "nuclear", "coal": "coal_plant", "gas": "gas_plant"}.get(fuels[0], "power_plant") if len(fuels) == 1 else "power_plant"


def plant_selected(rec: dict, fuels: list[str]) -> bool:
    """500 MW or more by Wikidata's capacity (the largest value if it has several), or a nuclear plant whatever its size (it needs a coordinate)."""
    if not rec["coords"]:
        return False
    return "nuclear" in fuels or (bool(rec["capacities"]) and max(rec["capacities"]) >= PLANT_MIN_MW)


def hexes_over(per_cell: dict, key: int, minimum: float) -> list[int]:
    """Cells whose total (value index `key`) is at least `minimum`, in cell order."""
    return sorted(c for c, v in per_cell.items() if v[key] >= minimum)


def family_of(polygon_name: str) -> str:
    return FAMILY.get(polygon_name, polygon_name)


def turbine_polygon(name: str) -> str:
    """The published polygon name for a turbine point's `naam` ('HKZ_3' -> 'HKZ Kavel III', 'Borssele II' -> 'Borssele Kavel II')."""
    m = re.fullmatch(r"Borssele (I|II|III|IV|V)", name)
    if m:
        return f"Borssele Kavel {m.group(1)}"
    m = re.fullmatch(r"HK([ZNW])_(\d)", name)
    if m:
        return f"HK{m.group(1)} Kavel {ROMAN[m.group(2)]}"
    return TURBINE_NAME.get(name, name)


def most_advanced(statuses: list[str]) -> str:
    return max(statuses, key=STATUS_RANK.get)


def _n(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _flat(pts, nd=2) -> list:
    return [round(v, nd) for p in pts for v in p]


def _polygon_area(poly: list) -> float:
    return abs(ring_area(poly[0])) - sum(abs(ring_area(h)) for h in poly[1:])


def _item(type_id, name, x, y, cell, value, detail, **extra):
    return {"type": type_id, "name": name, "x": x, "y": y, "cell": cell, "value": value, "detail": detail, **extra}


# ----------------------------------------------------------------------------- builders per type


# Documented corrections where Wikidata lags reality (name substring -> reason). Each is left out of the map; the reason is kept in notes.
PLANT_OVERRIDES = {
    "Hemweg": "Left out: its coal unit (Hemweg 8) closed in December 2019 under the Dutch coal phase-out law, and the remaining gas unit "
              "is below the 500 MW threshold. Wikidata still lists the combined capacity.",
}


def power_plants(P: S.Placer, as_of: str) -> tuple[list[dict], dict]:
    items, notes = [], {"closed_left_out": [], "no_capacity_or_coordinate": [], "overridden": {}}
    for rec in load_interim("wikidata_centrales")["items"]:
        fuels = fuel_of(rec)
        override = next((why for key, why in PLANT_OVERRIDES.items() if key.lower() in rec["name"].lower()), None)
        if override:
            notes["overridden"][rec["name"]] = override
            continue
        if is_closed(rec, as_of):
            if rec["capacities"] and max(rec["capacities"]) >= PLANT_MIN_MW or "nuclear" in fuels:
                notes["closed_left_out"].append(rec["name"])
            continue
        if not plant_selected(rec, fuels):
            if "nuclear" in fuels or (rec["capacities"] and max(rec["capacities"]) >= PLANT_MIN_MW):
                notes["no_capacity_or_coordinate"].append(rec["name"])
            continue
        lon, lat = rec["coords"][0]
        x, y = P.km(lon, lat)
        cell = P.site(x, y, land=True)
        if cell < 0:
            continue
        cap = max(rec["capacities"]) if rec["capacities"] else None
        value = round(cap) if cap is not None else None
        detail = f"Wikidata {rec['qid']}" + (f", capacity {cap:g} MW" if cap is not None else ", no capacity recorded")
        if len(rec["capacities"]) > 1:
            detail += f" (Wikidata lists {', '.join(f'{c:g}' for c in rec['capacities'])} MW; the largest is used)"
        if len(rec["coords"]) > 1:
            detail += f"; {len(rec['coords'])} coordinates recorded, the first is used"
        items.append(_item(plant_type(fuels), rec["name"], x, y, cell, value, detail, qid=rec["qid"], fuel="/".join(fuels) if fuels else None,
                           capacity_values=rec["capacities"] if len(rec["capacities"]) > 1 else None))
    return items, notes


def offshore_wind(P: S.Placer) -> list[dict]:
    d = load_interim("rws_windparken")
    fam_parts = defaultdict(list)
    for p in d["parks"]:
        fam_parts[family_of(p["name"])].append(p)
    turbines = defaultdict(list)  # family -> [(lon, lat)]
    part_turbines = defaultdict(list)  # polygon name -> statuses of its turbine points
    for pt in d["points"]:
        if pt["kind"] != "Turbine":
            continue
        poly = turbine_polygon(pt["name"])
        turbines[family_of(poly)].append((pt["lon"], pt["lat"]))
        part_turbines[poly].append(pt["status"])
    items = []
    for fam, parts in sorted(fam_parts.items()):
        rings_km, areas, statuses, part_info = [], [], [], []
        owners = []
        for p in parts:
            st = STATUS_OF.get(p["status"], "planned")
            if part_turbines.get(p["name"]) and all(s == "In gebruik" for s in part_turbines[p["name"]]):
                st = "operational"  # its turbines are listed as in service although the polygon says in development
            statuses.append(st)
            part_info.append({"name": p["name"], "status": st, "status_raw": p["status"], "km2": round(p["km2"], 1) if p["km2"] else None,
                              "turbines": len(part_turbines.get(p["name"], []))})
            if p["owner"] and p["owner"] not in owners:
                owners.append(p["owner"])
            for poly in p["polygons"]:
                polygon = [[P.km(lo, la) for lo, la in ring] for ring in poly]
                areas.append((polygon, p["km2"] or 0))
                rings_km.append(polygon)
        outline = []
        for polygon in rings_km:
            rings = []
            for ring in polygon:
                r = douglas_peucker(ring + [ring[0]], OUTLINE_TOL_KM)[:-1] if len(ring) > 3 else ring
                if len(r) >= 3:
                    rings.append(_flat(r))
            if rings:
                outline.append(rings)
        c = multipolygon_centroid([[r for r in poly] for poly in rings_km])
        x, y = (c[0], c[1]) if c else rings_km[0][0][0]
        in_frame = 0 <= x <= P.grid.cols * P.grid.radius * 3 ** 0.5 and 0 <= y <= (P.grid.rows - 1) * 1.5 * P.grid.radius
        cell = P.site(x, y, land=False) if in_frame else -1
        offmap = cell < 0
        pts = [P.km(lo, la) for lo, la in turbines.get(fam, [])]
        keep = S.thin_points(pts, TURBINE_SPACING_KM)
        n_t = len(pts)
        status = most_advanced(statuses)
        area = round(sum(p["km2"] or 0 for p in parts), 1)
        detail = (f"{status.replace('_', ' ')}; {_n(len(parts), 'lot')}, {area:g} km²; "
                  + (f"{_n(n_t, 'turbine')}" if n_t else "no turbines built yet")
                  + (f"; {', '.join(owners[:2])}" if owners else ""))
        items.append(_item("wind_offshore", fam, x, y, None if offmap else cell, n_t, detail, status=status, offmap=offmap,
                           turbines=n_t, area_km2=area, owner=owners[0] if owners else None, parts=part_info, outline=outline,
                           turbine_pts=_flat([pts[i] for i in keep]), turbine_pts_kept=len(keep)))
    return items


def onshore_wind(P: S.Placer) -> tuple[list[dict], dict]:
    src = load_interim("rivm_windturbines")
    per_cell = defaultdict(lambda: [0.0, 0, 0.0, 0.0])  # MW, turbines, sum(mw*x), sum(mw*y)
    for lon, lat, kw, _ground in src["turbines"]:
        x, y = P.km(lon, lat)
        c = P.site(x, y, land=True)
        if c < 0:
            continue
        mw = (kw or 0) / 1000
        h = per_cell[c]
        h[0] += mw
        h[1] += 1
        h[2] += mw * x
        h[3] += mw * y
    names = {g["code"]: g["name"] for g in load_interim("cbs_gebieden")["gemeenten"]}
    # Qualifying hexes touch each other in wind regions (Flevoland, the Wieringermeer), which drew a dense grid of icons. Group touching
    # hexes into clusters and keep about one icon per ONSHORE_STEP^2 hexes (the gas-field lattice rule, at least one per cluster); every
    # qualifying hex's MW and turbines go to the nearest kept icon of its cluster, so the totals are unchanged.
    qual = set(hexes_over(per_cell, 0, ONSHORE_MIN_MW))
    clusters, seen = [], set()
    for c in sorted(qual):
        if c in seen:
            continue
        stack, comp = [c], []
        seen.add(c)
        while stack:
            h = stack.pop()
            comp.append(h)
            for nb in P.grid.neighbours(h):
                if nb in qual and nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        clusters.append(sorted(comp))
    keep = S.thin_cells(P.grid, {i: comp for i, comp in enumerate(clusters)}, step=ONSHORE_STEP)
    items = []
    for comp in clusters:
        kept = [c for c in comp if c in keep] or [comp[0]]
        share = {k: [0.0, 0, 0.0, 0.0, 0] for k in kept}  # MW, turbines, sum(mw*x), sum(mw*y), hexes
        for h in comp:
            k = min(kept, key=lambda kk: S.dist2(P.center(kk), P.center(h)))
            mw, n, sx, sy = per_cell[h]
            s = share[k]
            s[0] += mw
            s[1] += n
            s[2] += sx
            s[3] += sy
            s[4] += 1
        for c, (mw, n, sx, sy, nh) in share.items():
            x, y = P.center(c)
            county = P.county[c]
            where = names.get(P.counties[county]) if county >= 0 else None
            spread = f" across {nh} neighbouring hexes" if nh > 1 else ""
            items.append(_item("wind_onshore", f"Wind turbines, {where}" if where else "Wind turbines", x, y, c, round(mw, 1),
                               f"{_n(n, 'turbine')}, {mw:.1f} MW rated power{spread} (RIVM, edition {src['edition']})", turbines=n, hexes=nh))
    total = {"hexes_with_turbines": len(per_cell), "turbines_mapped": sum(v[1] for v in per_cell.values()),
             "mw_mapped": round(sum(v[0] for v in per_cell.values()), 1), "turbines_in_source": len(src["turbines"]), "edition": src["edition"]}
    return items, total


def windmills(P: S.Placer) -> tuple[list[dict], dict]:
    per_cell = defaultdict(list)
    for m in load_interim("rce_molens")["mills"]:
        if m["category"] != "windmolen" or m["state"] != "bestaand":
            continue
        x, y = P.km_rd(m["x"], m["y"])
        c = P.site(x, y, land=True)
        if c >= 0:
            per_cell[c].append((m, x, y))
    items = []
    for c in sorted(per_cell):
        group = per_cell[c]
        if len(group) < MILL_MIN:
            continue
        places = defaultdict(int)
        for m, _, _ in group:
            places[m["place"] or "?"] += 1
        lead = max(places.items(), key=lambda kv: (kv[1], kv[0]))[0]
        named = [m["name"] for m, _, _ in sorted(group, key=lambda g: (g[0]["built"] or "9999", g[0]["name"] or ""))[:3] if m["name"]]
        x = sum(g[1] for g in group) / len(group)
        y = sum(g[2] for g in group) / len(group)
        items.append(_item("windmill", f"Windmills of {lead}", x, y, c, len(group),
                           f"{_n(len(group), 'windmill')} (RCE Landschapsatlas); incl. {', '.join(named)}"))
    total = {"mills_existing": sum(len(v) for v in per_cell.values()), "hexes_with_mills": len(per_cell)}
    return items, total


def gas_fields(P: S.Placer) -> tuple[list[dict], dict]:
    grid = P.grid
    fields = []
    for f in load_interim("tno_gasvelden")["fields"]:
        if not f["quantities"].get("naturalGas") or not f["polygons"]:
            continue
        polys = [[[P.km(lo, la) for lo, la in ring] for ring in poly] for poly in f["polygons"]]
        area = sum(_polygon_area(poly) for poly in polys)
        if area < GAS_MIN_KM2:
            continue
        fields.append((area, f, polys))
    fields.sort(key=lambda t: (-t[0], t[1]["name"] or ""))
    in_cell = defaultdict(list)
    for k, (_, _, polys) in enumerate(fields):
        xs = [p[0] for poly in polys for p in poly[0]]
        ys = [p[1] for poly in polys for p in poly[0]]
        for row in range(max(0, int(min(ys) / (1.5 * grid.radius)) - 1), min(grid.rows, int(max(ys) / (1.5 * grid.radius)) + 2)):
            for col in range(grid.cols):
                cx, cy = grid.center(col, row)
                if min(xs) <= cx <= max(xs) and any(S.point_in_rings(cx, cy, poly) for poly in polys):
                    in_cell[grid.index(col, row)].append(k)
    cells_of = defaultdict(list)
    for cell, ks in in_cell.items():
        cells_of[ks[0]].append(cell)  # the largest field names the hex
    cells_of = {k: sorted(cells_of[k]) for k in sorted(cells_of)}
    keep = S.thin_cells(grid, cells_of, GAS_LATTICE)
    items = []
    for cell in sorted(keep):
        area, f, _ = fields[in_cell[cell][0]]
        x, y = P.center(cell)
        q = f["quantities"].get("naturalGas", {})
        res = ", ".join(f"{k.split('.')[-1]} {v[0] / 1e9:.1f} bcm ({v[1]})" for k, v in sorted(q.items()) if v[0])
        closed = f["id"] == GRONINGEN
        detail = (f"{f['operator'] or 'operator not listed'}; discovered {f['discovered'] or 'date not listed'}"
                  + (f"; reserves as last determined: {res}" if res else "") + (f". {GRONINGEN_CLOSED}" if closed else ""))
        items.append(_item("gas_field", f["name"], x, y, cell, round(area), detail, status="closed" if closed else None,
                           field_id=f["id"], operator=f["operator"]))
    covered = len({c for c in in_cell})
    return items, {"fields_over_threshold": len(fields), "hexes_in_fields": covered, "icons": len(items)}


def salt(P: S.Placer) -> tuple[list[dict], dict]:
    by = defaultdict(list)
    for w in load_interim("tno_zout")["wells"]:
        if w["field"]:
            by[w["field"]].append(w)
    items = []
    for name, wells in sorted(by.items()):
        active = [w for w in wells if w["status"] == "operating"]
        if not active:
            continue
        pts = [P.km(w["lon"], w["lat"]) for w in active]
        x, y = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        cell = P.site(x, y, land=True)
        if cell < 0:
            continue
        kg = [w["cumulative_kg"] for w in wells if w["cumulative_kg"]]
        value = round(sum(kg) / 1e6) if kg else None  # kt
        items.append(_item("salt", name.replace(" Zout", "") + " salt" if name.endswith(" Zout") else name, x, y, cell, value,
                           f"{_n(len(active), 'operating well')} of {len(wells)} in the field; "
                           + (f"{value:,} kt produced to date by all its wells" if value is not None else "no production figure published"),
                           wells=len(wells), wells_operating=len(active)))
    return items, {"fields_with_wells": len(by), "fields_operating": len(items)}


# ----------------------------------------------------------------------------- summary and build


def summarize(items: list[dict], types: list[dict]) -> dict:
    def blank(t):
        return {"count": 0, "value": None if t["id"] in NOT_ADDITIVE else 0, "unit": t["unit"]}

    by_id = {t["id"]: t for t in types}
    national = {t["id"]: blank(t) for t in types}
    provinces: dict[str, dict] = {}
    for it in items:
        t = by_id[it["type"]]
        rows = [national[t["id"]]]
        if it["province"]:
            rows.append(provinces.setdefault(it["province"], {}).setdefault(t["id"], blank(t)))
        for row in rows:
            row["count"] += 1
            if row["value"] is not None and it["value"] is not None:
                row["value"] += it["value"]
    for row in [*national.values(), *(r for p in provinces.values() for r in p.values())]:
        if row["value"] is not None:
            row["value"] = round(row["value"], 1)
            if float(row["value"]).is_integer():
                row["value"] = int(row["value"])
    return {"note": SUMMARY_NOTE, "national": national, "provinces": dict(sorted(provinces.items()))}


def build() -> None:
    world = load_interim("_world")
    P = S.Placer(world)
    as_of = (read_manifest("wikidata_centrales").get("power_stations_nl.json", {}).get("retrieved") or "")[:10] or "9999-12-31"
    plants, plant_notes = power_plants(P, as_of)
    off = offshore_wind(P)
    on, on_stats = onshore_wind(P)
    mills, mill_stats = windmills(P)
    gas, gas_stats = gas_fields(P)
    sal, salt_stats = salt(P)
    items = plants + gas + sal + off + on + mills
    items.sort(key=lambda it: (RANK[it["type"]], -(it["value"] or 0), it["name"]))
    moved = P.settle(items)
    P.locate(items, S.city_ids())
    for it in items:
        if it["type"] == "wind_offshore":
            it["province"] = it["gemeente"] = it["city"] = None  # at sea
    present = {it["type"] for it in items}
    types = [t for t in TYPES if t["id"] in present]
    doc = {
        "version": 3,
        "vintage": {"power_plants": f"Wikidata, retrieved {as_of}", "gas_fields": "TNO INSPIRE oil and gas fields (reserves 2012-2016)",
                    "salt": "TNO INSPIRE salt wells, cumulative production", "offshore_wind": "Rijkswaterstaat permitted wind farms",
                    "onshore_wind": f"RIVM Windturbines, edition {on_stats['edition']}", "windmills": "RCE Landschapsatlas Molens"},
        "sources": ["wikidata_centrales", "tno_gasvelden", "tno_zout", "rws_windparken", "rivm_windturbines", "rce_molens"],
        "types": types, "items": items, "summary": summarize(items, types),
        "notes": {"power_plants": plant_notes, "onshore_wind": on_stats, "windmills": mill_stats, "gas_fields": gas_stats, "salt": salt_stats},
    }
    write_web("resources.json", doc)
    counts = defaultdict(int)
    for it in items:
        counts[it["type"]] += 1
    print("    " + ", ".join(f"{t['id']} {counts[t['id']]}" for t in TYPES))
    print(f"    {len(items)} items; {moved} moved to their cell's centre; onshore {on_stats['hexes_with_turbines']} hexes with turbines, "
          f"mills {mill_stats['mills_existing']} in {mill_stats['hexes_with_mills']} hexes; gas {gas_stats}")


# ----------------------------------------------------------------------------- check


ITEM_KEYS = {"type", "name", "x", "y", "cell", "value", "detail", "province", "gemeente", "city"}


def validate(res: dict, world: dict | None, cities: list | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    types = res.get("types") or []
    items = res.get("items") or []
    if not types and not items:
        return [("NOTE", "resources.json is a placeholder (no types): not built yet")]
    ids = [t.get("id") for t in types]
    need = {"id", "name", "category", "emoji", "icon", "color", "unit", "threshold", "description", "source"}
    bad = [t.get("id") for t in types if not need <= set(t)]
    add("FAIL" if bad else "PASS", f"resources.json: {len(types)} types with the contract's keys" if not bad else f"types missing keys: {bad}")
    if len(set(ids)) != len(ids):
        add("FAIL", "resources.json: duplicate type ids")
    n_cells = world["grid"]["cols"] * world["grid"]["rows"] if world else None
    problems = []
    for i, it in enumerate(items):
        if not ITEM_KEYS <= set(it) or it["type"] not in ids:
            problems.append(f"item {i}: keys or type")
            continue
        c = it["cell"]
        if c is None:
            if not it.get("offmap"):
                problems.append(f"{it['name']}: no cell and not offmap")
        elif not isinstance(c, int) or c < 0 or (n_cells and c >= n_cells):
            problems.append(f"{it['name']}: cell {c} out of range")
        elif world:
            from ..core.hexgrid import HexGrid

            g = HexGrid(**world["grid"])
            if g.cell_at(it["x"], it["y"]) != c:
                problems.append(f"{it['name']}: x/y not inside cell {c}")
        if it["type"] != "wind_offshore" and it["cell"] is not None and world and it["province"] is None:
            if world["owner"][it["cell"]] >= 0:
                problems.append(f"{it['name']}: land hex without a province")
        if it["city"] and cities is not None and it["city"] not in {c_["id"] for c_ in cities}:
            problems.append(f"{it['name']}: unknown city {it['city']}")
    add("FAIL" if problems else "PASS", "every item has its keys and a valid cell (offshore Gemini is offmap)" if not problems else "; ".join(problems[:6]))
    mil = [it["name"] for it in items if FORBIDDEN.search(" ".join(str(it.get(k) or "") for k in ("name", "detail", "type", "operator", "owner")))]
    mil += [t["id"] for t in types if FORBIDDEN.search(f"{t['name']} {t['description']}")]
    add("FAIL" if mil else "PASS", "no military items" if not mil else f"military words in: {mil[:5]}")
    counts = {t["id"]: sum(1 for it in items if it["type"] == t["id"]) for t in types}
    add("NOTE", "resources.json counts: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    gem = [it for it in items if it["type"] == "wind_offshore" and it.get("offmap")]
    add("PASS" if all(it["name"] == "Gemini" for it in gem) else "FAIL", f"offmap offshore parks: {[it['name'] for it in gem]}")
    gro = [it for it in items if it["type"] == "gas_field" and it.get("field_id") == GRONINGEN]
    add("PASS" if gro and all(it["status"] == "closed" for it in gro) else "WARN", f"Groningen gas field icons: {len(gro)}, all closed")
    on = [it for it in items if it["type"] == "wind_onshore"]
    if on and not 20 <= len(on) <= 40:
        add("WARN", f"onshore wind hexes: {len(on)} (target 20-40)")
    mills = [it for it in items if it["type"] == "windmill"]
    if mills and not 25 <= len(mills) <= 50:
        add("WARN", f"windmill hexes: {len(mills)} (target 25-50)")
    no_value = [it["name"] for it in items if it["value"] is None]
    if no_value:
        add("NOTE", f"items without a value (null, never 0): {no_value[:5]}")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    path = web / "resources.json"
    if not path.exists():
        return [("NOTE", "resources.json is missing")]
    try:
        res = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"resources.json is not valid JSON: {exc}")]
    world = json.loads((web / "world.json").read_text(encoding="utf-8")) if (web / "world.json").exists() else None
    cities = json.loads((web / "cities.json").read_text(encoding="utf-8")) if (web / "cities.json").exists() else None
    return validate(res, world, cities)
