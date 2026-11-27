"""The standard-library GeoTIFF reader, on TIFFs built here in the layouts AHN (strips, Deflate, float predictor)
and EMODnet (big-endian, tiled, uncompressed) are served in."""

import struct
import unittest
import zlib

from pipeline.core.tiff import TiffError, read_tiff

SHORT, LONG, DOUBLE, ASCII = 3, 4, 12, 2


def entry(bo, code, typ, values):
    """(code, type, count, data bytes) of one IFD entry."""
    fmt = {SHORT: "H", LONG: "I", DOUBLE: "d"}
    if typ == ASCII:
        data = values.encode() + b"\0"
        return code, typ, len(data), data
    return code, typ, len(values), struct.pack(bo + fmt[typ] * len(values), *values)


def build_tiff(bo, tags, blocks):
    """A TIFF from tags [(code, type, values)] and blocks [bytes] (strips, or tiles when a TileWidth tag is given).
    Layout: header | IFD | out-of-line tag data | blocks."""
    tiled = any(t[0] == 322 for t in tags)
    off_code, cnt_code = (324, 325) if tiled else (273, 279)

    def layout(offsets):
        all_tags = sorted(tags + [(off_code, LONG, offsets), (cnt_code, LONG, [len(b) for b in blocks])], key=lambda t: t[0])
        entries = [entry(bo, *t) for t in all_tags]
        pos = 8 + 2 + 12 * len(entries) + 4
        placed, extra = [], b""
        for code, typ, count, data in entries:
            if len(data) <= 4:
                placed.append((code, typ, count, data.ljust(4, b"\0")))
            else:
                placed.append((code, typ, count, struct.pack(bo + "I", pos + len(extra))))
                extra += data + (b"\0" if len(data) % 2 else b"")
        ifd = struct.pack(bo + "H", len(placed)) + b"".join(struct.pack(bo + "HHI", c, t, n) + v for c, t, n, v in placed)
        return ifd + struct.pack(bo + "I", 0), extra, pos + len(extra)

    _, _, blocks_at = layout([0] * len(blocks))
    offsets, cur = [], blocks_at
    for blk in blocks:
        offsets.append(cur)
        cur += len(blk)
    ifd, extra, _ = layout(offsets)
    header = (b"II*\0" if bo == "<" else b"MM\0*") + struct.pack(bo + "I", 8)
    return header + ifd + extra + b"".join(blocks)


def plane_encode(row_floats):
    """TIFF predictor 3 for float32: byte planes (most significant first), then horizontal byte differencing."""
    raw = b"".join(struct.pack(">f", v) for v in row_floats)
    n = len(row_floats)
    planes = bytearray(len(raw))
    for m in range(4):
        planes[m * n:(m + 1) * n] = raw[m::4]
    out = bytearray(planes)
    for i in range(len(planes) - 1, 0, -1):
        out[i] = (planes[i] - planes[i - 1]) & 255
    return bytes(out)


GEO = [(33550, DOUBLE, [250.0, 250.0, 0.0]), (33922, DOUBLE, [0.0, 0.0, 0.0, 10000.0, 621250.0, 0.0])]


class TiffTest(unittest.TestCase):
    def test_ahn_layout_strips_deflate_float_predictor_little_endian(self):
        w, h = 5, 4
        vals = [[(r * 10 + c) * 0.1 - 1.5 for c in range(w)] for r in range(h)]
        vals[1][2] = 3.4028234663852886e38  # the server's nodata
        strips = [zlib.compress(b"".join(plane_encode(vals[r]) for r in range(s, min(s + 2, h)))) for s in range(0, h, 2)]
        tags = [(256, SHORT, [w]), (257, SHORT, [h]), (258, SHORT, [32]), (259, SHORT, [8]), (262, SHORT, [1]), (277, SHORT, [1]),
                (278, SHORT, [2]), (284, SHORT, [1]), (317, SHORT, [3]), (339, SHORT, [3]), (42113, ASCII, "3.4028234663852886e+38")] + GEO
        r = read_tiff(build_tiff("<", tags, strips))
        self.assertEqual((r.width, r.height), (w, h))
        self.assertEqual((r.x0, r.y0, r.dx, r.dy), (10000.0, 621250.0, 250.0, -250.0))
        self.assertIsNone(r.values[1 * w + 2], "nodata becomes None")
        for row in range(h):
            for c in range(w):
                if (row, c) != (1, 2):
                    self.assertAlmostEqual(r.values[row * w + c], vals[row][c], places=5)
        self.assertEqual(r.centre(0, 0), (10125.0, 621125.0))
        self.assertAlmostEqual(r.at(10125.0, 621125.0), vals[0][0], places=5)
        self.assertIsNone(r.at(0, 0), "outside the raster")

    def test_emodnet_layout_tiled_big_endian_uncompressed(self):
        tw = 4
        w, h = 6, 6  # 2 x 2 tiles of 4 x 4: the edge tiles are padded
        vals = [[-(r * 6 + c) - 0.5 for c in range(w)] for r in range(h)]
        tiles = []
        for ty in range(2):
            for tx in range(2):
                rows = []
                for r in range(tw):
                    for c in range(tw):
                        rr, cc = ty * tw + r, tx * tw + c
                        rows.append(vals[rr][cc] if rr < h and cc < w else 0.0)
                tiles.append(struct.pack(">" + "f" * len(rows), *rows))
        tags = [(256, SHORT, [w]), (257, SHORT, [h]), (258, SHORT, [32]), (259, SHORT, [1]), (262, SHORT, [1]), (277, SHORT, [1]),
                (322, SHORT, [tw]), (323, SHORT, [tw]), (339, SHORT, [3]),
                (34264, DOUBLE, [0.01, 0, 0, 3.0, 0, -0.01, 0, 52.5, 0, 0, 1, 0, 0, 0, 0, 1])]
        r = read_tiff(build_tiff(">", tags, tiles))
        self.assertEqual((r.width, r.height), (w, h))
        self.assertEqual((r.x0, r.y0), (3.0, 52.5))
        self.assertAlmostEqual(r.dx, 0.01)
        self.assertAlmostEqual(r.dy, -0.01)
        for row in range(h):
            for c in range(w):
                self.assertAlmostEqual(r.values[row * w + c], vals[row][c], places=5)

    def test_integer_rasters_and_horizontal_predictor(self):
        w, h = 4, 2
        rows = [[1, 3, 6, 10], [2, 2, 2, 2]]
        diffs = b"".join(bytes([r[0]] + [(r[i] - r[i - 1]) & 255 for i in range(1, w)]) for r in rows)
        tags = [(256, SHORT, [w]), (257, SHORT, [h]), (258, SHORT, [8]), (259, SHORT, [8]), (262, SHORT, [1]), (277, SHORT, [1]),
                (278, SHORT, [h]), (317, SHORT, [2]), (339, SHORT, [1])] + GEO
        r = read_tiff(build_tiff("<", tags, [zlib.compress(diffs)]))
        self.assertEqual(r.values, [1, 3, 6, 10, 2, 2, 2, 2])

    def test_errors_are_loud(self):
        with self.assertRaises(TiffError):
            read_tiff(b"<?xml version='1.0'?><ows:ExceptionReport/>")  # what a service sends instead of a file
        tags = [(256, SHORT, [2]), (257, SHORT, [1]), (258, SHORT, [8]), (259, SHORT, [5]), (277, SHORT, [1]), (339, SHORT, [1])] + GEO
        with self.assertRaises(TiffError):
            read_tiff(build_tiff("<", tags, [b"\0\0"]))  # LZW is not supported
        tags = [(256, SHORT, [2]), (257, SHORT, [1]), (258, SHORT, [8]), (259, SHORT, [1]), (277, SHORT, [1]), (339, SHORT, [1])]
        with self.assertRaises(TiffError):
            read_tiff(build_tiff("<", tags, [b"\0\0"]))  # no georeferencing


if __name__ == "__main__":
    unittest.main()
