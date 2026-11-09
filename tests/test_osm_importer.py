import os
import pytest
from services.osm_importer import OSMImporter
from models.poi import POICategory
from models.telemetry import Coordinate


def test_osm_importer_load_real_hanoi_corridor():
    json_path = os.path.join(os.path.dirname(__file__), "..", "data", "real_hanoi_osm.json")
    router, pois, destination = OSMImporter.load_from_json_file(json_path)

    # 1. Verify Nodes & Edges
    assert len(router.nodes) >= 8
    assert len(router.edges) >= 7

    # Verify road properties from OSM tags
    e_highway = [e for e in router.edges.values() if e.speed_limit_mps > 25.0]  # > 90 km/h (Cao toc 5B)
    assert len(e_highway) > 0

    # 2. Verify Real POIs
    assert len(pois) == 4
    poi_categories = {p.category for p in pois}
    assert POICategory.FUEL in poi_categories
    assert POICategory.CAFE in poi_categories
    assert POICategory.EV_CHARGING in poi_categories

    # Verify Brands from OSM
    brands = {p.brand for p in pois}
    assert "Petrolimex" in brands
    assert "VinFast" in brands
    assert "Highlands Coffee" in brands

    # 3. Verify Destination
    assert destination.name == "VinUniversity Ocean Park"
    assert destination.access_node_id == "OSM_N_1008"

    # 4. Verify Route computation on OSM Graph
    # Start at Node 1001 (Nút giao Cổ Linh) to Destination Node 1008
    first_edge = list(router.edges.values())[0]
    path, total_time, total_dist = router.shortest_path_expanded(first_edge.edge_id, destination.access_node_id)
    assert len(path) > 0
    assert total_dist > 0.0
    assert total_time > 0.0
