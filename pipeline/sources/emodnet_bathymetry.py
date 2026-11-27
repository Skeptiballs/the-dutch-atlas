from ..core.source import Source, SourceInfo
from ..core.tiff import read_tiff

WCS = "https://ows.emodnet-bathymetry.eu/wcs"
COVERAGE = "emodnet__mean"
# The frame is lon 2.70-7.40, lat 50.70-53.75. The full-resolution grid is 1/960 degree (about 115 m); scaleFactor 0.1
# asks the server for 1/96 degree cells (about 0.7 x 1.1 km). The server refuses a window that large in one go
# (HTTP 500), so the window is cut into four blocks, each its own raster (their grids may be offset by a cell).
LON_CUTS, LAT_CUTS = (2.5, 5.0, 7.5), (50.5, 52.2, 53.9)
SCALE = 0.1
BLOCKS = [((LON_CUTS[i], LON_CUTS[i + 1]), (LAT_CUTS[j], LAT_CUTS[j + 1])) for j in range(2) for i in range(2)]


def _file(lon, lat):
    return f"emodnet_mean_lon{lon[0]}_{lon[1]}_lat{lat[0]}_{lat[1]}_scale{SCALE}.tif"


def _url(lon, lat):
    return (f"{WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={COVERAGE}"
            f"&subset=Lat({lat[0]},{lat[1]})&subset=Long({lon[0]},{lon[1]})&scaleFactor={SCALE}&format=image/tiff")


class EmodnetBathymetry(Source):
    info = SourceInfo(
        id="emodnet_bathymetry",
        title="EMODnet Digital Bathymetry (DTM), mean depth",
        publisher="EMODnet Bathymetry consortium, via the EMODnet WCS",
        homepage="https://emodnet.ec.europa.eu/en/bathymetry",
        license="CC BY 4.0",
        description="Mean water depth in metres below mean sea level (negative numbers) for the North Sea, the Wadden Sea and the "
        "estuaries, on a grid of about 115 m that the server resamples to 0.7 x 1.1 km cells. Used for the depth of water "
        "hexes and for the coastal band along the Dutch coast; the cells over land and over inland lakes are not used.",
        used_for=["Depth of sea and tidal hexes", "Coastal waters (shallower than 20 m)"],
    )

    def fetch(self, force=False):
        for lon, lat in BLOCKS:
            self.download(_url(lon, lat), _file(lon, lat), force=force, expect_binary=True)

    def process(self):
        blocks, used = [], []
        for lon, lat in BLOCKS:
            name = _file(lon, lat)
            r = read_tiff((self.raw_dir / name).read_bytes())
            vals = [None if v is None else round(v * 10) for v in r.values]  # decimetres; None where the grid has no value
            blocks.append({"lon0": r.x0, "lat0": r.y0, "dlon": r.dx, "dlat": r.dy, "cols": r.width, "rows": r.height, "values_dm": vals})
            used.append(name)
        print(f"    {len(blocks)} blocks, {sum(v is not None for b in blocks for v in b['values_dm'])} cells with a value")
        return {"vintage": "EMODnet Bathymetry DTM (live WCS), resampled", "_files": used, "unit": "dm", "blocks": blocks}
