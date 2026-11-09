from __future__ import annotations
import time
from typing import Dict, Optional, Tuple, List
from models.telemetry import VehicleTelemetry, Coordinate
from models.destination import Destination
from models.poi import POI
from models.route import NavigationPlan, RouteLeg, LegType, RouteTarget
from models.session import TripState, TripSession, TripNotification
from services.routing_engine import EdgeExpandedRouter


class TripStateMachine:
    """
    Manages multi-leg trip lifecycle, geofence boundary checks, and missed waypoint auto-reroute:
    - NAVIGATING_LEG_1 -> AT_WAYPOINT -> NAVIGATING_LEG_2 -> TRIP_COMPLETED
    - MISSED_WAYPOINT_HANDLER triggers auto-skip and directs immediately to D without U-turn penalty.
    """

    def __init__(self, router: EdgeExpandedRouter):
        self.router = router
        self.sessions: Dict[str, TripSession] = {}

    def get_or_create_session(
        self,
        trip_id: str,
        destination: Destination,
        active_plan: Optional[NavigationPlan] = None,
        waypoint: Optional[POI] = None,
        diversion_coord: Optional[Coordinate] = None,
        diversion_node_id: Optional[str] = None
    ) -> TripSession:
        if trip_id not in self.sessions:
            session = TripSession(
                trip_id=trip_id,
                state=TripState.NAVIGATING_LEG_1 if waypoint else TripState.NAVIGATING_DIRECT,
                terminal_destination=destination,
                active_waypoint=waypoint,
                diversion_node_id=diversion_node_id,
                diversion_coordinate=diversion_coord,
                active_plan=active_plan
            )
            self.sessions[trip_id] = session
        return self.sessions[trip_id]

    def update_telemetry(
        self,
        trip_id: str,
        telemetry: VehicleTelemetry,
        resume_signal: bool = False
    ) -> Tuple[TripState, Optional[str]]:
        """
        Processes new 1Hz telemetry and performs state machine transitions.
        Returns: (new_state, notification_message_or_None)
        """
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")

        session = self.sessions[trip_id]
        session.last_telemetry = telemetry
        c_t = telemetry.coordinate
        notification = None

        # Verify terminal destination invariant
        assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"

        # Handle State Transitions
        if session.state == TripState.NAVIGATING_LEG_1:
            if session.active_waypoint:
                poi = session.active_waypoint
                dist_to_poi = c_t.haversine_distance_m(poi.access_entry)

                # Check for Missed Waypoint Condition:
                # 1. Has passed diversion node/point by > 250m
                # 2. Distance to POI is monotonically increasing
                is_past_diversion = False
                if session.diversion_coordinate:
                    dist_from_diversion = c_t.haversine_distance_m(session.diversion_coordinate)
                    if dist_from_diversion > 250.0:
                        is_past_diversion = True

                if dist_to_poi > session.min_distance_to_waypoint:
                    session.consecutive_increasing_distance_count += 1
                else:
                    session.min_distance_to_waypoint = dist_to_poi
                    session.consecutive_increasing_distance_count = 0

                if is_past_diversion and session.consecutive_increasing_distance_count >= 2:
                    # MISSED WAYPOINT TRIGGERED!
                    return self._handle_missed_waypoint(session, telemetry)

                # Check for Arrival at Waypoint Geofence (R <= 30m and v < 0.5 m/s)
                if dist_to_poi <= 30.0 and telemetry.speed_mps < 0.5:
                    session.state = TripState.AT_WAYPOINT
                    msg = (
                        f"Arrived at {poi.name}. "
                        f"Tap 'Resume' to continue to {session.terminal_destination.name}."
                    )
                    session.notifications_log.append(msg)
                    return session.state, msg

        elif session.state == TripState.AT_WAYPOINT:
            # Must NOT complete trip here!
            poi = session.active_waypoint
            if poi:
                dist_to_poi = c_t.haversine_distance_m(poi.access_exit)
                # Resumed either via explicit signal or vehicle departs POI boundary (dist > 50m)
                if resume_signal or dist_to_poi > 50.0:
                    session.state = TripState.NAVIGATING_LEG_2
                    msg = f"Resuming route to {session.terminal_destination.name}."
                    session.notifications_log.append(msg)
                    return session.state, msg

        elif session.state in (TripState.NAVIGATING_LEG_2, TripState.NAVIGATING_DIRECT):
            dest_coord = session.terminal_destination.access_coordinate
            dist_to_dest = c_t.haversine_distance_m(dest_coord)

            # TRIP_COMPLETED fired ONLY when vehicle intersects Geofence of D_entry (R <= 30m, v < 0.5 m/s)
            if dist_to_dest <= 30.0 and telemetry.speed_mps < 0.5:
                session.state = TripState.TRIP_COMPLETED
                msg = f"Arrived at final destination: {session.terminal_destination.name}. Trip completed."
                session.notifications_log.append(msg)
                return session.state, msg

        return session.state, notification

    def resume_waypoint(self, trip_id: str) -> Tuple[TripState, str]:
        """Explicit resume signal from user tap."""
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")
        session = self.sessions[trip_id]
        if session.state == TripState.AT_WAYPOINT:
            session.state = TripState.NAVIGATING_LEG_2
            msg = f"Resuming route to {session.terminal_destination.name}."
            session.notifications_log.append(msg)
            return session.state, msg
        return session.state, "Session is not at waypoint."

    def _handle_missed_waypoint(
        self,
        session: TripSession,
        telemetry: VehicleTelemetry
    ) -> Tuple[TripState, str]:
        """
        Auto-reroute recovery:
        1. Purges active waypoint.
        2. Recalculates route directly to D without forcing U-turns.
        3. Emits text notification.
        """
        poi_name = session.active_waypoint.name if session.active_waypoint else "Waypoint"
        dest_name = session.terminal_destination.name

        # Silently purge waypoint
        session.active_waypoint = None
        session.state = TripState.NAVIGATING_DIRECT

        # Recalculate route directly to D
        dest_node = (
            session.terminal_destination.access_node_id
            or self.router.find_nearest_node(session.terminal_destination.access_coordinate)
        )
        current_edge = self.router.find_nearest_edge(telemetry.coordinate, telemetry.heading_deg)

        try:
            path, dur, dist = self.router.shortest_path_expanded(current_edge, dest_node)
            leg = RouteLeg(
                leg_index=0,
                type=LegType.LEG_DIRECT_TO_DESTINATION,
                origin=telemetry.coordinate,
                target=RouteTarget(
                    name=dest_name,
                    latitude=session.terminal_destination.access_coordinate.latitude,
                    longitude=session.terminal_destination.access_coordinate.longitude
                ),
                duration_sec=round(dur, 1),
                distance_meters=round(dist, 1),
                geometry_polyline=self.router._encode_edge_polyline(path),
                edge_ids=path
            )
            session.active_plan = NavigationPlan(
                total_duration_sec=dur,
                total_distance_meters=dist,
                terminal_destination_intact=True,
                legs=[leg]
            )
        except Exception:
            # Fallback direct distance
            direct_dist = telemetry.coordinate.haversine_distance_m(session.terminal_destination.access_coordinate)
            session.active_plan = NavigationPlan(
                total_duration_sec=direct_dist / 13.89,
                total_distance_meters=direct_dist,
                terminal_destination_intact=True,
                legs=[]
            )

        msg = f"Skipped {poi_name}. Rerouting directly to {dest_name}."
        session.notifications_log.append(msg)
        return session.state, msg
