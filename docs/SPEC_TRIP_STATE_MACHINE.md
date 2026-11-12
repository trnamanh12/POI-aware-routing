# Specification: Dynamic In-Route Trip State Machine (`direction-eval`)

| Field | Value |
| :--- | :--- |
| **Version** | `1.0.0-SPEC` |
| **Status** | Binding Engineering & QA Contract |
| **Source PRD** | [`docs/PRD_DYNAMIC_IN_ROUTE_NAVIGATION.md`](PRD_DYNAMIC_IN_ROUTE_NAVIGATION.md) (Sections 3, 4 FR-5/FR-6/FR-7, 5, 9.2) |
| **Code Modules** | `models/session.py`, `services/state_machine.py`, `main.py`, `frontend/src/types/telemetry.ts`, `frontend/src/hooks/useTelemetryWebSocket.ts` |
| **Safety Standard** | ISO 26262 ASIL-B (Functional Safety) / NHTSA DOT HS 811 782 (Driver Distraction) |
| **Auto-Dismiss Timeout** | `15s` (Canonical resolution of PRD `15s` prose vs. `12s` ASCII mockup) |

---

## 1. Scope & Architectural Boundaries

This specification defines the deterministic trip lifecycle state machine for `direction-eval`. It governs state transitions, geofence hysteresis, missed-waypoint recovery, WebSocket/REST wire contracts, and NHTSA-compliant head-unit UI synchronization.

**Explicitly Out-of-Scope:** H3 spatial corridor mathematics, edge-expanded Dijkstra pathfinding internals, Gemini NLU query parsing, and multi-criteria POI utility scoring.

States are partitioned into three strict architectural tiers:

1. **Backend Persistent States (`models/session.py` -> `TripState`)**
   - Stored in `TripSession.state` inside `TripStateMachine.sessions[trip_id]`.
   - Survive across 1 Hz telemetry ticks and drive routing/geofence evaluation:
     - `INIT`
     - `NAVIGATING_DIRECT`
     - `NAVIGATING_LEG_1`
     - `AT_WAYPOINT`
     - `NAVIGATING_LEG_2`
     - `TRIP_COMPLETED`
2. **Backend Transient States (`models/session.py` -> `TripState`)**
   - `MISSED_WAYPOINT_HANDLER`: Entered and exited atomically within a single `update_telemetry()` execution. Never rests between 1 Hz ticks; its occurrence is signaled to clients via `transition_event` and `transient_state` fields on the emitted `STATE_UPDATE` frame before settling in `NAVIGATING_DIRECT`.
3. **Frontend UI-Only States (`frontend/src/`)**
   - `RECOMMENDATION_ACTIVE`: Client-side overlay state rendered on top of `NAVIGATING_DIRECT` (or `NAVIGATING_LEG_2`) when `POST /api/v1/recommend` returns a feasible `selected_poi`. Auto-dismisses after `15.0s` (`RECOMMENDATION_TIMEOUT`) without mutating backend `TripState` unless the driver taps `[ADD STOP]`.

---

## 2. State Catalog & Invariants

Every state enforces **Invariant `INV-1` (Terminal Destination Immutability)**: `session.verify_destination_integrity() == True` (`terminal_destination` non-null, `place_id` non-empty, and `active_plan.legs[-1].target.name == terminal_destination.name` when `active_plan.legs` is non-empty).

| State | Tier | Entry Condition | Allowed Actions / Events | Active Invariants |
| :--- | :--- | :--- | :--- | :--- |
| `INIT` | Backend Persistent | `TripSession` instantiated without an active route | `TRIP_INIT` | `INV-1` (`terminal_destination` locked) |
| `NAVIGATING_DIRECT` | Backend Persistent | Baseline route $C_t \to D$ active, or waypoint skipped/cancelled | `TELEMETRY_TICK_1HZ`, `POI_RECOMMENDED`, `USER_ACCEPT_WAYPOINT`, `GEOFENCE_DEST_ARRIVAL` | `INV-1`, `INV-2` ($D_{\text{access}}$ gate snapping), `active_waypoint == None` |
| `RECOMMENDATION_ACTIVE` | Frontend UI-Only | `POST /api/v1/recommend` returns `status == "SUCCESS"` with `selected_poi != None` | `USER_ACCEPT_WAYPOINT`, `USER_DISMISS_RECOMMENDATION`, `RECOMMENDATION_TIMEOUT` ($15.0\text{ s}$) | `INV-1`, NHTSA 2-second glance & 1-tap accept rule |
| `NAVIGATING_LEG_1` | Backend Persistent | Driver accepts waypoint $p$ (or session created with $p$) | `TELEMETRY_TICK_1HZ`, `GEOFENCE_WAYPOINT_ARRIVAL`, `MISSED_WAYPOINT_DETECTED`, `USER_CANCEL_WAYPOINT`, `USER_ACCEPT_WAYPOINT` (replace) | `INV-1`, `INV-2` ($p_{\text{entry}}$ snapping), `INV-3`, `INV-4`, `INV-5`, `active_waypoint != None` |
| `MISSED_WAYPOINT_HANDLER` | Backend Transient | $d_{\text{div}} > 250.0\text{ m} \land c_{\text{increasing\_dist}} \ge 2$ while in `NAVIGATING_LEG_1` | Atomic auto-transition to `NAVIGATING_DIRECT` | `INV-1`, `INV-5` (Zero reverse U-turns; $p$ purged) |
| `AT_WAYPOINT` | Backend Persistent | $d(C_t, p_{\text{entry}}) \le 30.0\text{ m} \land v_t < 0.5\text{ m/s}$ while in `NAVIGATING_LEG_1` | `TELEMETRY_TICK_1HZ`, `USER_RESUME_WAYPOINT`, `GEOFENCE_WAYPOINT_DEPARTURE` | `INV-1`, **Must NOT transition to `TRIP_COMPLETED`** |
| `NAVIGATING_LEG_2` | Backend Persistent | `USER_RESUME_WAYPOINT` or $d(C_t, p_{\text{exit}}) > 50.0\text{ m}$ from `AT_WAYPOINT` | `TELEMETRY_TICK_1HZ`, `GEOFENCE_DEST_ARRIVAL`, `POI_RECOMMENDED`, `USER_ACCEPT_WAYPOINT` | `INV-1`, `INV-2` ($D_{\text{access}}$ snapping) |
| `TRIP_COMPLETED` | Backend Persistent (Terminal) | $d(C_t, D_{\text{access}}) \le 30.0\text{ m} \land v_t < 0.5\text{ m/s}$ from `NAVIGATING_DIRECT` or `NAVIGATING_LEG_2` | Terminal sink (read-only session inspection) | `INV-1`, no further state transitions permitted |

---

## 3. Formal State Diagram (`stateDiagram-v2`)

```mermaid
stateDiagram-v2
    [*] --> INIT: Session Created

    INIT --> NAVIGATING_DIRECT: T-01 TRIP_INIT [waypoint == None]
    INIT --> NAVIGATING_LEG_1: T-02 TRIP_INIT [waypoint != None]

    state NAVIGATING_DIRECT {
        [*] --> DirectGuidance
        DirectGuidance --> RECOMMENDATION_ACTIVE: T-03 POI_RECOMMENDED
        RECOMMENDATION_ACTIVE --> DirectGuidance: T-05 USER_DISMISS_RECOMMENDATION
        RECOMMENDATION_ACTIVE --> DirectGuidance: T-06 RECOMMENDATION_TIMEOUT [15.0s]
    }

    NAVIGATING_DIRECT --> NAVIGATING_LEG_1: T-04 USER_ACCEPT_WAYPOINT
    NAVIGATING_DIRECT --> TRIP_COMPLETED: T-08 GEOFENCE_DEST_ARRIVAL [R <= 30m & v < 0.5 m/s]

    NAVIGATING_LEG_1 --> AT_WAYPOINT: T-10 GEOFENCE_WAYPOINT_ARRIVAL [R <= 30m & v < 0.5 m/s]
    NAVIGATING_LEG_1 --> MISSED_WAYPOINT_HANDLER: T-11 MISSED_WAYPOINT_DETECTED [d_div > 250m & c >= 2]
    NAVIGATING_LEG_1 --> NAVIGATING_DIRECT: T-13 USER_CANCEL_WAYPOINT

    MISSED_WAYPOINT_HANDLER --> NAVIGATING_DIRECT: T-12 Atomic Purge & Direct Reroute (Zero U-Turn)

    AT_WAYPOINT --> NAVIGATING_LEG_2: T-15 USER_RESUME_WAYPOINT
    AT_WAYPOINT --> NAVIGATING_LEG_2: T-16 GEOFENCE_WAYPOINT_DEPARTURE [R > 50m]

    NAVIGATING_LEG_2 --> TRIP_COMPLETED: T-19 GEOFENCE_DEST_ARRIVAL [R <= 30m & v < 0.5 m/s]
    NAVIGATING_LEG_2 --> NAVIGATING_LEG_1: T-20 USER_ACCEPT_WAYPOINT

    TRIP_COMPLETED --> [*]
```

---

## 4. Transition Matrix (`T-01` .. `T-20`)

| ID | Current State | Event / Trigger | Guard Condition (Exact) | Next State | Side Effects & Mutations | Wire Event Emitted |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `T-01` | `INIT` | `TRIP_INIT` | `waypoint == None && destination.place_id != ""` | `NAVIGATING_DIRECT` | Create `TripSession` with `active_waypoint = None`, `active_plan = baseline_plan`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_DIRECT"`, `transition_event: "TRIP_STARTED"`) |
| `T-02` | `INIT` | `TRIP_INIT` | `waypoint != None && active_plan != None && destination.place_id != ""` | `NAVIGATING_LEG_1` | Create `TripSession` with `active_waypoint = waypoint`, `diversion_coordinate = C_t`, `min_distance_to_waypoint = inf`, `consecutive_increasing_distance_count = 0`; assert `INV-1`. | `RecommendPOIResponse` (`status: "SUCCESS"`) + `STATE_UPDATE` (`state: "NAVIGATING_LEG_1"`, `transition_event: "WAYPOINT_ACCEPTED"`) |
| `T-03` | `NAVIGATING_DIRECT` | `POI_RECOMMENDED` | `response.status == "SUCCESS" && response.selected_poi != None` | `NAVIGATING_DIRECT` (UI: `RECOMMENDATION_ACTIVE`) | Frontend opens Recommendation Overlay Card and starts `15.0s` auto-dismiss timer; backend state unchanged. | REST `RecommendPOIResponse` |
| `T-04` | `NAVIGATING_DIRECT` (UI: `RECOMMENDATION_ACTIVE`) | `USER_ACCEPT_WAYPOINT` | `selected_poi != None && navigation_plan != None && verify_destination_integrity()` | `NAVIGATING_LEG_1` | Mutate existing session: set `active_waypoint`, `active_plan`, `diversion_coordinate = C_t`, `diversion_node_id`, reset `min_distance_to_waypoint = inf`, `consecutive_increasing_distance_count = 0`; append notification log; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_1"`, `transition_event: "WAYPOINT_ACCEPTED"`, `notification: "Added [POI]. Guidance to stop active."`) |
| `T-05` | `NAVIGATING_DIRECT` (UI: `RECOMMENDATION_ACTIVE`) | `USER_DISMISS_RECOMMENDATION` | `UI overlay active` | `NAVIGATING_DIRECT` (UI: `NAVIGATING_DIRECT`) | Frontend closes Recommendation Card and cancels `15.0s` timer; no backend mutation. | None (UI-local) |
| `T-06` | `NAVIGATING_DIRECT` (UI: `RECOMMENDATION_ACTIVE`) | `RECOMMENDATION_TIMEOUT` | `t_elapsed >= 15.0s` without user tap | `NAVIGATING_DIRECT` (UI: `NAVIGATING_DIRECT`) | Frontend auto-closes Recommendation Card; no backend mutation. | None (UI-local) |
| `T-07` | `NAVIGATING_DIRECT` | `TELEMETRY_TICK_1HZ` | `dist(C_t, D_access) > 30.0m \|\| v_t >= 0.5 m/s` | `NAVIGATING_DIRECT` | Update `last_telemetry = telemetry`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_DIRECT"`, `notification: null`) |
| `T-08` | `NAVIGATING_DIRECT` | `GEOFENCE_DEST_ARRIVAL` (`TELEMETRY_TICK_1HZ`) | `dist(C_t, D_access) <= 30.0m && v_t < 0.5 m/s` | `TRIP_COMPLETED` | Update `last_telemetry`; append `"Arrived at final destination: [D]. Trip completed."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "TRIP_COMPLETED"`, `transition_event: "TRIP_COMPLETED"`, `notification: "Arrived at final destination..."`) |
| `T-09` | `NAVIGATING_LEG_1` | `TELEMETRY_TICK_1HZ` | `!(d_div > 250.0m && c_increasing_dist >= 2) && !(dist(C_t, p_entry) <= 30.0m && v_t < 0.5 m/s)` | `NAVIGATING_LEG_1` | Update `last_telemetry`, `min_distance_to_waypoint`, and `consecutive_increasing_distance_count`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_1"`, `notification: null`) |
| `T-10` | `NAVIGATING_LEG_1` | `GEOFENCE_WAYPOINT_ARRIVAL` (`TELEMETRY_TICK_1HZ`) | `!(d_div > 250.0m && c_increasing_dist >= 2) && dist(C_t, p_entry) <= 30.0m && v_t < 0.5 m/s` | `AT_WAYPOINT` | Update `last_telemetry`; append `"Arrived at [POI]. Tap 'Resume' to continue to [D]."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "AT_WAYPOINT"`, `transition_event: "WAYPOINT_ARRIVED"`, `notification: "Arrived at [POI]..."`) |
| `T-11` | `NAVIGATING_LEG_1` | `MISSED_WAYPOINT_DETECTED` (`TELEMETRY_TICK_1HZ`) | `diversion_coordinate != None && dist(C_t, diversion_coordinate) > 250.0m && consecutive_increasing_distance_count >= 2` | `MISSED_WAYPOINT_HANDLER` | Enter transient handler; immediately execute `T-12` before returning from `update_telemetry()`. | (Folded into `T-12` atomic emission) |
| `T-12` | `MISSED_WAYPOINT_HANDLER` | `[auto-transient]` | Unconditional (atomic completion of `T-11`) | `NAVIGATING_DIRECT` | Set `active_waypoint = None`, `diversion_coordinate = None`, `diversion_node_id = None`, `min_distance_to_waypoint = inf`, `consecutive_increasing_distance_count = 0`; compute `shortest_path_expanded(current_edge, D_node)` with zero U-turn; update `active_plan`; append `"Skipped [POI]. Rerouting directly to [D]."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_DIRECT"`, `transient_state: "MISSED_WAYPOINT_HANDLER"`, `transition_event: "MISSED_WAYPOINT_SKIPPED"`, `notification: "Skipped [POI]. Rerouting directly to [D]."`) |
| `T-13` | `NAVIGATING_LEG_1` | `USER_CANCEL_WAYPOINT` | `active_waypoint != None` | `NAVIGATING_DIRECT` | Purge `active_waypoint = None`, reset diversion/distance trackers; compute direct route `C_t -> D`; append `"Cancelled stop [POI]. Rerouting directly to [D]."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_DIRECT"`, `transition_event: "WAYPOINT_CANCELLED"`, `notification: "Cancelled stop..."`) |
| `T-14` | `NAVIGATING_LEG_1` | `USER_ACCEPT_WAYPOINT` | `new_poi.place_id != active_waypoint.place_id && verify_destination_integrity()` | `NAVIGATING_LEG_1` | Replace `active_waypoint = new_poi`, `active_plan`, `diversion_coordinate = C_t`; reset `min_distance_to_waypoint = inf`, `consecutive_increasing_distance_count = 0`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_1"`, `transition_event: "WAYPOINT_REPLACED"`, `notification: "Updated stop to [new_poi]."`) |
| `T-15` | `AT_WAYPOINT` | `USER_RESUME_WAYPOINT` | `resume_signal == True` (via WS) or `POST /api/v1/trip/{trip_id}/resume` | `NAVIGATING_LEG_2` | Append `"Resuming route to [D]."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_2"`, `transition_event: "WAYPOINT_RESUMED"`, `notification: "Resuming route to [D]."`) |
| `T-16` | `AT_WAYPOINT` | `GEOFENCE_WAYPOINT_DEPARTURE` (`TELEMETRY_TICK_1HZ`) | `dist(C_t, p_exit) > 50.0m && resume_signal == False` | `NAVIGATING_LEG_2` | Update `last_telemetry`; append `"Resuming route to [D]."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_2"`, `transition_event: "WAYPOINT_AUTO_RESUMED"`, `notification: "Resuming route to [D]."`) |
| `T-17` | `AT_WAYPOINT` | `TELEMETRY_TICK_1HZ` | `dist(C_t, p_exit) <= 50.0m && resume_signal == False` | `AT_WAYPOINT` | Update `last_telemetry`; remain parked at waypoint; assert `INV-1`. | `STATE_UPDATE` (`state: "AT_WAYPOINT"`, `notification: null`) |
| `T-18` | `NAVIGATING_LEG_2` | `TELEMETRY_TICK_1HZ` | `dist(C_t, D_access) > 30.0m \|\| v_t >= 0.5 m/s` | `NAVIGATING_LEG_2` | Update `last_telemetry`; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_2"`, `notification: null`) |
| `T-19` | `NAVIGATING_LEG_2` | `GEOFENCE_DEST_ARRIVAL` (`TELEMETRY_TICK_1HZ`) | `dist(C_t, D_access) <= 30.0m && v_t < 0.5 m/s` | `TRIP_COMPLETED` | Update `last_telemetry`; append `"Arrived at final destination: [D]. Trip completed."` to `notifications_log`; assert `INV-1`. | `STATE_UPDATE` (`state: "TRIP_COMPLETED"`, `transition_event: "TRIP_COMPLETED"`, `notification: "Arrived at final destination..."`) |
| `T-20` | `NAVIGATING_LEG_2` | `USER_ACCEPT_WAYPOINT` | `selected_poi != None && navigation_plan != None && verify_destination_integrity()` | `NAVIGATING_LEG_1` | Set new `active_waypoint`, `active_plan`, `diversion_coordinate = C_t`; reset distance trackers; assert `INV-1`. | `STATE_UPDATE` (`state: "NAVIGATING_LEG_1"`, `transition_event: "WAYPOINT_ACCEPTED"`) |

### 4.1 Invalid & Idempotent Transitions

1. **Idempotent Duplicate Taps:**
   - `USER_ACCEPT_WAYPOINT` with `new_poi.place_id == session.active_waypoint.place_id` while in `NAVIGATING_LEG_1` $\to$ **No-op**, returns current state without resetting `min_distance_to_waypoint`.
   - `USER_RESUME_WAYPOINT` while already in `NAVIGATING_LEG_2` $\to$ **No-op**, returns `NAVIGATING_LEG_2` with `"Session is not at waypoint."`.
2. **Invalid `USER_RESUME_WAYPOINT`:**
   - Received in `INIT`, `NAVIGATING_DIRECT`, `NAVIGATING_LEG_1`, or `TRIP_COMPLETED` $\to$ **Rejected / No-op**, state unchanged, returns `"Session is not at waypoint."`.
3. **Terminal Sink (`TRIP_COMPLETED`):**
   - Any `TELEMETRY_TICK_1HZ`, `USER_ACCEPT_WAYPOINT`, `USER_CANCEL_WAYPOINT`, or `USER_RESUME_WAYPOINT` received while in `TRIP_COMPLETED` $\to$ **No-op**, state remains `TRIP_COMPLETED`.
4. **Out-of-Order / Stale Telemetry Ticks:**
   - If `session.last_telemetry != None` and `telemetry.timestamp < session.last_telemetry.timestamp`, the frame is **dropped** as stale (`notification: null`, state unchanged) to prevent corrupting `min_distance_to_waypoint` or geofence hysteresis.
5. **NHTSA Speed-Lockout ($v_t > 8\text{ km/h} \equiv 2.222\text{ m/s}$):**
   - While $v_t > 2.222\text{ m/s}$, the Frontend **must lock out** manual text keyboards and scrolling candidate lists. Only single-tap primary actions (`[ADD STOP]`, `[Dismiss]`, `[Resume]`) and voice queries are permitted.
6. **Destination Integrity Violation (`INV-1`):**
   - Any operation that fails `session.verify_destination_integrity()` raises `AssertionError` / HTTP `500`, rolls back the pending mutation, and sets `terminal_destination_intact: false` in error telemetry.

---

## 5. Geofence Hysteresis & Missed-Exit Algorithms

All distances use great-circle Haversine distance (`Coordinate.haversine_distance_m`) in meters.

### 5.1 Waypoint & Destination Ingress Geofence
- **Waypoint Ingress (`T-10`):** Evaluated in `NAVIGATING_LEG_1` against `poi.access_entry` (never `polygon_centroid`):
  $$d(C_t, p_{\text{entry}}) \le 30.0\text{ m} \quad \land \quad v_t < 0.5\text{ m/s}$$
- **Destination Ingress (`T-08`, `T-19`):** Evaluated in `NAVIGATING_DIRECT` and `NAVIGATING_LEG_2` against `terminal_destination.access_coordinate`:
  $$d(C_t, D_{\text{access}}) \le 30.0\text{ m} \quad \land \quad v_t < 0.5\text{ m/s}$$
- **Priority Rule:** In `NAVIGATING_LEG_1`, if the missed-waypoint condition (`5.3`) and ingress condition are evaluated in the same tick, **missed-waypoint (`T-11`) is checked first** only when $d_{\text{div}} > 250.0\text{ m} \land c_{\text{increasing\_dist}} \ge 2$.

### 5.2 Waypoint Egress Geofence (Auto-Resume)
- **Egress Hysteresis (`T-16`):** Evaluated in `AT_WAYPOINT` against `poi.access_exit` (falling back to `poi.access_entry` if `access_exit` is unset):
  $$d(C_t, p_{\text{exit}}) > 50.0\text{ m}$$
- The $20.0\text{ m}$ deadband between ingress ($30.0\text{ m}$) and egress ($50.0\text{ m}$) prevents GPS jitter while parked at the POI from prematurely triggering `NAVIGATING_LEG_2`.

### 5.3 Missed-Waypoint Detection & Jitter Reset
Evaluated on every valid `TELEMETRY_TICK_1HZ` in `NAVIGATING_LEG_1`:
1. Compute $d_{\text{poi}} = \text{Haversine}(C_t, p_{\text{entry}})$.
2. Update monotonic tracker:
   - If $d_{\text{poi}} > \text{min\_distance\_to\_waypoint}$: increment `consecutive_increasing_distance_count += 1`.
   - Else ($d_{\text{poi}} \le \text{min\_distance\_to\_waypoint}$): update `min_distance_to_waypoint = d_poi` and **reset** `consecutive_increasing_distance_count = 0` (eliminates transient GPS jitter false positives).
3. Compute diversion distance (if `diversion_coordinate != None`):
   $$d_{\text{div}} = \text{Haversine}(C_t, v_{\text{div}})$$
4. **Trigger (`T-11` -> `T-12`):**
   $$(d_{\text{div}} > 250.0\text{ m}) \quad \land \quad (c_{\text{increasing\_dist}} \ge 2)$$

---

## 6. Wire Protocol & Frontend Synchronization Contract

### 6.1 WebSocket Telemetry Endpoint
- **Canonical Endpoint:** `ws://<host>:<port>/api/v1/trip/{trip_id}/ws`
- **Legacy Alias (Current Codebase):** `ws://<host>:<port>/ws/trip/{trip_id}` (must remain supported or be aliased during migration).

#### Upstream Frame (`Client -> Server`, 1 Hz)
```json
{
  "action": "TELEMETRY_UPDATE",
  "payload": {
    "telemetry": {
      "latitude": 21.01450,
      "longitude": 105.83400,
      "speed_mps": 17.2,
      "heading_deg": 82.0,
      "vehicle_profile": "car",
      "timestamp": 1773489901.42
    },
    "resume_signal": false
  }
}
```
*(Backward compatibility: server shall also accept flat `{ "telemetry": { ... }, "resume_signal": false }` frames currently sent by `useTelemetryWebSocket.ts`.)*

#### Downstream `STATE_UPDATE` Frame (`Server -> Client`)
To resolve **Gap 2** (reliable UI rendering of the transient `MISSED_WAYPOINT_HANDLER` state), every `STATE_UPDATE` includes `transition_event` and optional `transient_state`:

```json
{
  "type": "STATE_UPDATE",
  "trip_id": "trip_hn_8941",
  "state": "NAVIGATING_DIRECT",
  "transient_state": "MISSED_WAYPOINT_HANDLER",
  "transition_event": "MISSED_WAYPOINT_SKIPPED",
  "terminal_destination_intact": true,
  "active_plan": {
    "total_duration_sec": 420.0,
    "total_distance_meters": 5800.0,
    "terminal_destination_intact": true,
    "legs": []
  },
  "notification": "Skipped Petrolimex Cổ Linh. Rerouting directly to VinUniversity."
}
```

- When `transient_state == "MISSED_WAYPOINT_HANDLER"` (or `transition_event == "MISSED_WAYPOINT_SKIPPED"`), the Frontend **must** trigger the `Stop Skipped` red flash banner and TTS prompt (`<= 3.5s`) even though `state` has already settled to `"NAVIGATING_DIRECT"`.

### 6.2 REST Control Endpoints
- `POST /api/v1/recommend`: Evaluates candidate POIs. Does **not** mutate an existing `NAVIGATING_DIRECT` session into `NAVIGATING_LEG_1` until accepted (or initializes `NAVIGATING_LEG_1` if creating a new session per legacy flow).
- `POST /api/v1/trip/{trip_id}/waypoint/accept`: Accepts a `selected_poi` + `navigation_plan` on an existing `NAVIGATING_DIRECT`, `NAVIGATING_LEG_1`, or `NAVIGATING_LEG_2` session (`T-04`, `T-14`, `T-20`).
- `POST /api/v1/trip/{trip_id}/waypoint/cancel`: Cancels `active_waypoint` from `NAVIGATING_LEG_1` and reroutes directly to $D$ (`T-13`).
- `POST /api/v1/trip/{trip_id}/resume`: Explicit resume from `AT_WAYPOINT` to `NAVIGATING_LEG_2` (`T-15`).
- `POST /api/v1/trip/{trip_id}/telemetry`: 1 Hz REST fallback returning `{ trip_id, state, transient_state, transition_event, notification, terminal_destination_intact, active_plan }`.

### 6.3 State-to-UI & Audio Mapping (NHTSA DOT HS 811 782)

| State / Event | IVI Primary Map (70%) | Recommendation / Action Panel (30%) | Instrument Cluster HUD | Audio TTS Cue ($\le 3.5\text{ s}$, $\le 16$ syllables) |
| :--- | :--- | :--- | :--- | :--- |
| `INIT` | Route preview $S \to D$ | Idle / Search input | `Ready • To: [D]` | None |
| `NAVIGATING_DIRECT` | Single blue polyline $C_t \to D$ | Hidden / Search widget | `To: [D] • ETA` | Turn-by-turn guidance |
| `RECOMMENDATION_ACTIVE` | Dimmed baseline + Leg 1 & Leg 2 preview | Active Card (`+Δt`, rating, 1-tap `[ADD STOP]`, `15s` countdown) | `Detour Candidate Found` | *"Found [Brand] on your right, adds [X] minutes. Tap Add Stop."* |
| `NAVIGATING_LEG_1` | Cyan polyline $C_t \to p_{\text{entry}}$; dashed magenta $p_{\text{exit}} \to D$ | Minimized stop chip (`Stop: [POI]`) + `[Cancel Stop]` | `Next Stop: [POI]` | *"Adding [POI]. Resuming to [D] after."* |
| `AT_WAYPOINT` | Vehicle centered on $p_{\text{entry}}$ | Full-width `[RESUME TRIP TO D]` button ($\ge 14\text{ mm}$) | `Arrived at Waypoint` | *"Arrived at [POI]. Tap Resume when ready."* |
| `NAVIGATING_LEG_2` | Solid blue polyline $C_t \to D$ | Cleared | `To: [D] • ETA` | *"Resuming route to [D]."* |
| `MISSED_WAYPOINT_HANDLER` (transient) | Instant switch to direct polyline $C_t \to D$ | Red flash banner: `Stop Skipped` (auto-clear 4s) | `Rerouting directly to [D]` | *"Skipped [POI]. Continuing straight to [D]."* |
| `TRIP_COMPLETED` | Destination arrival flag at $D_{\text{access}}$ | Summary card: `Trip Finished` | `Arrived at [D]` | *"You have arrived at your destination."* |

---

## 7. Implementation Delta (Codebase Gap Closure)

| Module | Current Gap | Required Change |
| :--- | :--- | :--- |
| `models/session.py` | No `transition_event` or `transient_state` fields on `TripNotification`; `verify_destination_integrity()` only checked inside `update_telemetry()`. | Add `TransitionEvent` enum/literal; call `verify_destination_integrity()` in `accept_waypoint()`, `cancel_waypoint()`, and `resume_waypoint()`. |
| `services/state_machine.py` | 1. Missing `accept_waypoint()` (`T-04`, `T-14`, `T-20`).<br>2. Missing `cancel_waypoint()` (`T-13`).<br>3. `update_telemetry()` returns `(TripState, Optional[str])`, hiding `MISSED_WAYPOINT_HANDLER`.<br>4. No stale-timestamp guard (`telemetry.timestamp < last_telemetry.timestamp`). | Implement `accept_waypoint()` and `cancel_waypoint()`; return structured `TransitionResult(state, transient_state, transition_event, notification)`; add stale-timestamp check; reset `min_distance_to_waypoint = inf` and `consecutive_increasing_distance_count = 0` on waypoint accept/purge. |
| `main.py` | 1. WS route is `/ws/trip/{trip_id}` instead of `/api/v1/trip/{trip_id}/ws`.<br>2. WS response omits `type: "STATE_UPDATE"`, `transient_state`, `transition_event`, and `active_plan`.<br>3. Missing `/waypoint/accept` and `/waypoint/cancel` REST endpoints. | Add `/api/v1/trip/{trip_id}/ws` (keeping `/ws/trip/{trip_id}` as alias); accept both `{ action, payload }` and flat `{ telemetry, resume_signal }`; emit full `STATE_UPDATE` schema; add `/waypoint/accept` and `/waypoint/cancel`. |
| `frontend/src/types/telemetry.ts` & `useTelemetryWebSocket.ts` | 1. `TelemetryWSIncoming` lacks `transient_state`, `transition_event`, and `active_plan`.<br>2. Hook connects to `/ws/trip/{tripId}`. | Extend `TelemetryWSIncoming` with `transient_state?`, `transition_event?`, `active_plan?`; handle `transition_event === "MISSED_WAYPOINT_SKIPPED"` to trigger `Stop Skipped` banner; enforce `15s` auto-dismiss timer for `RECOMMENDATION_ACTIVE`. |

---

## 8. Spec-to-Test Verification Matrix

| Spec ID | Backend Test (`pytest`) | Frontend Test | Key Assertion |
| :--- | :--- | :--- | :--- |
| `T-01` | `tests/test_state_machine.py::test_init_direct_session` | `useTelemetryWebSocket.test.ts::initializes_direct` | `waypoint=None` $\implies$ `state == NAVIGATING_DIRECT` |
| `T-02` | `tests/test_state_machine.py::test_state_machine_transition` | — | `waypoint!=None` $\implies$ `state == NAVIGATING_LEG_1` |
| `T-03`, `T-05`, `T-06` | `tests/test_api.py::test_recommend_poi_success` | `RecommendationCard.test.tsx::auto_dismisses_at_15s` | Overlay opens on `SUCCESS`; dismisses on tap or `15.0s` timeout |
| `T-04`, `T-14`, `T-20` | `tests/test_state_machine.py::test_accept_waypoint_on_active_session` | `App.test.tsx::accept_waypoint_transitions_to_leg_1` | `NAVIGATING_DIRECT` $\to$ `NAVIGATING_LEG_1` with reset trackers |
| `T-07`, `T-09`, `T-18` | `tests/test_state_machine.py::test_enroute_telemetry_preserves_state` | — | En-route ticks outside geofence preserve current state |
| `T-08`, `T-19` | `tests/test_state_machine.py::test_destination_arrival_completes_trip` | `HudBanner.test.tsx::renders_trip_completed` | `dist <= 30m && v < 0.5` $\implies$ `TRIP_COMPLETED` |
| `T-10` | `tests/test_state_machine.py::test_state_machine_transition` | `HudBanner.test.tsx::renders_at_waypoint_resume_cta` | `dist <= 30m && v < 0.5` at $p_{\text{entry}}$ $\implies$ `AT_WAYPOINT` (not `TRIP_COMPLETED`) |
| `T-11`, `T-12` | `tests/test_missed_waypoint.py::test_missed_waypoint_auto_reroute` | `useTelemetryWebSocket.test.ts::surfaces_missed_waypoint_banner` | `d_div > 250m && c >= 2` $\implies$ `transient_state == MISSED_WAYPOINT_HANDLER`, `state == NAVIGATING_DIRECT`, `active_waypoint is None` |
| `T-13` | `tests/test_state_machine.py::test_cancel_waypoint_reroutes_direct` | `App.test.tsx::cancel_stop_returns_to_direct` | `NAVIGATING_LEG_1` $\to$ `NAVIGATING_DIRECT`, `active_waypoint is None` |
| `T-15` | `tests/test_state_machine.py::test_state_machine_transition` | `App.test.tsx::resume_button_triggers_leg_2` | `AT_WAYPOINT` + `resume_signal` $\implies$ `NAVIGATING_LEG_2` |
| `T-16`, `T-17` | `tests/test_state_machine.py::test_auto_resume_egress_hysteresis` | — | `dist <= 50m` stays `AT_WAYPOINT`; `dist > 50m` $\implies$ `NAVIGATING_LEG_2` |
| `4.1` (Invalid/Stale) | `tests/test_state_machine.py::test_invalid_resume_and_stale_ticks` | `RecommendationCard.test.tsx::speed_lockout_above_8kmh` | Stale tick dropped; `resume` outside `AT_WAYPOINT` is no-op; UI locks keyboard $> 8\text{ km/h}$ |
| `INV-1` .. `INV-5` | `tests/test_destination_integrity.py`, `tests/test_access_snapping.py`, `tests/test_kinematic_boundary.py`, `tests/test_turn_penalty.py`, `tests/test_missed_waypoint.py` | — | `verify_destination_integrity() == True` across all transitions |
