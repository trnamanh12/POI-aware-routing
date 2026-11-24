# Modular Slice Specifications Directory

This directory stores frozen, version-controlled behavioral specifications for each capability slice in `direction-eval`.

## Architecture & Intent Ledger
- **Source PRDs:** `docs/PRD_DYNAMIC_IN_ROUTE_NAVIGATION.md` (74KB) and `docs/SPEC_TRIP_STATE_MACHINE.md` (27KB).
- **Rule of Slices:** Rather than loading the massive 74KB PRD into every agent context, the `lit-specifier` decomposes requirements into small, self-contained slice specs (<150 lines).
- **Intent Persistence:** Human decisions and answers to `Open Questions` at Gate 1 are permanently committed here, eliminating Intent Debt.

## Slices Catalog
1. `slice1_kinematic_corridor.md`: Kinematic Look-ahead Horizon and H3 Corridor Filtering.
2. `slice2_routing_engine.md`: Edge-Expanded Turn Penalties and Detour Routing.
3. `slice3_contextual_ranking.md`: Temporal Opening Hours and Multi-Criteria Utility Ranking.
4. `slice4_trip_state_machine.md`: Geofence Transitions, Destination Integrity, and Egress Hysteresis.
5. `slice5_transport_ingest.md`: Natural Language Query Parsing and 1Hz WebSocket Telemetry.
6. `slice6_benchmark_oracle.md`: Ground Truth Synthetic Oracle and Regression Baselines.
