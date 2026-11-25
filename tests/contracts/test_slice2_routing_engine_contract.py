"""
Slice 2 Behavioral Contract Suite: Edge-Expanded Routing Engine & Turn Penalties.
Covers REQ-ROUTE-001 through REQ-ROUTE-005 bound to public seams.
"""
import math
import networkx as nx
import pytest

from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory
from models.graph import GraphNode, DirectedEdge, TurnRestriction, TurnPenalty
from models.route import LegType
from services.routing_engine import EdgeExpandedRouter


def _build_divided_corridor_router() -> EdgeExpandedRouter:
    """
    Constructs a minimal dual-carriageway road network with a physical median divider:
      Eastbound:  N1 --(E1)--> N2 --(E2)--> N3
      Westbound:  N3 --(W1)--> N2 --(W2)--> N1
      Side street North from N2: N2 --(S_NORTH)--> N_SIDE (bearing 0 deg, left turn from E1!)
    """
    router = EdgeExpandedRouter()
    router.add_node(GraphNode(node_id="N1", coordinate=Coordinate(latitude=21.0000, longitude=105.8000)))
    router.add_node(GraphNode(node_id="N2", coordinate=Coordinate(latitude=21.0000, longitude=105.8100)))
    router.add_node(GraphNode(node_id="N3", coordinate=Coordinate(latitude=21.0000, longitude=105.8200)))
    router.add_node(GraphNode(node_id="N_SIDE", coordinate=Coordinate(latitude=21.0100, longitude=105.8100)))
    router.add_node(GraphNode(node_id="N_ISOLATED", coordinate=Coordinate(latitude=21.0500, longitude=105.8500)))

    # Eastbound main corridor (bearing 90 deg)
    router.add_edge(DirectedEdge(
        edge_id="E1", from_node="N1", to_node="N2",
        distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))
    router.add_edge(DirectedEdge(
        edge_id="E2", from_node="N2", to_node="N3",
        distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))

    # Westbound main corridor (bearing 270 deg)
    router.add_edge(DirectedEdge(
        edge_id="W1", from_node="N3", to_node="N2",
        distance_m=1000.0, travel_time_sec=60.0, bearing_deg=270.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))
    router.add_edge(DirectedEdge(
        edge_id="W2", from_node="N2", to_node="N1",
        distance_m=1000.0, travel_time_sec=60.0, bearing_deg=270.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))

    # Side road heading North (bearing 0 deg) across median from Eastbound E1
    router.add_edge(DirectedEdge(
        edge_id="S_NORTH", from_node="N2", to_node="N_SIDE",
        distance_m=500.0, travel_time_sec=40.0, bearing_deg=0.0,
        is_median_divided=True, has_physical_divider=True, lanes=2,
    ))

    router.build_expanded_graph()
    return router


class TestTurnPenaltyContract:
    """REQ-ROUTE-001: Turn penalty weights & physical median barrier blocking."""

    def test_req_route_001_straight_and_right_turn_costs(self):
        straight = TurnPenalty.calculate(in_bearing=90.0, out_bearing=95.0)
        right = TurnPenalty.calculate(in_bearing=90.0, out_bearing=180.0)
        assert straight.total_penalty_sec == 2.0
        assert right.total_penalty_sec == 15.0
        assert right.total_penalty_sec > straight.total_penalty_sec

    def test_req_route_001_left_turn_penalty_scales_with_opposing_lanes(self):
        left_2_lanes = TurnPenalty.calculate(
            in_bearing=90.0, out_bearing=0.0, has_physical_divider=False, opposing_lanes=2
        )
        left_4_lanes = TurnPenalty.calculate(
            in_bearing=90.0, out_bearing=0.0, has_physical_divider=False, opposing_lanes=4
        )
        assert left_2_lanes.total_penalty_sec >= 45.0
        assert left_4_lanes.total_penalty_sec > left_2_lanes.total_penalty_sec

    def test_req_route_001_physical_divider_forbids_left_and_u_turns(self):
        left_blocked = TurnPenalty.calculate(
            in_bearing=90.0, out_bearing=0.0, is_median_divided=True, has_physical_divider=True
        )
        uturn_blocked = TurnPenalty.calculate(
            in_bearing=90.0, out_bearing=270.0, is_median_divided=True, has_physical_divider=True
        )
        assert left_blocked.total_penalty_sec >= 90000.0
        assert uturn_blocked.total_penalty_sec >= 90000.0


class TestExpandedGraphConstraintsContract:
    """REQ-ROUTE-002: Physical barriers & explicit turn restrictions omit graph transitions."""

    def test_req_route_002_physical_divider_blocks_illegal_left_turn_path(self):
        router = _build_divided_corridor_router()
        # From E1 (heading East), turning onto S_NORTH (heading North) crosses a physical divider
        with pytest.raises(nx.NetworkXNoPath):
            router.shortest_path_expanded("E1", "N_SIDE")

    def test_req_route_002_explicit_turn_restriction_blocks_transition(self):
        router = EdgeExpandedRouter()
        router.add_node(GraphNode(node_id="A", coordinate=Coordinate(latitude=21.00, longitude=105.80)))
        router.add_node(GraphNode(node_id="B", coordinate=Coordinate(latitude=21.00, longitude=105.81)))
        router.add_node(GraphNode(node_id="C", coordinate=Coordinate(latitude=21.01, longitude=105.81)))

        router.add_edge(DirectedEdge(
            edge_id="AB", from_node="A", to_node="B",
            distance_m=500.0, travel_time_sec=30.0, bearing_deg=90.0,
            has_physical_divider=False,
        ))
        router.add_edge(DirectedEdge(
            edge_id="BC", from_node="B", to_node="C",
            distance_m=500.0, travel_time_sec=30.0, bearing_deg=180.0,  # Right turn (normally allowed)
            has_physical_divider=False,
        ))
        router.add_turn_restriction(TurnRestriction(from_edge="AB", to_edge="BC", via_node="B", is_forbidden=True))
        router.build_expanded_graph()

        with pytest.raises(nx.NetworkXNoPath):
            router.shortest_path_expanded("AB", "C")


class TestDirectionalEdgeSnappingContract:
    """REQ-ROUTE-003: Map matching snaps strictly to heading-aligned carriageway edge."""

    def test_req_route_003_snaps_to_aligned_edge_not_opposing_lane(self):
        router = _build_divided_corridor_router()
        coord_on_corridor = Coordinate(latitude=21.0000, longitude=105.8050)
        # Traveling East (90 deg) must snap to E1, never opposing W2
        assert router.find_nearest_edge(coord_on_corridor, heading_deg=90.0) == "E1"
        # Traveling West (270 deg) must snap to W2, never opposing E1
        assert router.find_nearest_edge(coord_on_corridor, heading_deg=270.0) == "W2"


class TestTwoLegDetourAndSnappingContract:
    """REQ-ROUTE-004 & REQ-ROUTE-005: Two-leg detour costing, clamping, and physical access snapping."""

    def test_req_route_004_two_leg_detour_snaps_to_access_entry_not_centroid(self):
        router = _build_divided_corridor_router()
        telemetry = VehicleTelemetry(
            latitude=21.0000, longitude=105.8020, speed_mps=15.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR
        )
        dest = Destination(
            place_id="DEST_N3", name="Destination N3", access_coordinate=Coordinate(latitude=21.0000, longitude=105.8200),
            access_node_id="N3"
        )
        # Access entry is at N2 (reachable via E1); parcel centroid is at N_SIDE (unreachable across divider!)
        poi = POI(
            place_id="POI_MALL",
            name="Corridor Mall",
            category=POICategory.CAFE,
            rating=4.5,
            polygon_centroid=Coordinate(latitude=21.0100, longitude=105.8100),  # N_SIDE (unreachable!)
            access_entry=Coordinate(latitude=21.0000, longitude=105.8100),      # N2 (on corridor)
            access_exit=Coordinate(latitude=21.0000, longitude=105.8100),       # N2
        )

        # Baseline time intentionally higher (150s) than two-leg (120s) to verify non-negative clamping
        leg1, leg2, detour_sec, detour_m = router.compute_two_leg_detour(
            telemetry=telemetry,
            poi=poi,
            destination=dest,
            baseline_time_sec=150.0,
            baseline_dist_m=2500.0,
        )

        assert leg1 is not None and leg2 is not None
        assert leg1.type == LegType.LEG_TO_WAYPOINT
        assert leg1.leg_index == 0
        assert leg2.type == LegType.LEG_TO_FINAL_DESTINATION
        assert leg2.leg_index == 1
        assert detour_sec >= 0.0, "Detour time must be clamped to >= 0.0"
        assert detour_m >= 0.0, "Detour distance must be clamped to >= 0.0"

    def test_req_route_005_unreachable_poi_returns_none_gracefully(self):
        router = _build_divided_corridor_router()
        telemetry = VehicleTelemetry(
            latitude=21.0000, longitude=105.8020, speed_mps=15.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR
        )
        dest = Destination(
            place_id="DEST_N3", name="Destination N3", access_coordinate=Coordinate(latitude=21.0000, longitude=105.8200),
            access_node_id="N3"
        )
        # Access entry is at N_SIDE (requires illegal left turn across physical divider)
        poi_unreachable = POI(
            place_id="POI_UNREACHABLE",
            name="Blocked Across Median",
            category=POICategory.FUEL,
            rating=4.5,
            polygon_centroid=Coordinate(latitude=21.0100, longitude=105.8100),
            access_entry=Coordinate(latitude=21.0100, longitude=105.8100),
            access_exit=Coordinate(latitude=21.0100, longitude=105.8100),
        )

        leg1, leg2, detour_sec, detour_m = router.compute_two_leg_detour(
            telemetry=telemetry,
            poi=poi_unreachable,
            destination=dest,
            baseline_time_sec=120.0,
            baseline_dist_m=2000.0,
        )
        assert leg1 is None
        assert leg2 is None
        assert math.isinf(detour_sec)
        assert math.isinf(detour_m)
