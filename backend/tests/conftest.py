import os
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))


@pytest.fixture(scope="session", autouse=True)
def synthetic_data():
    """Make sure synthetic test data exists, and refuse to run against real data."""
    from app import config

    if any(p.suffix in {".tif", ".tiff", ".geojson", ".gpkg"} for p in config.REAL_DIR.glob("*")):
        pytest.skip("Real data is present in data/real; these tests expect the synthetic set.")
    if not (config.SYNTHETIC_DIR / "SYNTH_geology.geojson").exists():
        from mock import generate

        generate.main()


@pytest.fixture(scope="session")
def client(synthetic_data):
    from fastapi.testclient import TestClient

    mp = pytest.MonkeyPatch()
    mp.setenv("GEOHYDRO_USE_SYNTHETIC", "1")
    mp.delenv("OPENAI_API_KEY", raising=False)
    from app.main import app

    with TestClient(app) as c:
        yield c
    mp.undo()
