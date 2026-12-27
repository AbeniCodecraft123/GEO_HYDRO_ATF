"""Prepare the Ghana Geology layer for the backend.

Adds a 'lithology' column (one of ultramafic, mafic, granitoid, metasediment, sediment) by looking up each
polygon's CODE in config/lithology_map.csv, then writes data/real/geology.geojson. Original columns are kept.

The mapping is a DRAFT. Units marked "review" need a geoscientist's sign-off before any result is shown to
reviewers. Edit config/lithology_map.csv (not this script) to change a decision.

Usage (from the backend folder):
    python scripts/prepare_geology.py path/to/Geology.geojson
    python scripts/prepare_geology.py path/to/Geology.geojson --out data/real/geology.geojson
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd

BACKEND = Path(__file__).resolve().parent.parent
ALLOWED = {"ultramafic", "mafic", "granitoid", "metasediment", "sediment"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("geology", type=Path, help="Geology.geojson (or .gpkg / .shp) with a CODE column")
    ap.add_argument("--map", type=Path, default=BACKEND / "config" / "lithology_map.csv")
    ap.add_argument("--out", type=Path, default=BACKEND / "data" / "real" / "geology.geojson")
    ap.add_argument("--code-column", default="CODE")
    args = ap.parse_args()

    gdf = gpd.read_file(args.geology)
    if gdf.crs is None:
        print("Note: the file has no coordinate system. Assuming WGS 84 (EPSG:4326).")
        gdf = gdf.set_crs("EPSG:4326")

    if args.code_column not in gdf.columns:
        print(f"ERROR: no '{args.code_column}' column. Columns found: {', '.join(gdf.columns)}")
        return 1

    mapping = pd.read_csv(args.map)
    bad = set(mapping["lithology"]) - ALLOWED
    if bad:
        print(f"ERROR: the mapping file uses lithology values the backend does not know: {sorted(bad)}")
        return 1
    if mapping["code"].duplicated().any():
        print("ERROR: the mapping file lists the same code twice.")
        return 1
    lookup = mapping.set_index("code")

    codes = pd.to_numeric(gdf[args.code_column], errors="coerce")
    missing = sorted(set(codes[~codes.isin(lookup.index)].dropna().astype(int)) | ({"(blank)"} if codes.isna().any() else set()), key=str)
    if missing:
        print(f"ERROR: these CODE values have no row in {args.map.name}: {missing}")
        print("Add them to the mapping file and run again. Nothing was written.")
        return 1

    gdf["lithology"] = codes.map(lookup["lithology"]).values
    gdf["lithology_confidence"] = codes.map(lookup["confidence"]).values

    args.out.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_crs("EPSG:4326").to_file(args.out, driver="GeoJSON")

    km2 = gdf.to_crs("EPSG:6933").area / 1e6  # equal-area projection, for reporting only
    report = (
        pd.DataFrame({"lithology": gdf["lithology"], "confidence": gdf["lithology_confidence"], "km2": km2})
        .groupby(["lithology", "confidence"]).agg(polygons=("km2", "size"), km2=("km2", "sum")).reset_index()
    )
    report["km2"] = report["km2"].round(0).astype(int)
    print(f"\nWrote {len(gdf)} polygons to {args.out}\n")
    print(report.to_string(index=False))
    n_review = int((gdf["lithology_confidence"] == "review").sum())
    print(f"\n{n_review} of {len(gdf)} polygons belong to units marked 'review' (draft decisions).")
    if "ultramafic" not in set(gdf["lithology"]):
        print("No unit maps to 'ultramafic'. Ultramafic bodies are too small to be separated at this map scale.")
    print("Restart the backend to load the new file.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
