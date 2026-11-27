"""A small GeoTIFF reader using only the standard library (struct + zlib).

Covers what the Dutch elevation services return: single-band rasters, 8/16/32-bit integers or 32/64-bit floats,
strips or tiles, either byte order, uncompressed or Deflate (compression 8 / 32946) with the horizontal (2) or the
floating-point (3) predictor. Georeferencing comes from ModelPixelScale + ModelTiepoint or ModelTransformation.
Anything else raises TiffError, so a service that changes its output format fails loudly instead of quietly.
"""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass
from itertools import accumulate

_TYPES = {1: ("B", 1), 2: ("s", 1), 3: ("H", 2), 4: ("I", 4), 5: ("II", 8), 6: ("b", 1), 7: ("B", 1), 8: ("h", 2),
          9: ("i", 4), 10: ("ii", 8), 11: ("f", 4), 12: ("d", 8), 16: ("Q", 8)}


class TiffError(ValueError):
    pass


@dataclass
class Raster:
    width: int
    height: int
    values: list  # row-major, `width * height` floats or ints; nodata cells are None
    x0: float  # georeferenced west edge of the raster (pixel corner)
    y0: float  # north edge
    dx: float  # pixel width (positive: eastwards)
    dy: float  # pixel height (negative: rows go south)
    nodata: float | None = None

    def centre(self, col: int, row: int) -> tuple[float, float]:
        return self.x0 + (col + 0.5) * self.dx, self.y0 + (row + 0.5) * self.dy

    def at(self, x: float, y: float):
        """Value of the pixel containing (x, y) in the raster's CRS, or None outside / nodata."""
        col, row = int((x - self.x0) // self.dx), int((y - self.y0) // self.dy)
        if 0 <= col < self.width and 0 <= row < self.height:
            return self.values[row * self.width + col]
        return None


def _read_ifd(b: bytes, bo: str) -> dict:
    off = struct.unpack(bo + "I", b[4:8])[0]
    n = struct.unpack(bo + "H", b[off:off + 2])[0]
    tags = {}
    for i in range(n):
        tag, typ, cnt, raw = struct.unpack(bo + "HHI4s", b[off + 2 + 12 * i: off + 14 + 12 * i])
        if typ not in _TYPES:
            continue
        fmt, size = _TYPES[typ]
        total = size * cnt
        data = raw[:total] if total <= 4 else b[struct.unpack(bo + "I", raw)[0]:][:total]
        if typ == 2:
            tags[tag] = data.rstrip(b"\0").decode("ascii", "replace")
        elif typ in (5, 10):
            vals = struct.unpack(bo + fmt[0] * (2 * cnt), data)
            tags[tag] = [vals[2 * k] / vals[2 * k + 1] if vals[2 * k + 1] else 0.0 for k in range(cnt)]
        else:
            tags[tag] = list(struct.unpack(bo + fmt * cnt, data))
    return tags


def _unpredict_float(row: bytearray, width: int, nbytes: int) -> bytes:
    """Undo TIFF predictor 3 for one row of big-endian floats stored as byte planes, most significant first."""
    row = bytearray(accumulate(row, lambda a, c: (a + c) & 255))
    out = bytearray(len(row))
    for m in range(nbytes):
        out[m::nbytes] = row[m * width:(m + 1) * width]
    return bytes(out)


def _decode_block(blob: bytes, comp: int, pred: int, width: int, rows: int, spp: int, bps: int, fmt: str, bo: str):
    if comp in (8, 32946):
        blob = zlib.decompress(blob)
    elif comp != 1:
        raise TiffError(f"unsupported TIFF compression {comp}")
    nbytes = bps // 8
    stride = width * spp * nbytes
    blob = blob[: stride * rows].ljust(stride * rows, b"\0")
    if pred == 3:
        if fmt not in ("f", "d"):
            raise TiffError("floating-point predictor on non-float data")
        rows_b = [_unpredict_float(bytearray(blob[r * stride:(r + 1) * stride]), width * spp, nbytes) for r in range(rows)]
        blob, endian = b"".join(rows_b), ">"  # the planes are always most-significant first
    else:
        endian = bo
        if pred == 2:
            if nbytes != 1:
                # horizontal differencing on 16/32-bit samples: decode to ints first
                vals = list(struct.unpack(endian + fmt * (width * spp * rows), blob))
                mask = (1 << bps) - 1
                for r in range(rows):
                    base = r * width * spp
                    for k in range(spp, width * spp):
                        vals[base + k] = (vals[base + k] + vals[base + k - spp]) & mask
                return vals
            blob = bytearray(blob)
            for r in range(rows):
                base = r * stride
                for k in range(base + spp, base + stride):
                    blob[k] = (blob[k] + blob[k - spp]) & 255
            blob = bytes(blob)
        elif pred != 1:
            raise TiffError(f"unsupported TIFF predictor {pred}")
    return list(struct.unpack(endian + fmt * (width * spp * rows), blob))


def read_tiff(data: bytes) -> Raster:
    if data[:2] == b"II":
        bo = "<"
    elif data[:2] == b"MM":
        bo = ">"
    else:
        raise TiffError("not a TIFF file (the server probably sent an error page)")
    if struct.unpack(bo + "H", data[2:4])[0] != 42:
        raise TiffError("BigTIFF is not supported")
    t = _read_ifd(data, bo)
    width, height = t[256][0], t[257][0]
    bps = t.get(258, [8])[0]
    spp = t.get(277, [1])[0]
    comp = t.get(259, [1])[0]
    pred = t.get(317, [1])[0]
    sfmt = t.get(339, [1])[0]
    if spp != 1:
        raise TiffError(f"{spp} bands: only single-band rasters are supported")
    fmt = {(1, 8): "B", (1, 16): "H", (1, 32): "I", (2, 8): "b", (2, 16): "h", (2, 32): "i", (3, 32): "f", (3, 64): "d"}.get((sfmt, bps))
    if fmt is None:
        raise TiffError(f"unsupported sample format {sfmt} with {bps} bits")
    values: list = [0] * (width * height)
    if 324 in t:  # tiles
        tw, th = t[322][0], t[323][0]
        across = -(-width // tw)
        for k, (off, cnt) in enumerate(zip(t[324], t[325])):
            tile = _decode_block(data[off:off + cnt], comp, pred, tw, th, spp, bps, fmt, bo)
            tx, ty = (k % across) * tw, (k // across) * th
            for r in range(min(th, height - ty)):
                n = min(tw, width - tx)
                values[(ty + r) * width + tx:(ty + r) * width + tx + n] = tile[r * tw:r * tw + n]
    else:  # strips
        rps = min(t.get(278, [height])[0], height)
        for k, (off, cnt) in enumerate(zip(t[273], t[279])):
            r0 = k * rps
            rows = min(rps, height - r0)
            values[r0 * width:(r0 + rows) * width] = _decode_block(data[off:off + cnt], comp, pred, width, rows, spp, bps, fmt, bo)

    if 34264 in t and len(t[34264]) >= 16:
        m = t[34264]
        dx, dy, x0, y0 = m[0], m[5], m[3], m[7]
    elif 33550 in t and 33922 in t:
        sx, sy = t[33550][0], t[33550][1]
        i, j, _, x, y = t[33922][:5]
        dx, dy, x0, y0 = sx, -sy, x - i * sx, y + j * sy
    else:
        raise TiffError("no georeferencing tags")
    keys = t.get(34735, [])
    for k in range(4, len(keys) - 3, 4):  # GeoKeyDirectory: key id 1025 = GTRasterTypeGeoKey (2 = pixel is point)
        if keys[k] == 1025 and keys[k + 3] == 2:
            x0, y0 = x0 - dx / 2, y0 - dy / 2
    nodata = None
    if 42113 in t:
        try:
            nodata = float(t[42113])
        except ValueError:
            pass
    if nodata is not None:
        values = [None if (v == nodata or v != v) else v for v in values]
    else:
        values = [None if v != v else v for v in values] if fmt in ("f", "d") else values
    return Raster(width, height, values, x0, y0, dx, dy, nodata)
