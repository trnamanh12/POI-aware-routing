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
