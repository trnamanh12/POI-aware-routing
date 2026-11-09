import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.poi import POI, POICategory, OpeningHours
from models.destination import Destination
from models.query import RecommendPOIRequest, TextQuery
from services.recommendation_service import RecommendationService


def test_access_point_snapping(hanoi_network):
    """
    TC-04: Physical Access Point Snapping vs Polygon Centroid.
    Verify that route vertices strictly snap to drivable gate/parking access nodes
    (access_entry, access_coordinate) and NEVER to geometric polygon centroids.
    """
    router, pois, destination = hanoi_network
    service = RecommendationService(router=router, poi_database=pois)

    # VinUniversity destination has distinct centroid vs physical entry gate:
    # Centroid: (20.98500, 105.94600) - inside campus grounds
    # Access Gate: (20.98560, 105.94500) - physical drivable gate on road network
    assert destination.polygon_centroid is not None
    centroid_dist_to_gate = destination.polygon_centroid.haversine_distance_m(
        destination.access_coordinate
    )
    assert centroid_dist_to_gate > 50.0, "Centroid and access gate must be physically separated"

    request = RecommendPOIRequest(
        trip_id="trip_test_snapping",
        vehicle_telemetry=VehicleTelemetry(
            latitude=21.01234,
            longitude=105.82115,
            speed_mps=16.67,
            heading_deg=80.0,
            vehicle_profile=VehicleProfile.CAR
        ),
        destination=destination,
        query=TextQuery(text="cây xăng Petrolimex")
    )

    response = service.recommend(request)
    assert response.status == "SUCCESS"
    plan = response.navigation_plan
    assert plan is not None

    final_leg = plan.legs[-1]

    # Verify Final Destination Snapping:
    # Must match access_coordinate exactly
    assert final_leg.target.latitude == destination.access_coordinate.latitude
    assert final_leg.target.longitude == destination.access_coordinate.longitude

    # Must NOT match polygon centroid
    assert final_leg.target.latitude != destination.polygon_centroid.latitude
    assert final_leg.target.longitude != destination.polygon_centroid.longitude

    # Verify POI Waypoint Snapping:
    waypoint_leg = plan.legs[0]
    selected_poi = response.selected_poi
    assert waypoint_leg.target.latitude == selected_poi.access_entry.latitude
    assert waypoint_leg.target.longitude == selected_poi.access_entry.longitude
    assert waypoint_leg.target.latitude != pois[0].polygon_centroid.latitude
