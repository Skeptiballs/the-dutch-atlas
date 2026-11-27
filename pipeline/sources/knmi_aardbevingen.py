"""KNMI earthquake catalogue (FDSN event service): induced earthquakes 1986-2025 with magnitude 1.5 or more, in and around the frame."""

from ..core.source import Source, SourceInfo

BASE = "https://rdsa.knmi.nl/fdsnws/event/1/query"
START, END = "1986-01-01", "2026-01-01"  # a fixed end so the file does not change from one download to the next
MIN_MAGNITUDE = 1.5
BOX = {"minlatitude": 50.5, "maxlatitude": 54.0, "minlongitude": 2.5, "maxlongitude": 7.6}  # a little wider than the frame
INDUCED = "induced or triggered event"  # the catalogue's EventType for gas extraction (and, in Germany, mining) quakes
DATA = "events_1986_2025.txt"
URL = (f"{BASE}?starttime={START}&endtime={END}&minmagnitude={MIN_MAGNITUDE}&format=text&orderby=time-asc&"
       + "&".join(f"{k}={v}" for k, v in BOX.items()))


def parse_events(text: str) -> list[dict]:
    """Rows of the FDSN `format=text` answer (pipe-separated, header line starts with #) as dicts with time, lat, lon, mag, kind, place."""
    out = []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        f = line.split("|")
        if len(f) < 14 or not f[10].strip():
            continue
        out.append({"time": f[1], "lat": float(f[2]), "lon": float(f[3]), "mag": float(f[10]), "kind": f[13].strip(), "place": f[12].strip()})
    return out


class KnmiAardbevingen(Source):
    info = SourceInfo(
        id="knmi_aardbevingen",
        title="KNMI earthquake catalogue: induced earthquakes (FDSN event service)",
        publisher="Koninklijk Nederlands Meteorologisch Instituut (KNMI)",
        homepage="https://rdsa.knmi.nl/",
        license="CC BY 4.0",
        description="Earthquakes of magnitude 1.5 or more between 1 January 1986 and 31 December 2025 in the box 50.5-54.0 N, 2.5-7.6 E, "
        "from the KNMI catalogue. Only those the catalogue types 'induced or triggered event' are used: in the Netherlands these are "
        "the gas-extraction quakes of Groningen, Drenthe and North Holland. Magnitudes are local magnitudes as KNMI publishes them.",
        used_for=["Lens: induced earthquakes since 1986 (magnitude 1.5 or more)"],
    )

    def fetch(self, force=False):
        self.download(URL, DATA, force=force)

    def process(self):
        events = parse_events((self.raw_dir / DATA).read_text(encoding="utf-8", errors="replace"))
        induced = [e for e in events if e["kind"] == INDUCED]
        return {
            "vintage": f"KNMI catalogue, {START} to 31 December 2025, magnitude >= {MIN_MAGNITUDE}",
            "_files": [DATA],
            "start": START,
            "end": END,
            "min_magnitude": MIN_MAGNITUDE,
            "n_events": len(events),
            "induced": [[e["lon"], e["lat"], e["mag"], e["time"][:4], e["place"]] for e in induced],
        }
