import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.route import NavigationPlan, RouteLeg, LegType, RouteTarget
from models.session import TripState, TransitionEvent
from services.state_machine import TripStateMachine


def test_state_machine_transition(hanoi_network):
    """
    TC-05: State Machine Lifecycle Progression.
    Simulate a complete GPS trajectory (C -> POI -> D) verifying correct state progression:
    NAVIGATING_LEG_1 -> AT_WAYPOINT -> NAVIGATING_LEG_2 -> TRIP_COMPLETED.
    Enforces that reaching POI does NOT complete the trip.
    """
    router, pois, destination = hanoi_network
    poi = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    sm = TripStateMachine(router=router)

    trip_id = "trip_lifecycle_test"
    session = sm.get_or_create_session(
        trip_id=trip_id,
        destination=destination,
        waypoint=poi,
        diversion_coord=Coordinate(latitude=21.01800, longitude=105.86000)
    )

    # 1. Active Navigation along Leg 1
    assert session.state == TripState.NAVIGATING_LEG_1

    # En-route GPS update (1000m away from POI, speed = 16.67 m/s)
    tel_1 = VehicleTelemetry(
        latitude=21.01800,
        longitude=105.86000,
        speed_mps=16.67,
        heading_deg=85.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_1)
    assert state == TripState.NAVIGATING_LEG_1
    assert notif is None

    # 2. Arrival at POI Geofence (R <= 30m, v < 0.5 m/s)
    # Access entry is (21.02150, 105.90120)
    tel_poi_arrival = VehicleTelemetry(
        latitude=21.02150,
        longitude=105.90120,
        speed_mps=0.0,  # Stopped at pump
        heading_deg=85.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_poi_arrival)
    assert state == TripState.AT_WAYPOINT, f"Expected AT_WAYPOINT, got {state}"
    assert notif is not None
    assert f"Arrived at {poi.name}" in notif
    assert f"continue to {destination.name}" in notif
    # Strict prohibition check: must NOT be TRIP_COMPLETED!
    assert state != TripState.TRIP_COMPLETED
    assert session.verify_destination_integrity() is True

    # 3. Resume trip toward Destination D
    state, resume_notif = sm.resume_waypoint(trip_id)
    assert state == TripState.NAVIGATING_LEG_2, f"Expected NAVIGATING_LEG_2, got {state}"
    assert f"Resuming route to {destination.name}" in resume_notif

    # En-route GPS update on Leg 2 toward VinUni
    tel_leg2 = VehicleTelemetry(
        latitude=20.99500,
        longitude=105.93800,
        speed_mps=16.67,
        heading_deg=135.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_leg2)
    assert state == TripState.NAVIGATING_LEG_2

    # 4. Arrival at Final Destination Geofence (R <= 30m, v = 0)
    # VinUni access gate is (20.98560, 105.94500)
    tel_dest_arrival = VehicleTelemetry(
        latitude=20.98560,
        longitude=105.94500,
        speed_mps=0.0,  # Stopped at gate
        heading_deg=145.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_dest_arrival)
    assert state == TripState.TRIP_COMPLETED, f"Expected TRIP_COMPLETED, got {state}"
    assert notif is not None
    assert "Trip completed" in notif
    assert destination.name in notif


def _make_plan(dest_name: str, dest_coord: Coordinate, leg_type: LegType = LegType.LEG_DIRECT_TO_DESTINATION) -> NavigationPlan:
    return NavigationPlan(
        total_duration_sec=300.0,
        total_distance_meters=3000.0,
        terminal_destination_intact=True,
        legs=[
            RouteLeg(
                leg_index=0,
                type=leg_type,
                origin=Coordinate(latitude=21.01234, longitude=105.82115),
                target=RouteTarget(
                    name=dest_name,
                    latitude=dest_coord.latitude,
                    longitude=dest_coord.longitude,
                ),
                duration_sec=300.0,
                distance_meters=3000.0,
                geometry_polyline="",
                edge_ids=[],
            )
        ],
    )


def test_init_direct_session(hanoi_network):
    """T-01: Initializing a session without a waypoint starts in NAVIGATING_DIRECT."""
    router, _, destination = hanoi_network
    sm = TripStateMachine(router=router)
    plan = _make_plan(destination.name, destination.access_coordinate)

    session = sm.get_or_create_session(
        trip_id="trip_direct_t01",
        destination=destination,
        active_plan=plan,
        waypoint=None,
    )
    assert session.state == TripState.NAVIGATING_DIRECT
    assert session.active_waypoint is None
    assert session.verify_destination_integrity() is True

    # Arriving at destination completes direct trip (T-08)
    res = sm.process_telemetry(
        "trip_direct_t01",
        VehicleTelemetry(
            latitude=destination.access_coordinate.latitude,
            longitude=destination.access_coordinate.longitude,
            speed_mps=0.0,
            heading_deg=90.0,
            timestamp=100.0,
        ),
    )
    assert res.state == TripState.TRIP_COMPLETED
    assert res.transition_event == TransitionEvent.TRIP_COMPLETED


def test_accept_waypoint_on_active_session(hanoi_network):
    """T-04, T-14, T-20 & §4.1.1: Accept, idempotent duplicate tap, replace, and accept from LEG_2."""
    router, pois, destination = hanoi_network
    poi_a = pois[0]
    poi_b = next(p for p in pois if p.place_id != poi_a.place_id)
    sm = TripStateMachine(router=router)
    trip_id = "trip_accept_test"

    plan = _make_plan(destination.name, destination.access_coordinate)
    sm.get_or_create_session(trip_id=trip_id, destination=destination, active_plan=plan)

    # T-04: Accept waypoint from NAVIGATING_DIRECT
    res = sm.accept_waypoint(
        trip_id=trip_id,
        waypoint=poi_a,
        active_plan=plan,
        diversion_coord=Coordinate(latitude=21.01234, longitude=105.82115),
    )
    assert res.state == TripState.NAVIGATING_LEG_1
    assert res.transition_event == TransitionEvent.WAYPOINT_ACCEPTED

    # Update min_distance_to_waypoint via telemetry tick
    sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=21.01800, longitude=105.86000, speed_mps=15.0, heading_deg=85.0, timestamp=101.0),
    )
    prev_min = sm.sessions[trip_id].min_distance_to_waypoint
    assert prev_min < float("inf")

    # §4.1.1: Duplicate tap with same place_id is a no-op and preserves min_distance_to_waypoint
    dup_res = sm.accept_waypoint(trip_id=trip_id, waypoint=poi_a, active_plan=plan)
    assert dup_res.state == TripState.NAVIGATING_LEG_1
    assert dup_res.transition_event is None
    assert sm.sessions[trip_id].min_distance_to_waypoint == prev_min

    # T-14: Replace with different POI resets trackers and emits WAYPOINT_REPLACED
    rep_res = sm.accept_waypoint(trip_id=trip_id, waypoint=poi_b, active_plan=plan)
    assert rep_res.state == TripState.NAVIGATING_LEG_1
    assert rep_res.transition_event == TransitionEvent.WAYPOINT_REPLACED
    assert sm.sessions[trip_id].active_waypoint.place_id == poi_b.place_id
    assert sm.sessions[trip_id].min_distance_to_waypoint == float("inf")

    # T-20: Accept waypoint from NAVIGATING_LEG_2
    sm.sessions[trip_id].state = TripState.NAVIGATING_LEG_2
    leg2_res = sm.accept_waypoint(trip_id=trip_id, waypoint=poi_a, active_plan=plan)
    assert leg2_res.state == TripState.NAVIGATING_LEG_1
    assert leg2_res.transition_event == TransitionEvent.WAYPOINT_ACCEPTED


def test_cancel_waypoint_reroutes_direct(hanoi_network):
    """T-13: Cancelling active waypoint purges it, reroutes directly to D, and preserves INV-1."""
    router, pois, destination = hanoi_network
    poi = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    sm = TripStateMachine(router=router)
    trip_id = "trip_cancel_t13"

    sm.get_or_create_session(
        trip_id=trip_id,
        destination=destination,
        waypoint=poi,
        diversion_coord=Coordinate(latitude=21.01234, longitude=105.82115),
    )
    sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=21.01500, longitude=105.84000, speed_mps=15.0, heading_deg=85.0, timestamp=100.0),
    )

    res = sm.cancel_waypoint(trip_id)
    assert res.state == TripState.NAVIGATING_DIRECT
    assert res.transition_event == TransitionEvent.WAYPOINT_CANCELLED
    assert f"Cancelled stop {poi.name}" in (res.notification or "")
    session = sm.sessions[trip_id]
    assert session.active_waypoint is None
    assert session.diversion_coordinate is None
    assert session.verify_destination_integrity() is True
    assert session.active_plan is not None


def test_auto_resume_egress_hysteresis(hanoi_network):
    """T-16, T-17: 30m-50m deadband stays AT_WAYPOINT; >50m from access_exit auto-resumes."""
    router, pois, destination = hanoi_network
    poi = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    sm = TripStateMachine(router=router)
    trip_id = "trip_egress_hysteresis"

    sm.get_or_create_session(trip_id=trip_id, destination=destination, waypoint=poi)
    # Arrive at waypoint
    res_arr = sm.process_telemetry(
        trip_id,
        VehicleTelemetry(
            latitude=poi.access_entry.latitude,
            longitude=poi.access_entry.longitude,
            speed_mps=0.0,
            heading_deg=85.0,
            timestamp=100.0,
        ),
    )
    assert res_arr.state == TripState.AT_WAYPOINT
    assert res_arr.transition_event == TransitionEvent.WAYPOINT_ARRIVED

    # Move ~40m east of access_exit (inside 30m-50m deadband: 0.00038 deg lon ~ 39.5m)
    exit_coord = poi.access_exit or poi.access_entry
    deadband_lon = exit_coord.longitude + 0.00038
    dist_deadband = Coordinate(latitude=exit_coord.latitude, longitude=deadband_lon).haversine_distance_m(exit_coord)
    assert 30.0 < dist_deadband <= 50.0

    res_stay = sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=exit_coord.latitude, longitude=deadband_lon, speed_mps=2.0, heading_deg=90.0, timestamp=101.0),
    )
    assert res_stay.state == TripState.AT_WAYPOINT
    assert res_stay.notification is None

    # Move > 50m east of access_exit (0.00070 deg lon ~ 73m) -> auto-resume
    egress_lon = exit_coord.longitude + 0.00070
    dist_egress = Coordinate(latitude=exit_coord.latitude, longitude=egress_lon).haversine_distance_m(exit_coord)
    assert dist_egress > 50.0

    res_auto = sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=exit_coord.latitude, longitude=egress_lon, speed_mps=8.0, heading_deg=90.0, timestamp=102.0),
    )
    assert res_auto.state == TripState.NAVIGATING_LEG_2
    assert res_auto.transition_event == TransitionEvent.WAYPOINT_AUTO_RESUMED


def test_invalid_resume_and_stale_ticks(hanoi_network):
    """Spec §4.1: Out-of-order ticks dropped, invalid resume no-op, TRIP_COMPLETED terminal sink."""
    router, pois, destination = hanoi_network
    poi = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    sm = TripStateMachine(router=router)
    trip_id = "trip_guards_test"

    sm.get_or_create_session(trip_id=trip_id, destination=destination, waypoint=poi)

    # Invalid resume in NAVIGATING_LEG_1
    state, msg = sm.resume_waypoint(trip_id)
    assert state == TripState.NAVIGATING_LEG_1
    assert msg == "Session is not at waypoint."

    # Valid tick at t=200.0
    sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=21.01800, longitude=105.86000, speed_mps=15.0, heading_deg=85.0, timestamp=200.0),
    )
    saved_min = sm.sessions[trip_id].min_distance_to_waypoint

    # Stale tick at t=195.0 (< 200.0) must be dropped without mutating last_telemetry or trackers
    stale_res = sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=21.02150, longitude=105.90120, speed_mps=0.0, heading_deg=85.0, timestamp=195.0),
    )
    assert stale_res.state == TripState.NAVIGATING_LEG_1
    assert stale_res.notification is None
    assert sm.sessions[trip_id].last_telemetry.timestamp == 200.0
    assert sm.sessions[trip_id].min_distance_to_waypoint == saved_min

    # Terminal sink: TRIP_COMPLETED ignores telemetry, accept, cancel, and resume
    sm.sessions[trip_id].state = TripState.TRIP_COMPLETED
    term_tel = sm.process_telemetry(
        trip_id,
        VehicleTelemetry(latitude=21.01800, longitude=105.86000, speed_mps=15.0, heading_deg=85.0, timestamp=205.0),
    )
    assert term_tel.state == TripState.TRIP_COMPLETED
    assert term_tel.notification is None

    term_accept = sm.accept_waypoint(trip_id, poi, _make_plan(destination.name, destination.access_coordinate))
    assert term_accept.state == TripState.TRIP_COMPLETED

    term_cancel = sm.cancel_waypoint(trip_id)
    assert term_cancel.state == TripState.TRIP_COMPLETED

    term_resume_state, _ = sm.resume_waypoint(trip_id)
    assert term_resume_state == TripState.TRIP_COMPLETED


def test_offroad_compound_destination_completes_at_snapped_road_dropoff():
    from models.destination import Destination
    from models.graph import DirectedEdge, GraphNode
    from services.routing_engine import EdgeExpandedRouter

    router = EdgeExpandedRouter()
    c_start = Coordinate(latitude=21.0000, longitude=105.8000)
    c_road_gate = Coordinate(latitude=21.0000, longitude=105.8100)
    # Hospital building pin sits 80m south of the nearest road edge
    c_hospital_pin = Coordinate(latitude=20.99928, longitude=105.8050)

    router.add_node(GraphNode(node_id="S", coordinate=c_start))
    router.add_node(GraphNode(node_id="G", coordinate=c_road_gate))
    router.add_edge(DirectedEdge(
        edge_id="SG", from_node="S", to_node="G", distance_m=1030.0, travel_time_sec=60.0, bearing_deg=90.0
    ))
    router.build_expanded_graph()

    dest = Destination(place_id="HOSP_1", name="Offroad Hospital", access_coordinate=c_hospital_pin)
    sm = TripStateMachine(router)
    sm.get_or_create_session("T_OFFROAD", destination=dest)

    # Vehicle stops on the road right outside the hospital (~80m from building pin, ~0m from snapped road point)
    t_arrive_gate = VehicleTelemetry(
        latitude=21.0000, longitude=105.8050, speed_mps=0.0, heading_deg=90.0, timestamp=5000.0
    )
    res = sm.process_telemetry("T_OFFROAD", t_arrive_gate)
    assert res.state == TripState.TRIP_COMPLETED
    assert res.transition_event == TransitionEvent.TRIP_COMPLETED
