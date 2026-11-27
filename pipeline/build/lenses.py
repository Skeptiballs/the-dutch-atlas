"""lenses.json and counties.json: the map overlays and the gemeente table of The Dutch Atlas.

A **gemeente lens** gives every hex of a gemeente (world `county`, the majority gemeente of the hex) that gemeente's published value:
gemeente level is fine-grained enough for this map, so nothing is interpolated or weighted. A value CBS or RIVM does not publish is
`null` (never 0, never an estimate) and stays null on every hex of that gemeente. A **land lens** is computed per hex from world.json
(height, land-cover shares) and **earthquakes** counts the KNMI catalogue's induced quakes per hex. Water and foreign cells are `null`.

The lens `domain` is the 2nd to 98th percentile of the hex values (rounded outward to two significant digits), as in usaciv; values
beyond it are drawn at the end colours. The gemeente formulas are shared with counties.json, so a hex shows exactly its row's number.
The contract is in docs/DATA_CONTRACTS.md ("lenses.json (v3)" and "counties.json (v3)").
"""

from __future__ import annotations

import json
import math
from collections import Counter
from pathlib import Path

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA
from ..core.store import load_interim, load_interim_payload, write_web
from .cities import higher_education, home_value, share_65plus

REQUIRES = ["world.json", "cbs_gebieden", "cbs_kerncijfers", "cbs_inkomen", "cbs_opleiding", "cbs_indeling", "cbs_zonnestroom", "rivm_gezondheid",
            "knmi_aardbevingen"]
PRODUCES = ["lenses.json", "counties.json"]

GROUPS = [
    {"id": "people", "name": "People"},
    {"id": "prosperity", "name": "Prosperity"},
    {"id": "knowledge", "name": "Knowledge"},
    {"id": "life", "name": "Daily life"},
    {"id": "hazards", "name": "Hazards"},
    {"id": "land", "name": "Land"},
]
# The full lens list, in file order. The ids are a contract with the frontend (docs/DATA_CONTRACTS.md).
GEMEENTE_IDS = ["density", "aged65", "born_abroad", "income", "home_value", "low_income", "homeowners", "degrees", "wellbeing",
                "gp_distance", "solar"]
LAND_IDS = ["height", "woods", "farmland", "built_up"]
LENS_IDS = ["density", "aged65", "born_abroad", "income", "home_value", "low_income", "homeowners", "degrees", "wellbeing",
            "gp_distance", "solar", "earthquakes", "height", "woods", "farmland", "built_up"]

DOMAIN_NOTE = " Colours span the 2nd-98th percentile of hexes; values beyond are drawn at the end colours."
PROVINCE_FIELD = "province"  # counties.json column: index into world.json states

# Ramps: the atlas palettes of docs/design/NOTES.md section 1 (income, density, height, aged65), and for the rest muted
# hand-coloured ramps in the same family, light to dark.
RAMPS = {
    "income": ["#f1e4a8", "#e5bc63", "#d98a48", "#b8503c", "#7a2a2c"],
    "density": ["#f0e3c8", "#dcbcc0", "#bb8ba5", "#8d5b84", "#4f2f57"],
    "height": ["#3f6f78", "#86a8a3", "#dfe1c6", "#d6bf7a", "#b5874c", "#7a5232"],
    "aged65": ["#eef0cf", "#c9d59f", "#97b27c", "#618b5e", "#2f5a40"],
    "born_abroad": ["#eee8d5", "#cfd2c3", "#9db3b8", "#5f8397", "#2d4a66"],
    "home_value": ["#f0e6d0", "#dcc596", "#b79a62", "#876f45", "#54452c"],
    "low_income": ["#f3e4dc", "#e3b9a8", "#cf8b7c", "#a65a56", "#6d3039"],
    "homeowners": ["#f1ead2", "#e0cf94", "#c1ae62", "#8f8240", "#5b5428"],
    "degrees": ["#e8eef0", "#b8cfd8", "#82a9be", "#4c7a99", "#264a69"],
    "wellbeing": ["#eef0d6", "#c3dcb8", "#88c0a0", "#4d9585", "#276058"],
    "gp_distance": ["#f0e8d6", "#e2c9a4", "#cf9d73", "#a96a4d", "#6c3b2e"],
    "solar": ["#f7efc4", "#f2d56f", "#e9b03c", "#c8802a", "#8a4e1f"],
    "earthquakes": ["#f3e6d6", "#e6c0a0", "#d68d6a", "#b25a4a", "#6b2c33"],
    "woods": ["#e7ecd2", "#b5cf9b", "#7fae72", "#4b8050", "#2a5236"],
    "farmland": ["#f1edcb", "#dad79b", "#bfc16d", "#8f9a47", "#5c6a2c"],
    "built_up": ["#eeeae4", "#d0c8c6", "#a89fa8", "#77708a", "#403d5b"],
}


# ---------------------------------------------------------------- numbers: ratios, rounding, percentiles
def nice(v: float, up: bool) -> float:
    """v rounded outward (up or down) to 2 significant digits."""
    if v == 0:
        return 0
    mag = 10 ** (math.floor(math.log10(abs(v))) - 1)
    return round((math.ceil if up else math.floor)(v / mag) * mag, 10)


def percentile_domain(values: list, log: bool = False) -> list[float] | None:
    """[2nd, 98th] percentile of the non-null hex values, rounded outward; positive values only on a log scale. None if no values."""
    vals = sorted(v for v in values if v is not None and (v > 0 or not log))
    if not vals:
        return None
    lo, hi = vals[int(0.02 * (len(vals) - 1))], vals[int(0.98 * (len(vals) - 1))]
    lo, hi = nice(lo, False), nice(hi, True)
    if hi > lo:
        return [lo, hi]
    return [lo, nice(max(vals[-1], lo + (abs(lo) or 1) * 0.1), True)]  # a constant lens still gets a usable domain


def diverging_domain(values: list) -> tuple[list[float], list[float]] | None:
    """(domain, stops) for a lens that diverges at 0: the percentile domain, forced to span 0 (at least -1 and +1), and the six
    ramp stops in value units: the two blues at the bottom end and halfway, the pale colour at 0 and three earth tones above."""
    d = percentile_domain(values)
    if d is None:
        return None
    lo, hi = min(d[0], -1), max(d[1], 1)
    stops = [lo, round(lo / 2, 2), 0, round(hi / 3, 2), round(2 * hi / 3, 2), hi]
    return [lo, hi], stops


def share(num, den, digits: int = 4) -> float | None:
    """num / den rounded; None when either is missing or the denominator is 0 (never a 0 made up from missing data)."""
    if num is None or not den:
        return None
    return round(num / den, digits)


def percent_to_fraction(p, digits: int = 4) -> float | None:
    """A published percentage (0-100) as a 0..1 fraction; None stays None."""
    return None if p is None else round(p / 100, digits)


def spread(by_county: list, county: list[int], owner: list[int]) -> list:
    """Per-cell values: every Dutch land cell (owner >= 0) with a gemeente gets that gemeente's value (None stays None);
    water, foreign land and cells without a gemeente are None."""
    return [by_county[k] if o >= 0 and 0 <= k < len(by_county) else None for k, o in zip(county, owner)]


def count_events(events, to_cell, owner: list[int]) -> tuple[list, dict]:
    """Quakes per Dutch land cell and a report. `events` are (lon, lat) pairs, `to_cell(lon, lat)` returns a cell index or -1.
    Quakes on water, foreign land or outside the grid are not counted on the map; the report says how many there were."""
    counts = [0 if o >= 0 else None for o in owner]
    where = Counter()
    for lon, lat in events:
        cell = to_cell(lon, lat)
        if cell < 0:
            where["outside"] += 1
        elif owner[cell] >= 0:
            counts[cell] += 1
            where["land"] += 1
        elif owner[cell] == -2:
            where["foreign"] += 1
        else:
            where["water"] += 1
    return counts, dict(where)


# ---------------------------------------------------------------- gemeente values
def gemeente_row(code: str, ctx: dict) -> dict:
    """{lens id: value or None} of one gemeente, for all GEMEENTE_IDS. `ctx` holds the interims' `regions` dicts:
    kern (cbs_kerncijfers), income, poverty (cbs_inkomen), edu (cbs_opleiding), health (rivm_gezondheid), solar (cbs_zonnestroom)."""
    k = ctx["kern"].get(code) or {}
    k26, k25 = k.get("2026") or {}, k.get("2025") or {}
    pop26 = k26.get("population")
    abroad = None if None in (k26.get("born_abroad_europe"), k26.get("born_abroad_outside_europe")) else (
        k26["born_abroad_europe"] + k26["born_abroad_outside_europe"])
    gp = k25.get("gp_km")
    kwp = ctx["solar"].get(code)
    return {
        "density": None if k26.get("density") is None else round(k26["density"], 1),
        "aged65": share_65plus(k26),
        "born_abroad": share(abroad, pop26),
        "income": ctx["income"].get(code),
        "home_value": home_value(k26),
        "low_income": percent_to_fraction(ctx["poverty"].get(code)),
        "homeowners": percent_to_fraction(k25.get("owner_occupied_pct")),
        "degrees": higher_education(ctx["edu"].get(code)),
        "wellbeing": percent_to_fraction(ctx["health"].get(code)),
        "gp_distance": None if gp is None else round(gp, 1),
        "solar": share(kwp, pop26, 2),
    }


# ---------------------------------------------------------------- lens definitions
def lens_meta(ctx_periods: dict) -> dict[str, dict]:
    """Metadata of every lens except `values` and `domain`. `ctx_periods` has the status text of the solar year."""
    solar_status = ctx_periods.get("solar_status") or "provisional"
    return {
        "density": {
            "group": "people", "name": "Population density", "icon": "l-density", "emoji": "👥", "unit": "people / km²",
            "format": "int", "scale": "log", "higher_is": "neutral", "source": "cbs_kerncijfers", "table": "70072ned", "period": "2026",
            "description": "Inhabitants per km² of land in each gemeente, on 1 January 2026. Every hex shows its gemeente's figure. "
            "CBS 70072ned, 2026.",
        },
        "aged65": {
            "group": "people", "name": "Aged 65+", "icon": "l-aged65", "emoji": "🧓", "unit": "share of residents aged 65 or over",
            "format": "pct", "scale": "linear", "higher_is": "neutral", "source": "cbs_kerncijfers", "table": "70072ned", "period": "2026",
            "description": "Share of the gemeente's inhabitants aged 65 and over (65 to 79 plus 80+), on 1 January 2026. CBS 70072ned, 2026.",
        },
        "born_abroad": {
            "group": "people", "name": "Born abroad", "icon": "l-born-abroad", "emoji": "🌍",
            "unit": "share of residents born outside the Netherlands", "format": "pct", "scale": "linear", "higher_is": "neutral",
            "source": "cbs_kerncijfers", "table": "70072ned", "period": "2026",
            "description": "Share of inhabitants who were born outside the Netherlands (in the rest of Europe or beyond), on 1 January "
            "2026. It is the country of birth, not the parents' origin. CBS 70072ned, 2026.",
        },
        "income": {
            "group": "prosperity", "name": "Income", "icon": "l-income", "emoji": "💶", "unit": "€ per inhabitant per year",
            "format": "int", "scale": "linear", "higher_is": "good", "source": "cbs_inkomen", "table": "85984NED", "period": "2024",
            "description": "Average personal income per inhabitant of the gemeente, from CBS's neighbourhood key figures (provisional). "
            "Not published for gemeenten under 2,500 people. CBS 85984NED, 2024 edition.",
        },
        "home_value": {
            "group": "prosperity", "name": "Home value", "icon": "l-home", "emoji": "🏠", "unit": "€ average WOZ value",
            "format": "int", "scale": "linear", "higher_is": "neutral", "source": "cbs_kerncijfers", "table": "70072ned", "period": "2026",
            "description": "Average WOZ value of homes in the gemeente, the official property valuation (valuation date 1 January 2025, "
            "published as 2026). CBS 70072ned, 2026.",
        },
        "low_income": {
            "group": "prosperity", "name": "Low income", "icon": "l-low-income", "emoji": "🥣",
            "unit": "share of people in poverty", "format": "pct", "scale": "linear", "higher_is": "bad", "source": "cbs_inkomen",
            "table": "85984NED", "period": "2024",
            "description": "Share of people living in a household whose income is below the poverty line (CBS's 'personen in armoede'), "
            "the closest published measure to a low-income share. CBS 85984NED, 2024 edition.",
        },
        "homeowners": {
            "group": "prosperity", "name": "Homeowners", "icon": "l-homeowners", "emoji": "🔑", "unit": "share of homes owner-occupied",
            "format": "pct", "scale": "linear", "higher_is": "neutral", "source": "cbs_kerncijfers", "table": "70072ned", "period": "2025",
            "description": "Share of the housing stock that is owned by its resident (koopwoningen), on 1 January 2025: the 2026 figure is "
            "not published yet. CBS 70072ned, 2025.",
            "note": "CBS counts homes used as a second home as owner-occupied too.",
        },
        "degrees": {
            "group": "knowledge", "name": "Degrees", "icon": "l-degrees", "emoji": "🎓",
            "unit": "share aged 15-75 with hbo or university", "format": "pct", "scale": "linear", "higher_is": "good",
            "source": "cbs_opleiding", "table": "86232NED", "period": "2024",
            "description": "Share of people aged 15 to 75 whose highest completed education is hbo or university, among those whose level is "
            "known. A survey estimate. CBS 86232NED, 2024.",
        },
        "wellbeing": {
            "group": "life", "name": "Wellbeing", "icon": "l-wellbeing", "emoji": "😊",
            "unit": "share of adults in good or very good health", "format": "pct", "scale": "linear", "higher_is": "good",
            "source": "rivm_gezondheid", "table": "50142NED", "period": "2024",
            "description": "Share of adults (18+) who describe their health as good or very good, from the health survey of the GGDs, "
            "CBS and RIVM. RIVM 50142NED, Gezondheidsmonitor 2024.",
            "note": "Measures perceived health, one question in a survey: it stands in for wellbeing and is no happiness score. "
            "A few small gemeenten have no published value.",
        },
        "gp_distance": {
            "group": "life", "name": "Distance to a GP", "icon": "l-gp", "emoji": "🩺", "unit": "km", "format": "float",
            "scale": "linear", "higher_is": "bad", "source": "cbs_kerncijfers", "table": "70072ned", "period": "2025",
            "description": "Average distance by road from an inhabitant of the gemeente to the nearest GP practice (huisartsenpraktijk), in "
            "km, 2025. CBS 70072ned, 2025.",
        },
        "solar": {
            "group": "life", "name": "Solar power", "icon": "l-solar", "emoji": "☀️", "unit": "kWp per inhabitant",
            "format": "float", "scale": "linear", "higher_is": "neutral", "source": "cbs_zonnestroom", "table": "85005NED", "period": "2025",
            "description": "Installed capacity of solar panels (kilowatt-peak) per inhabitant, end of 2025, on homes, business roofs and "
            f"solar parks together ({solar_status}). CBS 85005NED, 2025, and 70072ned for the population.",
            "note": "Includes solar fields and company roofs, so gemeenten with large solar parks stand out.",
        },
        "earthquakes": {
            "group": "hazards", "name": "Earthquakes", "icon": "l-earthquakes", "emoji": "💥", "unit": "quakes", "format": "int",
            "scale": "linear", "higher_is": "bad", "source": "knmi_aardbevingen", "table": "KNMI FDSN", "period": "1986-2025",
            "description": "Number of induced earthquakes (caused by gas extraction) of magnitude 1.5 or more in each hex, 1 January 1986 to "
            "31 December 2025. KNMI earthquake catalogue.",
            "note": "Counts quakes the KNMI catalogue marks as induced; quakes under the sea or in Germany are not on the map. "
            "Counts are for the hex of the epicentre.",
        },
        "height": {
            "group": "land", "name": "Height", "icon": "l-height", "emoji": "🌊", "unit": "m vs NAP", "format": "int",
            "scale": "diverging", "higher_is": "neutral", "source": "ahn", "table": "AHN4", "period": "current",
            "description": "Mean ground height of the hex in metres relative to NAP (Amsterdam Ordnance Datum, about sea level). Blue is "
            "below NAP: the polders and the reclaimed land. AHN4 terrain model.",
        },
        "woods": {
            "group": "land", "name": "Woods", "icon": "l-woods", "emoji": "🌲", "unit": "share of land", "format": "pct",
            "scale": "linear", "higher_is": "neutral", "source": "nbbg", "table": "NBBG2022", "period": "2022",
            "description": "Share of the hex's land that is forest (Bos). CBS land-use map NBBG2022.",
        },
        "farmland": {
            "group": "land", "name": "Farmland", "icon": "l-farmland", "emoji": "🚜", "unit": "share of land", "format": "pct",
            "scale": "linear", "higher_is": "neutral", "source": "nbbg", "table": "NBBG2022", "period": "2022",
            "description": "Share of the hex's land in grassland and arable farmland. CBS land-use map NBBG2022.",
            "note": "Grassland here also includes parks, sports fields and allotments inside towns, so towns show some farmland.",
        },
        "built_up": {
            "group": "land", "name": "Built-up", "icon": "l-built-up", "emoji": "🏙️", "unit": "share of land", "format": "pct",
            "scale": "linear", "higher_is": "neutral", "source": "nbbg", "table": "NBBG2022", "period": "2022",
            "description": "Share of the hex's land that is built up: housing, business parks, roads, railways, airfields and the like. "
            "CBS land-use map NBBG2022.",
            "note": "Parks and sports fields inside towns count as grassland, not built-up land.",
        },
    }


def land_values(world: dict) -> dict[str, list]:
    """height, woods, farmland and built_up per cell from world.json. Cells without land cover samples get None for the shares."""
    owner, elev, cover, pct = world["owner"], world["elev"], world["cover"], world["pct"]
    dutch = [o >= 0 for o in owner]
    return {
        "height": [e if d else None for e, d in zip(elev, dutch)],
        "woods": [round(pct["woods"][i] / 100, 2) if dutch[i] and cover[i] else None for i in range(len(owner))],
        "farmland": [round((pct["grassland"][i] + pct["arable"][i]) / 100, 2) if dutch[i] and cover[i] else None for i in range(len(owner))],
        "built_up": [round(pct["urban"][i] / 100, 2) if dutch[i] and cover[i] else None for i in range(len(owner))],
    }


def assemble(world: dict, ctx: dict, events: list, periods: dict) -> tuple[dict, dict, dict]:
    """(lenses.json, counties.json, report) from world.json and the per-gemeente `ctx` (see gemeente_row)."""
    grid = HexGrid(**world["grid"])
    proj = MapProjection(world["projection"]["origin_x"], world["projection"]["origin_y"])
    owner, county = world["owner"], world["county"]
    codes = [c["code"] for c in world["counties"]]
    rows = [gemeente_row(c, ctx) for c in codes]
    meta = lens_meta(periods)
    values: dict[str, list] = {lid: spread([r[lid] for r in rows], county, owner) for lid in GEMEENTE_IDS}
    values["earthquakes"], quake_report = count_events([(e[0], e[1]) for e in events], lambda lon, lat: grid.cell_at(*proj(lon, lat)), owner)
    values.update(land_values(world))

    lenses = []
    for lid in LENS_IDS:
        m = dict(meta[lid])
        note = m.pop("note", None)
        lens = {"id": lid, **m, "ramp": RAMPS[lid]}
        if lid == "height":
            lens["domain"], lens["stops"] = diverging_domain(values[lid]) or ([-1, 1], [-1, -0.5, 0, 0.33, 0.67, 1])
            lens["center"] = 0
        else:
            lens["domain"] = percentile_domain(values[lid], lens["scale"] == "log")
            lens["description"] += DOMAIN_NOTE
        lens["values"] = values[lid]
        if note:
            lens["note"] = note
        lenses.append(lens)
    groups = [g for g in GROUPS if any(le["group"] == g["id"] for le in lenses)]
    lenses_doc = {"vintage": "CBS StatLine 2024-2026, RIVM Gezondheidsmonitor 2024, KNMI 1986-2025, AHN4, NBBG2022", "groups": groups,
                  "lenses": lenses}

    cells = Counter(k for k, o in zip(county, owner) if o >= 0 and k >= 0)
    province_of = ctx["province_of"]
    provinces = {p["code"]: i for i, p in enumerate(world["states"])}
    fields = [
        {"key": "code", "label": "Code", "format": "text", "unit": None, "higher_is": "neutral", "source": "cbs_gebieden",
         "description": "CBS gemeente code (GM....)."},
        {"key": "name", "label": "Gemeente", "format": "text", "unit": None, "higher_is": "neutral", "source": "cbs_gebieden",
         "description": "Gemeente name (CBS, 1 January 2026)."},
        {"key": PROVINCE_FIELD, "label": "Province", "format": "int", "unit": "index", "higher_is": "neutral", "source": "cbs_indeling",
         "description": "Index into world.json states (the 12 provinces)."},
        {"key": "population", "label": "Population", "format": "int", "unit": "people", "higher_is": "neutral",
         "source": "cbs_kerncijfers", "description": "Inhabitants on 1 January 2026. CBS 70072ned."},
        {"key": "cells", "label": "Hexes", "format": "int", "unit": "hexes", "higher_is": "neutral", "source": "world",
         "description": "Number of hexes of the map whose majority gemeente this is (0 for a gemeente too small to own one)."},
    ]
    for lid in GEMEENTE_IDS:
        le = next(x for x in lenses if x["id"] == lid)
        fields.append({"key": lid, "label": le["name"], "format": le["format"], "unit": le["unit"], "higher_is": le["higher_is"],
                       "source": le["source"], "description": le["description"]})
    columns = [f["key"] for f in fields]
    table = []
    for k, code in enumerate(codes):
        pop = (ctx["kern"].get(code) or {}).get("2026", {}).get("population")
        table.append([code, ctx["names"][code], provinces.get(province_of.get(code), None), pop, cells.get(k, 0),
                      *[rows[k][lid] for lid in GEMEENTE_IDS]])
    counties_doc = {"vintage": lenses_doc["vintage"], "fields": fields, "columns": columns, "rows": table}
    return lenses_doc, counties_doc, {"quakes": quake_report, "n_quakes": len(events)}


def build() -> None:
    world = _load(WEB_DATA / "world.json")  # the finished map: owner, county, elev, cover, pct, projection and the gemeente list
    kern = load_interim("cbs_kerncijfers")["regions"]
    inkomen = load_interim("cbs_inkomen")
    solar = load_interim_payload("cbs_zonnestroom")["data"]
    ctx = {
        "kern": kern,
        "income": inkomen["regions"],
        "poverty": inkomen["poverty"],
        "edu": load_interim("cbs_opleiding")["regions"],
        "health": load_interim("rivm_gezondheid")["regions"],
        "solar": solar["regions"],
        "names": {g["code"]: g["name"] for g in load_interim("cbs_gebieden")["gemeenten"]},
        "province_of": {c: g["province"] for c, g in load_interim("cbs_indeling")["gemeenten"].items()},
    }
    events = [[e[0], e[1]] for e in load_interim("knmi_aardbevingen")["induced"]]
    lenses_doc, counties_doc, report = assemble(world, ctx, events, {"solar_status": _status_text(solar.get("status"))})
    for lens in lenses_doc["lenses"]:
        nulls = sum(v is None for v in lens["values"])
        print(f"    {lens['id']:<12} {lens['table']:<10} {lens['period']:<9} domain {lens['domain']}  nulls {nulls}")
    q = report["quakes"]
    print(f"    induced quakes in the catalogue box: {report['n_quakes']}; on Dutch land hexes {q.get('land', 0)}, on Dutch water hexes "
          f"{q.get('water', 0)}, on foreign land {q.get('foreign', 0)}, outside the frame {q.get('outside', 0)}")
    write_web("lenses.json", _round_values(lenses_doc))
    write_web("counties.json", counties_doc)


def _status_text(status: str | None) -> str:
    return {"NaderVoorlopig": "second provisional figures", "Voorlopig": "provisional figures", "Definitief": "final figures"}.get(
        status or "", "provisional figures")


def _round_values(doc: dict) -> dict:
    """Values are already rounded where they are made; this only turns integral floats into ints so the file stays small."""
    for lens in doc["lenses"]:
        lens["values"] = [int(v) if isinstance(v, float) and v.is_integer() else v for v in lens["values"]]
    return doc


# ---------------------------------------------------------------- check
def _load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _lens_range(lens: dict) -> tuple[float, float] | None:
    vals = [v for v in lens["values"] if v is not None]
    return (min(vals), max(vals)) if vals else None


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    lpath, cpath, wpath = web / "lenses.json", web / "counties.json", web / "world.json"
    if not lpath.exists():
        return [("NOTE", "lenses.json is missing")]
    try:
        doc = _load(lpath)
    except ValueError as exc:
        return [("FAIL", f"lenses.json is not valid JSON: {exc}")]
    lenses = doc.get("lenses") if isinstance(doc, dict) else None
    if not lenses:
        return [("NOTE", "lenses.json is a placeholder (no lenses): not built yet")]
    if not wpath.exists():
        return [("NOTE", "world.json is missing: lenses not checked against the map")]
    world = _load(wpath)
    out: list[tuple[str, str]] = []
    n = world["grid"]["cols"] * world["grid"]["rows"]
    owner, county = world["owner"], world["county"]
    dutch = [i for i in range(n) if owner[i] >= 0]
    by_id = {le.get("id"): le for le in lenses}

    missing = [lid for lid in LENS_IDS if lid not in by_id]
    extra = [lid for lid in by_id if lid not in LENS_IDS]
    out.append(("FAIL", f"lenses missing: {', '.join(missing)}") if missing else ("PASS", f"all {len(LENS_IDS)} lenses present"))
    if extra:
        out.append(("NOTE", f"lenses not in the contract: {', '.join(map(str, extra))}"))
    group_ids = {g.get("id") for g in doc.get("groups", [])}
    keys = {"id", "group", "name", "icon", "emoji", "unit", "format", "scale", "domain", "ramp", "higher_is", "source", "description", "values"}
    nulls = []
    for lid in LENS_IDS:
        le = by_id.get(lid)
        if le is None:
            continue
        absent = keys - le.keys()
        if absent:
            out.append(("FAIL", f"{lid}: keys missing: {', '.join(sorted(absent))}"))
            continue
        vals = le["values"]
        if len(vals) != n:
            out.append(("FAIL", f"{lid}: {len(vals)} values, expected {n} (one per cell)"))
            continue
        if le["group"] not in group_ids:
            out.append(("FAIL", f"{lid}: group {le['group']!r} is not in groups"))
        stray = [i for i in range(n) if vals[i] is not None and owner[i] < 0]
        if stray:
            out.append(("FAIL", f"{lid}: {len(stray)} values on water or foreign cells (must be null)"))
        if any(v is not None and not isinstance(v, (int, float)) for v in vals):
            out.append(("FAIL", f"{lid}: a value is not a number"))
            continue
        if le["format"] == "pct" and any(v is not None and not 0 <= v <= 1 for v in vals):
            out.append(("FAIL", f"{lid}: pct values must be 0..1 fractions"))
        rng, dom = _lens_range(le), le["domain"]
        if not (isinstance(dom, list) and len(dom) == 2 and dom[0] < dom[1]):
            out.append(("FAIL", f"{lid}: domain {dom} is not [lo, hi] with lo < hi"))
        elif rng and (dom[0] > rng[1] or dom[1] < rng[0]):
            out.append(("WARN", f"{lid}: domain {dom} does not overlap the values {rng}"))
        elif rng:
            spanned = sum(1 for v in vals if v is not None and dom[0] <= v <= dom[1]) / sum(v is not None for v in vals)
            if spanned < 0.9:  # a 2nd-98th percentile domain holds at least ~96% of the hexes
                out.append(("WARN", f"{lid}: the domain {dom} holds only {spanned:.0%} of the values"))
        if le["scale"] == "log" and dom[0] <= 0:
            out.append(("FAIL", f"{lid}: a log scale needs a positive domain, got {dom}"))
        if not le.get("source"):
            out.append(("FAIL", f"{lid}: no source"))
        nnull = sum(vals[i] is None for i in dutch)
        nulls.append(f"{lid} {nnull}")
        if nnull and lid in GEMEENTE_IDS + ["earthquakes", "height"] and nnull > 0.05 * len(dutch):
            out.append(("WARN", f"{lid}: {nnull} of {len(dutch)} Dutch land hexes are null"))
    out.append(("NOTE", f"null Dutch land hexes of {len(dutch)} per lens: " + ", ".join(nulls)))
    h = by_id.get("height")
    if h and h.get("scale") == "diverging":
        d, st = h["domain"], h.get("stops") or []
        ok = d[0] < 0 < d[1] and h.get("center") == 0 and len(st) == len(h["ramp"]) and st == sorted(st) and st[0] == d[0] and st[-1] == d[1]
        out.append(("PASS", f"height: diverging at 0, domain {d}, {len(st)} stops") if ok else ("FAIL", f"height: bad diverging domain/stops {d} {st}"))
    elif h:
        out.append(("FAIL", "height must have scale 'diverging'"))

    out += _spot_checks(world, by_id, owner, county)
    out += _check_counties(cpath, world, by_id, owner, county)
    return out


def _gem_index(world: dict, name: str) -> int | None:
    for k, c in enumerate(world["counties"]):
        if c["name"] == name:
            return k
    return None


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def _spot_checks(world: dict, by_id: dict, owner: list, county: list) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def hexes(name):
        k = _gem_index(world, name)
        return [i for i in range(len(owner)) if k is not None and county[i] == k and owner[i] >= 0]

    def verdict(ok: bool, text: str, strict: bool = False):
        out.append(("PASS", text) if ok else ("NOTE" if not strict else "WARN", "spot check not met: " + text))

    deg = by_id.get("degrees")
    if deg:
        allv = [deg["values"][i] for i in range(len(owner)) if owner[i] >= 0 and deg["values"][i] is not None]
        med = sorted(allv)[len(allv) // 2] if allv else None
        for g in ("Amsterdam", "Utrecht"):
            hs = hexes(g)
            if not hs:
                out.append(("NOTE", f"spot check: {g} owns no hex"))
                continue
            v = deg["values"][hs[0]]
            verdict(v is not None and med is not None and v > med * 1.15, f"degrees: {g} {v} is well above the median hex {med}")
    h = by_id.get("height")
    if h:
        fl = [i for i in range(len(owner)) if owner[i] >= 0 and world["states"][owner[i]]["name"] == "Flevoland"]
        below = [i for i in fl if h["values"][i] is not None and h["values"][i] < 0]
        verdict(bool(fl) and len(below) >= 0.9 * len(fl), f"height: {len(below)} of {len(fl)} Flevoland hexes are below NAP")
        hi = [h["values"][i] for i in range(len(owner)) if owner[i] >= 0 and h["values"][i] is not None]
        out.append(("NOTE", f"height: Dutch land hexes range {min(hi)} to {max(hi)} m vs NAP, {sum(v < 0 for v in hi)} below NAP"))
    w = by_id.get("woods")
    if w:
        allv = [w["values"][i] for i in range(len(owner)) if owner[i] >= 0 and w["values"][i] is not None]
        nat = _mean(allv)
        vel = [w["values"][i] for g in ("Ede", "Apeldoorn", "Epe", "Ermelo", "Nunspeet") for i in hexes(g)]
        m = _mean(vel)
        verdict(m is not None and nat is not None and m > 2 * nat, f"woods: the Veluwe gemeenten average {m if m is None else round(m, 2)} against {nat if nat is None else round(nat, 2)} nationally")
    d = by_id.get("density")
    if d:
        a, g = [d["values"][i] for i in hexes("Amsterdam")[:1]], [d["values"][i] for i in hexes("Schiermonnikoog")[:1]]
        if a and g:
            verdict(a[0] is not None and g[0] is not None and a[0] > 20 * g[0], f"density: Amsterdam {a[0]} against Schiermonnikoog {g[0]} per km2")
    q = by_id.get("earthquakes")
    if q:
        tot = sum(v for v in q["values"] if v)
        gr = [q["values"][i] for i in range(len(owner)) if owner[i] >= 0 and world["states"][owner[i]]["name"] in ("Groningen", "Drenthe")]
        share_gr = sum(v for v in gr if v) / tot if tot else 0
        verdict(tot > 0 and share_gr > 0.7, f"earthquakes: {tot} quakes on land hexes, {share_gr:.0%} of them in Groningen and Drenthe")
    return out


def _check_counties(cpath: Path, world: dict, by_id: dict, owner: list, county: list) -> list[tuple[str, str]]:
    if not cpath.exists():
        return [("NOTE", "counties.json is missing")]
    try:
        doc = _load(cpath)
    except ValueError as exc:
        return [("FAIL", f"counties.json is not valid JSON: {exc}")]
    out: list[tuple[str, str]] = []
    cols, fields, rows = doc.get("columns"), doc.get("fields"), doc.get("rows")
    if not (isinstance(cols, list) and isinstance(fields, list) and isinstance(rows, list)):
        return [("FAIL", "counties.json needs columns, fields and rows")]
    if cols != [f.get("key") for f in fields]:
        out.append(("FAIL", "counties.json: fields[j].key must equal columns[j]"))
    need = ["code", "name", PROVINCE_FIELD, "population", "cells", *GEMEENTE_IDS]
    if cols != need:
        out.append(("FAIL", f"counties.json columns are {cols}, expected {need}"))
        return out
    ng = len(world["counties"])
    if len(rows) != ng:
        out.append(("FAIL", f"counties.json has {len(rows)} rows, expected {ng} gemeenten"))
        return out
    if any(len(r) != len(cols) for r in rows):
        out.append(("FAIL", "counties.json: a row has the wrong number of values"))
        return out
    if [r[0] for r in rows] != [c["code"] for c in world["counties"]]:
        out.append(("FAIL", "counties.json rows are not in world.json counties order"))
    if any(r[2] is None or not 0 <= r[2] < len(world["states"]) for r in rows):
        out.append(("FAIL", "counties.json: a province index is missing or out of range"))
    dutch = sum(1 for o, k in zip(owner, county) if o >= 0 and k >= 0)
    if sum(r[4] for r in rows) != dutch:
        out.append(("FAIL", f"counties.json: cells add up to {sum(r[4] for r in rows)}, the map has {dutch} Dutch land hexes"))
    # a hex shows exactly its gemeente's row
    bad = 0
    for lid in GEMEENTE_IDS:
        j, vals = cols.index(lid), by_id.get(lid, {}).get("values")
        if vals is None:
            continue
        bad += sum(1 for i in range(len(owner)) if owner[i] >= 0 and county[i] >= 0 and vals[i] != rows[county[i]][j])
    out.append(("FAIL", f"counties.json: {bad} hex values differ from their gemeente's row") if bad else
               ("PASS", f"counties.json: {ng} gemeenten, columns match, every hex shows its gemeente's value"))
    nulls = ", ".join(f"{lid} {sum(r[cols.index(lid)] is None for r in rows)}" for lid in GEMEENTE_IDS)
    out.append(("NOTE", f"counties.json null gemeenten of {ng}: {nulls}"))
    zero_cells = sum(1 for r in rows if r[4] == 0)
    out.append(("NOTE", f"counties.json: {zero_cells} gemeenten own no hex (their values are in the table only)"))
    return out
