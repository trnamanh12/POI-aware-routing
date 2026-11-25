"""
Slice 4 Behavioral Contract Suite: Trip State Machine & Destination Integrity.
Covers REQ-SM-001 through REQ-SM-005 bound to public seams.
"""
import pytest

from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory
from models.route import NavigationPlan, RouteLeg, RouteTarget, LegType
from models.graph import GraphNode, DirectedEdge
from models.session import TripState, TransitionEvent
from services.routing_engine import EdgeExpandedRouter
from services.state_machine import TripStateMachine


def _build_sm_fixture():
    router = EdgeExpandedRouter()
    c_start = Coordinate(latitude=21.0000, longitude=105.8000)
    c_wp = Coordinate(latitude=21.0000, longitude=105.8100)
    c_dest = Coordinate(latitude=21.0000, longitude=105.8200)

    router.add_node(GraphNode(node_id="S", coordinate=c_start))
    router.add_node(GraphNode(node_id="W", coordinate=c_wp))
    router.add_node(GraphNode(node_id="D", coordinate=c_dest))
    router.add_edge(DirectedEdge(
        edge_id="SW", from_node="S", to_node="W", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0
    ))
    router.add_edge(DirectedEdge(
        edge_id="WD", from_node="W", to_node="D", distance_m=1000.0, travel_time_sec=60.0, bearing_deg=90.0
    ))
    router.build_expanded_graph()

    dest = Destination(place_id="D", name="Final Destination D", access_coordinate=c_dest, access_node_id="D")
    wp = POI(
        place_id="WP_1", name="Stop 1", category=POICategory.CAFE, rating=4.5,
        polygon_centroid=c_wp, access_entry=c_wp, access_exit=c_wp,
    )
    plan = NavigationPlan(
        total_duration_sec=120.0, total_distance_meters=2000.0,
        legs=[
            RouteLeg(
                leg_index=0, type=LegType.LEG_TO_WAYPOINT, origin=c_start,
                target=RouteTarget(name=wp.name, latitude=c_wp.latitude, longitude=c_wp.longitude),
                duration_sec=60.0, distance_meters=1000.0, geometry_polyline="",
            ),
            RouteLeg(
                leg_index=1, type=LegType.LEG_TO_FINAL_DESTINATION, origin=c_wp,
                target=RouteTarget(name=dest.name, latitude=c_dest.latitude, longitude=c_dest.longitude),
                duration_sec=60.0, distance_meters=1000.0, geometry_polyline="",
            ),
        ],
    )
    return TripStateMachine(router), dest, wp, plan, c_start, c_wp, c_dest


class TestDestinationIntegrityAndRollbackContract:
    """REQ-SM-001: Atomic rollback when NavigationPlan corrupts terminal destination."""

    def test_req_sm_001_corrupted_plan_rolls_back_atomically(self):
        sm, dest, wp, _, c_start, c_wp, c_dest = _build_sm_fixture()
        sm.get_or_create_session("T_ROLLBACK", destination=dest)

        bad_plan = NavigationPlan(
            total_duration_sec=60.0, total_distance_meters=1000.0,
            legs=[
                RouteLeg(
                    leg_index=0, type=LegType.LEG_TO_FINAL_DESTINATION, origin=c_start,
                    target=RouteTarget(name="WRONG HIJACKED DEST", latitude=c_dest.latitude, longitude=c_dest.longitude),
                    duration_sec=60.0, distance_meters=1000.0, geometry_polyline="",
                )
            ],
        )

        with pytest.raises(AssertionError):
            sm.accept_waypoint("T_ROLLBACK", waypoint=wp, active_plan=bad_plan)

        session = sm.sessions["T_ROLLBACK"]
        assert session.state == TripState.NAVIGATING_DIRECT
        assert session.active_waypoint is None
        assert session.active_plan is None


class TestTelemetryResilienceGuardsContract:
    """REQ-SM-002: Stale ticks, duplicate taps, and terminal sink guards."""

    def test_req_sm_002_stale_out_of_order_tick_ignored(self):
        sm, dest, wp, plan, c_start, c_wp, _ = _build_sm_fixture()
        sm.get_or_create_session("T_STALE", destination=dest, active_plan=plan, waypoint=wp, diversion_coord=c_start)

        t_fresh = VehicleTelemetry(
            latitude=c_start.latitude, longitude=c_start.longitude, speed_mps=15.0, heading_deg=90.0, timestamp=2000.0
        )
        sm.process_telemetry("T_STALE", t_fresh)

        # Out-of-order stale tick at waypoint coordinates with older timestamp 1990.0
        t_stale_at_wp = VehicleTelemetry(
            latitude=c_wp.latitude, longitude=c_wp.longitude, speed_mps=0.0, heading_deg=90.0, timestamp=1990.0
        )
        res = sm.process_telemetry("T_STALE", t_stale_at_wp)
        assert res.state == TripState.NAVIGATING_LEG_1
        assert sm.sessions["T_STALE"].last_telemetry.timestamp == 2000.0

    def test_req_sm_002_duplicate_waypoint_accept_is_idempotent(self):
        sm, dest, wp, plan, c_start, _, _ = _build_sm_fixture()
        sm.get_or_create_session("T_IDEM", destination=dest)
        res1 = sm.accept_waypoint("T_IDEM", waypoint=wp, active_plan=plan, diversion_coord=c_start)
        res2 = sm.accept_waypoint("T_IDEM", waypoint=wp, active_plan=plan, diversion_coord=c_start)
        assert res1.transition_event == TransitionEvent.WAYPOINT_ACCEPTED
        assert res2.transition_event is None
        assert len(sm.sessions["T_IDEM"].notifications_log) == 1

    def test_req_sm_002_terminal_sink_blocks_post_completion_mutations(self):
        sm, dest, wp, plan, _, _, c_dest = _build_sm_fixture()
        sm.get_or_create_session("T_SINK", destination=dest)
        t_arrive = VehicleTelemetry(
            latitude=c_dest.latitude, longitude=c_dest.longitude, speed_mps=0.0, heading_deg=90.0, timestamp=3000.0
        )
        res = sm.process_telemetry("T_SINK", t_arrive)
        assert res.state == TripState.TRIP_COMPLETED

        res_accept = sm.accept_waypoint("T_SINK", waypoint=wp, active_plan=plan)
        assert res_accept.state == TripState.TRIP_COMPLETED
        assert sm.sessions["T_SINK"].active_waypoint is None

        # Post-completion telemetry must not mutate last_telemetry
        res_post = sm.process_telemetry("T_SINK", VehicleTelemetry(
            latitude=c_dest.latitude, longitude=c_dest.longitude, speed_mps=12.0, heading_deg=90.0, timestamp=3005.0
        ))
        assert res_post.state == TripState.TRIP_COMPLETED
        assert sm.sessions["T_SINK"].last_telemetry.timestamp == 3000.0


class TestGeofenceAndHysteresisContract:
    """REQ-SM-003 & REQ-SM-004: Speed-gated arrival, egress hysteresis, and missed waypoint reroute."""

    def test_req_sm_003_arrival_requires_low_speed_and_egress_hysteresis(self):
        sm, dest, wp, plan, c_start, c_wp, c_dest = _build_sm_fixture()
        sm.get_or_create_session("T_GEO", destination=dest, active_plan=plan, waypoint=wp, diversion_coord=c_start)

        # Pass right over waypoint at 15 m/s (driving past, NOT stopped!) -> stays NAVIGATING_LEG_1
        res_fast = sm.process_telemetry("T_GEO", VehicleTelemetry(
            latitude=c_wp.latitude, longitude=c_wp.longitude, speed_mps=15.0, heading_deg=90.0, timestamp=100.0
        ))
        assert res_fast.state == TripState.NAVIGATING_LEG_1

        # Stop inside geofence (speed = 0.0) -> AT_WAYPOINT
        res_stop = sm.process_telemetry("T_GEO", VehicleTelemetry(
            latitude=c_wp.latitude, longitude=c_wp.longitude, speed_mps=0.0, heading_deg=90.0, timestamp=101.0
        ))
        assert res_stop.state == TripState.AT_WAYPOINT
        assert res_stop.transition_event == TransitionEvent.WAYPOINT_ARRIVED

        # Drift 20m inside geofence (<= 50m hysteresis threshold) -> stays AT_WAYPOINT
        res_jitter = sm.process_telemetry("T_GEO", VehicleTelemetry(
            latitude=c_wp.latitude, longitude=c_wp.longitude + 0.00018, speed_mps=5.0, heading_deg=90.0, timestamp=102.0
        ))
        assert res_jitter.state == TripState.AT_WAYPOINT

        # Exit > 50m (~100m East) -> auto-resumes to NAVIGATING_LEG_2
        res_exit = sm.process_telemetry("T_GEO", VehicleTelemetry(
            latitude=c_wp.latitude, longitude=c_wp.longitude + 0.0010, speed_mps=10.0, heading_deg=90.0, timestamp=103.0
        ))
        assert res_exit.state == TripState.NAVIGATING_LEG_2
        assert res_exit.transition_event == TransitionEvent.WAYPOINT_AUTO_RESUMED

    def test_req_sm_004_missed_waypoint_triggers_direct_reroute(self):
        sm, dest, wp, plan, c_start, c_wp, _ = _build_sm_fixture()
        sm.get_or_create_session("T_MISS", destination=dest, active_plan=plan, waypoint=wp, diversion_coord=c_start)

        # Closest approach ~500m from diversion, then moving past >250m and away twice
        sm.process_telemetry("T_MISS", VehicleTelemetry(
            latitude=21.0000, longitude=105.8050, speed_mps=15.0, heading_deg=90.0, timestamp=100.0
        ))
        sm.process_telemetry("T_MISS", VehicleTelemetry(
            latitude=21.0030, longitude=105.8050, speed_mps=15.0, heading_deg=0.0, timestamp=101.0
        ))
        res_miss = sm.process_telemetry("T_MISS", VehicleTelemetry(
            latitude=21.0060, longitude=105.8050, speed_mps=15.0, heading_deg=0.0, timestamp=102.0
        ))
        assert res_miss.state == TripState.NAVIGATING_DIRECT
        assert res_miss.transient_state == TripState.MISSED_WAYPOINT_HANDLER
        assert res_miss.transition_event == TransitionEvent.MISSED_WAYPOINT_SKIPPED
        assert sm.sessions["T_MISS"].verify_destination_integrity() is True
