"""The common analysis grid. Every dataset is resampled onto this grid so layers can be compared.

The grid is geographic (EPSG:4326) at 0.01 degrees, about 1.1 km. That is coarse on purpose: it is
enough for national screening and keeps everything fast. Distances are approximated with the
kilometres per pixel at Ghana's mean latitude. Replace with a projected grid (for example UTM 30N)
if finer or more exact work is needed.
"""
from __future__ import annotations

import json
import math
from functools import lru_cache

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from shapely.geometry import shape

from .config import REFERENCE_DIR

WEST, SOUTH, EAST, NORTH = -3.30, 4.70, 1.30, 11.20
RES = 0.01
WIDTH = int(round((EAST - WEST) / RES))
HEIGHT = int(round((NORTH - SOUTH) / RES))
SHAPE = (HEIGHT, WIDTH)
TRANSFORM = from_origin(WEST, NORTH, RES, RES)
CRS = "EPSG:4326"

MEAN_LAT = 8.0
KM_PER_PX_Y = RES * 111.2
KM_PER_PX_X = RES * 111.32 * math.cos(math.radians(MEAN_LAT))
PIXEL_KM2 = KM_PER_PX_X * KM_PER_PX_Y


@lru_cache(maxsize=1)
def ghana_geometry():
    with open(REFERENCE_DIR / "ghana.geojson", encoding="utf-8") as f:
        data = json.load(f)
    geom = data["geometry"] if data.get("type") == "Feature" else data
    return shape(geom)


@lru_cache(maxsize=1)
def ghana_mask() -> np.ndarray:
    """True for cells whose centre lies inside Ghana."""
    return rasterize(
        [(ghana_geometry(), 1)], out_shape=SHAPE, transform=TRANSFORM, fill=0, dtype="uint8"
    ).astype(bool)


def geometry_mask(geom, all_touched: bool = True) -> np.ndarray:
    return rasterize(
        [(geom, 1)], out_shape=SHAPE, transform=TRANSFORM, fill=0, dtype="uint8", all_touched=all_touched
    ).astype(bool)


def read_raster_to_grid(path) -> np.ndarray:
    """Read the first band of a GeoTIFF onto the analysis grid. Missing cells become NaN."""
    with rasterio.open(path) as src:
        band = src.read(1).astype("float32")
        nodata = src.nodata
        if nodata is not None and not np.isnan(nodata):
            band[band == nodata] = np.nan
        same = (
            src.crs is not None
            and src.crs.to_string() == CRS
            and src.shape == SHAPE
            and src.transform.almost_equals(TRANSFORM)
        )
        if same:
            return band
        out = np.full(SHAPE, np.nan, dtype="float32")
        reproject(
            source=band,
            destination=out,
            src_transform=src.transform,
            src_crs=src.crs,
            src_nodata=np.nan,
            dst_transform=TRANSFORM,
            dst_crs=CRS,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear,
        )
        return out
