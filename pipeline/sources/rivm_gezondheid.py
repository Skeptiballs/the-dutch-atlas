"""RIVM 50142NED, Gezondheidsmonitor Volwassenen en Ouderen 2024 per gemeente: the share who rate their health as good."""

from ..core import odata
from ..core.source import Source, SourceInfo

TABLE = "50142NED"
TOPIC = "GoedErvarenGezondheid_1"  # % of adults (18+) who describe their health as good or very good
TOTAL = "T001038"  # Persoonskenmerken: all adults
VALUE = "MW00000"  # the value (the other margins are the 95% interval bounds)
DATA = "gezondheid_gemeenten_2024.json"
INFO = "tableinfos.json"


class RivmGezondheid(Source):
    info = SourceInfo(
        id="rivm_gezondheid",
        title="Gezondheidsmonitor Volwassenen en Ouderen 2024, per gemeente (RIVM table 50142NED)",
        publisher="RIVM, GGD'en, GGD GHOR Nederland and CBS (StatLine, RIVM catalogue)",
        homepage=f"{odata.RIVM_SERVICE}/{TABLE}/table",
        license="CC BY 4.0",
        description="Share of adults (18 and older) who rate their own health as good or very good, per gemeente, from the 2024 "
        "health survey of the GGDs, CBS and RIVM (a questionnaire, weighted; the table also gives 95% intervals, which are not used). "
        "Gemeenten that CBS does not publish a value for stay empty. Attribution: Gezondheidsmonitor Volwassenen en Ouderen 2024, "
        "GGD'en, CBS en RIVM. Served through CBS's OData host for RIVM tables (dataderden.cbs.nl).",
        used_for=["Lens: wellbeing (perceived health)"],
    )

    def fetch(self, force=False):
        flt = odata.starts_with_any("RegioS", ["GM"]) + f" and Persoonskenmerken eq '{TOTAL}' and Marges eq '{VALUE}'"
        self.download(odata.url(TABLE, filter=flt, select=["RegioS", TOPIC], base=odata.RIVM_BASE), DATA, force=force)
        self.download(odata.url(TABLE, "TableInfos", base=odata.RIVM_BASE), INFO, force=force)

    def process(self):
        regions = {odata.code(r["RegioS"]): odata.number(r.get(TOPIC)) for r in odata.rows(self.raw_dir / DATA)}
        info = odata.table_info(self.raw_dir / INFO)
        return {
            "vintage": f"RIVM {TABLE}, Gezondheidsmonitor 2024 (table modified {info['modified']})",
            "_files": [DATA, INFO],
            "table": TABLE,
            "year": 2024,
            "modified": info["modified"],
            "regions": regions,  # % of adults with good or very good perceived health, gemeente code -> float or None
        }
