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


def test_holdout_brand_affinity_tips_balanced_context():
    """
    Holdout Scenario H-03: Two fuel stations with identical detour and rating,
    where one matches the driver's preferred brand ('VinFast').
    In BALANCED context, brand affinity MUST select the preferred brand.
    """
    from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
    from models.query import TextQuery, TripContext
    from models.route import RouteLeg, RouteTarget, LegType
    from services.ranking import MultiCriteriaRanker

    leg = RouteLeg(
        leg_index=0, type=LegType.LEG_TO_WAYPOINT,
        origin=Coordinate(latitude=21.0, longitude=105.8),
        target=RouteTarget(name="Station", latitude=21.0, longitude=105.81),
        duration_sec=120.0, distance_meters=1000.0, geometry_polyline="",
    )
    poi_generic = POI(
        place_id="GEN", name="Generic Charger", category=POICategory.EV_CHARGING,
        brand="OtherCharge", rating=4.6,
        polygon_centroid=Coordinate(latitude=21.0, longitude=105.81),
        access_entry=Coordinate(latitude=21.0, longitude=105.81),
        access_exit=Coordinate(latitude=21.0, longitude=105.81),
        opening_hours=OpeningHours(is_24_7=True),
    )
    poi_preferred = POI(
        place_id="VF", name="VinFast Supercharger", category=POICategory.EV_CHARGING,
        brand="VinFast", rating=4.6,
        polygon_centroid=Coordinate(latitude=21.0, longitude=105.81),
        access_entry=Coordinate(latitude=21.0, longitude=105.81),
        access_exit=Coordinate(latitude=21.0, longitude=105.81),
        opening_hours=OpeningHours(is_24_7=True),
    )
    query = TextQuery(
        text="charge vinfast", category=POICategory.EV_CHARGING,
        preferred_brands=["VinFast"], trip_context=TripContext.BALANCED,
    )
    ev1 = MultiCriteriaRanker.score_candidate(poi_generic, leg, leg, 120.0, 500.0, query)
    ev2 = MultiCriteriaRanker.score_candidate(poi_preferred, leg, leg, 120.0, 500.0, query)
    ranked = MultiCriteriaRanker.rank_candidates([ev1, ev2])
    assert ranked[0].poi.place_id == "VF"
    assert ev2.utility_score - ev1.utility_score == pytest.approx(20.0, abs=0.01)


def test_holdout_cancel_waypoint_retains_terminal_destination():
    """
    Holdout Scenario H-04: Driver accepts a stop, begins Leg 1, then cancels mid-route.
    State machine MUST transition back to NAVIGATING_DIRECT and preserve terminal destination.
    """
    from models.graph import GraphNode, DirectedEdge
    from models.destination import Destination
    from models.poi import POI, POICategory
    from models.route import NavigationPlan, RouteLeg, RouteTarget, LegType
    from models.session import TripState, TransitionEvent
    from services.routing_engine import EdgeExpandedRouter
    from services.state_machine import TripStateMachine

    router = EdgeExpandedRouter()
    c_s = Coordinate(latitude=21.0, longitude=105.80)
    c_w = Coordinate(latitude=21.0, longitude=105.81)
    c_d = Coordinate(latitude=21.0, longitude=105.82)
    router.add_node(GraphNode(node_id="S", coordinate=c_s))
    router.add_node(GraphNode(node_id="W", coordinate=c_w))
    router.add_node(GraphNode(node_id="D", coordinate=c_d))
    router.add_edge(DirectedEdge(edge_id="SW", from_node="S", to_node="W", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0))
    router.add_edge(DirectedEdge(edge_id="WD", from_node="W", to_node="D", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0))
    router.build_expanded_graph()

    dest = Destination(place_id="D", name="Holdout Destination", access_coordinate=c_d, access_node_id="D")
    wp = POI(place_id="WP", name="Holdout Stop", category=POICategory.CAFE, rating=4.5, polygon_centroid=c_w, access_entry=c_w, access_exit=c_w)
    plan = NavigationPlan(
        total_duration_sec=120.0, total_distance_meters=2000.0,
        legs=[
            RouteLeg(leg_index=0, type=LegType.LEG_TO_WAYPOINT, origin=c_s, target=RouteTarget(name="Holdout Stop", latitude=c_w.latitude, longitude=c_w.longitude), duration_sec=60.0, distance_meters=1000.0, geometry_polyline=""),
            RouteLeg(leg_index=1, type=LegType.LEG_TO_FINAL_DESTINATION, origin=c_w, target=RouteTarget(name="Holdout Destination", latitude=c_d.latitude, longitude=c_d.longitude), duration_sec=60.0, distance_meters=1000.0, geometry_polyline=""),
        ],
    )
    sm = TripStateMachine(router)
    sm.get_or_create_session("H_CANCEL", destination=dest)
    sm.accept_waypoint("H_CANCEL", waypoint=wp, active_plan=plan, diversion_coord=c_s)
    sm.process_telemetry("H_CANCEL", VehicleTelemetry(latitude=c_s.latitude, longitude=c_s.longitude, speed_mps=12.0, heading_deg=90.0, timestamp=500.0))

    cancel_res = sm.cancel_waypoint("H_CANCEL")
    assert cancel_res.state == TripState.NAVIGATING_DIRECT
    assert cancel_res.transition_event == TransitionEvent.WAYPOINT_CANCELLED
    assert sm.sessions["H_CANCEL"].active_waypoint is None
    assert sm.sessions["H_CANCEL"].verify_destination_integrity() is True


def test_holdout_gemini_parser_exception_falls_back_cleanly(monkeypatch):
    """
    Holdout Scenario H-05: Gemini API is configured with a key, client initializes,
    but live network call throws TimeoutError. Parser MUST silently degrade to deterministic
    TextQueryParser without crashing the request pipeline.
    """
    from models.poi import POICategory
    from models.query import TextQuery, TripContext
    from services.gemini_parser import GeminiQueryParser

    class BrokenModels:
        def generate_content(self, **kwargs):
            raise TimeoutError("Simulated Google AI Studio network timeout")

    class BrokenClient:
        models = BrokenModels()

    parser = GeminiQueryParser(api_key="dummy-key")
    parser._client = BrokenClient()

    res = parser.parse(TextQuery(text="Quán ăn ngon cho gia đình dưới 12 phút"))
    assert res.category == POICategory.RESTAURANT
    assert res.trip_context == TripContext.LEISURE_TRIP
    assert res.max_acceptable_detour_sec == 720.0


def test_holdout_end_to_end_benchmark_evaluator_passes_on_clean_service():
    """
    Holdout Scenario H-06: End-to-end verification running InProcessRecommendationAdapter
    against ExhaustiveGroundTruthOracle on an unseen multi-candidate corridor.
    Asserts 0% LVR, 100% DRR, and passing quality gates.
    """
    import datetime
    from models.graph import GraphNode, DirectedEdge
    from models.destination import Destination
    from models.poi import POI, POICategory, OpeningHours
    from models.query import TextQuery, RecommendPOIRequest
    from services.routing_engine import EdgeExpandedRouter
    from services.query_parser import TextQueryParser
    from services.recommendation_service import RecommendationService
    from benchmark.ground_truth_oracle import ExhaustiveGroundTruthOracle
    from benchmark.evaluator import InProcessRecommendationAdapter, BatchEvaluator
    from benchmark.schemas import ScenarioArchetype, ScenarioTestCase, ScenarioTestSuite, SuiteMetadata

    router = EdgeExpandedRouter()
    c_s = Coordinate(latitude=21.000, longitude=105.800)
    c_m = Coordinate(latitude=21.000, longitude=105.815)
    c_d = Coordinate(latitude=21.000, longitude=105.830)
    router.add_node(GraphNode(node_id="S", coordinate=c_s))
    router.add_node(GraphNode(node_id="M", coordinate=c_m))
    router.add_node(GraphNode(node_id="D", coordinate=c_d))
    router.add_edge(DirectedEdge(edge_id="SM", from_node="S", to_node="M", distance_m=1500.0, travel_time_sec=90.0, bearing_deg=90.0))
    router.add_edge(DirectedEdge(edge_id="MD", from_node="M", to_node="D", distance_m=1500.0, travel_time_sec=90.0, bearing_deg=90.0))
    router.build_expanded_graph()

    poi = POI(
        place_id="H06_CAFE", name="Holdout Cafe", category=POICategory.CAFE, rating=4.8,
        polygon_centroid=c_m, access_entry=c_m, access_exit=c_m, opening_hours=OpeningHours(is_24_7=True),
    )
    req = RecommendPOIRequest(
        trip_id="H06_TRIP",
        vehicle_telemetry=VehicleTelemetry(latitude=c_s.latitude, longitude=c_s.longitude, speed_mps=15.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR),
        destination=Destination(place_id="D", name="Holdout Terminal", access_coordinate=c_d, access_node_id="D"),
        query=TextQuery(text="find coffee", category=POICategory.CAFE),
    )

    now = datetime.datetime(2026, 11, 25, 10, 0).timestamp()
    gt = ExhaustiveGroundTruthOracle(router, [poi]).evaluate_ground_truth(req, current_time_epoch=now)
    suite = ScenarioTestSuite(
        metadata=SuiteMetadata(suite_id="HOLDOUT_S6", created_at="2026-11-25", seed=1, scenario_count=1),
        scenarios=[ScenarioTestCase(
            scenario_id="H06", archetype=ScenarioArchetype.MULTI_CRITERIA_TRADEOFF,
            description="Unseen clean integration scenario", input_payload=req, ground_truth=gt,
        )],
    )
    service = RecommendationService(router=router, poi_database=[poi], query_parser=TextQueryParser)
    summary, _ = BatchEvaluator(adapter=InProcessRecommendationAdapter(service)).evaluate_suite(suite)

    assert summary.lvr_pct == 0.0
    assert summary.drr_pct == 100.0
    assert summary.passed_quality_gates is True
