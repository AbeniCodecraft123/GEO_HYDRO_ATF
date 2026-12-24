"""Rules the team promised in the proposal, tested directly."""
import shutil

import numpy as np

from app import config
from app.registry import Registry


def test_synthetic_is_off_unless_switched_on(monkeypatch):
    monkeypatch.setenv("GEOHYDRO_USE_SYNTHETIC", "0")
    reg = Registry()
    assert not any(d.available for d in reg.datasets.values())
    assert reg.get("geology").status == "pending" and reg.get("magnetics").status == "restricted"


def test_real_data_beats_synthetic(monkeypatch, tmp_path):
    monkeypatch.setenv("GEOHYDRO_USE_SYNTHETIC", "1")
    shutil.copy(config.SYNTHETIC_DIR / "SYNTH_magnetics.tif", tmp_path / "magnetics.tif")
    monkeypatch.setattr(config, "REAL_DIR", tmp_path)
    reg = Registry()
    assert reg.get("magnetics").status == "live"      # the real file wins
    assert reg.get("gravity").status == "synthetic"   # no real gravity, so synthetic is used


def test_broken_file_does_not_take_the_service_down(monkeypatch, tmp_path):
    monkeypatch.setenv("GEOHYDRO_USE_SYNTHETIC", "0")
    (tmp_path / "gravity.tif").write_bytes(b"not a raster")
    monkeypatch.setattr(config, "REAL_DIR", tmp_path)
    reg = Registry()
    g = reg.get("gravity")
    assert g.status == "pending" and "error" in g.notes


def test_unknown_lithology_becomes_unknown_not_a_score(monkeypatch, tmp_path):
    import geopandas as gpd
    from shapely.geometry import box

    from app.indicators import build_indicators

    gdf = gpd.GeoDataFrame({"lithology": ["lava"]}, geometry=[box(-2, 6, -1, 7)], crs="EPSG:4326")
    gdf.to_file(tmp_path / "geology.geojson", driver="GeoJSON")
    monkeypatch.setenv("GEOHYDRO_USE_SYNTHETIC", "0")
    monkeypatch.setattr(config, "REAL_DIR", tmp_path)
    inds = build_indicators(Registry())
    assert "lithology" in inds and np.isnan(inds["lithology"].array).all()
