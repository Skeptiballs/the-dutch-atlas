"""DUO open data: enrolled students (ingeschrevenen) at the Dutch research universities (WO), 2025."""

import csv

from ..core.source import Source, SourceInfo

URL = "https://duo.nl/open_onderwijsdata/images/01a.-ingeschrevenen-wo-2025.csv"
DATA = "ingeschrevenen_wo_2025.csv"
YEARS = ("2021", "2022", "2023", "2024", "2025")


def parse_enrolment(path) -> dict[str, dict]:
    """Institution name -> {kind, students: {year: headcount}}. The rows are per programme, form and sex; cells under 5 are published as
    '<5' and count as nothing here, so a total is a lower bound by at most 4 per suppressed cell (no estimate is added)."""
    out: dict[str, dict] = {}
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        for r in csv.DictReader(f, delimiter=";"):
            name = r["INSTELLINGSNAAM ACTUEEL"]
            inst = out.setdefault(name, {"kind": r["SOORT INSTELLING"], "students": dict.fromkeys(YEARS, 0), "suppressed_cells": 0})
            for y in YEARS:
                v = (r.get(y) or "").strip()
                if v.isdigit():
                    inst["students"][y] += int(v)
                elif v:
                    inst["suppressed_cells"] += 1
    return out


class DuoWo(Source):
    info = SourceInfo(
        id="duo_wo",
        title="Ingeschrevenen WO 2025 (open onderwijsdata, hoger onderwijs)",
        publisher="Dienst Uitvoering Onderwijs (DUO)",
        homepage="https://duo.nl/open_onderwijsdata/hoger-onderwijs/aantal-studenten/studenten-wo.jsp",
        license="CC0 1.0",
        description="Students enrolled in university education (WO) on 1 October, per institution, programme, form and sex, 2021 to 2025. "
        "Values under 5 are published as '<5' and are left out of the sums. The Open Universiteit is not in this file.",
        used_for=["Wonders: research universities ranked by enrolment"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        inst = parse_enrolment(self.raw_dir / DATA)
        return {"vintage": "DUO ingeschrevenen WO, 1 October 2025", "_files": [DATA], "year": 2025, "institutions": inst}
