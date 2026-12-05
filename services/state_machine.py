from __future__ import annotations
import logging
from typing import Dict, Optional, Tuple
import networkx as nx
from models.telemetry import VehicleTelemetry, Coordinate
from models.destination import Destination
from models.poi import POI
from models.route import NavigationPlan, RouteLeg, LegType, RouteTarget
from models.session import (
    TripState,
    TripSession,
    TransitionEvent,
    TransitionResult,
)
from services.routing_engine import EdgeExpandedRouter, SnapOutOfBoundsError

logger = logging.getLogger(__name__)


class TripStateMachine:
    """
    Manages multi-leg trip lifecycle, geofence boundary checks, and missed waypoint auto-reroute:
    - NAVIGATING_LEG_1 -> AT_WAYPOINT -> NAVIGATING_LEG_2 -> TRIP_COMPLETED
    - MISSED_WAYPOINT_HANDLER triggers auto-skip and directs immediately to D without U-turn penalty.
    """

    def __init__(self, router: EdgeExpandedRouter, max_snap_distance_m: Optional[float] = None):
        self.router = router
        self.max_snap_distance_m = max_snap_distance_m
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
            assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"
            self.sessions[trip_id] = session
        return self.sessions[trip_id]

    def process_telemetry(
        self,
        trip_id: str,
        telemetry: VehicleTelemetry,
        resume_signal: bool = False
    ) -> TransitionResult:
        """
        Canonical 1Hz telemetry processor returning structured TransitionResult metadata.
        """
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")

        session = self.sessions[trip_id]

        # Terminal sink guard (Spec §4.1.3)
        if session.state == TripState.TRIP_COMPLETED:
            return TransitionResult(state=TripState.TRIP_COMPLETED)

        # Out-of-order / stale telemetry guard (Spec §4.1.4)
        if session.last_telemetry is not None and telemetry.timestamp < session.last_telemetry.timestamp:
            return TransitionResult(state=session.state)

        # Verify terminal destination invariant before mutating state
        assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"

        session.last_telemetry = telemetry
        c_t = telemetry.coordinate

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
                    return self._handle_missed_waypoint(session, telemetry)

                # Check for Arrival at Waypoint Geofence (R <= 30m and v < 0.5 m/s)
                if dist_to_poi <= 30.0 and telemetry.speed_mps < 0.5:
                    session.state = TripState.AT_WAYPOINT
                    msg = (
                        f"Arrived at {poi.name}. "
                        f"Tap 'Resume' to continue to {session.terminal_destination.name}."
                    )
                    session.notifications_log.append(msg)
                    return TransitionResult(
                        state=session.state,
                        transition_event=TransitionEvent.WAYPOINT_ARRIVED,
                        notification=msg,
                    )

        elif session.state == TripState.AT_WAYPOINT:
            # Must NOT complete trip here!
            poi = session.active_waypoint
            if poi:
                exit_coord = poi.access_exit or poi.access_entry
                dist_to_poi = c_t.haversine_distance_m(exit_coord)
                if resume_signal or dist_to_poi > 50.0:
                    session.state = TripState.NAVIGATING_LEG_2
                    msg = f"Resuming route to {session.terminal_destination.name}."
                    session.notifications_log.append(msg)
                    event = (
                        TransitionEvent.WAYPOINT_RESUMED
                        if resume_signal
                        else TransitionEvent.WAYPOINT_AUTO_RESUMED
                    )
                    return TransitionResult(
                        state=session.state,
                        transition_event=event,
                        notification=msg,
                    )

        elif session.state in (TripState.NAVIGATING_LEG_2, TripState.NAVIGATING_DIRECT):
            dest_coord = session.terminal_destination.access_coordinate
            dist_to_dest = c_t.haversine_distance_m(dest_coord)
            arrived_at_dest = dist_to_dest <= 30.0
            if not arrived_at_dest and self.router.edges:
                dest_snap = self.router.snap_to_nearest_edge(dest_coord)
                if dest_snap.snap_distance_m > 15.0:
                    arrived_at_dest = c_t.haversine_distance_m(dest_snap.snapped_coordinate) <= 30.0

            # TRIP_COMPLETED fired when vehicle reaches D_entry (or snapped road drop-off for off-road compounds)
            if arrived_at_dest and telemetry.speed_mps < 0.5:
                session.state = TripState.TRIP_COMPLETED
                msg = f"Arrived at final destination: {session.terminal_destination.name}. Trip completed."
                session.notifications_log.append(msg)
                return TransitionResult(
                    state=session.state,
                    transition_event=TransitionEvent.TRIP_COMPLETED,
                    notification=msg,
                )

        return TransitionResult(state=session.state)

    def update_telemetry(
        self,
        trip_id: str,
        telemetry: VehicleTelemetry,
        resume_signal: bool = False
    ) -> Tuple[TripState, Optional[str]]:
        """
        Backward-compatible wrapper around process_telemetry().
        Returns: (new_state, notification_message_or_None)
        """
        result = self.process_telemetry(trip_id, telemetry, resume_signal=resume_signal)
        return result.state, result.notification

    def accept_waypoint(
        self,
        trip_id: str,
        waypoint: POI,
        active_plan: NavigationPlan,
        diversion_coord: Optional[Coordinate] = None,
        diversion_node_id: Optional[str] = None,
    ) -> TransitionResult:
        """
        Accepts or replaces a waypoint on an active session (T-04, T-14, T-20).
        """
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")

        session = self.sessions[trip_id]

        if session.state == TripState.TRIP_COMPLETED:
            return TransitionResult(state=TripState.TRIP_COMPLETED)

        # Idempotent duplicate tap in NAVIGATING_LEG_1 (Spec §4.1.1)
        if (
            session.state == TripState.NAVIGATING_LEG_1
            and session.active_waypoint is not None
            and session.active_waypoint.place_id == waypoint.place_id
        ):
            return TransitionResult(state=session.state)

        if session.state not in (
            TripState.NAVIGATING_DIRECT,
            TripState.NAVIGATING_LEG_1,
            TripState.NAVIGATING_LEG_2,
        ):
            return TransitionResult(state=session.state)

        is_replacing = (
            session.state == TripState.NAVIGATING_LEG_1
            and session.active_waypoint is not None
        )

        # Snapshot for rollback on INV-1 failure
        prev_state = session.state
        prev_waypoint = session.active_waypoint
        prev_plan = session.active_plan
        prev_div_coord = session.diversion_coordinate
        prev_div_node = session.diversion_node_id
        prev_min_dist = session.min_distance_to_waypoint
        prev_inc_count = session.consecutive_increasing_distance_count

        session.active_waypoint = waypoint
        session.active_plan = active_plan
        session.diversion_coordinate = diversion_coord or (
            session.last_telemetry.coordinate if session.last_telemetry else None
        )
        session.diversion_node_id = diversion_node_id
        session.min_distance_to_waypoint = float("inf")
        session.consecutive_increasing_distance_count = 0
        session.state = TripState.NAVIGATING_LEG_1

        if not session.verify_destination_integrity():
            session.state = prev_state
            session.active_waypoint = prev_waypoint
            session.active_plan = prev_plan
            session.diversion_coordinate = prev_div_coord
            session.diversion_node_id = prev_div_node
            session.min_distance_to_waypoint = prev_min_dist
            session.consecutive_increasing_distance_count = prev_inc_count
            session.terminal_destination_intact = False
            raise AssertionError("FATAL: Terminal Destination Invariant violated!")

        if is_replacing:
            event = TransitionEvent.WAYPOINT_REPLACED
            msg = f"Updated stop to {waypoint.name}."
        else:
            event = TransitionEvent.WAYPOINT_ACCEPTED
            msg = f"Added {waypoint.name}. Guidance to stop active."

        session.notifications_log.append(msg)
        return TransitionResult(
            state=session.state,
            transition_event=event,
            notification=msg,
        )

    def cancel_waypoint(self, trip_id: str) -> TransitionResult:
        """
        Cancels the active waypoint from NAVIGATING_LEG_1 and reroutes directly to D (T-13).
        """
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")

        session = self.sessions[trip_id]

        if session.state == TripState.TRIP_COMPLETED:
            return TransitionResult(state=TripState.TRIP_COMPLETED)

        if session.state != TripState.NAVIGATING_LEG_1 or session.active_waypoint is None:
            return TransitionResult(state=session.state)

        poi_name = session.active_waypoint.name
        dest_name = session.terminal_destination.name

        self._reset_waypoint_state(session)
        session.state = TripState.NAVIGATING_DIRECT

        origin_coord = (
            session.last_telemetry.coordinate
            if session.last_telemetry
            else session.terminal_destination.access_coordinate
        )
        heading_deg = session.last_telemetry.heading_deg if session.last_telemetry else None
        reroute_error = self._recalculate_direct_route(session, origin_coord, heading_deg)

        assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"
        msg = f"Cancelled stop {poi_name}. Rerouting directly to {dest_name}."
        if reroute_error:
            msg = f"{msg} Warning: {reroute_error}"
        session.notifications_log.append(msg)
        return TransitionResult(
            state=session.state,
            transition_event=TransitionEvent.WAYPOINT_CANCELLED,
            notification=msg,
        )

    def resume_waypoint(self, trip_id: str) -> Tuple[TripState, str]:
        """Explicit resume signal from user tap (T-15)."""
        if trip_id not in self.sessions:
            raise KeyError(f"Session {trip_id} not found.")
        session = self.sessions[trip_id]
        if session.state == TripState.AT_WAYPOINT:
            assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"
            session.state = TripState.NAVIGATING_LEG_2
            msg = f"Resuming route to {session.terminal_destination.name}."
            session.notifications_log.append(msg)
            return session.state, msg
        return session.state, "Session is not at waypoint."

    def _reset_waypoint_state(self, session: TripSession) -> None:
        session.active_waypoint = None
        session.diversion_coordinate = None
        session.diversion_node_id = None
        session.min_distance_to_waypoint = float("inf")
        session.consecutive_increasing_distance_count = 0

    def _recalculate_direct_route(
        self,
        session: TripSession,
        origin: Coordinate,
        heading_deg: Optional[float] = None,
    ) -> Optional[str]:
        """
        Recalculates a direct route from origin to terminal_destination without forcing U-turns.
        Fail-loud: returns an explicit error string and clears active_plan instead of fabricating
        a straight-line path when snapping or graph routing fails.
        """
        dest_name = session.terminal_destination.name
        dest_coord = session.terminal_destination.access_coordinate
        try:
            dest_node = (
                session.terminal_destination.access_node_id
                or self.router.snap_to_nearest_node(
                    dest_coord,
                    max_snap_distance_m=self.max_snap_distance_m,
                    role="destination",
                ).entity_id
            )
            current_edge = self.router.snap_to_nearest_edge(
                origin,
                heading_deg,
                max_snap_distance_m=self.max_snap_distance_m,
                role="origin",
            ).entity_id
            path, dur, dist = self.router.shortest_path_expanded(current_edge, dest_node)
            leg = RouteLeg(
                leg_index=0,
                type=LegType.LEG_DIRECT_TO_DESTINATION,
                origin=origin,
                target=RouteTarget(
                    name=dest_name,
                    latitude=dest_coord.latitude,
                    longitude=dest_coord.longitude,
                ),
                duration_sec=round(dur, 1),
                distance_meters=round(dist, 1),
                geometry_polyline=self.router._encode_edge_polyline(path),
                edge_ids=path,
            )
            session.active_plan = NavigationPlan(
                total_duration_sec=dur,
                total_distance_meters=dist,
                terminal_destination_intact=True,
                legs=[leg],
            )
            return None
        except (SnapOutOfBoundsError, nx.NetworkXNoPath, nx.NodeNotFound, ValueError) as exc:
            logger.error("Direct reroute failed for trip %s: %s", session.trip_id, exc)
            session.active_plan = None
            return f"Direct road reroute unavailable ({exc})."

    def _handle_missed_waypoint(
        self,
        session: TripSession,
        telemetry: VehicleTelemetry
    ) -> TransitionResult:
        """
        Auto-reroute recovery (T-11 -> T-12):
        1. Purges active waypoint and resets diversion/monotonic trackers.
        2. Recalculates route directly to D without forcing U-turns.
        3. Surfaces transient MISSED_WAYPOINT_HANDLER & MISSED_WAYPOINT_SKIPPED event.
        """
        poi_name = session.active_waypoint.name if session.active_waypoint else "Waypoint"
        dest_name = session.terminal_destination.name

        self._reset_waypoint_state(session)
        session.state = TripState.NAVIGATING_DIRECT
        reroute_error = self._recalculate_direct_route(session, telemetry.coordinate, telemetry.heading_deg)

        assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"
        msg = f"Skipped {poi_name}. Rerouting directly to {dest_name}."
        if reroute_error:
            msg = f"{msg} Warning: {reroute_error}"
        session.notifications_log.append(msg)
        return TransitionResult(
            state=TripState.NAVIGATING_DIRECT,
            transient_state=TripState.MISSED_WAYPOINT_HANDLER,
            transition_event=TransitionEvent.MISSED_WAYPOINT_SKIPPED,
            notification=msg,
        )
