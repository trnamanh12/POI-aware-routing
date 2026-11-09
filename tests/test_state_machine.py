import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.session import TripState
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
