"""Render raster grids as 256 px web-map tiles (EPSG:3857) with a colour ramp. NaN is transparent."""
from __future__ import annotations

import io

import numpy as np
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

from . import grid

ORIGIN = 20037508.342789244

PALETTES = {
    "viridis": [(68, 1, 84), (59, 82, 139), (33, 145, 140), (94, 201, 98), (253, 231, 37)],
    "heat": [(255, 247, 220), (253, 204, 92), (240, 134, 50), (192, 57, 43), (110, 20, 40)],
    "diverging": [(33, 102, 172), (146, 197, 222), (247, 247, 247), (244, 165, 130), (178, 24, 43)],
    "prospectivity": [(238, 243, 246), (170, 200, 215), (90, 150, 180), (30, 100, 135), (15, 60, 90)],
    "count": [(250, 250, 250), (200, 214, 224), (120, 160, 190), (43, 106, 138), (23, 34, 48)],
}

_EMPTY = None


def _empty_png() -> bytes:
    global _EMPTY
    if _EMPTY is None:
        buf = io.BytesIO()
        Image.new("RGBA", (256, 256), (0, 0, 0, 0)).save(buf, "PNG")
        _EMPTY = buf.getvalue()
    return _EMPTY


def _ramp(t: np.ndarray, stops) -> np.ndarray:
    pos = np.linspace(0, 1, len(stops))
    return np.stack([np.interp(t, pos, [s[i] for s in stops]) for i in range(3)], axis=-1)


def render_tile(array: np.ndarray, z: int, x: int, y: int, vrange: tuple[float, float], palette: str,
                alpha: int = 200) -> bytes:
    n = 2**z
    if not (0 <= x < n and 0 <= y < n):
        return _empty_png()
    size = 2 * ORIGIN / n
    minx, maxy = -ORIGIN + x * size, ORIGIN - y * size
    dst_tf = from_bounds(minx, maxy - size, minx + size, maxy, 256, 256)
    out = np.full((256, 256), np.nan, dtype="float32")
    reproject(
        source=array.astype("float32"), destination=out,
        src_transform=grid.TRANSFORM, src_crs=grid.CRS, src_nodata=np.nan,
        dst_transform=dst_tf, dst_crs="EPSG:3857", dst_nodata=np.nan,
        resampling=Resampling.bilinear,
    )
    valid = np.isfinite(out)
    if not valid.any():
        return _empty_png()
    lo, hi = vrange
    t = np.clip((np.nan_to_num(out, nan=lo) - lo) / (hi - lo if hi > lo else 1), 0, 1)
    rgb = _ramp(t, PALETTES.get(palette, PALETTES["viridis"])).astype("uint8")
    rgba = np.dstack([rgb, np.where(valid, alpha, 0).astype("uint8")])
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", optimize=True)
    return buf.getvalue()