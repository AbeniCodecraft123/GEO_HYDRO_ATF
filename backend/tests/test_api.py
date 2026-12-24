import io
import math

import numpy as np
import pytest
from PIL import Image
from shapely.geometry import box, mapping

from mock.generate import GEOLOGY_GAP, HOTSPOTS

EQUAL = {c: 20 for c in ["source", "pathways", "structure", "surface", "reservoir"]}


def feat(w, s, e, n):
    return {"type": "Feature", "properties": {}, "geometry": mapping(box(w, s, e, n))}


def around(lon, lat, d=0.15):
    return feat(lon - d, lat - d, lon + d, lat + d)


def crit(result, cid):
    return next(c for c in result["criteria"] if c["id"] == cid)


# ---- catalogue ----------------------------------------------------------------------------------

def test_health(client):
    r = client.get("/health").json()
    assert r["status"] == "ok"
    assert r["synthetic_datasets"] == 5
    assert r["live_datasets"] == 0


def test_catalogue_statuses_and_layers(client):
    items = {d["id"]: d for d in client.get("/datasets").json()["datasets"]}
    for sid in ["geology", "faults", "magnetics", "gravity", "radiometrics"]:
        assert items[sid]["status"] == "synthetic"
        assert "synthetic" in items[sid]["name"].lower()
        assert "layerSpec" in items[sid]
    assert items["sentinel"]["status"] == "pending" and "layerSpec" not in items["sentinel"]
    assert items["seismic-wells"]["status"] == "restricted" and "layerSpec" not in items["seismic-wells"]
    assert items["coverage"]["status"] == "synthetic"


# ---- map layers ---------------------------------------------------------------------------------

def test_geojson_layer(client):
    r = client.get("/layers/geology/geojson")
    assert r.status_code == 200
    data = r.json()
    assert data["type"] == "FeatureCollection" and len(data["features"]) > 10
    assert {f["properties"]["lithology"] for f in data["features"]} >= {"ultramafic", "sediment"}


def tile_xy(lon, lat, z):
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def test_raster_tile_has_pixels_where_data_exists_and_none_elsewhere(client):
    x, y = tile_xy(-1.9, 6.6, 8)
    img = Image.open(io.BytesIO(client.get(f"/layers/magnetics/tiles/8/{x}/{y}.png").content))
    assert img.size == (256, 256) and np.array(img)[..., 3].max() > 0
    # far away from Ghana: fully transparent
    r = client.get("/layers/magnetics/tiles/8/10/10.png")
    assert r.status_code == 200 and np.array(Image.open(io.BytesIO(r.content)))[..., 3].max() == 0


def test_unavailable_layers_are_404(client):
    assert client.get("/layers/sentinel/tiles/5/15/15.png").status_code == 404
    assert client.get("/layers/seismic-wells/geojson").status_code == 404
    assert client.get("/layers/nonsense/geojson").status_code == 404


# ---- assessment ---------------------------------------------------------------------------------

def test_hotspot_scores_higher_than_background_and_is_flagged_synthetic(client):
    hot = client.post("/assess", json={"aoi": around(*HOTSPOTS[0]), "weights": EQUAL}).json()
    bg = client.post("/assess", json={"aoi": feat(-1.2, 7.4, -1.0, 7.6), "weights": EQUAL}).json()
    assert hot["class"] in {"low", "moderate", "high"} and hot["meets_minimum"]
    assert hot["percentile"] > bg["percentile"]
    assert hot["synthetic"] is True
    assert "not evidence" in hot["caution"]
    for cid in ("source", "pathways", "structure"):
        c = crit(hot, cid)
        assert c["covered"] and 0 <= c["score"] <= 1 and c["synthetic"] is True and c["evidence"]


def test_missing_criteria_are_unknown_never_zero(client):
    r = client.post("/assess", json={"aoi": around(*HOTSPOTS[0]), "weights": EQUAL}).json()
    for cid in ("surface", "reservoir"):
        c = crit(r, cid)
        assert c["covered"] is False and "score" not in c


def test_unmapped_patch_gives_insufficient_data(client):
    w, s, e, n = GEOLOGY_GAP
    r = client.post("/assess", json={"aoi": feat(w + 0.1, s + 0.4, w + 0.4, s + 0.8), "weights": EQUAL}).json()
    assert r["class"] == "insufficient_data" and "percentile" not in r
    assert crit(r, "source")["covered"] is False and crit(r, "pathways")["covered"] is False
    assert r["coverage_share"] < 0.6


def test_weights_change_coverage_share(client):
    w = dict(EQUAL, source=0)
    r = client.post("/assess", json={"aoi": around(*HOTSPOTS[0]), "weights": w}).json()
    assert r["coverage_share"] == pytest.approx(0.5)
    assert r["class"] == "insufficient_data"


def test_bad_requests(client):
    assert client.post("/assess", json={"aoi": feat(10, 10, 11, 11), "weights": EQUAL}).status_code == 422  # not Ghana
    assert client.post("/assess", json={"aoi": around(*HOTSPOTS[0]), "weights": {k: 0 for k in EQUAL}}).status_code == 422
    assert client.post("/assess", json={"aoi": around(*HOTSPOTS[0]), "weights": {"source": -5}}).status_code == 422
    assert client.post("/assess", json={"aoi": {"type": "Point", "coordinates": [0, 0]}, "weights": EQUAL}).status_code == 422
    assert client.post("/assess", json={"aoi": {"nonsense": True}, "weights": EQUAL}).status_code == 422


def test_accepts_bare_geometry_and_default_weights(client):
    geom = mapping(box(-2.05, 6.45, -1.75, 6.75))
    r = client.post("/assess", json={"aoi": geom})
    assert r.status_code == 200 and r.json()["class"] in {"low", "moderate", "high"}


def test_sensitivity(client):
    r = client.post("/sensitivity", json={"aoi": around(*HOTSPOTS[0]), "weights": EQUAL}).json()
    assert r["base_class"] in {"low", "moderate", "high"}
    assert len(r["runs"]) == 6  # three criteria with data, each halved and raised by half
    assert 0 <= r["share_unchanged"] <= 1


# ---- evidence explorer --------------------------------------------------------------------------

def test_ask_before_index_is_built_is_a_clear_503(client):
    r = client.post("/ask", json={"question": "What is serpentinization?"})
    assert r.status_code == 503 and "index" in r.json()["detail"]


def test_ask_without_key_is_a_clear_503(client, monkeypatch):
    from app import rag

    fake = rag.Index(np.ones((1, 4), dtype="float32"), [{"source": "a.txt", "title": "A", "page": None, "text": "x" * 60}])
    monkeypatch.setattr(rag, "load_index", lambda *a, **k: fake)
    r = client.post("/ask", json={"question": "What is serpentinization?"})
    assert r.status_code == 503 and "OPENAI_API_KEY" in r.json()["detail"]


def test_cors_allows_frontend_origin(client):
    r = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
