"""
Tier 2 Unseen Holdout Scenarios.
Adversarial trips and edge-case trajectories kept blind from implementation agents.
"""
import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.poi import POI, POICategory, OpeningHours
from services.spatial_corridor import SpatialCorridorFilter, compute_lookahead_distance


def test_holdout_high_speed_expressway_exit_ramp():
    """
    Holdout Scenario H-01: Vehicle traveling at 120 km/h (33.33 m/s) on an expressway.
    Driver needs perception (2s) + deceleration (2.5 m/s^2) + advance exit maneuver (15s).
    Total required look-ahead horizon is ~722 meters.
    A candidate at 500m must be pruned to avoid dangerous last-second across-lane swerves.
    """
    speed_120kmh = 120.0 / 3.6  # 33.33 m/s
    d_min = compute_lookahead_distance(speed_120kmh, t_react=2.0, a_decel=2.5, highway_maneuver_sec=15.0)
    # 33.33m/s * (2s + 15s) = 566.67m; braking = 33.33^2 / 5.0 = 222.22m => 788.89m
    assert 785.0 <= d_min <= 792.0

    telemetry = VehicleTelemetry(
        latitude=20.9700,
        longitude=105.9000,
        speed_mps=speed_120kmh,
        heading_deg=45.0,  # North-East heading
        vehicle_profile=VehicleProfile.CAR
    )
    
    corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)

    # Candidate at 500m along road
    poi_500m = POI(
        place_id="HOLDOUT_POI_500M",
        name="Expressway Rest Stop 500m Ahead",
        category=POICategory.FUEL,
        rating=4.8,
        polygon_centroid=Coordinate(latitude=20.9732, longitude=105.9032),
        access_entry=Coordinate(latitude=20.9732, longitude=105.9032),
        access_exit=Coordinate(latitude=20.9732, longitude=105.9032),
        opening_hours=OpeningHours(is_24_7=True),
    )

    # Candidate at 1200m along road
    poi_1200m = POI(
        place_id="HOLDOUT_POI_1200M",
        name="Expressway Rest Stop 1200m Ahead",
        category=POICategory.FUEL,
        rating=4.8,
        polygon_centroid=Coordinate(latitude=20.9776, longitude=105.9076),
        access_entry=Coordinate(latitude=20.9776, longitude=105.9076),
        access_exit=Coordinate(latitude=20.9776, longitude=105.9076),
        opening_hours=OpeningHours(is_24_7=True),
    )

    assert not corridor_filter.evaluate_kinematic_feasibility(
        telemetry, poi_500m, d_min=d_min, road_distance_m=500.0
    ), "POI at 500m must be pruned under 15s expressway maneuver horizon!"

    assert corridor_filter.evaluate_kinematic_feasibility(
        telemetry, poi_1200m, d_min=d_min, road_distance_m=1200.0
    ), "POI at 1200m must be accepted under 15s expressway maneuver horizon!"


def test_holdout_two_leg_route_avoids_physical_median_uturn():
    """
    Holdout Scenario H-02: Unseen dual-carriageway road network where a faster shortcut
    requires crossing a physical median divider, while an alternative legal loop exists.
    Router MUST select the legal detour and reject the forbidden median crossing.
    """
    from models.graph import GraphNode, DirectedEdge
    from models.destination import Destination
    from services.routing_engine import EdgeExpandedRouter

    router = EdgeExpandedRouter()
    router.add_node(GraphNode(node_id="S", coordinate=Coordinate(latitude=21.000, longitude=105.800)))
    router.add_node(GraphNode(node_id="M", coordinate=Coordinate(latitude=21.000, longitude=105.810)))
    router.add_node(GraphNode(node_id="LOOP", coordinate=Coordinate(latitude=20.995, longitude=105.810)))
    router.add_node(GraphNode(node_id="D", coordinate=Coordinate(latitude=21.005, longitude=105.810)))

    # Main Eastbound S -> M (90 deg)
    router.add_edge(DirectedEdge(
        edge_id="SM", from_node="S", to_node="M",
        distance_m=1000.0, travel_time_sec=50.0, bearing_deg=90.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))
    # Illegal fast left turn M -> D (0 deg, crosses divider)
    router.add_edge(DirectedEdge(
        edge_id="MD_ILLEGAL", from_node="M", to_node="D",
        distance_m=500.0, travel_time_sec=20.0, bearing_deg=0.0,
        is_median_divided=True, has_physical_divider=True, lanes=3,
    ))
    # Legal right-turn loop M -> LOOP (180 deg) -> D (0 deg, un-divided local loop)
    router.add_edge(DirectedEdge(
        edge_id="M_LOOP", from_node="M", to_node="LOOP",
        distance_m=500.0, travel_time_sec=30.0, bearing_deg=180.0,
        has_physical_divider=False,
    ))
    router.add_edge(DirectedEdge(
        edge_id="LOOP_D", from_node="LOOP", to_node="D",
        distance_m=1200.0, travel_time_sec=80.0, bearing_deg=0.0,
        has_physical_divider=False,
    ))
    router.build_expanded_graph()

    edges, duration_sec, _ = router.shortest_path_expanded("SM", "D")
    assert "MD_ILLEGAL" not in edges
    assert edges == ["SM", "M_LOOP", "LOOP_D"]
    assert duration_sec > 160.0
