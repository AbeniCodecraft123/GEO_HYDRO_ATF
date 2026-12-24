"""Dataset registry: which datasets exist, which files are on disk, and whether each is real or synthetic.

Rules that matter:
  * Real data (data/real) always wins over synthetic data (data/synthetic).
  * Synthetic data is used only when GEOHYDRO_USE_SYNTHETIC=1, and is always reported as "synthetic".
  * A dataset with no file keeps its planned status ("pending" or "restricted"). It is unknown, never zero.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path

import geopandas as gpd
import numpy as np

from . import config
from .grid import read_raster_to_grid

log = logging.getLogger("geohydro.registry")

VECTOR_EXTS = (".geojson", ".gpkg", ".json")
RASTER_EXTS = (".tif", ".tiff")


@dataclass(frozen=True)
class Spec:
    id: str
    name: str
    category: str
    custodian: str
    kind: str  # "vector" or "raster"
    planned_status: str  # "pending" or "restricted"
    criterion: str | None
    limitations: str
    geometry: str | None = None  # vector layers: "polygon" or "line"
    unit: str | None = None
    color: str = "#2b6a8a"
    palette: str = "viridis"
    file_note: str = ""


SPECS: list[Spec] = [
    Spec("geology", "Geological map (lithology and units)", "Geology",
         "Ghana Geological Survey Authority (GGSA)", "vector", "pending", "source",
         "Needs a 'lithology' column. Areas with no polygon are treated as unmapped (unknown).",
         geometry="polygon", color="#3b6a4e", file_note="geology.geojson or geology.gpkg, column 'lithology'"),
    Spec("faults", "Faults and lineaments", "Structure",
         "GGSA, plus interpretation from magnetics and terrain", "vector", "pending", "pathways",
         "Assumed to be mapped everywhere the geology is mapped. Interpreted structures vary with who drew them.",
         geometry="line", color="#8a2f1e", file_note="faults.geojson or faults.gpkg (lines)"),
    Spec("magnetics", "Airborne magnetic data", "Geophysics", "GGSA / GNPC", "raster", "restricted",
         "structure", "Only covers surveyed blocks. Survey line spacing and flight height decide what can be resolved.",
         unit="nT", palette="diverging", file_note="magnetics.tif"),
    Spec("gravity", "Bouguer gravity", "Geophysics", "GGSA / GNPC, or a public global grid", "raster",
         "pending", "structure", "Public global grids are coarse. Check the reduction density used.",
         unit="mGal", palette="viridis", file_note="gravity.tif"),
    Spec("radiometrics", "Gamma-ray spectrometry (uranium)", "Geophysics", "GGSA", "raster", "pending",
         "source", "Uranium channel only. Reflects the top few tens of centimetres of ground.",
         unit="ppm", palette="heat", file_note="radiometrics.tif (uranium channel)"),
    Spec("sentinel", "Sentinel satellite imagery", "Remote sensing", "Copernicus Data Space Ecosystem",
         "raster", "pending", "surface", "Not processed yet. Cloud cover and vegetation limit what the surface shows.",
         unit="", palette="viridis", file_note="sentinel.tif (a processed surface-indicator band)"),
    Spec("seismic-wells", "Seismic and well-log data", "Subsurface", "Ghana National Petroleum Corporation (GNPC)",
         "raster", "restricted", "reservoir",
         "Confidential. Mostly offshore and basin data. Needs written permission before any display or sharing.",
         unit="", palette="viridis", file_note="seismic-wells.tif (a processed reservoir/seal indicator)"),
]
SPEC_BY_ID = {s.id: s for s in SPECS}


@dataclass
class Dataset:
    spec: Spec
    status: str  # live | synthetic | pending | restricted
    path: Path | None = None
    array: np.ndarray | None = None  # raster on the analysis grid
    frame: gpd.GeoDataFrame | None = None  # vector in EPSG:4326
    geojson: str | None = None
    vrange: tuple[float, float] | None = None
    notes: dict = field(default_factory=dict)

    @property
    def available(self) -> bool:
        return self.status in ("live", "synthetic")

    @property
    def synthetic(self) -> bool:
        return self.status == "synthetic"


def _find(directory: Path, stem: str, exts: tuple[str, ...]) -> Path | None:
    for ext in exts:
        p = directory / f"{stem}{ext}"
        if p.exists():
            return p
    return None


def _load(spec: Spec, path: Path, status: str) -> Dataset:
    ds = Dataset(spec=spec, status=status, path=path)
    if spec.kind == "raster":
        ds.array = read_raster_to_grid(path)
        valid = ds.array[np.isfinite(ds.array)]
        if valid.size == 0:
            raise ValueError(f"{path.name} has no valid cells on the Ghana grid")
        ds.vrange = (float(np.percentile(valid, 2)), float(np.percentile(valid, 98)))
    else:
        frame = gpd.read_file(path)
        if frame.crs is None:
            raise ValueError(f"{path.name} has no coordinate system")
        frame = frame.to_crs("EPSG:4326")
        frame = frame[frame.geometry.notna() & ~frame.geometry.is_empty]
        ds.frame = frame
        ds.geojson = frame.to_json()
    return ds


class Registry:
    def __init__(self) -> None:
        self.datasets: dict[str, Dataset] = {}
        self.load()

    def load(self) -> None:
        self.datasets = {}
        allow_synth = config.use_synthetic()
        for spec in SPECS:
            exts = RASTER_EXTS if spec.kind == "raster" else VECTOR_EXTS
            real = _find(config.REAL_DIR, spec.id, exts)
            synth = _find(config.SYNTHETIC_DIR, f"SYNTH_{spec.id}", exts) if allow_synth else None
            try:
                if real:
                    self.datasets[spec.id] = _load(spec, real, "live")
                elif synth:
                    self.datasets[spec.id] = _load(spec, synth, "synthetic")
                else:
                    self.datasets[spec.id] = Dataset(spec=spec, status=spec.planned_status)
            except Exception as err:  # a broken file must not take the whole service down
                log.error("Could not load %s: %s", spec.id, err)
                self.datasets[spec.id] = Dataset(spec=spec, status=spec.planned_status, notes={"error": str(err)})
        n_synth = sum(d.synthetic for d in self.datasets.values())
        if n_synth:
            log.warning("%d dataset(s) are SYNTHETIC test data. Do not present them as Ghana measurements.", n_synth)

    def get(self, dataset_id: str) -> Dataset | None:
        return self.datasets.get(dataset_id)
