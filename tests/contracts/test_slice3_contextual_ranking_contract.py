"""
Slice 3 Behavioral Contract Suite: Contextual Ranking, Opening Hours & Utility Scoring.
Covers REQ-RANK-001 through REQ-RANK-005 bound to public seams.
"""
import datetime
import pytest

from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.query import TextQuery, TripContext, RecommendPOIRequest
from models.route import RouteLeg, RouteTarget, LegType
from models.graph import GraphNode, DirectedEdge
from services.ranking import MultiCriteriaRanker
from services.routing_engine import EdgeExpandedRouter
from services.recommendation_service import RecommendationService


def _make_poi(
    place_id: str,
    name: str,
    rating: float = 4.5,
    brand: str | None = None,
    opening_hours: OpeningHours | None = None,
    dwell: DwellTimeProfile = DwellTimeProfile.QUICK_STOP,
    coord: Coordinate | None = None,
) -> POI:
    c = coord or Coordinate(latitude=21.0000, longitude=105.8100)
    return POI(
        place_id=place_id,
        name=name,
        category=POICategory.FUEL,
        brand=brand,
        rating=rating,
        polygon_centroid=c,
        access_entry=c,
        access_exit=c,
        opening_hours=opening_hours or OpeningHours(is_24_7=True),
        dwell_time_profile=dwell,
    )


def _make_leg(duration_sec: float, distance_m: float = 1000.0) -> RouteLeg:
    origin = Coordinate(latitude=21.0, longitude=105.8)
    return RouteLeg(
        leg_index=0,
        type=LegType.LEG_TO_WAYPOINT,
        origin=origin,
        target=RouteTarget(name="POI", latitude=21.0, longitude=105.81),
        duration_sec=duration_sec,
        distance_meters=distance_m,
        geometry_polyline="",
    )


class TestHardConstraintsContract:
    """REQ-RANK-001: Rating floor, detour ceiling, and ETA-based opening hours."""

    def test_req_rank_001_rating_floor_and_max_detour(self):
        query = TextQuery(text="fuel", min_rating=3.5, max_acceptable_detour_sec=600.0)
        leg1 = _make_leg(duration_sec=120.0)
        now = datetime.datetime(2026, 11, 25, 12, 0).timestamp()

        low_rating = _make_poi("LOW", "Low Rating", rating=3.4)
        exact_rating = _make_poi("OK", "Exact Rating", rating=3.5)

        assert not MultiCriteriaRanker.passes_hard_constraints(low_rating, leg1, 100.0, query, now)
        assert MultiCriteriaRanker.passes_hard_constraints(exact_rating, leg1, 100.0, query, now)
        assert not MultiCriteriaRanker.passes_hard_constraints(exact_rating, leg1, 601.0, query, now)

    def test_req_rank_001_opening_hours_evaluated_at_arrival_eta_not_query_time(self):
        # Currently 21:55, POI closes at 22:00, leg1 takes 600s (10 min -> ETA 22:05)
        now = datetime.datetime(2026, 11, 25, 21, 55).timestamp()
        leg1 = _make_leg(duration_sec=600.0)
        query = TextQuery(text="fuel", min_rating=3.0, max_acceptable_detour_sec=900.0)
        closing_soon = _make_poi(
            "CLOSING", "Closing at 22:00",
            opening_hours=OpeningHours(open_hour=6.0, close_hour=22.0, is_24_7=False),
        )
        assert not MultiCriteriaRanker.passes_hard_constraints(
            closing_soon, leg1, detour_sec=120.0, query=query, current_time_sec=now
        ), "POI open at query time (21:55) but closed at ETA (22:05) MUST be rejected!"

    def test_req_rank_001_overnight_opening_hours_wrap_midnight(self):
        overnight = OpeningHours(open_hour=18.0, close_hour=2.0, is_24_7=False)
        assert overnight.is_open_at_hour(23.5) is True
        assert overnight.is_open_at_hour(1.5) is True
        assert overnight.is_open_at_hour(12.0) is False


class TestContextWeightsAndUtilityContract:
    """REQ-RANK-002 & REQ-RANK-003: Context weight adaptation, utility formula, and tie-breaking."""

    def test_req_rank_002_context_weights_adapt_decision(self):
        # Candidate A: Fast detour (60s -> S_detour=90), baseline rating (3.5 -> S_qual=70)
        # Candidate B: Moderate detour (240s -> S_detour=60), stellar rating (5.0 -> S_qual=100)
        poi_fast = _make_poi("FAST", "Fast Stop", rating=3.5, dwell=DwellTimeProfile.QUICK_STOP)
        poi_quality = _make_poi("QUAL", "Quality Stop", rating=5.0, dwell=DwellTimeProfile.QUICK_STOP)
        leg1, leg2 = _make_leg(100.0), _make_leg(100.0)

        rush_query = TextQuery(text="quick fuel", trip_context=TripContext.COMMUTE_RUSH_HOUR)
        ev_fast_rush = MultiCriteriaRanker.score_candidate(poi_fast, leg1, leg2, 60.0, 500.0, rush_query)
        ev_qual_rush = MultiCriteriaRanker.score_candidate(poi_quality, leg1, leg2, 240.0, 2000.0, rush_query)
        assert ev_fast_rush.utility_score > ev_qual_rush.utility_score

        leisure_query = TextQuery(text="nice stop", trip_context=TripContext.LEISURE_TRIP)
        ev_fast_leisure = MultiCriteriaRanker.score_candidate(poi_fast, leg1, leg2, 60.0, 500.0, leisure_query)
        ev_qual_leisure = MultiCriteriaRanker.score_candidate(poi_quality, leg1, leg2, 240.0, 2000.0, leisure_query)
        assert ev_qual_leisure.utility_score > ev_fast_leisure.utility_score

    def test_req_rank_003_tie_breaker_prefers_lower_detour_on_equal_utility(self):
        poi_a = _make_poi("A", "Shorter Detour", rating=4.0)
        poi_b = _make_poi("B", "Longer Detour", rating=4.0)
        leg = _make_leg(100.0)
        # Equal utility_score (0.0 detour score vs artificially matched utility), different detours
        ev_long = MultiCriteriaRanker.score_candidate(poi_b, leg, leg, 700.0, 5000.0, TextQuery(text="fuel"))
        ev_short = MultiCriteriaRanker.score_candidate(poi_a, leg, leg, 650.0, 4500.0, TextQuery(text="fuel"))
        # Both have detour > 600s -> S_detour = 0, S_quality = 80, S_brand = 0 => identical utility_score!
        assert ev_long.utility_score == ev_short.utility_score
        ranked = MultiCriteriaRanker.rank_candidates([ev_long, ev_short])
        assert ranked[0].poi.place_id == "A"


class TestRecommendationServiceEndToEndContract:
    """REQ-RANK-004 & REQ-RANK-005: End-to-end recommendation orchestration & destination integrity."""

    def test_req_rank_004_no_candidates_returns_clean_status(self):
        router = EdgeExpandedRouter()
        router.add_node(GraphNode(node_id="S", coordinate=Coordinate(latitude=21.000, longitude=105.800)))
        router.add_node(GraphNode(node_id="D", coordinate=Coordinate(latitude=21.000, longitude=105.820)))
        router.add_edge(DirectedEdge(
            edge_id="SD", from_node="S", to_node="D", distance_m=2000.0, travel_time_sec=120.0, bearing_deg=90.0
        ))
        router.build_expanded_graph()

        service = RecommendationService(router=router, poi_database=[])
        req = RecommendPOIRequest(
            trip_id="TRIP_EMPTY",
            vehicle_telemetry=VehicleTelemetry(
                latitude=21.000, longitude=105.800, speed_mps=15.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR
            ),
            destination=Destination(
                place_id="D", name="Final Dest", access_coordinate=Coordinate(latitude=21.000, longitude=105.820), access_node_id="D"
            ),
            query=TextQuery(text="find gas station", category=POICategory.FUEL),
        )
        resp = service.recommend(req)
        assert resp.status == "NO_CANDIDATE_FOUND"
        assert resp.selected_poi is None
        assert resp.navigation_plan is None

    def test_req_rank_005_recommendation_preserves_terminal_destination(self):
        router = EdgeExpandedRouter()
        router.add_node(GraphNode(node_id="S", coordinate=Coordinate(latitude=21.000, longitude=105.800)))
        router.add_node(GraphNode(node_id="M", coordinate=Coordinate(latitude=21.000, longitude=105.810)))
        router.add_node(GraphNode(node_id="D", coordinate=Coordinate(latitude=21.000, longitude=105.820)))
        router.add_edge(DirectedEdge(
            edge_id="SM", from_node="S", to_node="M", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0
        ))
        router.add_edge(DirectedEdge(
            edge_id="MD", from_node="M", to_node="D", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0
        ))
        router.build_expanded_graph()

        poi = _make_poi(
            "FUEL_M", "Midpoint Fuel", rating=4.7,
            coord=Coordinate(latitude=21.000, longitude=105.810),
        )
        service = RecommendationService(router=router, poi_database=[poi])
        req = RecommendPOIRequest(
            trip_id="TRIP_OK",
            vehicle_telemetry=VehicleTelemetry(
                latitude=21.000, longitude=105.800, speed_mps=15.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR
            ),
            destination=Destination(
                place_id="D", name="Ecopark Terminal", access_coordinate=Coordinate(latitude=21.000, longitude=105.820), access_node_id="D"
            ),
            query=TextQuery(text="gas station", category=POICategory.FUEL),
        )
        resp = service.recommend(req)
        assert resp.status == "SUCCESS"
        assert resp.selected_poi is not None and resp.selected_poi.place_id == "FUEL_M"
        assert resp.navigation_plan is not None
        assert resp.navigation_plan.terminal_destination_intact is True
        assert resp.navigation_plan.legs[-1].target.name == "Ecopark Terminal"
