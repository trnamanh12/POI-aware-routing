from __future__ import annotations
import math
from typing import List, Set, Iterable, Optional
import h3
from models.telemetry import Coordinate, VehicleTelemetry
from models.poi import POI


def angular_difference_deg(angle1: float, angle2: float) -> float:
    """
    Computes absolute minimal angular difference in degrees [0, 180]
    between two angles in [0, 360).
    """
    diff = abs(angle1 - angle2) % 360.0
    return 360.0 - diff if diff > 180.0 else diff


def compute_lookahead_distance(
    speed_mps: float,
    t_react: float = 2.0,
    a_decel: float = 2.5,
    highway_maneuver_sec: float = 0.0
) -> float:
    """
    Computes physical kinematic look-ahead horizon:
    d_min = v_t * (t_react + highway_maneuver_sec) + (v_t^2) / (2 * a_decel)

    Parameters:
    - speed_mps: Vehicle velocity in m/s
    - t_react: Driver perception-reaction time in seconds (default 2.0s)
    - a_decel: Comfortable deceleration rate in m/s^2 (default 2.5 m/s^2)
    - highway_maneuver_sec: Additional advance lane-change/exit buffer for high-speed corridors.
    """
    if speed_mps <= 0.0:
        return 0.0
    reaction_dist = speed_mps * (t_react + highway_maneuver_sec)
    braking_dist = (speed_mps ** 2) / (2.0 * a_decel)
    return reaction_dist + braking_dist


class SpatialCorridorFilter:
    """
    Uber H3 spatial index filtering combined with kinematic feasibility pruning:
    1. H3 polyline corridor expansion (k-rings buffer).
    2. Minimum look-ahead horizon pruning (d_min).
    3. Bearing alignment filter (|theta_t - bearing| <= 90 deg).
    """

    def __init__(self, h3_resolution: int = 8, k_rings: int = 1):
        """
        h3_resolution: 8 (avg edge ~461m) or 9 (avg edge ~174m)
        k_rings: Buffer ring expansion. For res 8, k=1 yields ~1km buffer.
        """
        self.h3_resolution = h3_resolution
        self.k_rings = k_rings

    def coord_to_h3(self, coord: Coordinate) -> str:
        return h3.latlng_to_cell(coord.latitude, coord.longitude, self.h3_resolution)

    def build_corridor_h3_set(self, route_polyline: List[Coordinate]) -> Set[str]:
        """
        Builds a spatial buffer corridor of H3 hexagonal cells along the route polyline.
        Densifies the polyline every 200m to prevent coverage holes across long road edges.
        """
        corridor_cells: Set[str] = set()
        if not route_polyline:
            return corridor_cells

        # Densify polyline so sampling interval does not exceed H3 cell radius
        densified: List[Coordinate] = []
        for i in range(len(route_polyline) - 1):
            p1 = route_polyline[i]
            p2 = route_polyline[i + 1]
            densified.append(p1)
            dist = p1.haversine_distance_m(p2)
            if dist > 200.0:
                steps = int(math.ceil(dist / 200.0))
                for s in range(1, steps):
                    frac = s / steps
                    lat = p1.latitude + frac * (p2.latitude - p1.latitude)
                    lon = p1.longitude + frac * (p2.longitude - p1.longitude)
                    densified.append(Coordinate(latitude=lat, longitude=lon))
        densified.append(route_polyline[-1])

        for pt in densified:
            cell = self.coord_to_h3(pt)
            # Add cell and its k-ring disk neighbors
            disk = h3.grid_disk(cell, self.k_rings)
            corridor_cells.update(disk)
        return corridor_cells

    def is_in_corridor(self, poi: POI, corridor_cells: Set[str]) -> bool:
        """
        Checks if POI's physical access entry point falls within the H3 corridor buffer.
        """
        poi_cell = self.coord_to_h3(poi.access_entry)
        return poi_cell in corridor_cells

    def evaluate_kinematic_feasibility(
        self,
        telemetry: VehicleTelemetry,
        poi: POI,
        d_min: float,
        road_distance_m: Optional[float] = None
    ) -> bool:
        """
        Evaluates physical maneuver threshold and bearing constraint:
        1. road_distance >= d_min (or haversine distance if road_distance not given)
        2. |heading - bearing(telemetry, poi.access_entry)| <= 90 deg
        """
        c_t = telemetry.coordinate
        entry = poi.access_entry

        # 1. Look-ahead distance check
        distance_to_poi = road_distance_m if road_distance_m is not None else c_t.haversine_distance_m(entry)
        if distance_to_poi < d_min:
            return False

        # 2. Bearing angle check: POI must not be behind vehicle (> 90 deg off heading)
        bearing_to_poi = c_t.bearing_to(entry)
        angular_offset = angular_difference_deg(telemetry.heading_deg, bearing_to_poi)
        if angular_offset > 90.0:
            return False

        return True

    def filter_candidates(
        self,
        telemetry: VehicleTelemetry,
        route_polyline: List[Coordinate],
        candidates: Iterable[POI],
        t_react: float = 2.0,
        a_decel: float = 2.5,
        highway_maneuver_sec: float = 0.0,
        explicit_d_min: Optional[float] = None
    ) -> List[POI]:
        """
        Applies both H3 corridor indexing and kinematic filtering to prune candidates.
        """
        d_min = explicit_d_min if explicit_d_min is not None else compute_lookahead_distance(
            telemetry.speed_mps, t_react=t_react, a_decel=a_decel, highway_maneuver_sec=highway_maneuver_sec
        )

        corridor_cells = self.build_corridor_h3_set(route_polyline)
        feasible: List[POI] = []

        for p in candidates:
            # Check corridor membership
            if not self.is_in_corridor(p, corridor_cells):
                continue

            # Check kinematic look-ahead and bearing
            if not self.evaluate_kinematic_feasibility(telemetry, p, d_min):
                continue

            feasible.append(p)

        return feasible
