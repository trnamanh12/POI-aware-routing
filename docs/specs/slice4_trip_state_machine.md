# Slice 4 Specification: Trip State Machine & Destination Integrity

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice4_trip_state_machine`
- **Owner Capability:** Trip Lifecycle Orchestration, Geofences & Terminal Invariant Protection
- **Allowed Source Files (Implementer Allowlist):**
  - `models/session.py`
  - `services/state_machine.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice4_trip_state_machine_contract.py`
- **Verification Path:** Brownfield (blind contract test + 100% mutant kill verification)

---

## 2. State Transitions & Resilience Invariants

### 2.1 Terminal Destination Invariant (INV-1)
- `terminal_destination` MUST remain non-null and immutable across all transitions (`accept_waypoint`, `cancel_waypoint`, `process_telemetry`, `_handle_missed_waypoint`).
- If `accept_waypoint` receives a `NavigationPlan` whose final leg targets a different destination name, it MUST **atomically roll back** session state to pre-call values and raise `AssertionError`.

### 2.2 Telemetry Resilience Guards
- **Terminal Sink Guard:** Once `state == TRIP_COMPLETED`, subsequent calls to `process_telemetry`, `accept_waypoint`, or `cancel_waypoint` MUST be no-ops returning `TRIP_COMPLETED`.
- **Stale / Out-of-Order Tick Guard:** If `telemetry.timestamp < session.last_telemetry.timestamp`, `process_telemetry` MUST ignore the tick without mutating `last_telemetry` or `state`.
- **Idempotency:** Accepting the exact same `waypoint.place_id` while already in `NAVIGATING_LEG_1` MUST be a no-op (`transition_event is None`).

### 2.3 Geofence & Missed Waypoint Transitions
- **Waypoint Arrival:** `dist(C_t, access_entry) <= 30.0` AND `speed_mps < 0.5` $\implies$ `AT_WAYPOINT` (`WAYPOINT_ARRIVED`). Must NEVER fire `TRIP_COMPLETED` at waypoint!
- **Resume / Egress Hysteresis:** From `AT_WAYPOINT`, `resume_signal=True` $\implies$ `NAVIGATING_LEG_2` (`WAYPOINT_RESUMED`); `dist(C_t, access_exit) > 50.0` $\implies$ `NAVIGATING_LEG_2` (`WAYPOINT_AUTO_RESUMED`).
- **Missed Waypoint Auto-Reroute:** When `dist(C_t, diversion_coordinate) > 250.0` AND `consecutive_increasing_distance_count >= 2`, skip waypoint and transition to `NAVIGATING_DIRECT` with `transient_state=MISSED_WAYPOINT_HANDLER`, `transition_event=MISSED_WAYPOINT_SKIPPED`.
- **Trip Completion:** From `NAVIGATING_LEG_2` or `NAVIGATING_DIRECT`, `dist(C_t, D_entry) <= 30.0` AND `speed_mps < 0.5` $\implies$ `TRIP_COMPLETED`.
