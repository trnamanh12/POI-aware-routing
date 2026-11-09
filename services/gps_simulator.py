from __future__ import annotations
import math
import time
from typing import Generator, List, Optional
from models.telemetry import Coordinate, VehicleTelemetry
from models.graph import DirectedEdge
from services.routing_engine import EdgeExpandedRouter


class GPSTelemetrySimulator:
    """
    Simulates high-fidelity 1Hz vehicle telemetry stream along a graph path.
    Models realistic vehicle kinematics: acceleration, cruising speed, and heading.
    """

    def __init__(
        self,
        router: EdgeExpandedRouter,
        edge_path: List[str],
        start_speed_mps: float = 0.0,
        target_cruise_speed_mps: float = 16.67,  # 60 km/h
        acceleration_mps2: float = 1.5,
    ):
        self.router = router
        self.edge_path = edge_path
        self.speed_mps = start_speed_mps
        self.target_cruise_speed_mps = target_cruise_speed_mps
        self.acceleration_mps2 = acceleration_mps2

    def generate_1hz_telemetry(self) -> Generator[VehicleTelemetry, None, None]:
        """
        Yields VehicleTelemetry once per simulated second (1Hz) until reaching path end.
        """
        current_time = time.time()

        for edge_id in self.edge_path:
            edge = self.router.edges.get(edge_id)
            if not edge:
                continue

            from_node = self.router.nodes.get(edge.from_node)
            to_node = self.router.nodes.get(edge.to_node)
            if not from_node or not to_node:
                continue

            u = from_node.coordinate
            v = to_node.coordinate
            edge_dist = edge.distance_m
            bearing = edge.bearing_deg

            # Traverse the edge with 1-second steps
            traversed_on_edge = 0.0
            while traversed_on_edge < edge_dist:
                # Update speed (accelerate to cruise)
                if self.speed_mps < self.target_cruise_speed_mps:
                    self.speed_mps = min(self.target_cruise_speed_mps, self.speed_mps + self.acceleration_mps2)

                step_m = max(1.0, self.speed_mps * 1.0)  # 1 second step
                traversed_on_edge += step_m
                progress = min(1.0, traversed_on_edge / edge_dist)

                # Linear interpolation for lat/lon on segment
                cur_lat = u.latitude + (v.latitude - u.latitude) * progress
                cur_lon = u.longitude + (v.longitude - u.longitude) * progress

                current_time += 1.0
                yield VehicleTelemetry(
                    latitude=cur_lat,
                    longitude=cur_lon,
                    speed_mps=self.speed_mps,
                    heading_deg=bearing,
                    timestamp=current_time,
                )
