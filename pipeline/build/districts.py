"""districts.json: real specialisation of the 40 cities as strategy-game districts, from location quotients (phase 5, NL v3).

Location quotient (LQ) = (the city's employee jobs in the district's industries / all its employee jobs) / (the same ratio for the
nation), from CBS 83582NED, December 2025. The table has no detail below the industry letter, so a district is one or a few letters.
A district appears when its LQ is at least MIN_LQ and it has at least MIN_JOBS jobs, plus the extra tests of the infrastructure
districts (a sea port, an airport, a university, from infrastructure.json and wonders.json). Districts are ranked by strength = jobs
above the national norm (jobs - jobs / LQ); up to MAX_PER_CITY are kept. The city-type badge comes from the strongest district.

A district made of several letters is a lower bound when CBS suppresses one of them (that part is left out of the sum); a district
none of whose letters is published cannot be measured and is listed under `unmeasured`, never counted as 0.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web

REQUIRES = ["cbs_banen_sbi", "cities.json", "infrastructure.json", "wonders.json"]
PRODUCES = ["districts.json"]

NATION = "NL01"
MIN_LQ = 1.25
MIN_JOBS = 1000
MAX_PER_CITY = 5
TOP_INDUSTRIES = 8
YEAR = 2025

TITLES = {"A": "Agriculture, forestry & fishing", "B-E": "Industry, mining & energy", "C": "Manufacturing", "F": "Construction",
          "G": "Wholesale & retail trade", "H": "Transport & storage", "I": "Accommodation & food service", "J": "Information & communication",
          "K": "Financial services", "L": "Real estate", "M": "Specialist business services", "N": "Rental & other business services",
          "O": "Public administration", "P": "Education", "Q": "Health & social care", "R": "Culture, sport & recreation", "S": "Other services"}


def _d(id, name, color, parts, extra, badge, desc, caveat=None, measure=None):
    return {"id": id, "name": name, "icon": "d-" + id.replace("_", "-"), "color": color, "sbi": parts, "extra": extra,
            "measure": measure or " + ".join(parts), "badge": badge, "description": desc, "caveat": caveat}


# `extra`: what else makes the district appear or is needed. None = jobs only.
CATALOG = [
    _d("campus", "Campus", "#4a7bd0", ["P"], "university", ("scientific", "University town"),
       "Education: universities, colleges and schools. Also given to a city with a university even when its education jobs are not above the norm.",
       "Research (inside SBI M) cannot be separated in the CBS table, so only education (P) is measured."),
    _d("harbour", "Harbour", "#2f8fb0", ["H"], "sea_port", ("maritime", "Port city"),
       "Transport and storage in a city that holds one of the four CBS sea port areas.",
       "Needs both: transport and storage jobs above the norm and a sea port in the city."),
    _d("industrial_zone", "Industrial zone", "#c2643a", ["B-E"], None, ("industrial", "Industrial city"),
       "Industry, mining, energy and water (manufacturing is about nine tenths of it).",
       "CBS suppresses manufacturing (C) alone in four of the 40 cities, so the published sum B-E is used.", "B-E (C is 90%)"),
    _d("commercial_hub", "Commercial hub", "#d0a23a", ["K", "M"], None, ("commercial", "Business city"),
       "Finance plus specialist business services (legal, accounting, head offices, consultancy, architects, research, advertising).",
       "Rental and other business services (N: employment agencies, cleaning, security) is left out: agencies are counted where they are registered."),
    _d("government_plaza", "Government plaza", "#8a9a5b", ["O"], None, ("governmental", "Government town"),
       "Public administration: ministries, provinces, municipalities, water boards, tax and benefit agencies."),
    _d("theatre_square", "Theatre square", "#a15bc4", ["R"], None, ("cultural", "Arts city"),
       "Culture, sport and recreation: theatres, museums, sports clubs, gambling."),
    _d("aerodrome", "Aerodrome", "#6a8fb8", ["H"], "airport", ("aviation", "Air hub"),
       "A city with one of the five national airports. Its transport and storage jobs are counted here when it has no sea port.",
       "Measured by all transport and storage jobs (H), not only air transport."),
    _d("logistics_hub", "Logistics hub", "#7a6a3a", ["H"], "no_port_no_airport", ("logistics", "Logistics hub"),
       "Transport and storage in a city without a sea port or an airport: road haulage, warehouses, distribution."),
    _d("market_garden", "Market garden", "#4f7a2a", ["A"], None, ("agrarian", "Market town"),
       "Agriculture, forestry and fishing, including the glasshouse growers.",
       "Employees only: most farmers are self-employed, so this undercounts."),
    _d("care_quarter", "Care quarter", "#b0555a", ["Q"], None, ("care", "Care city"),
       "Health and social care: hospitals, general practice, care homes, youth care."),
    _d("tech_media", "Tech & media quarter", "#25557e", ["J"], None, ("tech", "Media & tech city"),
       "Information and communication: software, IT services, telecom, broadcasting, publishing.",
       "An addition to the proposed set: this industry letter would otherwise count for nothing."),
]
BY_ID = {d["id"]: d for d in CATALOG}
IDS = [d["id"] for d in CATALOG]
CAPITAL_BADGE = ("status", "Capital")
SEAT_BADGE = ("status", "Seat of government")

RULE_TEXT = (
    f"A district appears when the jobs in its industries have a location quotient (the city's share of employee jobs in them divided by "
    f"the national share) of at least {MIN_LQ:g} and number at least {MIN_JOBS:,}. Harbour also needs a sea port in the city; the Aerodrome "
    f"appears for any city with a national airport; the Campus also for a city with a university; the Logistics hub is for transport and "
    f"storage in a city with neither a sea port nor an airport. Transport and storage jobs count for one district only: the Harbour, "
    f"else the Aerodrome, else the Logistics hub. Districts are ranked by the jobs they have above the national norm (jobs minus jobs "
    f"divided by the quotient); up to {MAX_PER_CITY} per city. The city type is named after the strongest district; Amsterdam, the "
    f"capital, and Den Haag, the seat of government, take those titles. A city with no district is 'Diversified'. CBS publishes jobs by "
    f"industry letter only, as employees where the work is done, so research and air transport are not separate; a value CBS "
    f"suppresses is left out and the district is a lower bound, or cannot be measured."
)


def measure(parts: list[str], jobs: dict) -> dict:
    """Sum of the published parts: {emp, suppressed}; emp None when no part is published (never 0)."""
    vals = [jobs.get(p) for p in parts]
    got = [v for v in vals if v is not None]
    return {"emp": sum(got) if got else None, "suppressed": len(vals) - len(got)}


def lq(emp, total, nat_emp, nat_total):
    if emp is None or not total or not nat_emp or not nat_total:
        return None
    return (emp / total) / (nat_emp / nat_total)


def excess(emp, q) -> float:
    """Jobs above the national norm: emp - emp / LQ (0 when LQ <= 1)."""
    return emp * (1 - 1 / q) if emp and q and q > 1 else 0.0


def evaluate(jobs: dict, nat: dict, flags: dict) -> tuple[list[dict], list[str]]:
    """The districts that pass for one city, strongest first (at most MAX_PER_CITY), and the ids that could not be measured.

    `flags`: sea_port (bool), airport (airport dict or None), universities (list of names)."""
    total, nat_total = jobs.get("total"), nat["total"]
    port, airport, unis = flags.get("sea_port"), flags.get("airport"), flags.get("universities") or []
    out, unmeasured = [], []
    for d in CATALOG:
        extra = d["extra"]
        # transport and storage jobs are credited to one district: harbour, else aerodrome, else logistics hub
        if d["id"] == "aerodrome" and port:
            emp = q = None
            sup = 0
            m_none = False
        else:
            m = measure(d["sbi"], jobs)
            emp, sup = m["emp"], m["suppressed"]
            nm = measure(d["sbi"], nat)["emp"]
            q = lq(emp, total, nm, nat_total)
            m_none = emp is None
        passes = q is not None and q >= MIN_LQ and emp >= MIN_JOBS
        via = None
        if extra == "sea_port":
            via = "jobs" if passes and port else None
        elif extra == "airport":
            via = "airport" if airport else None
        elif extra == "no_port_no_airport":
            via = "jobs" if passes and not port and not airport else None
        elif extra == "university":
            via = "jobs" if passes else ("university" if unis else None)
        else:
            via = "jobs" if passes else None
        if via is None:
            if m_none and extra in (None, "university") and d["id"] != "aerodrome":
                unmeasured.append(d["id"])
            elif m_none and extra == "sea_port" and port:
                unmeasured.append(d["id"])
            continue
        row = {"id": d["id"], "lq": None if q is None else round(q, 2), "emp": emp,
               "share": None if emp is None or not total else round(emp / total, 4),
               "strength": None if emp is None else round(excess(emp, q)), "via": via,
               "suppressed": sup, "lower_bound": sup > 0}
        if via == "airport":
            row["airport"] = airport["name"]
            row["passengers"] = airport["passengers"]
        if d["id"] == "harbour":
            row["port"] = flags.get("port_name")
        if via == "university" or (d["id"] == "campus" and unis):
            row["universities"] = list(unis)
        out.append(row)
    order = {d["id"]: i for i, d in enumerate(CATALOG)}
    out.sort(key=lambda r: (-(r["strength"] or 0), 0 if r["via"] == "jobs" else 1, order[r["id"]]))
    return out[:MAX_PER_CITY], unmeasured


def city_badge(city: dict, dists: list[dict]) -> dict:
    """The city-type badge: Capital / Seat of government by status, else the strongest district's, else Diversified."""
    best = dists[0] if dists else None
    if city.get("capital"):
        title = CAPITAL_BADGE
    elif city.get("seat_of_government"):
        title = SEAT_BADGE
    elif best:
        d = BY_ID[best["id"]]
        title = d["badge"]
    else:
        return {"id": "diversified", "label": "Diversified", "district": None, "basis": "none",
                "text": "No district passes the rule: no industry group stands out."}
    status = city.get("capital") or city.get("seat_of_government")
    if best:
        d = BY_ID[best["id"]]
        ge = "≥" if best["lower_bound"] else ""
        if best["via"] == "airport":
            text = f"{best['airport']}: {best['passengers']:,} passengers in 2025"
            if best["lq"] is not None and best["lq"] >= MIN_LQ:
                text += f"; transport and storage {best['lq']:.1f}× the national share of jobs"
        elif best["via"] == "university":
            text = f"{', '.join(best['universities'])}: a university in the city"
        else:
            text = f"{d['name']}: {ge}{best['lq']:.1f}× the national share of jobs ({d['measure']})"
    else:
        text = "No district passes the rule."
    if status:
        what = "Capital of the Netherlands (Constitution, art. 32)" if city.get("capital") else "Seat of the government and parliament"
        text = f"{what}. Strongest district: {text}" if best else what
    return {"id": title[0] if status else title[0], "label": title[1], "district": best["id"] if best else None,
            "basis": "status" if status else "jobs", "text": text}


def flags_for(cities: list[dict], infra: dict, wonders: dict) -> dict:
    """{city id: {sea_port, port_name, airport, universities}} from infrastructure.json and wonders.json (`city` fields)."""
    out = {c["id"]: {"sea_port": False, "port_name": None, "airport": None, "universities": []} for c in cities}
    for p in infra.get("ports", []):
        if p.get("type") == "sea" and p.get("city") in out:
            out[p["city"]].update(sea_port=True, port_name=p["name"])
    for a in infra.get("airports", []):
        if a.get("city") in out:
            out[a["city"]]["airport"] = {"name": a["name"], "passengers": a["passengers"]}
    for w in [*wonders.get("wonders", []), *wonders.get("minor_sites", [])]:
        if w.get("kind") == "university" and w.get("city") in out:
            out[w["city"]]["universities"].append(w["name"])
    return out


def build() -> None:
    jobs_t = load_interim("cbs_banen_sbi")
    regions = jobs_t["regions"]
    nat = regions[NATION]
    web = WEB_DATA
    cities = json.loads((web / "cities.json").read_text(encoding="utf-8"))
    infra = json.loads((web / "infrastructure.json").read_text(encoding="utf-8"))
    wonders = json.loads((web / "wonders.json").read_text(encoding="utf-8"))
    flags = flags_for(cities, infra, wonders)
    out = {}
    for c in cities:
        jobs = regions.get(c["id"])
        if not jobs or not jobs.get("total"):
            out[c["id"]] = None
            continue
        dists, unmeasured = evaluate(jobs, nat, flags[c["id"]])
        top = []
        for letter in TITLES:
            e = jobs.get(letter)
            q = lq(e, jobs["total"], nat.get(letter), nat["total"])
            if e is not None and e >= MIN_JOBS and q is not None:
                top.append({"sbi": letter, "emp": e, "lq": round(q, 2)})
        top.sort(key=lambda r: -r["lq"])
        out[c["id"]] = {"emp": jobs["total"], "districts": dists, "unmeasured": unmeasured, "top": top[:TOP_INDUSTRIES],
                        "badge": city_badge(c, dists)}
    doc = {
        "version": 3,
        "vintage": f"CBS 83582NED, employee jobs December 2025 ({'provisional' if jobs_t['provisional'] else 'final'}); sea ports, airports and universities from infrastructure.json and wonders.json",
        "year": YEAR,
        "sources": ["cbs_banen_sbi", "cbs_zeevaart", "cbs_luchtvaart", "duo_wo", "wikidata_locaties"],
        "rule": {"min_lq": MIN_LQ, "min_jobs": MIN_JOBS, "max_per_city": MAX_PER_CITY, "text": RULE_TEXT},
        "catalog": [{k: v for k, v in d.items() if k != "extra"} | {"needs": d["extra"]} for d in CATALOG],
        "industries": {k: {"title": t, "nl_emp": nat.get(k)} for k, t in TITLES.items()},
        "national": {"emp": nat["total"]},
        "cities": out,
    }
    write_web("districts.json", doc)


# ---------------------------------------------------------------------------------------------- check


def check(web_dir: Path) -> list[tuple[str, str]]:
    web_dir = Path(web_dir)
    p = web_dir / "districts.json"
    if not p.exists():
        return [("NOTE", "districts.json: missing (optional, skipped)")]
    out: list[tuple[str, str]] = []
    bad = lambda m: out.append(("FAIL", f"districts.json: {m}"))  # noqa: E731
    try:
        doc = json.loads(p.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"districts.json: invalid JSON ({exc})")]
    if not isinstance(doc, dict):
        return [("FAIL", "districts.json: top level is not an object")]
    for k in ("version", "vintage", "year", "sources", "rule", "catalog", "industries", "national", "cities"):
        if k not in doc:
            bad(f"missing key {k!r}")
    if out:
        return out
    if doc["version"] != 3:
        bad(f"version {doc['version']!r} != 3")
    sp = web_dir / "sources.json"
    if sp.exists():
        try:
            known = {x.get("id") for x in json.loads(sp.read_text(encoding="utf-8")) if isinstance(x, dict)}
            if set(doc["sources"]) - known:
                out.append(("WARN", f"districts.json: sources missing from sources.json: {sorted(set(doc['sources']) - known)}"))
        except (ValueError, AttributeError):
            pass
    if not isinstance(doc["rule"].get("text"), str):
        bad("rule.text missing")
    if [d.get("id") for d in doc["catalog"]] != IDS:
        bad("catalog ids differ from the contract")
    for d in doc["catalog"]:
        for k in ("name", "icon", "color", "sbi", "measure", "badge", "description"):
            if k not in d:
                bad(f"catalog {d.get('id')}: missing {k!r}")
    cities = doc["cities"]
    cp = web_dir / "cities.json"
    cmap = {}
    if cp.exists():
        cmap = {c["id"]: c for c in json.loads(cp.read_text(encoding="utf-8"))}
        if len(cmap) != 40:
            bad(f"cities.json has {len(cmap)} cities, expected 40")
        if set(cmap) - set(cities):
            bad(f"{len(set(cmap) - set(cities))} cities.json ids missing")
        if set(cities) - set(cmap):
            bad("ids not in cities.json")
    counts = {i: 0 for i in IDS}
    badges: dict[str, int] = {}
    n_lower = n_unmeasured = 0
    for cid, row in cities.items():
        if row is None:
            bad(f"{cid}: no row")
            continue
        dl = row["districts"]
        if len(dl) > MAX_PER_CITY:
            bad(f"{cid}: more than {MAX_PER_CITY} districts")
        for d in dl:
            if d["id"] not in counts:
                bad(f"{cid}: unknown district {d['id']!r}")
                continue
            counts[d["id"]] += 1
            if d["via"] == "jobs" and (d["lq"] is None or d["lq"] < MIN_LQ or d["emp"] is None or d["emp"] < MIN_JOBS):
                bad(f"{cid}: district {d['id']} passes by jobs but is under the threshold")
            if d["lower_bound"] != (d["suppressed"] > 0):
                bad(f"{cid}: district {d['id']} lower_bound disagrees with suppressed")
            n_lower += bool(d["lower_bound"])
        n_unmeasured += len(row["unmeasured"])
        b = row["badge"]
        if not b or not b.get("label"):
            bad(f"{cid}: no badge")
            continue
        badges[b["label"]] = badges.get(b["label"], 0) + 1
        if b["district"] is not None and b["district"] not in {d["id"] for d in dl}:
            bad(f"{cid}: badge names a district the city does not have")
        if b["district"] is None and dl:
            bad(f"{cid}: districts but no badge district")
        c = cmap.get(cid)
        if c and c.get("capital") and b["label"] != "Capital":
            bad(f"{cid}: the capital must have the Capital badge")
        if c and c.get("seat_of_government") and b["label"] != "Seat of government":
            bad(f"{cid}: the seat of government must have its badge")
    if any(lv == "FAIL" for lv, _ in out):
        return out
    out.append(("PASS", f"districts.json: {len(cities)} cities with a badge each, {sum(counts.values())} districts"))
    out.append(("NOTE", "districts.json: cities per district: " + ", ".join(f"{k} {v}" for k, v in counts.items())))
    out.append(("NOTE", "districts.json: badges: " + ", ".join(f"{k} {v}" for k, v in sorted(badges.items(), key=lambda t: -t[1]))))
    out.append(("NOTE", f"districts.json: {n_lower} lower-bound districts, {n_unmeasured} district checks impossible (CBS suppresses the jobs)"))
    return out
