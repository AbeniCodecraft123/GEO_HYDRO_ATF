"""Transparent multi-criteria screening.

How a class is produced, in plain terms:
  1. For the selected area, each criterion is scored from the indicators we hold (0 to 1).
  2. A criterion only counts if data covers at least half of the area. Otherwise it is unknown.
  3. If criteria worth less than 60% of the total weight have data, we stop: "insufficient_data".
  4. Otherwise the area's weighted score (over criteria with data only) is placed against every other
     cell in Ghana scored the same way. Bottom third = low, middle third = moderate, top third = high.

The class is therefore RELATIVE. It says how the area compares with the rest of the covered ground. It does
not measure hydrogen. Missing criteria are left out of the sum, never scored as zero.
"""
from __future__ import annotations

import numpy as np
from shapely.geometry import shape

from . import config, grid
from .indicators import (CRITERIA, INDICATOR_LABELS, LITH_NAMES, CriterionRaster, Indicator, build_criteria,
                         build_indicators)
from .registry import SPEC_BY_ID, Registry

CAUTION = (
    "Preliminary screening result built from indirect indicators. It is not evidence that hydrogen is "
    "present or recoverable, and it should be reviewed by specialist geoscientists."
)


class AreaError(ValueError):
    pass


def _percentile_of(value: float, population: np.ndarray) -> float:
    return float((population < value).mean() * 100)


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def _label(p: float) -> str:
    return "low" if p < 100 / 3 else "moderate" if p < 200 / 3 else "high"


class Scorer:
    def __init__(self, reg: Registry) -> None:
        self.reg = reg
        self.indicators: dict[str, Indicator] = build_indicators(reg)
        self.criteria: dict[str, CriterionRaster] = build_criteria(self.indicators)

    # ---- geometry ---------------------------------------------------------------------------------

    def parse_area(self, aoi: dict):
        geom_json = aoi.get("geometry") if aoi.get("type") == "Feature" else aoi
        try:
            geom = shape(geom_json)
        except Exception as err:
            raise AreaError("The area is not a valid GeoJSON shape.") from err
        if geom.geom_type not in ("Polygon", "MultiPolygon"):
            raise AreaError("The area must be a polygon.")
        if not geom.is_valid:
            geom = geom.buffer(0)
        if geom.is_empty:
            raise AreaError("The area is empty.")
        w, s, e, n = geom.bounds
        if not (-180 <= w <= e <= 180 and -90 <= s <= n <= 90):
            raise AreaError("Coordinates must be longitude, latitude in degrees.")
        mask = grid.geometry_mask(geom) & grid.ghana_mask()
        if mask.sum() == 0:
            raise AreaError("The area does not overlap Ghana.")
        if mask.sum() * grid.PIXEL_KM2 > config.MAX_AOI_KM2:
            raise AreaError("The area is too large.")
        return geom, mask

    # ---- core -------------------------------------------------------------------------------------

    def _assess_mask(self, mask: np.ndarray, weights: dict[str, float]) -> dict:
        w = {c: max(float(weights.get(c, 0) or 0), 0.0) for c in CRITERIA}
        total = sum(w.values())
        if total <= 0:
            raise AreaError("At least one weight must be above zero.")

        n_px = int(mask.sum())
        crit_out, covered_ids = [], []
        for c in CRITERIA:
            cr = self.criteria.get(c)
            entry = {"id": c, "covered": False, "datasets": [], "evidence": [], "weight_share": round(w[c] / total, 4)}
            if cr is not None:
                vals = cr.array[mask]
                frac = float(np.isfinite(vals).mean())
                entry["coverage_fraction"] = round(frac, 3)
                entry["datasets"] = cr.datasets
                if frac >= config.AOI_MIN_COVERAGE:
                    entry["covered"] = True
                    entry["score"] = round(float(np.nanmean(vals)), 3)
                    entry["synthetic"] = cr.all_synthetic
                    entry["mixedSynthetic"] = cr.any_synthetic
                    entry["evidence"] = self._evidence(c, mask)
                    covered_ids.append(c)
                else:
                    entry["note"] = "Data covers too little of this area to score."
            crit_out.append(entry)

        covered_weight = sum(w[c] for c in covered_ids)
        share = covered_weight / total
        result = {
            "coverage_share": round(share, 3),
            "meets_minimum": share >= config.MIN_COVERAGE,
            "criteria": crit_out,
            "area_km2": round(n_px * grid.PIXEL_KM2, 1),
            "synthetic": any(c.get("synthetic") or c.get("mixedSynthetic") for c in crit_out),
            "basis": "indirect indicators",
            "caution": CAUTION,
        }
        missing = [c for c in CRITERIA if c not in covered_ids]
        if share < config.MIN_COVERAGE or covered_weight <= 0:
            result.update(
                {"class": "insufficient_data",
                 "note": f"Criteria with data carry only {share:.0%} of the weight. At least "
                         f"{config.MIN_COVERAGE:.0%} is needed before a class is given."}
            )
            return result

        # Place the area against the rest of Ghana, scored on the same criteria
        arrays = [self.criteria[c].array for c in covered_ids]
        weights_c = np.array([w[c] for c in covered_ids], dtype="float64")
        stack = np.stack(arrays)
        all_valid = np.isfinite(stack).all(axis=0) & grid.ghana_mask()
        national_n = int(all_valid.sum())
        area_valid = all_valid & mask
        if national_n < 200 or area_valid.sum() == 0:
            result.update(
                {"class": "insufficient_data",
                 "note": "The criteria with data cover different parts of this area, so they cannot be combined here."}
            )
            return result
        score_grid = np.tensordot(weights_c / weights_c.sum(), np.nan_to_num(stack), axes=1)
        area_score = float(score_grid[area_valid].mean())
        pct = _percentile_of(area_score, score_grid[all_valid])
        cls = _label(pct)
        left_out = [c for c in missing]
        result.update(
            {
                "class": cls,
                "score": round(area_score, 3),
                "percentile": round(pct),
                "note": (
                    f"Relative to the rest of Ghana's covered ground, this area ranks at about the {_ordinal(round(pct))} "
                    f"percentile on the criteria with data. "
                    + (f"Left out, not scored as zero: {', '.join(left_out)}." if left_out else "")
                ).strip(),
            }
        )
        return result

    def assess(self, aoi: dict, weights: dict[str, float]) -> dict:
        _, mask = self.parse_area(aoi)
        return self._assess_mask(mask, weights)

    def sensitivity(self, aoi: dict, weights: dict[str, float]) -> dict:
        """Re-run the assessment with each weight halved and raised by half. Reports whether the class holds."""
        _, mask = self.parse_area(aoi)
        base = self._assess_mask(mask, weights)
        runs = []
        for c in CRITERIA:
            if c not in self.criteria or float(weights.get(c, 0) or 0) <= 0:
                continue
            for factor in (0.5, 1.5):
                w2 = dict(weights)
                w2[c] = float(weights[c]) * factor
                r = self._assess_mask(mask, w2)
                runs.append({"criterion": c, "factor": factor, "class": r["class"], "percentile": r.get("percentile")})
        classes = {r["class"] for r in runs} | {base["class"]}
        same = sum(r["class"] == base["class"] for r in runs)
        return {
            "base_class": base["class"],
            "base_percentile": base.get("percentile"),
            "runs": runs,
            "stable": len(classes) == 1,
            "share_unchanged": round(same / len(runs), 2) if runs else None,
        }

    # ---- plain-language evidence -----------------------------------------------------------------

    def _evidence(self, criterion: str, mask: np.ndarray) -> list[str]:
        out: list[str] = []
        for ind_id in self.criteria[criterion].indicators:
            ind = self.indicators[ind_id]
            vals = ind.array[mask]
            ok = np.isfinite(vals)
            if not ok.any():
                continue
            if ind_id == "lithology":
                codes = ind.aux["codes"][mask][ok]
                ultra = np.isin(codes, [LITH_NAMES.index("ultramafic"), LITH_NAMES.index("mafic")]).mean() * 100
                out.append(f"{ultra:.0f}% of the mapped ground is ultramafic or mafic rock.")
            elif ind_id == "fault_proximity":
                d = np.nanmedian(ind.aux["distance_km"][mask])
                out.append(f"Median distance to the nearest mapped fault is {d:.1f} km.")
            else:
                pop = ind.array[np.isfinite(ind.array)]
                p = _percentile_of(float(np.nanmean(vals)), pop)
                label = INDICATOR_LABELS.get(ind_id, ind_id)
                out.append(f"{label} here sits at about the {_ordinal(round(p))} percentile of the data we hold.")
        return out

    # ---- derived layers --------------------------------------------------------------------------

    def prospectivity_grid(self, weights: dict[str, float]) -> np.ndarray:
        """Relative screening position (0 to 1) of every cell in Ghana, or NaN where there is not enough data.

        This is exactly what /assess would say for a one-cell area, so the map and the assessment panel agree:
        each cell is scored on the criteria that have data at that cell, needs at least MIN_COVERAGE of the total
        weight behind it, and is ranked against every cell that has data for the same criteria.
        """
        w = {c: max(float(weights.get(c, 0) or 0), 0.0) for c in CRITERIA}
        key = tuple(round(w[c], 4) for c in CRITERIA)
        cache = self.__dict__.setdefault("_grid_cache", {})
        if key in cache:
            return cache[key]

        out = np.full(grid.SHAPE, np.nan, dtype="float32")
        total = sum(w.values())
        ids = [c for c in CRITERIA if c in self.criteria]
        if total > 0 and ids:
            ghana = grid.ghana_mask()
            valid = {c: np.isfinite(self.criteria[c].array) for c in ids}
            bits = np.zeros(grid.SHAPE, dtype="int32")
            for i, c in enumerate(ids):
                bits |= ((valid[c] & ghana).astype("int32") << i)
            for pattern in np.unique(bits[bits > 0]):
                members = [ids[i] for i in range(len(ids)) if (int(pattern) >> i) & 1]
                wc = np.array([w[c] for c in members], dtype="float64")
                if wc.sum() <= 0 or wc.sum() / total < config.MIN_COVERAGE:
                    continue
                population = ghana.copy()
                for c in members:
                    population &= valid[c]
                stack = np.stack([np.nan_to_num(self.criteria[c].array) for c in members])
                score = np.tensordot(wc / wc.sum(), stack, axes=1)
                ranked = np.sort(score[population])
                cells = bits == pattern
                out[cells] = np.searchsorted(ranked, score[cells], side="left") / len(ranked)

        if len(cache) > 32:
            cache.clear()
        cache[key] = out
        return out

    def has_criteria(self) -> bool:
        return bool(self.criteria)

    def coverage_count(self) -> np.ndarray | None:
        """Number of criteria with data in each cell. Used for the 'Data coverage' map layer."""
        if not self.criteria:
            return None
        count = sum(np.isfinite(c.array).astype("float32") for c in self.criteria.values())
        count = np.asarray(count, dtype="float32")
        count[~grid.ghana_mask()] = np.nan
        return count

    def coverage_synthetic(self) -> bool:
        return any(c.any_synthetic for c in self.criteria.values())