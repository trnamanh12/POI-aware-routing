import pytest
import time
from fastapi.testclient import TestClient

from main import app
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.query import RecommendPOIRequest, TextQuery, TripContext
from models.route import LegType
from services.osm_pbf_loader import OSMPBFLoader
from services.recommendation_service import RecommendationService
from services.spatial_corridor import compute_lookahead_distance


@pytest.fixture(scope="module")
def osm_resources():
    """Loads and caches the real OSM corridor and builds expanded graph."""
    router, pois, _ = OSMPBFLoader.load_corridor()
    router.build_expanded_graph()
    service = RecommendationService(router=router, poi_database=pois, h3_resolution=8, k_rings=3)
    return router, pois, service


def test_technopark_real_query_parsing(osm_resources):
    """
    Verifies that the Gemini/NLU parser extracts the correct intent
    from driver's real voice command in Vietnamese.
    """
    _, _, service = osm_resources
    raw_query = TextQuery(text="Tôi muốn tìm một quán ăn tiện đường khi đi được 2km")
    parsed = service.query_parser.parse(raw_query)

    assert parsed.category.value == "restaurant", f"Expected restaurant, got {parsed.category}"
    assert parsed.max_acceptable_detour_sec is not None
    assert parsed.max_acceptable_detour_sec > 0


def test_technopark_at_2km_kinematic_boundary(osm_resources):
    """
    Verifies kinematic horizon d_min calculation at 2km mark.
    At 50 km/h (13.89 m/s), d_min enforces reaction and comfortable deceleration distance:
    d_min = v_t * t_react + v_t^2 / (2 * a_decel) = 13.89 * 2.0 + 13.89^2 / 5.0 = 66.37 m
    """
    speed_mps = 13.89  # 50 km/h
    d_min = compute_lookahead_distance(speed_mps)

    assert pytest.approx(d_min, rel=1e-2) == 66.37
    # With highway maneuver buffer (t_react=2.0s, maneuver=3.0s)
    d_min_highway = compute_lookahead_distance(speed_mps, highway_maneuver_sec=3.0)
    assert pytest.approx(d_min_highway, rel=1e-2) == 108.04


def test_technopark_to_ecopark_in_route_recommendation(osm_resources):
    """
    Real test case: Driving from TechnoPark Tower, Vinhomes Ocean Park to Ecopark (20.9736676, 105.9267823).
    At the 2km milestone, driver queries for a restaurant.
    Verifies:
      1. Recommendation status is SUCCESS.
      2. Selected POI is in 'restaurant' category with detour < threshold.
      3. Destination Integrity Invariant: Final leg target strictly matches destination D (20.9736676, 105.9267823).
      4. Additive ETA: total duration equals sum of leg durations.
    """
    _, _, service = osm_resources

    # 1. Starting point: TechnoPark Tower (20.9887586, 105.9420271)
    # 2. Telemetry at 2km milestone along physical road:
    telemetry = VehicleTelemetry(
        latitude=21.0112784,
        longitude=105.9441282,
        speed_mps=13.89,
        heading_deg=38.2,
        vehicle_profile=VehicleProfile.CAR,
        timestamp=time.time()
    )

    # 3. Destination: Ecopark (20.9736676, 105.9267823)
    destination = Destination(
        place_id="DEST_ECOPARK_PHUNGCONG",
        name="Ecopark Phụng Công",
        access_coordinate=Coordinate(latitude=20.9736676, longitude=105.9267823)
    )

    # 4. Request
    request = RecommendPOIRequest(
        trip_id="TRIP_OSM_TECHNOPARK_ECOPARK_01",
        vehicle_telemetry=telemetry,
        destination=destination,
        query=TextQuery(
            text="Tôi muốn tìm một quán ăn tiện đường khi đi được 2km, lệch tối đa 15 phút",
            min_rating=3.5,
            max_acceptable_detour_sec=900.0
        )
    )

    # 5. Execute recommendation
    response = service.recommend(request)

    assert response.status == "SUCCESS", f"Expected SUCCESS, got {response.status}"
    assert response.selected_poi is not None, "A POI must be selected"
    assert response.navigation_plan is not None, "Navigation plan must be generated"

    plan = response.navigation_plan

    # Verify Terminal Invariant: Terminal node must be strictly destination D
    assert plan.terminal_destination_intact is True
    assert len(plan.legs) == 2, "Expected 2 legs (Leg 1 to POI, Leg 2 to Destination)"

    leg1 = plan.legs[0]
    leg2 = plan.legs[1]

    # Leg 1: Current Vehicle -> Selected POI entry
    assert leg1.type == LegType.LEG_TO_WAYPOINT
    assert leg1.target.name == response.selected_poi.name
    assert leg1.target.latitude == response.selected_poi.access_entry.latitude
    assert leg1.target.longitude == response.selected_poi.access_entry.longitude

    # Leg 2: POI exit -> Terminal Destination
    assert leg2.type == LegType.LEG_TO_FINAL_DESTINATION
    assert leg2.target.name == destination.name
    assert pytest.approx(leg2.target.latitude, abs=1e-5) == destination.access_coordinate.latitude
    assert pytest.approx(leg2.target.longitude, abs=1e-5) == destination.access_coordinate.longitude

    # Additive ETA & Distance Check
    assert round(plan.total_duration_sec, 1) == round(leg1.duration_sec + leg2.duration_sec, 1)
    assert round(plan.total_distance_meters, 1) == round(leg1.distance_meters + leg2.distance_meters, 1)

    # Detour constraint check
    assert response.selected_poi.detour_seconds <= 900.0

    # Notification check
    assert response.selected_poi.name in response.text_notification
    assert destination.name in response.text_notification


def test_technopark_api_http_endpoint():
    """
    Verifies the end-to-end HTTP REST endpoint /api/v1/recommend with the Technopark scenario.
    """
    client = TestClient(app)

    payload = {
        "trip_id": "TRIP_OSM_TECHNOPARK_HTTP_TEST",
        "vehicle_telemetry": {
            "latitude": 21.0112784,
            "longitude": 105.9441282,
            "speed_mps": 13.89,
            "heading_deg": 38.2,
            "vehicle_profile": "car"
        },
        "destination": {
            "place_id": "DEST_ECOPARK_PHUNGCONG",
            "name": "Ecopark Phụng Công",
            "access_coordinate": {
                "latitude": 20.9736676,
                "longitude": 105.9267823
            }
        },
        "query": {
            "text": "Tôi muốn tìm một quán ăn tiện đường khi đi được 2km, lệch tối đa 15 phút",
            "max_acceptable_detour_sec": 900.0
        }
    }

    res = client.post("/api/v1/recommend", json=payload)
    assert res.status_code == 200

    data = res.json()
    assert data["status"] == "SUCCESS"
    assert data["selected_poi"] is not None
    assert data["navigation_plan"]["terminal_destination_intact"] is True
    assert len(data["navigation_plan"]["legs"]) == 2
    assert "Ecopark Phụng Công" in data["text_notification"]
