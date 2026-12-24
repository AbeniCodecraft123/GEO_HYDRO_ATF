"""Settings read from environment variables. Nothing secret is stored in code."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("GEOHYDRO_DATA_DIR", BASE_DIR / "data"))

REFERENCE_DIR = DATA_DIR / "reference"
REAL_DIR = DATA_DIR / "real"
SYNTHETIC_DIR = DATA_DIR / "synthetic"
DOCUMENTS_DIR = DATA_DIR / "documents"
INDEX_DIR = DATA_DIR / "index"


def _flag(name: str, default: bool = False) -> bool:
    return os.environ.get(name, "1" if default else "0").strip().lower() in {"1", "true", "yes", "on"}


def use_synthetic() -> bool:
    return _flag("GEOHYDRO_USE_SYNTHETIC", False)


def cors_origins() -> list[str]:
    raw = os.environ.get("GEOHYDRO_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return [o.strip() for o in raw.split(",") if o.strip()]


def openai_key() -> str:
    return os.environ.get("OPENAI_API_KEY", "").strip()


def embed_model() -> str:
    return os.environ.get("GEOHYDRO_EMBED_MODEL", "text-embedding-3-small")


def chat_model() -> str:
    return os.environ.get("GEOHYDRO_CHAT_MODEL", "gpt-4o-mini")


# ---- Scoring settings --------------------------------------------------------------------------
# Keep MIN_COVERAGE in step with frontend/src/data/criteria.js
MIN_COVERAGE = 0.6        # share of total weight that must be backed by data before a class is given
AOI_MIN_COVERAGE = 0.5    # share of an area's pixels that must have data for a criterion to count as covered
MAX_AOI_KM2 = 250_000     # reject areas larger than this (Ghana is about 239,000 km2)
