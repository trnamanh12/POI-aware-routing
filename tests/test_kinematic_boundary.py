import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from services.spatial_corridor import SpatialCorridorFilter, compute_lookahead_distance, angular_difference_deg


def test_lookahead_kinematic_boundary():
    """
    TC-02: Look-ahead Kinematic Boundary.
    Validate that an en-route vehicle at 80 km/h never receives recommendations closer than d_min ~ 650m
    (with highway exit maneuver horizon), and that the kinematic formula:
    d_min = v_t * t_react + (v_t^2) / (2 * a_decel)
    and bearing alignment (|heading - bearing| <= 90 deg) strictly prune non-maneuverable POIs.
    """
    speed_80kmh_mps = 80.0 / 3.6  # 22.222 m/s
    t_react = 2.0
    a_decel = 2.5

    # 1. Base kinematic braking & perception formula
    d_min_base = compute_lookahead_distance(speed_80kmh_mps, t_react=t_react, a_decel=a_decel)
    # v * t_react = 44.44m, v^2 / (2a) = 98.77m => ~143.2m
    assert 143.0 <= d_min_base <= 144.0

    # 2. Highway corridor maneuver horizon: advance lane change + deceleration buffer (~22.8s) => ~650m
    d_min_highway = compute_lookahead_distance(
        speed_80kmh_mps,
        t_react=t_react,
        a_decel=a_decel,
        highway_maneuver_sec=22.8
    )
    assert 640.0 <= d_min_highway <= 660.0, f"Expected d_min ~ 650m, got {d_min_highway}"

    # Vehicle at N_START traveling East (heading = 90 deg)
    c_start = Coordinate(latitude=21.01234, longitude=105.82115)
    telemetry = VehicleTelemetry(
        latitude=c_start.latitude,
        longitude=c_start.longitude,
        speed_mps=speed_80kmh_mps,
        heading_deg=90.0,
        vehicle_profile=VehicleProfile.CAR
    )

    corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=2)

    # Candidate 1: Too close on highway (< 650m ahead, e.g. 300m East)
    # 0.0027 degrees longitude at lat 21 is ~280m
    poi_too_close = POI(
        place_id="POI_TOO_CLOSE",
        name="Gas Station Too Close",
        category=POICategory.FUEL,
        rating=4.5,
        polygon_centroid=Coordinate(latitude=21.01234, longitude=105.82390),
        access_entry=Coordinate(latitude=21.01234, longitude=105.82390),
        access_exit=Coordinate(latitude=21.01234, longitude=105.82390),
        opening_hours=OpeningHours(is_24_7=True),
    )

    # Candidate 2: Sufficient look-ahead distance (1500m ahead)
    # 0.0145 degrees longitude is ~1500m East
    poi_valid_ahead = POI(
        place_id="POI_VALID_AHEAD",
        name="Gas Station Valid Ahead",
        category=POICategory.FUEL,
        rating=4.5,
        polygon_centroid=Coordinate(latitude=21.01234, longitude=105.83565),
        access_entry=Coordinate(latitude=21.01234, longitude=105.83565),
        access_exit=Coordinate(latitude=21.01234, longitude=105.83565),
        opening_hours=OpeningHours(is_24_7=True),
    )

    # Candidate 3: POI behind vehicle (heading 90 deg East, POI is 500m West, bearing 270 deg)
    poi_behind = POI(
        place_id="POI_BEHIND",
        name="Gas Station Behind",
        category=POICategory.FUEL,
        rating=4.5,
        polygon_centroid=Coordinate(latitude=21.01234, longitude=105.81600),
        access_entry=Coordinate(latitude=21.01234, longitude=105.81600),
        access_exit=Coordinate(latitude=21.01234, longitude=105.81600),
        opening_hours=OpeningHours(is_24_7=True),
    )

    # Test Candidate 1 fails highway d_min ~ 650m threshold
    assert not corridor_filter.evaluate_kinematic_feasibility(
        telemetry, poi_too_close, d_min=d_min_highway
    ), "Candidate closer than d_min ~ 650m must be pruned!"

    # Test Candidate 2 passes kinematic check
    assert corridor_filter.evaluate_kinematic_feasibility(
        telemetry, poi_valid_ahead, d_min=d_min_highway
    ), "Candidate beyond d_min with matching bearing must pass!"

    # Test Candidate 3 fails bearing check (|heading - bearing| > 90 deg)
    bearing_behind = c_start.bearing_to(poi_behind.access_entry)
    assert angular_difference_deg(telemetry.heading_deg, bearing_behind) > 90.0
    assert not corridor_filter.evaluate_kinematic_feasibility(
        telemetry, poi_behind, d_min=d_min_base
    ), "Candidate behind vehicle (> 90 deg bearing offset) must be pruned!"
