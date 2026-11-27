"""nation.json: the Netherlands as a whole (the top bar) and the definition of the five yields.

The nation uses CBS's own national figures: population on 1 January 2026 (70072ned), jobs of December 2025 (83582NED) and the
national GDP of 2024 (85924NED), which is not the sum of the provinces: the difference is CBS's 'Extra-Regio'.
"""

from __future__ import annotations

import json
from pathlib import Path

from ..core.store import load_interim, write_web
from ..sources.cbs_kerncijfers import LATEST
from . import growth as G
from .yields import KEYS, YIELDS, economy

REQUIRES = ["cbs_kerncijfers", "cbs_banen", "cbs_bbp_regio", "states.json"]
PRODUCES = ["nation.json"]

NATION = "NL01"
NAME = "Nederland"
NATION_KEYS = ["name", "year", "vintage", "gdp_vintage", "nation", "yields"]
NATION_ROW_KEYS = ["population", "yields", "jobs_total", "growth", "growth_years"]
YIELD_KEYS = ["key", "icon", "emoji", "label", "color", "unit", "description"]


def status(provisional: bool) -> str:
    return " (provisional)" if provisional else ""


def build_nation() -> dict:
    kern = load_interim("cbs_kerncijfers")["regions"]
    jobs = load_interim("cbs_banen")
    gdp = load_interim("cbs_bbp_regio")
    econ = economy(jobs["regions"].get(NATION), (gdp["regions"].get(NATION) or {}).get("gdp_eur"))
    g, _ = G.growth(kern.get(NATION))
    return {
        "name": NAME,
        "year": int(LATEST),
        "vintage": f"CBS StatLine, population 1 Jan {LATEST}; jobs {jobs['period_label'].replace('December', 'Dec')}{status(jobs['provisional'])}",
        "gdp_vintage": f"CBS {gdp['table']}, {gdp['year']}{status(gdp['provisional'])}",
        "nation": {
            "population": kern[NATION][LATEST]["population"],
            "yields": econ["yields"],
            "jobs_total": econ["jobs_total"],
            "growth": g,
            "growth_years": G.WINDOW,
        },
        "yields": [dict(y) for y in YIELDS],
    }


def build() -> None:
    nation = build_nation()
    write_web("nation.json", nation)
    n = nation["nation"]
    print(f"    {nation['name']}: {n['population']:,} people, GDP {n['yields']['gold']:,} EUR, growth {n['growth']}")


# ---------------------------------------------------------------- check


def validate(nation: dict, states: list | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []

    def add(level, msg):
        out.append((level, msg))

    if not isinstance(nation, dict):
        return [("FAIL", "nation.json: expected an object")]
    if not nation.get("nation"):
        return [("NOTE", "nation.json is a placeholder (nation is null): not built yet")]
    if list(nation) != NATION_KEYS:
        return [("FAIL", f"nation.json: keys must be {NATION_KEYS}, got {list(nation)}")]
    n = nation["nation"]
    if list(n) != NATION_ROW_KEYS or list(n["yields"]) != KEYS:
        return [("FAIL", f"nation.json nation: keys must be {NATION_ROW_KEYS} with yields {KEYS}")]
    ys = nation["yields"]
    ok = [y.get("key") for y in ys] == KEYS and all(set(YIELD_KEYS) <= set(y) for y in ys) and all(y["unit"] in ("jobs", "eur") for y in ys)
    add("PASS" if ok else "FAIL", "five yields (key, label, unit, description, icon, color) in the contract's order" if ok else "nation.json yields: need the five keys with label, unit jobs/eur, description")
    thin = [y["key"] for y in ys if len(y.get("description", "")) < 60]
    if thin:
        add("FAIL", f"nation.json yields: descriptions too thin to carry the caveat: {', '.join(thin)}")
    missing = [k for k, v in n["yields"].items() if v is None]
    add("NOTE" if missing else "PASS", f"nation yields not published: {', '.join(missing)}" if missing else "all five national yields are published")
    if states:
        psum = sum(s["population"] for s in states)
        diff = n["population"] - psum
        if diff == 0:
            add("PASS", f"nation population {n['population']:,} equals the sum of the {len(states)} provinces")
        elif abs(diff) <= 0.001 * n["population"]:
            add("PASS", f"nation population {n['population']:,} is within 0.1% of the sum of the provinces ({diff:+,})")
        else:
            add("FAIL", f"nation population {n['population']:,} differs from the sum of the provinces ({psum:,}) by {diff:+,}")
        gsum = sum(s["yields"]["gold"] or 0 for s in states)
        if n["yields"]["gold"] is not None and gsum:
            extra = n["yields"]["gold"] - gsum
            if extra >= 0:
                add("NOTE", f"national GDP is {extra / 1e9:,.1f} billion EUR ({extra / n['yields']['gold']:.1%}) above the sum of the provinces: CBS 'Extra-Regio'")
            else:
                add("FAIL", "the sum of the provinces' GDP exceeds the national GDP")
        for k in KEYS:
            if k != "gold" and n["yields"][k] is not None and any(s["yields"][k] is None for s in states) is False:
                s_sum = sum(s["yields"][k] for s in states)
                if abs(s_sum - n["yields"][k]) > 0.02 * n["yields"][k]:
                    add("WARN", f"national {k} differs from the sum of the provinces by more than 2% ({n['yields'][k]:,} vs {s_sum:,})")
    return out


def check(web_dir: Path) -> list[tuple[str, str]]:
    web = Path(web_dir)
    path = web / "nation.json"
    if not path.exists():
        return [("NOTE", "nation.json is missing")]
    try:
        nation = json.loads(path.read_text(encoding="utf-8"))
        states = json.loads((web / "states.json").read_text(encoding="utf-8")) if (web / "states.json").exists() else None
    except ValueError as exc:
        return [("FAIL", f"nation.json or states.json is not valid JSON: {exc}")]
    return validate(nation, states)
