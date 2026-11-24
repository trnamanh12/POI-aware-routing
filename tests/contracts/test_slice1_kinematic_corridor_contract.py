"""
Slice 1 Behavioral Contract Tests: Kinematic Look-ahead Horizon and Spatial Corridor Filter.

Validates the contracts specified in README.md Section 2.1:
  - Kinematic lookahead distance:
      d_min = v_t * (t_react + highway_maneuver_sec) + (v_t^2) / (2 * a_decel)
      where default t_react = 2.0 s, a_decel = 2.5 m/s^2.
  - Pruning condition 1: distance to POI < d_min must prune candidate.
  - Pruning condition 2: angular offset |heading - bearing_to_poi| > 90 deg must prune candidate.
  - Zero velocity invariant: when v_t <= 0.0, d_min is 0.0 (no crash/ZeroDivisionError),
    and bearing filtering must still reject POIs behind the vehicle heading.
  - Corridor expansion: H3 k-rings buffer along route polyline.

Requirements Covered:
  - REQ-KINE-001: Mathematical accuracy of compute_lookahead_distance at 0, 50, 80, 120 km/h.
  - REQ-KINE-002: Zero and negative speed stability (poison input check: speed_mps <= 0 returns 0.0).
  - REQ-KINE-003: Bearing pruning (|heading - bearing| > 90 deg prunes, <= 90 deg permits).
  - REQ-KINE-004: Boundary threshold exactness (distance = d_min - 1m rejected, d_min + 1m accepted).
  - REQ-KINE-005: End-to-end filter_candidates pruning out-of-corridor and unfeasible POIs.
"""
from __future__ import annotations
import math
from typing import List
import pytest

from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.poi import POI, POICategory, OpeningHours, DwellTimeProfile
from services.spatial_corridor import (
    SpatialCorridorFilter,
    compute_lookahead_distance,
    angular_difference_deg,
)


# ============================================================================
# Helpers & Fixtures
# ============================================================================

def make_test_poi(
    place_id: str,
    name: str,
    entry_coord: Coordinate,
    category: POICategory = POICategory.FUEL,
    rating: float = 4.5,
    centroid_coord: Coordinate | None = None,
) -> POI:
    """Creates a standard POI fixture anchored at the given access entry coordinate."""
    access_coord = entry_coord
    poly_centroid = centroid_coord if centroid_coord is not None else entry_coord
    return POI(
        place_id=place_id,
        name=name,
        category=category,
        rating=rating,
        polygon_centroid=poly_centroid,
        access_entry=access_coord,
        access_exit=access_coord,
        opening_hours=OpeningHours(is_24_7=True),
        dwell_time_profile=DwellTimeProfile.QUICK_STOP,
    )


# ============================================================================
# REQ-KINE-001: Mathematical Accuracy of compute_lookahead_distance
# ============================================================================

class TestKinematicLookaheadMathContract:
    """
    Contract tests verifying mathematical accuracy of compute_lookahead_distance.
    Formula: d_min = v_t * (t_react + highway_maneuver_sec) + (v_t^2) / (2 * a_decel)
    """

    def test_req_kine_001_stationary_zero_kmh(self):
        """
        [REQ-KINE-001.1] Stationary vehicle (0 km/h)
        Given: speed_mps = 0.0 m/s
        When: compute_lookahead_distance is invoked with default reaction and decel
        Then: d_min SHALL equal exactly 0.0 meters.
        """
        speed_mps = 0.0
        d_min = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5)
        assert d_min == 0.0

    def test_req_kine_001_city_speed_50_kmh(self):
        """
        [REQ-KINE-001.2] City driving speed (50 km/h)
        Given: vehicle speed 50 km/h (13.8888... m/s), t_react = 2.0 s, a_decel = 2.5 m/s^2
        When: compute_lookahead_distance is evaluated without highway maneuver buffer
        Then: reaction distance = (50/3.6)*2 = 27.78m, braking = (50/3.6)^2 / 5.0 = 38.58m
              d_min SHALL equal 66.36m (+/- 0.05m tolerance).
        """
        speed_mps = 50.0 / 3.6
        d_min = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5, highway_maneuver_sec=0.0)
        expected = (50.0 / 3.6) * 2.0 + ((50.0 / 3.6) ** 2) / (2.0 * 2.5)
        assert pytest.approx(d_min, abs=0.05) == expected
        assert pytest.approx(d_min, abs=0.05) == 66.36

    def test_req_kine_001_city_speed_with_maneuver_buffer(self):
        """
        [REQ-KINE-001.3] City speed with 3.0s maneuver buffer
        Given: speed 50 km/h (approx 13.89 m/s) and highway_maneuver_sec = 3.0 s
        When: compute_lookahead_distance is evaluated
        Then: reaction+maneuver = 13.89 * 5.0 = 69.45m, braking = 38.59m
              d_min SHALL equal 108.04m (+/- 0.05m).
        """
        speed_mps = 13.89
        d_min = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5, highway_maneuver_sec=3.0)
        expected = 13.89 * (2.0 + 3.0) + (13.89 ** 2) / (2.0 * 2.5)
        assert pytest.approx(d_min, abs=0.05) == expected
        assert pytest.approx(d_min, abs=0.05) == 108.04

    def test_req_kine_001_highway_speed_80_kmh(self):
        """
        [REQ-KINE-001.4] Highway speed (80 km/h)
        Given: vehicle speed 80 km/h (22.222... m/s), t_react = 2.0 s, a_decel = 2.5 m/s^2
        When: compute_lookahead_distance is evaluated
        Then: reaction distance = 44.44m, braking distance = 98.77m
              d_min SHALL equal ~143.21m (+/- 0.05m).
              When highway_maneuver_sec = 22.8 s is added:
              d_min SHALL equal ~649.88m (matching ~650m exit maneuver horizon).
        """
        speed_mps = 80.0 / 3.6
        d_min_base = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5, highway_maneuver_sec=0.0)
        expected_base = (80.0 / 3.6) * 2.0 + ((80.0 / 3.6) ** 2) / (2.0 * 2.5)
        assert pytest.approx(d_min_base, abs=0.05) == expected_base
        assert pytest.approx(d_min_base, abs=0.05) == 143.21

        d_min_highway = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5, highway_maneuver_sec=22.8)
        expected_highway = (80.0 / 3.6) * (2.0 + 22.8) + ((80.0 / 3.6) ** 2) / (2.0 * 2.5)
        assert pytest.approx(d_min_highway, abs=0.05) == expected_highway
        assert 649.0 <= d_min_highway <= 651.0

    def test_req_kine_001_expressway_speed_120_kmh(self):
        """
        [REQ-KINE-001.5] Expressway speed (120 km/h)
        Given: vehicle speed 120 km/h (33.333... m/s), t_react = 2.0 s, a_decel = 2.5 m/s^2
        When: compute_lookahead_distance is evaluated
        Then: reaction distance = 66.67m, braking distance = 222.22m
              d_min SHALL equal ~288.89m (+/- 0.05m).
        """
        speed_mps = 120.0 / 3.6
        d_min = compute_lookahead_distance(speed_mps, t_react=2.0, a_decel=2.5, highway_maneuver_sec=0.0)
        expected = (120.0 / 3.6) * 2.0 + ((120.0 / 3.6) ** 2) / (2.0 * 2.5)
        assert pytest.approx(d_min, abs=0.05) == expected
        assert pytest.approx(d_min, abs=0.05) == 288.89


# ============================================================================
# REQ-KINE-002: Zero and Negative Speed Stability (Poison Input Check)
# ============================================================================

class TestZeroAndNegativeSpeedStabilityContract:
    """
    Contract tests verifying zero and negative velocity edge cases (poison input checks).
    Invariants:
      - speed_mps <= 0.0 must return 0.0 without crash, division-by-zero, or panic.
      - At zero speed, d_min is 0.0, but bearing filtering must still reject POIs behind the vehicle.
    """

    @pytest.mark.parametrize("poison_speed", [0.0, -0.0, -0.1, -1.0, -15.0, -100.0])
    def test_req_kine_002_poison_speed_returns_zero(self, poison_speed: float):
        """
        [REQ-KINE-002.1] Poison input check: non-positive velocity values
        Given: speed_mps <= 0.0 (stationary or malformed/reverse negative telemetry)
        When: compute_lookahead_distance is evaluated
        Then: It SHALL return 0.0 without throwing ZeroDivisionError, ValueError, or returning negative distances.
        """
        d_min = compute_lookahead_distance(poison_speed)
        assert d_min == 0.0

    def test_req_kine_002_stationary_vehicle_evaluates_bearing_correctly(self):
        """
        [REQ-KINE-002.2] Stationary vehicle kinematic feasibility
        Given: stationary vehicle at (21.0, 105.0) with speed_mps = 0.0 and heading = 0.0 deg (North)
               d_min is 0.0 meters.
        When: evaluating a POI ahead (bearing 0 deg) vs a POI behind (bearing 180 deg)
        Then: The POI ahead SHALL be permitted (distance >= 0.0 and bearing offset <= 90 deg).
              The POI behind SHALL be REJECTED (bearing offset = 180 deg > 90 deg).
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        telemetry = VehicleTelemetry(
            latitude=21.0,
            longitude=105.0,
            speed_mps=0.0,
            heading_deg=0.0,
            vehicle_profile=VehicleProfile.CAR,
        )
        d_min = compute_lookahead_distance(telemetry.speed_mps)
        assert d_min == 0.0

        # POI directly North (ahead of heading 0 deg)
        poi_ahead = make_test_poi(
            place_id="POI_AHEAD_NORTH",
            name="North Coffee",
            entry_coord=Coordinate(latitude=21.01, longitude=105.0),
        )
        # POI directly South (behind heading 0 deg)
        poi_behind = make_test_poi(
            place_id="POI_BEHIND_SOUTH",
            name="South Fuel",
            entry_coord=Coordinate(latitude=20.99, longitude=105.0),
        )

        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_ahead, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_behind, d_min=d_min) is False


# ============================================================================
# REQ-KINE-003: Bearing Pruning (|heading - bearing| > 90 deg prunes)
# ============================================================================

class TestBearingPruningContract:
    """
    Contract tests verifying angular offset calculations and bearing pruning.
    Invariant: |heading - bearing_to_poi| > 90 deg MUST prune candidate.
               |heading - bearing_to_poi| <= 90 deg MUST permit candidate (if distance >= d_min).
    """

    @pytest.mark.parametrize(
        "angle1, angle2, expected_diff",
        [
            (0.0, 0.0, 0.0),
            (45.0, 45.0, 0.0),
            (0.0, 45.0, 45.0),
            (45.0, 0.0, 45.0),
            (10.0, 350.0, 20.0),      # Wrap-around across 0/360
            (350.0, 10.0, 20.0),      # Wrap-around across 0/360
            (5.0, 355.0, 10.0),
            (355.0, 5.0, 10.0),
            (90.0, 270.0, 180.0),     # Opposing headings
            (0.0, 180.0, 180.0),
            (180.0, 0.0, 180.0),
            (90.0, 180.0, 90.0),      # Exact 90 deg right-angle
            (180.0, 90.0, 90.0),
            (270.0, 0.0, 90.0),
        ],
    )
    def test_req_kine_003_angular_difference_symmetry_and_wrap(
        self, angle1: float, angle2: float, expected_diff: float
    ):
        """
        [REQ-KINE-003.1] Public function angular_difference_deg correctness
        Given: two angles in degrees [0, 360)
        When: angular_difference_deg is calculated
        Then: The result SHALL equal the minimal angular distance in [0, 180] degrees.
        """
        diff = angular_difference_deg(angle1, angle2)
        assert pytest.approx(diff, abs=1e-4) == expected_diff

    def test_req_kine_003_angular_difference_boundary_infinitesimals(self):
        """
        [REQ-KINE-003.2] Exact boundary offset infinitesimals
        Given: base angle 90 deg and test angles at 179.99 deg vs 180.01 deg
        When: angular_difference_deg is calculated
        Then: 179.99 deg SHALL yield < 90.0 deg (permitted region),
              180.01 deg SHALL yield > 90.0 deg (pruned region).
        """
        diff_under = angular_difference_deg(90.0, 179.99)
        diff_over = angular_difference_deg(90.0, 180.01)
        assert diff_under < 90.0
        assert diff_over > 90.0

    def test_req_kine_003_evaluate_kinematic_feasibility_bearing_threshold(self):
        """
        [REQ-KINE-003.3] Kinematic feasibility bearing gate
        Given: vehicle at (21.0, 105.0) moving East (heading = 90.0 deg)
               d_min = 100.0m
        When: evaluating candidate POIs placed at distance 500m across all quadrants
        Then: Candidates in the forward semicircle (offset <= 90 deg) SHALL return True.
              Candidates in the backward semicircle (offset > 90 deg) SHALL return False.
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        telemetry = VehicleTelemetry(
            latitude=21.0,
            longitude=105.0,
            speed_mps=15.0,
            heading_deg=90.0,  # East
            vehicle_profile=VehicleProfile.CAR,
        )
        d_min = 100.0

        # POI East (bearing = 90.0, offset = 0 deg) -> True
        poi_east = make_test_poi("P_E", "East POI", Coordinate(latitude=21.0, longitude=105.01))
        # POI North (bearing = 0.0, offset = 90.0 deg exactly) -> True (boundary inclusion)
        poi_north_exact_90 = make_test_poi("P_N_90", "North 90deg POI", Coordinate(latitude=21.01, longitude=105.0))
        # POI South (bearing = 180.0, offset = 90.0 deg exactly) -> True (boundary inclusion)
        poi_south_exact_90 = make_test_poi("P_S_90", "South 90deg POI", Coordinate(latitude=20.99, longitude=105.0))
        # POI North-East (bearing ~ 45 deg, offset ~ 45 deg) -> True
        poi_ne = make_test_poi("P_NE", "NorthEast POI", Coordinate(latitude=21.01, longitude=105.01))
        # POI South-East (bearing ~ 135 deg, offset ~ 45 deg) -> True
        poi_se = make_test_poi("P_SE", "SouthEast POI", Coordinate(latitude=20.99, longitude=105.01))
        # POI West (bearing = 270.0, offset = 180 deg) -> False
        poi_west = make_test_poi("P_W", "West POI", Coordinate(latitude=21.0, longitude=104.99))
        # POI North-West (bearing ~ 315 deg, offset ~ 135 deg) -> False
        poi_nw = make_test_poi("P_NW", "NorthWest POI", Coordinate(latitude=21.01, longitude=104.99))
        # POI South-West (bearing ~ 225 deg, offset ~ 135 deg) -> False
        poi_sw = make_test_poi("P_SW", "SouthWest POI", Coordinate(latitude=20.99, longitude=104.99))

        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_east, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_north_exact_90, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_south_exact_90, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_ne, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_se, d_min=d_min) is True
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_west, d_min=d_min) is False
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_nw, d_min=d_min) is False
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_sw, d_min=d_min) is False


# ============================================================================
# REQ-KINE-004: Boundary Threshold Exactness (d_min - 1m vs d_min + 1m)
# ============================================================================

class TestBoundaryThresholdExactnessContract:
    """
    Contract tests verifying boundary threshold exactness.
    Invariant:
      - distance < d_min must prune candidate (evaluate_kinematic_feasibility returns False).
      - distance >= d_min with valid bearing must permit candidate (evaluate_kinematic_feasibility returns True).
    """

    def test_req_kine_004_road_distance_exact_thresholds(self):
        """
        [REQ-KINE-004.1] Exact distance threshold when road_distance_m is supplied
        Given: d_min = 250.0m and a forward-aligned POI
        When: road_distance_m is evaluated at 249.0m (d_min - 1m) vs 251.0m (d_min + 1m)
        Then: 249.0m SHALL return False (pruned).
              250.0m SHALL return True (exact boundary).
              251.0m SHALL return True (permitted).
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        telemetry = VehicleTelemetry(
            latitude=21.0,
            longitude=105.0,
            speed_mps=20.0,
            heading_deg=0.0,  # North
            vehicle_profile=VehicleProfile.CAR,
        )
        poi_north = make_test_poi("P_N", "North Gate", Coordinate(latitude=21.005, longitude=105.0))
        d_min = 250.0

        # Boundary - 1m: strictly pruned
        assert corridor_filter.evaluate_kinematic_feasibility(
            telemetry, poi_north, d_min=d_min, road_distance_m=249.0
        ) is False

        # Boundary exact threshold: permitted (not < d_min)
        assert corridor_filter.evaluate_kinematic_feasibility(
            telemetry, poi_north, d_min=d_min, road_distance_m=250.0
        ) is True

        # Boundary + 1m: strictly permitted
        assert corridor_filter.evaluate_kinematic_feasibility(
            telemetry, poi_north, d_min=d_min, road_distance_m=251.0
        ) is True

    def test_req_kine_004_haversine_coordinate_distance_thresholds(self):
        """
        [REQ-KINE-004.2] Exact distance threshold using Great Circle haversine distance
        Given: telemetry at (21.0, 105.0) moving North (heading 0.0 deg) with d_min = 200.0m
        When: POI is placed directly North at haversine distance 199.0m vs 201.0m
        Then: POI at 199.0m SHALL be rejected (False).
              POI at 201.0m SHALL be accepted (True).
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        telemetry = VehicleTelemetry(
            latitude=21.0,
            longitude=105.0,
            speed_mps=15.0,
            heading_deg=0.0,
            vehicle_profile=VehicleProfile.CAR,
        )
        d_min = 200.0

        # 1 deg latitude = 6371000 * (pi / 180) ~= 111194.9266m
        meters_per_deg_lat = 6371000.0 * (math.pi / 180.0)
        d_under_deg = 199.0 / meters_per_deg_lat
        d_over_deg = 201.0 / meters_per_deg_lat

        poi_under = make_test_poi(
            "P_UNDER",
            "Under Threshold POI",
            Coordinate(latitude=21.0 + d_under_deg, longitude=105.0),
        )
        poi_over = make_test_poi(
            "P_OVER",
            "Over Threshold POI",
            Coordinate(latitude=21.0 + d_over_deg, longitude=105.0),
        )

        # Confirm haversine distances in fixture
        c_veh = telemetry.coordinate
        assert c_veh.haversine_distance_m(poi_under.access_entry) < d_min
        assert c_veh.haversine_distance_m(poi_over.access_entry) > d_min

        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_under, d_min=d_min) is False
        assert corridor_filter.evaluate_kinematic_feasibility(telemetry, poi_over, d_min=d_min) is True


# ============================================================================
# REQ-KINE-005: End-to-End filter_candidates Contract
# ============================================================================

class TestFilterCandidatesEndToEndContract:
    """
    Contract tests verifying SpatialCorridorFilter.filter_candidates end-to-end.
    Invariants:
      - POIs outside the H3 corridor buffer are pruned.
      - POIs within the H3 corridor buffer that fail kinematic horizon (< d_min) are pruned.
      - POIs within the H3 corridor buffer that fail bearing alignment (|offset| > 90 deg) are pruned.
      - Only POIs within the H3 corridor that satisfy kinematic feasibility are returned.
    """

    def test_req_kine_005_filter_candidates_pruning_and_acceptance(self):
        """
        [REQ-KINE-005.1] End-to-end corridor and kinematic filtering
        Given: A route polyline traveling East from (21.0, 105.80) to (21.0, 105.84)
               Vehicle at start (21.0, 105.80) traveling East (heading 90.0 deg) at 54 km/h (15 m/s)
               Calculated d_min = 15*2 + 15^2/5 = 75.0m
        When: filter_candidates is invoked with a candidate set containing:
              - A valid POI along route ahead (~2000m East, within corridor)
              - A POI too close (~30m East, within corridor but < 75m)
              - A POI behind vehicle (~1000m West, bearing 270 deg)
              - A POI far outside corridor (~50km North)
        Then: filter_candidates SHALL return ONLY the valid POI ahead.
              All other three POIs SHALL be pruned.
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)

        polyline = [
            Coordinate(latitude=21.0000, longitude=105.8000),
            Coordinate(latitude=21.0000, longitude=105.8100),
            Coordinate(latitude=21.0000, longitude=105.8200),
            Coordinate(latitude=21.0000, longitude=105.8300),
            Coordinate(latitude=21.0000, longitude=105.8400),
        ]

        telemetry = VehicleTelemetry(
            latitude=21.0000,
            longitude=105.8000,
            speed_mps=15.0,
            heading_deg=90.0,  # East
            vehicle_profile=VehicleProfile.CAR,
        )

        # 1. Valid POI: ~2000m ahead along route polyline
        poi_valid_ahead = make_test_poi(
            place_id="POI_VALID_AHEAD",
            name="Valid Ahead Gas Station",
            entry_coord=Coordinate(latitude=21.0000, longitude=105.8200),
        )

        # 2. Too close POI: ~30m East of start (< 75m d_min)
        # 0.0003 deg lon at lat 21 is ~31 meters
        poi_too_close = make_test_poi(
            place_id="POI_TOO_CLOSE",
            name="Too Close Gas Station",
            entry_coord=Coordinate(latitude=21.0000, longitude=105.8003),
        )

        # 3. Behind vehicle POI: ~1000m West of start (bearing 270 deg, offset 180 deg)
        poi_behind = make_test_poi(
            place_id="POI_BEHIND",
            name="Behind Gas Station",
            entry_coord=Coordinate(latitude=21.0000, longitude=105.7900),
        )

        # 4. Far outside corridor POI: ~55km North (lat 21.50)
        poi_far_away = make_test_poi(
            place_id="POI_FAR_AWAY",
            name="Remote Mountain Gas Station",
            entry_coord=Coordinate(latitude=21.5000, longitude=105.8200),
        )

        candidates = [poi_valid_ahead, poi_too_close, poi_behind, poi_far_away]
        filtered = corridor_filter.filter_candidates(
            telemetry=telemetry,
            route_polyline=polyline,
            candidates=candidates,
        )

        filtered_ids = [p.place_id for p in filtered]
        assert "POI_VALID_AHEAD" in filtered_ids, "Valid POI ahead must be accepted."
        assert "POI_TOO_CLOSE" not in filtered_ids, "POI closer than d_min must be pruned."
        assert "POI_BEHIND" not in filtered_ids, "POI behind vehicle must be pruned."
        assert "POI_FAR_AWAY" not in filtered_ids, "POI outside H3 corridor must be pruned."
        assert len(filtered) == 1

    def test_req_kine_005_empty_candidates_returns_empty_list(self):
        """
        [REQ-KINE-005.2] Empty candidate set robustness
        Given: an active route polyline and telemetry
        When: candidates is empty []
        Then: filter_candidates SHALL return [] without error.
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        polyline = [
            Coordinate(latitude=21.0, longitude=105.8),
            Coordinate(latitude=21.0, longitude=105.9),
        ]
        telemetry = VehicleTelemetry(
            latitude=21.0,
            longitude=105.8,
            speed_mps=10.0,
            heading_deg=90.0,
            vehicle_profile=VehicleProfile.CAR,
        )
        assert corridor_filter.filter_candidates(telemetry, polyline, []) == []

    def test_req_kine_005_polyline_densification_kills_gaps(self):
        """
        [REQ-KINE-005.4] Polyline densification gap-closing invariant (Mutant M9 killer)
        Given: A route polyline with two vertices separated by 3.1km (e.g. 0.03 deg lon)
               and k_rings=0 (no lateral buffer expansion).
        When: build_corridor_h3_set is evaluated with 200m step densification
        Then: The midpoint coordinate (~1.5km along the edge) MUST be present in corridor_cells.
              If 200m densification is bypassed, only endpoint cells are indexed and midpoint fails.
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=0)
        p1 = Coordinate(latitude=21.0000, longitude=105.8000)
        p2 = Coordinate(latitude=21.0000, longitude=105.8300)  # ~3110 meters East
        midpoint = Coordinate(latitude=21.0000, longitude=105.8150)  # ~1555m East
        
        corridor_cells = corridor_filter.build_corridor_h3_set([p1, p2])
        midpoint_cell = corridor_filter.coord_to_h3(midpoint)
        assert midpoint_cell in corridor_cells, "Midpoint H3 cell must be covered by densified polyline!"

    def test_req_kine_005_access_entry_evaluated_not_centroid(self):
        """
        [REQ-KINE-005.3] Physical access point snapping invariant
        Given: A POI whose parcel polygon_centroid is behind the vehicle (bearing 270 deg, offset 180 deg),
               but whose access_entry driveway coordinate is directly ahead in the corridor.
        When: filter_candidates is evaluated
        Then: The POI SHALL be evaluated strictly based on its access_entry coordinate.
              If polygon_centroid is evaluated mistakenly, it fails both corridor & kinematic checks.
        """
        corridor_filter = SpatialCorridorFilter(h3_resolution=8, k_rings=1)
        polyline = [
            Coordinate(latitude=21.0000, longitude=105.8000),
            Coordinate(latitude=21.0000, longitude=105.8200),
        ]
        telemetry = VehicleTelemetry(
            latitude=21.0000,
            longitude=105.8000,
            speed_mps=15.0,
            heading_deg=90.0,  # East
            vehicle_profile=VehicleProfile.CAR,
        )
        # Entry is ahead in corridor; centroid is behind the vehicle (bearing 270 deg, offset 180 deg)
        poi = make_test_poi(
            place_id="POI_INGRESS_SNAPPED",
            name="Mega Mall Access Gate",
            entry_coord=Coordinate(latitude=21.0000, longitude=105.8150),
            centroid_coord=Coordinate(latitude=21.0000, longitude=105.7800),
        )
        filtered = corridor_filter.filter_candidates(telemetry, polyline, [poi])
        assert len(filtered) == 1
        assert filtered[0].place_id == "POI_INGRESS_SNAPPED"
