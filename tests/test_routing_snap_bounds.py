import networkx as nx
import pytest

from models.graph import DirectedEdge, GraphNode
from models.telemetry import Coordinate
from services.routing_engine import EdgeExpandedRouter, SnapOutOfBoundsError


def _build_dual_carriageway() -> EdgeExpandedRouter:
    router = EdgeExpandedRouter()
    router.add_node(GraphNode(node_id="A", coordinate=Coordinate(latitude=21.0000, longitude=105.8000)))
    router.add_node(GraphNode(node_id="B", coordinate=Coordinate(latitude=21.0000, longitude=105.8100)))
    router.add_node(GraphNode(node_id="W1", coordinate=Coordinate(latitude=21.0002, longitude=105.8100)))
    router.add_node(GraphNode(node_id="W0", coordinate=Coordinate(latitude=21.0002, longitude=105.8000)))
    router.add_node(GraphNode(node_id="ISOLATED_1", coordinate=Coordinate(latitude=21.0200, longitude=105.8500)))
    router.add_node(GraphNode(node_id="ISOLATED_2", coordinate=Coordinate(latitude=21.0210, longitude=105.8510)))

    # Eastbound A -> B
    router.add_edge(DirectedEdge(
        edge_id="E_AB", from_node="A", to_node="B",
        distance_m=1030.0, travel_time_sec=60.0, bearing_deg=90.0,
    ))
    # Parallel disconnected Westbound W1 -> W0 slightly north
    router.add_edge(DirectedEdge(
        edge_id="E_WB", from_node="W1", to_node="W0",
        distance_m=1030.0, travel_time_sec=60.0, bearing_deg=270.0,
    ))
    # Disconnected island edge
    router.add_edge(DirectedEdge(
        edge_id="E_ISO", from_node="ISOLATED_1", to_node="ISOLATED_2",
        distance_m=150.0, travel_time_sec=10.0, bearing_deg=45.0,
    ))
    router.build_expanded_graph()
    return router


def test_snap_distance_is_pure_geometry_unaffected_by_heading_penalty():
    router = _build_dual_carriageway()
    coord = Coordinate(latitude=21.0000, longitude=105.8050)

    # Opposing heading (270 deg on Eastbound E_AB) still adds 5000m heading penalty for selection,
    # but snap_distance_m must reflect the true ~0m geometric offset from E_AB (or ~22m from E_WB).
    snap = router.snap_to_nearest_edge(coord, heading_deg=270.0, max_snap_distance_m=100.0)
    assert snap.entity_id == "E_WB"
    assert snap.snap_distance_m < 30.0


def test_plan_route_detailed_rejects_out_of_coverage_origin_and_destination():
    router = _build_dual_carriageway()

    with pytest.raises(SnapOutOfBoundsError) as exc_origin:
        router.plan_route_detailed(
            start_coord=Coordinate(latitude=16.0544, longitude=108.2022),  # Da Nang
            dest_coord=Coordinate(latitude=21.0000, longitude=105.8100),
            max_snap_distance_m=500.0,
        )
    assert exc_origin.value.role == "origin"
    assert exc_origin.value.snap_distance_m > 500000.0

    with pytest.raises(SnapOutOfBoundsError) as exc_dest:
        router.plan_route_detailed(
            start_coord=Coordinate(latitude=21.0000, longitude=105.8020),
            dest_coord=Coordinate(latitude=21.1500, longitude=105.9500),
            max_snap_distance_m=500.0,
        )
    assert exc_dest.value.role == "destination"
    assert exc_dest.value.snap_distance_m > 500.0


def test_plan_route_detailed_retries_opposing_carriageway_when_heading_omitted():
    router = _build_dual_carriageway()
    # Coordinate is at 21.00018 (~2m from E_WB, ~20m from E_AB).
    # Without heading, closest edge is E_WB (no path to B), so retry must succeed via E_AB.
    result = router.plan_route_detailed(
        start_coord=Coordinate(latitude=21.00018, longitude=105.8050),
        dest_coord=Coordinate(latitude=21.0000, longitude=105.8100),
        start_heading=None,
        max_snap_distance_m=500.0,
    )
    assert result.edge_ids == ["E_AB"]
    assert result.start_snap.entity_id == "E_AB"
    assert result.start_snap.snap_distance_m < 25.0


def test_plan_route_detailed_raises_no_path_when_graph_disconnected():
    router = _build_dual_carriageway()
    with pytest.raises(nx.NetworkXNoPath):
        router.plan_route_detailed(
            start_coord=Coordinate(latitude=21.0205, longitude=105.8505),
            dest_coord=Coordinate(latitude=21.0000, longitude=105.8100),
            max_snap_distance_m=500.0,
        )


def test_is_within_coverage_fast_reject_and_boundary():
    router = _build_dual_carriageway()
    assert router.is_within_coverage(Coordinate(latitude=21.0000, longitude=105.8050), 500.0) is True
    assert router.is_within_coverage(Coordinate(latitude=21.0500, longitude=105.8050), 500.0) is False
    assert router.is_within_coverage(Coordinate(latitude=16.0544, longitude=108.2022), 500.0) is False


def test_plan_route_detailed_projects_destination_onto_edge_midpoint():
    router = _build_dual_carriageway()
    # Destination offset 40m south of midpoint of E_AB (A=105.8000, B=105.8100 -> mid=105.8050)
    result = router.plan_route_detailed(
        start_coord=Coordinate(latitude=21.0000, longitude=105.8010),
        dest_coord=Coordinate(latitude=20.99964, longitude=105.8050),
        max_snap_distance_m=500.0,
    )
    assert result.edge_ids == ["E_AB"]
    assert abs(result.dest_snap.snapped_coordinate.longitude - 105.8050) < 1e-4
    assert abs(result.coordinates[-1].longitude - 105.8050) < 1e-4
    assert result.dest_snap.snap_distance_m < 50.0
