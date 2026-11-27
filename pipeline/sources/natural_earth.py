from ..core.geo import bbox_intersects, geojson_rings, load_geojson
from ..core.source import Source, SourceInfo

# Pinned to a release tag so the content (and sha256) cannot change under the same URL.
TAG = "v5.1.2"
BASE = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{TAG}/geojson"
BBOX = (2.0, 50.2, 8.0, 54.3)  # lon/lat window around the map frame (lon 2.70-7.40, lat 50.70-53.75)


class NaturalEarth(Source):
    info = SourceInfo(
        id="natural_earth",
        title="Natural Earth 1:50m countries",
        publisher="Natural Earth",
        homepage="https://www.naturalearthdata.com/",
        license="Public domain",
        description="Country outlines. Belgium, Germany and the other neighbours inside the map frame are the foreign land "
        "(shown fogged) and are outlined on the map; the Netherlands itself comes from the CBS area divisions. "
        f"Files are pinned to the natural-earth-vector release {TAG}.",
        used_for=["Foreign land (Belgium, Germany, France)", "Neighbour outlines"],
    )

    FILES = ["ne_50m_admin_0_countries"]

    def _path(self, name):
        return f"{TAG}/{name}.geojson"

    def fetch(self, force=False):
        for name in self.FILES:
            self.download(f"{BASE}/{name}.geojson", self._path(name), force=force)

    def process(self):
        # Every non-Dutch country with land in the window, keeping only its rings there (as lon/lat).
        countries = []
        for f in load_geojson(self.raw_dir / self._path("ne_50m_admin_0_countries")):
            if f["properties"].get("ADM0_A3") == "NLD":
                continue
            rings = [r for r in geojson_rings(f["geometry"]) if bbox_intersects(r, BBOX)]
            if rings:
                countries.append({"name": f["properties"]["ADMIN"], "rings": rings})
        return {
            "vintage": f"Natural Earth {TAG} (1:50m)",
            "_files": [self._path(n) for n in self.FILES],
            "countries": countries,
        }
