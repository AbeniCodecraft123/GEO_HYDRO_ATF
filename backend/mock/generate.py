"""Generate SYNTHETIC test data for GeoHydro GH.

Everything written here is made up. It exists so the software can be built and tested before real data
arrives. It says nothing about the geology of Ghana, and the planted "hot spots" are arbitrary places.

It matches the structure the real data will have: same grid area, CRS, file formats and column names.
Switch it on with GEOHYDRO_USE_SYNTHETIC=1. Real files in data/real always win over these.

Run:  python -m mock.generate            (from the backend folder)
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy.ndimage import gaussian_filter, zoom
from shapely import set_precision
from shapely.geometry import LineString, mapping, shape

from app import config, grid
from app.indicators import LITH_NAMES

SEED = 42
NODATA = -9999.0

# Arbitrary places (lon, lat) where overlapping anomalies are planted so the scoring has something to find
HOTSPOTS = [(-1.9, 6.6), (-2.5, 9.6), (0.3, 6.3)]

# Survey blocks and gaps as (west, south, east, north)
MAG_BLOCK = (-3.3, 4.7, -0.4, 11.2)
RAD_BLOCK = (-2.6, 5.3, 0.9, 9.0)
GEOLOGY_GAP = (-0.3, 9.0, 0.5, 10.2)

H, W = grid.SHAPE
LON = grid.WEST + (np.arange(W) + 0.5) * grid.RES
LAT = grid.NORTH - (np.arange(H) + 0.5) * grid.RES
LON2D, LAT2D = np.meshgrid(LON, LAT)


def in_box(lon, lat, box):
    w, s, e, n = box
    return (lon >= w) & (lon <= e) & (lat >= s) & (lat <= n)


def bump(lon, lat, cx, cy, sigma):
    return np.exp(-((lon - cx) ** 2 + (lat - cy) ** 2) / (2 * sigma**2))


def zfield(rng, shape_, sigma):
    f = gaussian_filter(rng.standard_normal(shape_), sigma)
    return (f - f.mean()) / f.std()


def write_raster(path: Path, arr: np.ndarray, unit: str, note: str):
    data = np.where(np.isfinite(arr), arr, NODATA).astype("float32")
    profile = dict(driver="GTiff", height=H, width=W, count=1, dtype="float32", crs=grid.CRS,
                   transform=grid.TRANSFORM, nodata=NODATA, compress="lzw")
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(data, 1)
        dst.update_tags(SYNTHETIC="YES", UNITS=unit, NOTE=note)


def write_geojson(path: Path, features: list[dict]):
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}), encoding="utf-8")


def make_geology(rng, ghana):
    step = 2  # 0.02 degree cells
    h2, w2 = H // step, W // step
    tf2 = from_origin(grid.WEST, grid.NORTH, grid.RES * step, grid.RES * step)
    lon2 = LON[: w2 * step].reshape(w2, step).mean(axis=1)
    lat2 = LAT[: h2 * step].reshape(h2, step).mean(axis=1)
    lon2d, lat2d = np.meshgrid(lon2, lat2)

    z = zfield(rng, (h2, w2), sigma=5)
    for cx, cy in HOTSPOTS:
        z = z + 3.2 * bump(lon2d, lat2d, cx, cy, 0.18)
    codes = np.select([z > 1.9, z > 1.3, z > 0.3, z > -0.5], [0, 1, 2, 3], default=4).astype("uint8")

    inside = rasterize([(ghana, 1)], out_shape=(h2, w2), transform=tf2, fill=0, dtype="uint8").astype(bool)
    keep = inside & ~in_box(lon2d, lat2d, GEOLOGY_GAP)
    codes[~keep] = 255

    features = []
    for geom, val in shapes(codes, mask=keep, transform=tf2):
        poly = shape(geom).intersection(ghana)
        if poly.is_empty:
            continue
        poly = set_precision(poly, 0.0001)
        features.append({"type": "Feature",
                         "properties": {"lithology": LITH_NAMES[int(val)], "synthetic": True},
                         "geometry": mapping(poly)})
    return features


def walk(rng, start, azimuth, steps, step=0.02, wobble=3.0):
    pts, az = [start], azimuth
    for _ in range(steps):
        az += rng.normal(0, wobble)
        x, y = pts[-1]
        pts.append((x + step * math.sin(math.radians(az)), y + step * math.cos(math.radians(az))))
    return LineString(pts)


def make_faults(rng, ghana):
    lines = []
    minx, miny, maxx, maxy = ghana.bounds
    while len(lines) < 26:
        p = (rng.uniform(minx, maxx), rng.uniform(miny, maxy))
        if not ghana.contains(shape({"type": "Point", "coordinates": p})):
            continue
        cross = rng.random() < 0.2
        az = rng.normal(120, 15) if cross else rng.normal(25, 20)
        lines.append(walk(rng, p, az, int(rng.integers(25, 80))))
    # Two faults planted through hot spots 1 and 2, so that pathways and sources overlap there
    lines.append(walk(rng, (HOTSPOTS[0][0] - 0.25, HOTSPOTS[0][1] - 0.45), 28, 50, wobble=1.0))
    lines.append(walk(rng, (HOTSPOTS[1][0] + 0.1, HOTSPOTS[1][1] - 0.7), 5, 55, wobble=1.0))

    features = []
    for i, line in enumerate(lines):
        clipped = line.intersection(ghana)
        if clipped.is_empty:
            continue
        features.append({"type": "Feature", "properties": {"id": i, "synthetic": True},
                         "geometry": mapping(set_precision(clipped, 0.0001))})
    return features


def make_magnetics(rng, ghana_m):
    f = 40 + 110 * zfield(rng, (H, W), sigma=14) + 3 * rng.standard_normal((H, W))
    for cx, cy in HOTSPOTS:
        f = f + 260 * bump(LON2D, LAT2D, cx, cy, 0.15)
    f = f.astype("float32")
    f[~(in_box(LON2D, LAT2D, MAG_BLOCK) & ghana_m)] = np.nan
    return f


def make_gravity(rng, ghana_m):
    ch, cw = H // 5, W // 5
    lon_c = LON[: cw * 5].reshape(cw, 5).mean(axis=1)
    lat_c = LAT[: ch * 5].reshape(ch, 5).mean(axis=1)
    lon_c2, lat_c2 = np.meshgrid(lon_c, lat_c)
    coarse = -25 + 8 * zfield(rng, (ch, cw), sigma=4)
    for cx, cy in HOTSPOTS:
        coarse = coarse - 14 * bump(lon_c2, lat_c2, cx, cy, 0.3)
    f = zoom(coarse, (H / ch, W / cw), order=1).astype("float32")
    f[~ghana_m] = np.nan
    return f


def make_radiometrics(rng, ghana_m):
    u = np.exp(0.75 + 0.30 * zfield(rng, (H, W), sigma=9))
    u = u + 3.2 * bump(LON2D, LAT2D, *HOTSPOTS[0], 0.2) + 2.6 * bump(LON2D, LAT2D, *HOTSPOTS[2], 0.2)
    u = u.astype("float32")
    u[~(in_box(LON2D, LAT2D, RAD_BLOCK) & ghana_m)] = np.nan
    return u


def main(out: Path | None = None) -> Path:
    out = out or config.SYNTHETIC_DIR
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    ghana = grid.ghana_geometry()
    ghana_m = grid.ghana_mask()

    write_geojson(out / "SYNTH_geology.geojson", make_geology(rng, ghana))
    write_geojson(out / "SYNTH_faults.geojson", make_faults(rng, ghana))
    write_raster(out / "SYNTH_magnetics.tif", make_magnetics(rng, ghana_m), "nT",
                 "Synthetic. Surveyed block covers the west only.")
    write_raster(out / "SYNTH_gravity.tif", make_gravity(rng, ghana_m), "mGal",
                 "Synthetic. Coarse national coverage.")
    write_raster(out / "SYNTH_radiometrics.tif", make_radiometrics(rng, ghana_m), "ppm",
                 "Synthetic uranium channel. Surveyed block covers the centre-south only.")
    (out / "README.txt").write_text(
        "SYNTHETIC TEST DATA. Every value here is made up by mock/generate.py.\n"
        "It is not Ghana geology and must never be presented as real measurements.\n"
        "Gaps are deliberate: magnetics (west only), radiometrics (centre-south only), geology (one unmapped patch).\n"
        "Sentinel and seismic/well data are not generated, so the surface and reservoir criteria stay unknown.\n",
        encoding="utf-8",
    )
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=None, help="output folder (default: data/synthetic)")
    path = main(ap.parse_args().out)
    print(f"Wrote synthetic test data to {path}")
    for p in sorted(path.iterdir()):
        print(f"  {p.name}  {p.stat().st_size // 1024} KB")
