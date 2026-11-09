import os
import pytest
from services.osm_pbf_loader import OSMPBFLoader


def test_osm_pbf_loader_cache_loading():
    """
    Verifies that OSMPBFLoader successfully loads the cached high-fidelity
    Hanoi corridor extracted from the Vietnam PBF file.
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

    # Verify real POIs
    assert len(pois) > 10
    categories = {p.category.value for p in pois}
    assert "fuel" in categories
    assert "atm" in categories

    # Verify router builds expanded graph and routes
    router.build_expanded_graph()
    assert router.expanded_graph.number_of_nodes() > 1000
