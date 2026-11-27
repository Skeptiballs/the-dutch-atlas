"""The game-concept -> real-data mapping, in one place (helper, no build()).

Each yield is defined once here and exported to the browser (nation.json), so the UI and the Almanac describe exactly what was
computed. Food, Production, Science and Culture count the employee jobs of CBS table 83582NED (December 2025) by industry letter
(SBI 2008), where the work is done. Gold is GDP (CBS 85924NED, 2024). A value CBS does not publish is None, never 0.
"""

from __future__ import annotations

KEYS = ["food", "production", "gold", "science", "culture"]  # the order of the yields in every file
JOB_KEYS = ["food", "production", "science", "culture"]  # the ones that are job counts
# yield -> the SBI letters of table 83582NED it adds up ("B-F" is CBS's own sum of B, C, D, E and F)
SECTORS = {"food": ["A"], "production": ["B-F"], "science": ["J", "M"], "culture": ["R"]}

JOBS_PERIOD = "December 2025 (provisional)"

YIELDS = [
    {
        "key": "food",
        "icon": "y-food",
        "emoji": "🌾",
        "label": "Food",
        "color": "#7fbf3f",
        "unit": "jobs",
        "description": "Employee jobs in agriculture, forestry and fishing (SBI A), counted where people work, December 2025 (provisional). "
        "Self-employed farmers are not included, so this undercounts farming. Left empty where CBS does not publish a figure.",
    },
    {
        "key": "production",
        "icon": "y-production",
        "emoji": "⚙️",
        "label": "Production",
        "color": "#d9823b",
        "unit": "jobs",
        "description": "Employee jobs in industry, energy and construction (SBI B to F), counted where people work, December 2025 "
        "(provisional): jobs at the place of work, not residents. Left empty where CBS does not publish a figure.",
    },
    {
        "key": "gold",
        "icon": "y-gold",
        "emoji": "💰",
        "label": "Gold",
        "color": "#f2c94c",
        "unit": "eur",
        "description": "Gross domestic product in euros at current prices, 2024 (provisional), counted where production takes place. "
        "CBS publishes GDP for regions, not for gemeenten: a city shows the GDP of the smallest region around it (its COROP-plus "
        "area, else its COROP region), carried by the largest of the 40 cities in that region. The other cities of the region show none. "
        "A province or the nation shows its own GDP; the national figure includes activity that CBS assigns to no region.",
    },
    {
        "key": "science",
        "icon": "y-science",
        "emoji": "🔬",
        "label": "Science",
        "color": "#4fa3e0",
        "unit": "jobs",
        "description": "Employee jobs in information and communication (SBI J) plus specialist business services such as research, "
        "engineering and consultancy (SBI M), counted where people work, December 2025 (provisional): jobs at the place of work, not "
        "residents. Left empty where CBS does not publish one of the two.",
    },
    {
        "key": "culture",
        "icon": "y-culture",
        "emoji": "🎭",
        "label": "Culture",
        "color": "#b07ce0",
        "unit": "jobs",
        "description": "Employee jobs in culture, sport and recreation (SBI R), counted where people work, December 2025 (provisional). "
        "Many artists and sports professionals are self-employed and are not included. Left empty where CBS does not publish a figure.",
    },
]


def jobs_count(v):
    """A published job count as a count, or None.

    Table 83582NED is published in thousands with one decimal, so a published 0.0 only says "fewer than 50 jobs": it is a rounded
    value, not a zero. It is left out (None) like a suppressed value, and never shown as 0."""
    return v if v else None


def job_yields(rec: dict | None) -> dict:
    """{food, production, science, culture} from one region's job counts ({"A": n, "B-F": n, "J": n, "M": n, "R": n, "total": n}).
    A yield is None if any of its letters is missing, suppressed or rounded to 0.0."""
    rec = rec or {}
    out = {}
    for key, letters in SECTORS.items():
        vals = [jobs_count(rec.get(s)) for s in letters]
        out[key] = None if any(v is None for v in vals) else sum(vals)
    return out


def economy(jobs: dict | None, gold) -> dict:
    """`yields` (all five keys, in KEYS order) and `jobs_total` for a region."""
    y = job_yields(jobs)
    yields = {k: (gold if k == "gold" else y[k]) for k in KEYS}
    return {"yields": yields, "jobs_total": (jobs or {}).get("total")}
