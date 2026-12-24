"""Turn datasets into indicators (0 to 1 grids) and indicators into criteria.

Every indicator is NaN where we have no data. NaN means unknown. It is never converted to zero.

PLACEHOLDERS: the lithology scores and the fault decay distance below are starting values so the pipeline
can run. They are NOT calibrated science. The geoscience lead must replace them, with a literature reason
for each, before any result is shown to reviewers.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field

import numpy as np
from rasterio.features import rasterize
from scipy.ndimage import binary_dilation, distance_transform_edt

from . import grid
from .registry import Registry

log = logging.getLogger("geohydro.indicators")

# PLACEHOLDER lithology scores (relative likelihood of being a hydrogen source rock)
LITHOLOGY_SCORES = {
    "ultramafic": 1.0,
    "mafic": 0.7,
    "granitoid": 0.5,   # radiogenic granitoids
    "metasediment": 0.15,
    "sediment": 0.05,
}
LITH_NAMES = list(LITHOLOGY_SCORES)
UNKNOWN_LITH, UNMAPPED = 254, 255

FAULT_DECAY_KM = 10.0  # PLACEHOLDER: how quickly the benefit of being near a fault fades

CRITERION_INDICATORS = {
    "source": ["lithology", "uranium"],
    "pathways": ["fault_proximity"],
    "structure": ["magnetic_gradient", "gravity_gradient"],
    "surface": ["sentinel"],
    "reservoir": ["seismic-wells"],
}
CRITERIA = list(CRITERION_INDICATORS)

INDICATOR_LABELS = {
    "lithology": "Source-rock type",
    "uranium": "Uranium",
    "fault_proximity": "Fault proximity",
    "magnetic_gradient": "Magnetic gradient",
    "gravity_gradient": "Gravity gradient",
    "sentinel": "Surface indicator",
    "seismic-wells": "Reservoir and seal indicator",
}


@dataclass
class Indicator:
    id: str
    array: np.ndarray  # 0..1, NaN = unknown
    datasets: list[str]
    synthetic: bool
    aux: dict = field(default_factory=dict)


@dataclass
class CriterionRaster:
    id: str
    array: np.ndarray
    indicators: list[str]
    datasets: list[str]
    all_synthetic: bool
    any_synthetic: bool


def _norm_pct(raw: np.ndarray, lo: float = 5, hi: float = 95) -> np.ndarray:
    """Scale to 0..1 between the lo and hi percentiles of the valid cells inside Ghana."""
    out = np.full(raw.shape, np.nan, dtype="float32")
    inside = grid.ghana_mask() & np.isfinite(raw)
    if inside.sum() < 10:
        return out
    a, b = np.percentile(raw[inside], [lo, hi])
    if b <= a:
        out[inside] = 0.5
        return out
    out[inside] = np.clip((raw[inside] - a) / (b - a), 0, 1)
    return out


def _gradient_magnitude(raw: np.ndarray) -> np.ndarray:
    """Local steepness of a field. Edges next to missing data are dropped: they would be fake gradients."""
    missing = ~np.isfinite(raw)
    filled = np.where(missing, np.nanmean(raw[~missing]), raw).astype("float64")
    gy, gx = np.gradient(filled, grid.KM_PER_PX_Y, grid.KM_PER_PX_X)
    mag = np.hypot(gx, gy).astype("float32")
    mag[binary_dilation(missing, iterations=2)] = np.nan
    return mag


def _mask_to_ghana(arr: np.ndarray) -> np.ndarray:
    out = arr.copy()
    out[~grid.ghana_mask()] = np.nan
    return out


def build_indicators(reg: Registry) -> dict[str, Indicator]:
    inds: dict[str, Indicator] = {}
    ghana = grid.ghana_mask()
    geology = reg.get("geology")
    faults = reg.get("faults")

    # Ground that has been geologically mapped (also used as the extent for faults)
    mapped = ghana.copy()

    if geology and geology.available:
        frame = geology.frame
        if "lithology" not in frame.columns:
            log.error("geology file has no 'lithology' column; ignoring it")
        else:
            shapes, unknown = [], set()
            for geom, lith in zip(frame.geometry, frame["lithology"]):
                key = str(lith).strip().lower()
                if key in LITHOLOGY_SCORES:
                    shapes.append((geom, LITH_NAMES.index(key)))
                else:
                    unknown.add(key)
                    shapes.append((geom, UNKNOWN_LITH))
            if unknown:
                log.warning("Unrecognised lithology values treated as unknown: %s", sorted(unknown))
            codes = rasterize(shapes, out_shape=grid.SHAPE, transform=grid.TRANSFORM, fill=UNMAPPED, dtype="uint8")
            mapped = ghana & (codes != UNMAPPED)
            score = np.full(grid.SHAPE, np.nan, dtype="float32")
            for i, name in enumerate(LITH_NAMES):
                score[(codes == i) & ghana] = LITHOLOGY_SCORES[name]
            inds["lithology"] = Indicator("lithology", score, ["geology"], geology.synthetic,
                                          {"codes": codes, "mapped": mapped})

    if faults and faults.available and len(faults.frame):
        lines = rasterize(
            [(g, 1) for g in faults.frame.geometry], out_shape=grid.SHAPE, transform=grid.TRANSFORM,
            fill=0, dtype="uint8", all_touched=True,
        ).astype(bool)
        if lines.any():
            dist = distance_transform_edt(~lines, sampling=(grid.KM_PER_PX_Y, grid.KM_PER_PX_X)).astype("float32")
            score = np.exp(-dist / FAULT_DECAY_KM).astype("float32")
            score[~mapped] = np.nan
            inds["fault_proximity"] = Indicator("fault_proximity", score, ["faults"], faults.synthetic,
                                                {"distance_km": np.where(mapped, dist, np.nan)})

    def raster_indicator(ds_id: str, ind_id: str, transform=None):
        ds = reg.get(ds_id)
        if not (ds and ds.available):
            return
        raw = _mask_to_ghana(ds.array)
        derived = transform(raw) if transform else raw
        inds[ind_id] = Indicator(ind_id, _norm_pct(derived), [ds_id], ds.synthetic, {"raw": raw})

    raster_indicator("radiometrics", "uranium")
    raster_indicator("magnetics", "magnetic_gradient", _gradient_magnitude)
    raster_indicator("gravity", "gravity_gradient", _gradient_magnitude)
    raster_indicator("sentinel", "sentinel")
    raster_indicator("seismic-wells", "seismic-wells")
    return inds


def build_criteria(inds: dict[str, Indicator]) -> dict[str, CriterionRaster]:
    out: dict[str, CriterionRaster] = {}
    for crit, ids in CRITERION_INDICATORS.items():
        used = [inds[i] for i in ids if i in inds]
        if not used:
            continue
        stack = np.stack([u.array for u in used])
        valid = np.isfinite(stack)
        count = valid.sum(axis=0)
        total = np.where(valid, stack, 0).sum(axis=0)
        arr = np.where(count > 0, total / np.maximum(count, 1), np.nan).astype("float32")
        flags = [u.synthetic for u in used]
        out[crit] = CriterionRaster(
            crit, arr, [u.id for u in used], sorted({d for u in used for d in u.datasets}),
            all(flags), any(flags),
        )
    return out
