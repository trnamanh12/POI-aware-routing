import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.session import TripState
from services.state_machine import TripStateMachine


def test_missed_waypoint_auto_reroute(hanoi_network):
    """
    TC-06: Missed Waypoint Auto-Reroute Recovery.
    Simulate vehicle bypassing the diversion turn toward POI by > 250m (e.g. 300m past diversion)
    with distance to POI monotonically increasing.
    Verify:
    1. Waypoint is silently purged from waypoint list.
    2. Route recalculates directly to D without forcing U-turns.
    3. UI notification emitted: 'Skipped [POI Name]. Rerouting directly to [Destination Name].'
    4. Destination D integrity remains intact.
    """
    router, pois, destination = hanoi_network
    poi = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    sm = TripStateMachine(router=router)

    # Diversion node coordinate where vehicle was supposed to turn toward Co Linh
    diversion_coord = Coordinate(latitude=21.01234, longitude=105.82115)

    trip_id = "trip_missed_waypoint_test"
    session = sm.get_or_create_session(
        trip_id=trip_id,
        destination=destination,
        waypoint=poi,
        diversion_coord=diversion_coord,
        diversion_node_id="N_START"
    )

    assert session.state == TripState.NAVIGATING_LEG_1
    assert session.active_waypoint is not None

    # Vehicle bypasses turn and continues straight on bypass road (South/East)
    # Step 1: 150m past diversion
    tel_bypass_1 = VehicleTelemetry(
        latitude=21.01100,
        longitude=105.82100,
        speed_mps=16.67,
        heading_deg=180.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_bypass_1)
    # Distance initialized
    assert state == TripState.NAVIGATING_LEG_1

    # Step 2: 430m past diversion (> 250m), first increasing distance to POI
    tel_bypass_2 = VehicleTelemetry(
        latitude=21.00850,
        longitude=105.82100,
        speed_mps=16.67,
        heading_deg=180.0
    )
    state, notif = sm.update_telemetry(trip_id, tel_bypass_2)

    # Step 3: 820m past diversion (> 250m), second consecutive increasing distance to POI
    tel_bypass_3 = VehicleTelemetry(
        latitude=21.00500,
        longitude=105.82100,
        speed_mps=16.67,
        heading_deg=180.0
    )
    dist_from_diversion = tel_bypass_3.coordinate.haversine_distance_m(diversion_coord)
    assert dist_from_diversion > 250.0, f"Must be > 250m past diversion, got {dist_from_diversion}m"

    state, notif = sm.update_telemetry(trip_id, tel_bypass_3)

    # Assert Missed Waypoint Handled
    assert state == TripState.NAVIGATING_DIRECT
    assert session.active_waypoint is None, "Waypoint must be silently purged!"
    assert notif is not None
    assert f"Skipped {poi.name}" in notif
    assert f"Rerouting directly to {destination.name}" in notif

    # Verify destination integrity
    assert session.verify_destination_integrity() is True
    assert session.active_plan is not None
    assert session.active_plan.terminal_destination_intact is True
