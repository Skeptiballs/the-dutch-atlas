"""CBS Nieuw Bestand Bodemgebruik 2022 (NBBG2022): the national land-use polygons, sampled on a regular RD lattice.

The publication file is one GeoPackage (2.7 GB unzipped, 337,000 dissolved multipolygons) of national polygons, so it is read with
`sqlite3` and a small WKB reader, and each land polygon is scanline-filled onto a regular lattice in RD. Only that lattice survives in
the interim (a raster of NBBG category codes), as with AHN: the builder, not this source, knows about hexes.
"""

from __future__ import annotations

import math
import sqlite3
import struct
import zipfile

from ..core.source import Source, SourceInfo

URL = "https://geodata.cbs.nl/files/Bodemgebruik/NBBG2022/CBS_Publicatiebestand_NBBG2022_v1_def_GPKG.zip"
ZIP_NAME = "CBS_Publicatiebestand_NBBG2022_v1_def_GPKG.zip"
GPKG_DIR = "gpkg"  # data/raw/nbbg/gpkg/: the unzipped file (derived from the zip, not a download of its own)

# The lattice: every STEP metres in RD, from (X0, Y_TOP) downwards. A 4.6 km hex (18.3 km2) gets about 73 points at 500 m.
STEP_M = 500
X0, Y_TOP = -35_000, 644_000  # the map frame's top-left corner (frame_rd), in RD metres
COLS, ROWS = 666, 686          # covers x -35..298 km and y 301..644 km
NODATA = 255
OPEN_DRY = 61  # Open droog natuurlijk terrein: heath, drift sand, dunes, beach (split with Top10NL terrein in the builder)

# NBBG2022 categories (Productbeschrijving NBBG2022, section 4.1) that are land. Everything else is water or foreign.
CATEGORIES = {
    10: "Spoorterrein", 11: "Hoofdweg", 12: "Vliegveld", 13: "Metro en sneltram", 20: "Woonterrein", 21: "Detailhandel en horeca",
    22: "Openbare voorziening", 23: "Sociaal-culturele voorziening", 24: "Bedrijfsterrein", 30: "Stortplaats", 32: "Begraafplaats",
    33: "Delfstofwinplaats", 34: "Bouwterrein", 35: "Semi-verhard overig terrein", 36: "Zonnepark", 40: "Stedelijk groen",
    41: "Sportterrein", 42: "Volkstuin", 43: "Dagrecreatief terrein", 44: "Verblijfsrecreatief terrein", 50: "Glastuinbouw",
    51: "Overig agrarisch terrein", 52: "Akker en meerjarige teelt", 53: "Agrarisch grasland", 60: "Bos",
    61: "Open droog natuurlijk terrein", 62: "Open nat natuurlijk terrein",
    70: "IJsselmeer en Markermeer", 71: "Afgesloten zeearm", 72: "Rijn en Maas", 73: "Randmeer", 74: "Spaarbekken",
    75: "Recreatief binnenwater", 76: "Binnenwater voor delfstofwinning", 77: "Vloei- en slibveld", 78: "Overig binnenwater",
    80: "Waddenzee, Eems en Dollard", 81: "Oosterschelde", 82: "Westerschelde", 83: "Noordzee", 90: "Buitenland",
}


# --- GeoPackage geometry (standard library only) ---------------------------------------------------------------


def gpkg_polygons(blob: bytes) -> list[list[list[tuple[float, float]]]]:
    """Polygons of a GeoPackage geometry blob (GP header + WKB Polygon / MultiPolygon): a list of polygons, each a
    list of rings (exterior first), each a list of (x, y)."""
    if blob[:2] != b"GP":
        raise ValueError("not a GeoPackage geometry blob")
    flags = blob[3]
    env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get((flags >> 1) & 7)
    if env is None:
        raise ValueError("bad GeoPackage envelope flag")
    return wkb_polygons(blob, 8 + env)


def wkb_polygons(b: bytes, pos: int = 0):
    out: list = []
    _wkb(b, pos, out)
    return out


def _wkb(b: bytes, pos: int, out: list) -> int:
    bo = "<" if b[pos] == 1 else ">"
    typ = struct.unpack_from(bo + "I", b, pos + 1)[0]
    pos += 5
    if typ & 0xC0000000:  # EWKB: flag bits for Z (0x80000000) and M (0x40000000)
        base, dim = typ & 0xFF, 2 + bool(typ & 0x80000000) + bool(typ & 0x40000000)
    else:  # ISO WKB: 1000 added for Z, 2000 for M, 3000 for ZM
        base, dim = typ % 1000, {0: 2, 1: 3, 2: 3, 3: 4}[typ // 1000]
    if base == 3:
        nr = struct.unpack_from(bo + "I", b, pos)[0]
        pos += 4
        rings = []
        for _ in range(nr):
            n = struct.unpack_from(bo + "I", b, pos)[0]
            pos += 4
            vals = struct.unpack_from(bo + "d" * (n * dim), b, pos)
            pos += 8 * n * dim
            rings.append(list(zip(vals[0::dim], vals[1::dim])))
        out.append(rings)
    elif base in (6, 7):
        n = struct.unpack_from(bo + "I", b, pos)[0]
        pos += 4
        for _ in range(n):
            pos = _wkb(b, pos, out)
    else:
        raise ValueError(f"unsupported WKB geometry type {typ}")
    return pos


def point_in_polygon(rings, x: float, y: float) -> bool:
    """Even-odd test over all rings of one polygon (exterior and holes)."""
    inside = False
    for r in rings:
        j = len(r) - 1
        for i in range(len(r)):
            xi, yi = r[i]
            xj, yj = r[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
            j = i
    return inside


def fill_polygon(rings, code: int, codes: list, x0: float = None, y0: float = None, step: float = None) -> int:
    """Scanline-fill one polygon (exterior and holes, even-odd) onto the lattice: every cell whose centre lies inside gets `code`.

    codes[r][c] is the cell with centre (x0 + (c + 0.5) * step, y0 - (r + 0.5) * step). Returns the number of cells set. This costs
    about one step per polygon edge, however large the polygon is, which is what makes the national file tractable in pure Python."""
    x0, y0, step = X0 if x0 is None else x0, Y_TOP if y0 is None else y0, STEP_M if step is None else step
    nrows, ncols = len(codes), len(codes[0])
    crossings: dict[int, list[float]] = {}
    floor = math.floor
    for ring in rings:
        n = len(ring)
        if n < 3:
            continue
        px, py = ring[-1]
        for qx, qy in ring:
            if qy != py:
                if qy > py:
                    ylo, yhi = py, qy
                else:
                    ylo, yhi = qy, py
                # rows whose centre y satisfies ylo <= y < yhi (the half-open rule counts a vertex on a row exactly once)
                r_lo = floor((y0 - yhi) / step - 0.5) + 1
                r_hi = floor((y0 - ylo) / step - 0.5)
                if r_hi >= 0 and r_lo < nrows and r_hi >= r_lo:
                    k = (qx - px) / (qy - py)
                    for r in range(max(r_lo, 0), min(r_hi, nrows - 1) + 1):
                        crossings.setdefault(r, []).append(px + (y0 - (r + 0.5) * step - py) * k)
            px, py = qx, qy
    done = 0
    for r, xs in crossings.items():
        xs.sort()
        row = codes[r]
        for k in range(0, len(xs) - 1, 2):
            c0 = max(math.ceil((xs[k] - x0) / step - 0.5), 0)
            c1 = min(math.ceil((xs[k + 1] - x0) / step - 0.5), ncols)
            for c in range(c0, c1):
                row[c] = code
            done += max(c1 - c0, 0)
    return done


class Nbbg(Source):
    info = SourceInfo(
        id="nbbg",
        title="Nieuw Bestand Bodemgebruik 2022 (NBBG2022)",
        publisher="Centraal Bureau voor de Statistiek",
        homepage="https://www.cbs.nl/nl-nl/dossier/nederland-regionaal/geografische-data/natuur-en-milieu/bestand-bodemgebruik",
        license="CC BY 4.0",
        description="The national land-use map (Bestand Bodemgebruik), 2022 edition, as 41 categories of polygons from 0.1 to 1 ha "
        "upwards. It is the newest edition CBS publishes and the first that tells glasshouses, arable land (from the "
        "BRP crop parcels) and agricultural grassland apart. 'Open droog natuurlijk terrein' still lumps heath, drift sand and "
        f"dunes together. The 2.7 GB GeoPackage is sampled on a regular {STEP_M} m lattice in RD New (about 73 points per 4.6 km hex): "
        "only the category of each lattice point is kept.",
        used_for=["Land cover of each hex: woods, heath, grassland, arable, glasshouses, wetland, urban"],
    )

    def fetch(self, force=False):
        self.download(URL, ZIP_NAME, force=force, expect_binary=True)

    def gpkg_path(self):
        d = self.raw_dir / GPKG_DIR
        found = sorted(d.glob("*.gpkg")) if d.exists() else []
        if found:
            return found[0]
        d.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(self.raw_dir / ZIP_NAME) as z:
            names = [n for n in z.namelist() if n.lower().endswith(".gpkg")]
            if not names:
                raise ValueError(f"{ZIP_NAME} holds no .gpkg: {z.namelist()[:5]}")
            print(f"    unzipping {names[0]}")
            dest = d / "nbbg.gpkg"
            tmp = dest.with_name("nbbg.gpkg.part")
            with z.open(names[0]) as src, open(tmp, "wb") as out:
                while chunk := src.read(1 << 22):
                    out.write(chunk)
            tmp.replace(dest)
        return dest

    TABLE, GEOM, CODE = "CBS_Publicatiebestand_NBBG2022_v1_def_dissolved", "Shape", "NBBG22"

    def process(self):
        path = self.gpkg_path()
        con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
        srs = con.execute("SELECT srs_id FROM gpkg_geometry_columns WHERE table_name=? AND column_name=?", (self.TABLE, self.GEOM)).fetchone()
        if srs is None or srs[0] != 28992:
            raise ValueError(f"{path.name}: layer {self.TABLE} is not in RD New (EPSG:28992): {srs}")
        land = sorted(c for c in CATEGORIES if c < 70)
        codes = [[NODATA] * COLS for _ in range(ROWS)]
        n = 0
        for fid, blob, code in con.execute(f"SELECT OBJECTID, {self.GEOM}, {self.CODE} FROM {self.TABLE} WHERE {self.CODE} IN ({','.join(map(str, land))})"):
            for rings in gpkg_polygons(blob):
                fill_polygon(rings, code, codes)
            n += 1
            if n % 20000 == 0:
                print(f"    {n} polygons")
        con.close()
        used = {}
        for row in codes:
            for v in row:
                if v != NODATA:
                    used[v] = used.get(v, 0) + 1
        print(f"    {n} land polygons -> {sum(used.values())} of {COLS * ROWS} lattice cells of {STEP_M} m; categories {dict(sorted(used.items()))}")
        return {
            "vintage": "CBS NBBG2022 v1 (publication file, December 2025)",
            "_files": [ZIP_NAME],
            "x0": X0, "y0": Y_TOP, "step": STEP_M, "cols": COLS, "rows": ROWS, "nodata": NODATA,
            "codes": codes,
        }
