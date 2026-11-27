"""citizens.json: each of the 40 cities' mix of people for the City View's rows of figures (phase 5, NL v3).

Five rows, each a set of groups that add up to the whole: work (employee jobs by industry group, 83582NED, December 2025), age
(70072ned, 1 January 2026), origin (place of birth, 70072ned, 1 January 2026), education (86232NED, 2024) and households (70072ned,
1 January 2025: the 2026 households are not published yet). CBS has no occupation data per gemeente, so `work` replaces usaciv's
occupation row. Commuting is not built (owner decision).

Figures are rounded with the largest-remainder method so each row's figures add up exactly to its figure count. A value CBS does not
publish is null: a group with a suppressed part has null count and share, and its row then has `complete: false`, `withheld` and no
figures, never an estimate. `specialists` and `standout` compare a group's share with the national share (rules in RULE_TEXT).
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web

REQUIRES = ["cbs_bevolking", "cbs_banen_sbi", "cbs_opleiding", "cities.json"]
PRODUCES = ["citizens.json"]

NATION = "NL01"
SPECIALIST_HIGH = 1.5
SPECIALIST_LOW = 0.67
MIN_SHARE = 0.01  # specialists: groups under 1% both in the city and in the nation are noise
MAX_HIGH, MAX_LOW = 4, 2
STANDOUT_MIN_SHARE = 0.05  # the standout group is at least 5% of its row in the city ...
STANDOUT_MIN_RATIO = SPECIALIST_HIGH  # ... and at least 1.5x the national share; the highest ratio wins
SUM_TOLERANCE = 0.01  # a complete row's counts add up to its total within 1% (jobs are published rounded to 100)


def _g(key, label, short, icon, lines, parts, phrase):
    return {"key": key, "label": label, "short": short, "icon": icon, "lines": lines, "phrase": phrase, "_parts": parts}


ROWS = [
    {"id": "work", "title": "Work", "sub": "employee jobs by industry", "noun": ["job", "jobs"], "figures": 20, "source": "cbs_banen_sbi",
     "table": "83582NED", "period": "December 2025", "universe": "Employee jobs in December 2025, where the work is done (no self-employed)",
     "groups": [
         _g("agriculture", "Agriculture, forestry & fishing", "Agriculture", "c-farmer", "SBI A", ["A"],
            ["is in agriculture, forestry or fishing", "are in agriculture, forestry or fishing"]),
         _g("industry", "Industry, energy & construction", "Industry & building", "c-maker", "SBI B-F", ["B-F"],
            ["is in industry, energy or construction", "are in industry, energy or construction"]),
         _g("trade", "Trade, transport & hospitality", "Trade & transport", "c-clerk", "SBI G-I", ["G-I"],
            ["is in trade, transport or hospitality", "are in trade, transport or hospitality"]),
         _g("business", "Business services & IT", "Business & IT", "c-executive", "SBI J + K + L + M-N", ["J", "K", "L", "M-N"],
            ["is in business services, finance or IT", "are in business services, finance or IT"]),
         _g("public", "Public sector & education", "Public & education", "c-scholar", "SBI O + P", ["O", "P"],
            ["is in public administration or education", "are in public administration or education"]),
         _g("health", "Health & care", "Health & care", "c-healer", "SBI Q", ["Q"],
            ["is in health or social care", "are in health or social care"]),
         _g("culture", "Culture, recreation & other services", "Culture & other", "c-artist", "SBI R + S", ["R", "S"],
            ["is in culture, sport or other services", "are in culture, sport or other services"]),
     ]},
    {"id": "age", "title": "Generations", "sub": "by age", "noun": ["resident", "residents"], "figures": 10, "source": "cbs_bevolking",
     "table": "70072ned", "period": "1 January 2026", "universe": "Residents on 1 January 2026",
     "groups": [
         _g("child", "Children (0-15)", "0-15", "c-child", "age_0_15", ["age_0_15"], ["is a child (under 15)", "are children (under 15)"]),
         _g("young", "Young people (15-25)", "15-25", "c-young", "age_15_25", ["age_15_25"], ["is 15 to 25", "are 15 to 25"]),
         _g("adult", "Adults (25-45)", "25-45", "c-adult", "age_25_45", ["age_25_45"], ["is 25 to 45", "are 25 to 45"]),
         _g("midlife", "Middle-aged (45-65)", "45-65", "c-midlife", "age_45_65", ["age_45_65"], ["is 45 to 65", "are 45 to 65"]),
         _g("elder", "Elders (65+)", "65+", "c-elder", "age_65_79 + age_80_plus", ["age_65_79", "age_80_plus"], ["is 65 or older", "are 65 or older"]),
     ]},
    {"id": "origin", "title": "Origins", "sub": "where residents were born", "noun": ["resident", "residents"], "figures": 10,
     "source": "cbs_bevolking", "table": "70072ned", "period": "1 January 2026",
     "universe": "Residents on 1 January 2026 by country of birth (CBS counts Turkey and the Caucasus as Asia)",
     "groups": [
         _g("born_nl", "Born in the Netherlands", "Born here", "c-local", "Geboren in Nederland (3 lines)",
            ["born_nl_origin_nl", "born_nl_origin_europe", "born_nl_origin_outside"], ["was born in the Netherlands", "were born in the Netherlands"]),
         _g("born_europe", "Born elsewhere in Europe", "Elsewhere in Europe", "c-newcomer", "Geboren buiten Nederland, Europa", ["born_europe"],
            ["was born elsewhere in Europe", "were born elsewhere in Europe"]),
         _g("born_outside", "Born outside Europe", "Outside Europe", "c-immigrant", "Geboren buiten Nederland, buiten Europa", ["born_outside_europe"],
            ["was born outside Europe", "were born outside Europe"]),
     ]},
    {"id": "education", "title": "Education", "sub": "persons aged 15 to 75", "noun": ["adult", "adults 15-75"], "figures": 10,
     "source": "cbs_opleiding", "table": "86232NED", "period": "2024",
     "universe": "Persons aged 15 to 75 whose highest level of education is known (survey estimates)",
     "groups": [
         _g("low", "Lower (primary, vmbo, mbo 1)", "Lower", "c-edu0", "Basisonderwijs, vmbo, mbo1", ["low"],
            ["has primary, vmbo or mbo 1 as the highest level", "have primary, vmbo or mbo 1 as the highest level"]),
         _g("middle", "Middle (havo, vwo, mbo 2-4)", "Middle", "c-edu1", "Havo, vwo, mbo2-4", ["mid"],
            ["has havo, vwo or mbo 2-4 as the highest level", "have havo, vwo or mbo 2-4 as the highest level"]),
         _g("high", "Higher (hbo, wo)", "Higher", "c-edu3", "Hbo, wo", ["high"],
            ["has a hbo or university degree", "have a hbo or university degree"]),
     ]},
    {"id": "households", "title": "Households", "sub": "private households", "noun": ["household", "households"], "figures": 10,
     "source": "cbs_bevolking", "table": "70072ned", "period": "1 January 2025",
     "universe": "Private households on 1 January 2025 (not yet published for 2026)",
     "groups": [
         _g("single", "Living alone", "Alone", "c-single", "Eenpersoonshuishoudens", ["hh_single"], ["is a person living alone", "are people living alone"]),
         _g("couple", "Several people, no children", "No children", "c-couple", "Meerpersoonshuishoudens zonder kinderen", ["hh_no_children"],
            ["has several people and no children", "have several people and no children"]),
         _g("family", "Several people, with children", "With children", "c-family", "Meerpersoonshuishoudens met kinderen", ["hh_children"],
            ["has several people and children", "have several people and children"]),
     ]},
]
ROW_BY_ID = {r["id"]: r for r in ROWS}

RULE_TEXT = (
    f"Figures are rounded with the largest-remainder method so each row adds up exactly. A row is complete when CBS publishes every "
    f"group; where it suppresses a part, that group is null, the row is marked incomplete and has no figures. A specialist is a group "
    f"whose share is at least {SPECIALIST_HIGH:g}x or at most {SPECIALIST_LOW:g}x the national share (groups under {MIN_SHARE:.0%} both "
    f"here and nationally are skipped); up to {MAX_HIGH} over- and {MAX_LOW} under-represented are listed. The standout is the one group, "
    f"in any row, that is at least {STANDOUT_MIN_SHARE:.0%} of its row in the city and has the highest ratio to the national share, "
    f"provided that ratio is at least {STANDOUT_MIN_RATIO:g}; otherwise there is none. Jobs are employees where the work is done; "
    f"CBS publishes no occupations per gemeente."
)


def largest_remainder(values: dict, n: int) -> dict:
    """Integer figures summing exactly to n, proportional to `values` (Hamilton). Ties go to the larger value, then the earlier key."""
    keys = list(values)
    vals = [max(0.0, float(values[k] or 0)) for k in keys]
    total = sum(vals)
    if total <= 0 or n <= 0:
        return {k: 0 for k in keys}
    quotas = [v * n / total for v in vals]
    base = [math.floor(q) for q in quotas]
    order = sorted(range(len(keys)), key=lambda i: (-(quotas[i] - base[i]), -vals[i], i))
    for i in order[: n - sum(base)]:
        base[i] += 1
    return dict(zip(keys, base))


def group_counts(row_def: dict, rec: dict | None) -> dict:
    """{group key: count or None}: the sum of the group's parts; None when any part is not published."""
    out = {}
    for g in row_def["groups"]:
        vals = [(rec or {}).get(p) for p in g["_parts"]]
        out[g["key"]] = None if any(v is None for v in vals) else sum(vals)
    return out


def make_row(row_def: dict, counts: dict, total: int | None) -> dict | None:
    """A row from group counts and the published total. None when there is no total or no group at all."""
    if not total or total <= 0 or all(v is None for v in counts.values()):
        return None
    withheld = [k for k, v in counts.items() if v is None]
    row = {
        "total": total,
        "complete": not withheld,
        "withheld": withheld,
        "counts": dict(counts),
        "shares": {k: None if v is None else round(v / total, 4) for k, v in counts.items()},
        "figures": largest_remainder(counts, row_def["figures"]) if not withheld else None,
    }
    return row


def row_total(row_def: dict, rec: dict | None, counts: dict) -> int | None:
    """The published total of the row's universe: jobs (A-U), population, households; for education the three levels' sum."""
    rec = rec or {}
    rid = row_def["id"]
    if rid == "education":
        return None if any(v is None for v in counts.values()) else sum(counts.values())
    return rec.get({"work": "total", "age": "population", "origin": "population", "households": "households"}[rid])


def build_rows(recs: dict) -> dict:
    """{row id: row or None} from {row id: raw record}."""
    out = {}
    for rd in ROWS:
        rec = recs.get(rd["id"])
        counts = group_counts(rd, rec)
        out[rd["id"]] = make_row(rd, counts, row_total(rd, rec, counts))
    return out


def one_in(share: float | None) -> dict | None:
    """'1 in 7', '3 in 10' (the City View's wording): {text, plural}."""
    if share is None:
        return None
    if share <= 0:
        return {"text": "none", "plural": True}
    if share < 0.001:
        return {"text": "fewer than 1 in 1,000", "plural": False}
    if share >= 0.3:
        k = round(share * 10)
        return {"text": "nearly all", "plural": True} if k >= 10 else {"text": f"{k} in 10", "plural": k != 1}
    return {"text": f"1 in {round(1 / share):,}", "plural": False}


def ratios(rows: dict, nat: dict) -> list[dict]:
    """Every group of every row with its share, the national share and their ratio (rows or groups without both are skipped)."""
    out = []
    for rd in ROWS:
        a, b = rows.get(rd["id"]), nat.get(rd["id"])
        if not a or not b:
            continue
        for g in rd["groups"]:
            s, ns = a["shares"].get(g["key"]), b["shares"].get(g["key"])
            if s is None or not ns:
                continue
            out.append({"row": rd["id"], "key": g["key"], "share": s, "national": ns, "ratio": round(s / ns, 2)})
    return out


def specialists(rows: dict, nat: dict) -> list[dict]:
    hi, lo = [], []
    for r in ratios(rows, nat):
        if r["share"] < MIN_SHARE and r["national"] < MIN_SHARE:
            continue
        if r["ratio"] >= SPECIALIST_HIGH:
            hi.append(r)
        elif r["ratio"] <= SPECIALIST_LOW:
            lo.append(r)
    hi.sort(key=lambda x: -x["ratio"])
    lo.sort(key=lambda x: x["ratio"])
    return hi[:MAX_HIGH] + lo[:MAX_LOW]


def standout(rows: dict, nat: dict, city_name: str) -> dict | None:
    """The row-group where the city differs most from the nation: the highest ratio among groups with a city share of at least
    STANDOUT_MIN_SHARE, if that ratio is at least STANDOUT_MIN_RATIO. Ties go to the larger share. None when no group qualifies."""
    cands = [r for r in ratios(rows, nat) if r["share"] >= STANDOUT_MIN_SHARE and r["ratio"] >= STANDOUT_MIN_RATIO]
    if not cands:
        return None
    best = max(cands, key=lambda r: (r["ratio"], r["share"]))
    rd = ROW_BY_ID[best["row"]]
    g = next(x for x in rd["groups"] if x["key"] == best["key"])
    a, n = one_in(best["share"]), one_in(best["national"])
    verb = g["phrase"][1 if a["plural"] else 0]
    lead = a["text"][0].upper() + a["text"][1:]
    text = f"{lead} {rd['noun'][1]} in {city_name} {verb}, against {n['text']} nationally"
    return {**best, "label": g["label"], "text": text}


def build() -> None:
    bev = load_interim("cbs_bevolking")["regions"]
    jobs = load_interim("cbs_banen_sbi")
    edu = load_interim("cbs_opleiding")
    cities = json.loads((WEB_DATA / "cities.json").read_text(encoding="utf-8"))

    def recs(code: str) -> dict:
        b = bev.get(code, {})
        return {"work": jobs["regions"].get(code), "age": b.get("2026"), "origin": b.get("2026"), "households": b.get("2025"),
                "education": edu["nation"] if code == NATION else edu["regions"].get(code)}

    national = build_rows(recs(NATION))
    out = {}
    for c in cities:
        rows = build_rows(recs(c["id"]))
        if all(v is None for v in rows.values()):
            out[c["id"]] = None
            continue
        he = rows["education"]["shares"]["high"] if rows["education"] else None
        out[c["id"]] = {
            **rows,
            "aged65": rows["age"]["shares"]["elder"] if rows["age"] else None,
            "born_abroad": (None if not rows["origin"] else round(1 - rows["origin"]["shares"]["born_nl"], 4)),
            "higher_education": he,
            "specialists": specialists(rows, national),
            "standout": standout(rows, national, c["name"]),
        }
    doc = {
        "version": 3,
        "vintage": f"CBS: jobs {jobs['period_label']}, age and origin 1 January 2026, households 1 January 2025, education 2024",
        "sources": ["cbs_bevolking", "cbs_banen_sbi", "cbs_opleiding"],
        "rows": [{k: v for k, v in rd.items() if k != "groups"} for rd in ROWS],
        "groups": {rd["id"]: [{k: v for k, v in g.items() if not k.startswith("_")} for g in rd["groups"]] for rd in ROWS},
        "rule": {"specialist_high": SPECIALIST_HIGH, "specialist_low": SPECIALIST_LOW, "min_share": MIN_SHARE, "max_high": MAX_HIGH,
                 "max_low": MAX_LOW, "standout_min_share": STANDOUT_MIN_SHARE, "standout_min_ratio": STANDOUT_MIN_RATIO, "text": RULE_TEXT},
        "national": {**national, "aged65": national["age"]["shares"]["elder"],
                     "born_abroad": round(1 - national["origin"]["shares"]["born_nl"], 4),
                     "higher_education": national["education"]["shares"]["high"]},
        "cities": out,
    }
    write_web("citizens.json", doc)


# ---------------------------------------------------------------------------------------------- check


def check_row(cid: str, rd: dict, r: dict | None, bad) -> None:
    if r is None:
        return
    keys = [g["key"] for g in rd["groups"]]
    if list(r["counts"]) != keys or list(r["shares"]) != keys:
        bad(f"{cid}: {rd['id']} groups differ from the catalog")
        return
    known = [v for v in r["counts"].values() if v is not None]
    if any(v < 0 for v in known):
        bad(f"{cid}: {rd['id']} has negative counts")
    withheld = [k for k, v in r["counts"].items() if v is None]
    if withheld != r["withheld"] or r["complete"] != (not withheld):
        bad(f"{cid}: {rd['id']} withheld/complete disagree with the counts")
    ssum = sum(known)
    if r["complete"]:
        if abs(ssum - r["total"]) > SUM_TOLERANCE * r["total"]:
            bad(f"{cid}: {rd['id']} counts add up to {ssum} but the total is {r['total']}")
        f = r["figures"]
        if not f or list(f) != keys or sum(f.values()) != rd["figures"]:
            bad(f"{cid}: {rd['id']} figures must cover every group and add up to {rd['figures']}")
    else:
        if r["figures"] is not None:
            bad(f"{cid}: {rd['id']} is incomplete but has figures")
        if ssum > r["total"] * (1 + SUM_TOLERANCE):
            bad(f"{cid}: {rd['id']} published counts exceed the total")


def check(web_dir: Path) -> list[tuple[str, str]]:
    web_dir = Path(web_dir)
    p = web_dir / "citizens.json"
    if not p.exists():
        return [("NOTE", "citizens.json: missing (optional, skipped)")]
    out: list[tuple[str, str]] = []
    bad = lambda m: out.append(("FAIL", f"citizens.json: {m}"))  # noqa: E731
    try:
        doc = json.loads(p.read_text(encoding="utf-8"))
    except ValueError as exc:
        return [("FAIL", f"citizens.json: invalid JSON ({exc})")]
    if not isinstance(doc, dict):
        return [("FAIL", "citizens.json: top level is not an object")]
    for k in ("version", "vintage", "sources", "rows", "groups", "rule", "national", "cities"):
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
                out.append(("WARN", f"citizens.json: sources missing from sources.json: {sorted(set(doc['sources']) - known)}"))
        except (ValueError, AttributeError):
            pass
    for rd in ROWS:
        got = [g.get("key") for g in doc["groups"].get(rd["id"], [])]
        if got != [g["key"] for g in rd["groups"]]:
            bad(f"groups.{rd['id']} keys {got} differ from the contract")
        check_row("national", rd, doc["national"].get(rd["id"]), bad)
        if doc["national"].get(rd["id"]) is None or not doc["national"][rd["id"]]["complete"]:
            bad(f"the national {rd['id']} row must be complete")
    cities = doc["cities"] if isinstance(doc["cities"], dict) else {}
    cp = web_dir / "cities.json"
    if cp.exists():
        ids = {c.get("id") for c in json.loads(cp.read_text(encoding="utf-8")) if isinstance(c, dict)}
        if len(ids) != 40:
            bad(f"cities.json has {len(ids)} cities, expected 40")
        if ids - set(cities):
            bad(f"{len(ids - set(cities))} cities.json ids missing, e.g. {sorted(ids - set(cities))[:3]}")
        if set(cities) - ids:
            bad(f"{len(set(cities) - ids)} ids not in cities.json")
    null_rows = {rd["id"]: 0 for rd in ROWS}
    incomplete = []
    n_standout = 0
    for cid, r in cities.items():
        if r is None:
            bad(f"{cid}: no row at all")
            continue
        for rd in ROWS:
            check_row(cid, rd, r.get(rd["id"]), bad)
            if r.get(rd["id"]) is None:
                null_rows[rd["id"]] += 1
            elif not r[rd["id"]]["complete"]:
                incomplete.append(f"{cid} {rd['id']} ({', '.join(r[rd['id']]['withheld'])})")
        s = r.get("standout")
        if s is not None:
            n_standout += 1
            if s["share"] < STANDOUT_MIN_SHARE or s["ratio"] < STANDOUT_MIN_RATIO or not s.get("text"):
                bad(f"{cid}: standout breaks its rule")
    if any(lv == "FAIL" for lv, _ in out):
        return out[:50]
    out.append(("PASS", f"citizens.json: {len(cities)} cities, rows add up, figures add up; {n_standout} with a standout group"))
    out.append(("NOTE", "citizens.json: rows left out (null): " + ", ".join(f"{k} {v}" for k, v in null_rows.items())))
    if incomplete:
        out.append(("NOTE", f"citizens.json: {len(incomplete)} rows with a group CBS suppresses (no figures): " + "; ".join(incomplete)))
    return out
