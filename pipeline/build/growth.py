"""Population growth 1 January 2021 -> 1 January 2026, and when it must be left out (helper, no build()).

growth = population(1 Jan 2026) / population(1 Jan 2021) - 1, a fraction (0.05 = +5%), from CBS table 70072ned.

It is only a like-for-like growth if the area did not change. Growth is therefore **None** (never a guess) when:

* CBS's own note on the gemeente (table 86247NED, "Gemeentelijke herindeling per ..." or "Ontstaan per ...") gives a date after
  1 January 2021 and up to 1 January 2026: a merger or border change inside the window (Purmerend took in Beemster, Land van
  Cuijk was formed, Amsterdam took in Weesp ...);
* the 2021 or the 2026 population is not published, which is the case for a gemeente that did not exist in 2021;
* the population series is not continuous, which also catches a border change the note does not mention. Two tests per year: the
  population on 1 January of the next year must equal the population on 31 December (a border change on 1 January breaks that),
  and the population on 1 January plus the change during the year must equal the population on 31 December (a change during
  the year breaks that). 2025 has no 31 December figure yet, so the last step is covered by CBS's note only.
"""

from __future__ import annotations

BASE_YEAR = 2021
END_YEAR = 2026
WINDOW = [BASE_YEAR, END_YEAR]
CHANGES_AFTER = f"{BASE_YEAR}-01-01"  # a change on 1 Jan 2021 is already in the 2021 population
CHANGES_UNTIL = f"{END_YEAR}-01-01"


def border_change(events) -> str | None:
    """The first ISO date in `events` inside the window (after 1 Jan 2021, up to 1 Jan 2026), else None."""
    return next((d for d in sorted(events or []) if CHANGES_AFTER < d <= CHANGES_UNTIL), None)


def continuity_break(rec: dict) -> str | None:
    """A reason when the series of one region (rec[year] = {population, dec31, change}) is not continuous 2021 -> 2025, else None."""
    for y in range(BASE_YEAR, END_YEAR - 1):  # the steps whose 31 December figure exists (2021 to 2024)
        a, b = rec.get(str(y)), rec.get(str(y + 1))
        if not a or not b:
            continue
        if a.get("dec31") is not None and b.get("population") is not None and a["dec31"] != b["population"]:
            return f"population on 31 Dec {y} differs from 1 Jan {y + 1}"
        if None not in (a.get("population"), a.get("change"), a.get("dec31")) and a["population"] + a["change"] != a["dec31"]:
            return f"population change in {y} does not add up (border change during the year)"
    return None


def growth(rec: dict | None, events=()) -> tuple[float | None, str | None]:
    """(growth, reason). `reason` says why growth is None (None when it is a number)."""
    when = border_change(events)
    if when:
        return None, f"borders changed {when}"
    rec = rec or {}
    start = (rec.get(str(BASE_YEAR)) or {}).get("population")
    end = (rec.get(str(END_YEAR)) or {}).get("population")
    if start is None:
        return None, f"no population for 1 Jan {BASE_YEAR} (the area did not exist then)"
    if end is None or not start:
        return None, f"no population for 1 Jan {END_YEAR}"
    why = continuity_break(rec)
    if why:
        return None, why
    return round(end / start - 1, 4), None
