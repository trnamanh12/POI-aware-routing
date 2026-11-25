import json
import os
import pytest
from services.osm_pbf_loader import CACHE_SCHEMA_VERSION, DEFAULT_HANOI_BBOX, OSMPBFLoader


def test_osm_pbf_loader_cache_loading():
    """
    Verifies that OSMPBFLoader loads the bbox-validated Greater Hanoi corridor
    extracted from the Vietnam PBF file.
    """
    cache_path = os.path.join(os.path.dirname(__file__), "..", "data", "hanoi_pbf_corridor.json")
    assert os.path.exists(cache_path), "Cached corridor JSON should exist"

    router, pois, dest = OSMPBFLoader.load_corridor(
        cache_json_path=cache_path,
        force_rebuild=False
    )

    # Verify road network structure
    assert len(router.nodes) > 1000
    assert len(router.edges) > 1000
    bounds = router.get_bounds()
    assert bounds is not None
    assert bounds["lat_min"] < 20.95
    assert bounds["lon_min"] < 105.80

    # Verify real POIs
    assert len(pois) > 10
    categories = {p.category.value for p in pois}
    assert "fuel" in categories
    assert "atm" in categories

    # Verify router builds expanded graph
    router.build_expanded_graph()
    assert router.expanded_graph.number_of_nodes() > 1000


def test_osm_pbf_loader_rejects_mismatched_cache_when_pbf_missing(tmp_path):
    stale_cache = tmp_path / "stale_corridor.json"
    stale_cache.write_text(
        json.dumps({
            "version": 0.6,
            "metadata": {
                "schema_version": CACHE_SCHEMA_VERSION,
                "bbox": {"lat_min": 20.95, "lon_min": 105.80, "lat_max": 21.08, "lon_max": 105.98},
                "drivable_highways": sorted(OSMPBFLoader.DRIVABLE_HIGHWAYS),
            },
            "elements": [],
        }),
        encoding="utf-8",
    )

    with pytest.raises(FileNotFoundError):
        OSMPBFLoader.load_corridor(
            pbf_path=str(tmp_path / "missing.osm.pbf"),
            cache_json_path=str(stale_cache),
            bbox=DEFAULT_HANOI_BBOX,
            force_rebuild=False,
        )


def test_osm_pbf_loader_get_default_bbox_env_override(monkeypatch):
    monkeypatch.setenv("OSM_CORRIDOR_BBOX", "20.90,105.70,21.15,106.05")
    bbox = OSMPBFLoader.get_default_bbox()
    assert bbox == {"lat_min": 20.90, "lon_min": 105.70, "lat_max": 21.15, "lon_max": 106.05}

    monkeypatch.setenv("OSM_CORRIDOR_BBOX", "21.15,105.70,20.90,106.05")
    with pytest.raises(ValueError):
        OSMPBFLoader.get_default_bbox()
