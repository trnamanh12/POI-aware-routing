import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.query import RecommendPOIRequest, TextQuery, TripContext
from models.destination import Destination
from models.route import LegType
from services.recommendation_service import RecommendationService


def test_destination_integrity_on_insertion(hanoi_network):
    """
    TC-01: Destination Integrity on Insertion.
    Verify that injecting waypoints preserves D as the terminal node and updates total ETA additively.
    Terminal Invariant: For trip waypoint list W = [w_0 = C_t, w_1, ..., w_k], w_k == D must hold.
    """
    router, pois, destination = hanoi_network
    service = RecommendationService(router=router, poi_database=pois)

    request = RecommendPOIRequest(
        trip_id="trip_hn_8941",
        vehicle_telemetry=VehicleTelemetry(
            latitude=21.01234,
            longitude=105.82115,
            speed_mps=16.67,
            heading_deg=80.0,
            vehicle_profile=VehicleProfile.CAR
        ),
        destination=destination,
        query=TextQuery(
            text="tìm cây xăng Petrolimex tiện đường nhất",
            preferred_brands=["Petrolimex"],
            trip_context=TripContext.COMMUTE_RUSH_HOUR
        )
    )

    response = service.recommend(request)

    assert response.status == "SUCCESS", f"Expected SUCCESS, got {response.status}"
    assert response.selected_poi is not None
    assert response.navigation_plan is not None

    plan = response.navigation_plan
    # Terminal Invariant Check
    assert plan.terminal_destination_intact is True
    assert len(plan.legs) == 2, "Expected 2 legs (Leg 1 to POI, Leg 2 to Destination)"

    leg1 = plan.legs[0]
    leg2 = plan.legs[1]

    # Leg 1: C_t -> POI
    assert leg1.type == LegType.LEG_TO_WAYPOINT
    assert leg1.target.name == response.selected_poi.name
    assert leg1.target.latitude == response.selected_poi.access_entry.latitude
    assert leg1.target.longitude == response.selected_poi.access_entry.longitude

    # Leg 2: POI -> Final Destination D
    assert leg2.type == LegType.LEG_TO_FINAL_DESTINATION
    assert leg2.target.name == destination.name
    assert leg2.target.latitude == destination.access_coordinate.latitude
    assert leg2.target.longitude == destination.access_coordinate.longitude

    # Additive ETA check: total duration must equal sum of legs
    assert round(plan.total_duration_sec, 1) == round(leg1.duration_sec + leg2.duration_sec, 1)
    assert round(plan.total_distance_meters, 1) == round(leg1.distance_meters + leg2.distance_meters, 1)

    # Text notification includes confirmation of both POI and final destination
    assert response.selected_poi.name in response.text_notification
    assert destination.name in response.text_notification
