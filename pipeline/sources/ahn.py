from ..core.source import Source, SourceInfo
from ..core.tiff import read_tiff

WCS = "https://service.pdok.nl/rws/actueel-hoogtebestand-nederland/wcs/v1_0"
COVERAGE = "dtm_05m"  # AHN's terrain model (buildings and vegetation removed), 0.5 m
# The coverage spans RD x 10,000-280,000 and y 306,250-618,750 (DescribeCoverage). Requested in 45 km tiles, each
# resampled by the server to 250 m cells, so the whole country is 42 small requests instead of ~160 GB of 0.5 m data.
X0, Y_TOP = 10_000, 621_250  # the tiles start at the west edge and hang from this north edge (2.5 km past the coverage)
TILE_M, CELL_M = 45_000, 250
NX, NY = 6, 7
PX = TILE_M // CELL_M
NODATA_DM = -32768


def _url(ix: int, iy: int) -> str:
    x0, y1 = X0 + ix * TILE_M, Y_TOP - iy * TILE_M
    return (f"{WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID={COVERAGE}&FORMAT=image/tiff"
            f"&SUBSET=x({x0},{x0 + TILE_M})&SUBSET=y({y1 - TILE_M},{y1})&SCALESIZE=x({PX}),y({PX})")


def _name(ix: int, iy: int) -> str:
    return f"{COVERAGE}_{CELL_M}m_x{X0 + ix * TILE_M}_y{Y_TOP - iy * TILE_M}.tif"


class Ahn(Source):
    info = SourceInfo(
        id="ahn",
        title="Actueel Hoogtebestand Nederland (AHN4), terrain model dtm_05m",
        publisher="Rijkswaterstaat, via PDOK WCS",
        homepage="https://www.ahn.nl/",
        license="CC0 1.0",
        description="Height of the bare ground in metres relative to NAP (the Dutch ordnance datum), measured by laser "
        f"altimetry. The 0.5 m terrain model is requested in tiles that the server resamples to {CELL_M} m cells, which is "
        "ample for the mean height and roughness of a 4.6 km hex. There are no values over open water, nor outside the "
        "Netherlands, and the sea floor is not covered.",
        used_for=["Height of land hexes (polders below NAP)", "Relief: flat, hills, high hills"],
    )

    def fetch(self, force=False):
        for iy in range(NY):
            for ix in range(NX):
                self.download(_url(ix, iy), _name(ix, iy), force=force, expect_binary=True)

    def process(self):
        cols, rows = NX * PX, NY * PX
        grid = [[NODATA_DM] * cols for _ in range(rows)]
        used = []
        for iy in range(NY):
            for ix in range(NX):
                name = _name(ix, iy)
                r = read_tiff((self.raw_dir / name).read_bytes())
                if (r.width, r.height) != (PX, PX) or abs(r.dx - CELL_M) > 1e-6 or abs(r.x0 - (X0 + ix * TILE_M)) > 1e-6:
                    raise ValueError(f"{name}: unexpected raster {r.width}x{r.height} at x0={r.x0}, dx={r.dx}")
                for j in range(PX):
                    row = grid[iy * PX + j]
                    for i in range(PX):
                        v = r.values[j * PX + i]
                        if v is not None and -50 < v < 1000:  # drop fill values and the odd outlier
                            row[ix * PX + i] = round(v * 10)
                used.append(name)
        valid = sum(v != NODATA_DM for row in grid for v in row)
        print(f"    {cols}x{rows} cells of {CELL_M} m, {valid} with a height")
        return {
            "vintage": "AHN4 dtm_05m, resampled to 250 m (PDOK live service)",
            "_files": used,
            "x0": X0, "y0": Y_TOP, "cell": CELL_M, "cols": cols, "rows": rows, "nodata": NODATA_DM, "unit": "dm",
            "rows_dm": grid,
        }
