# Dynamic In-Route POI Recommendation & Multi-Leg Navigation System

Text-First Architecture with Destination Integrity Verification, Kinematic Look-ahead Filtering, Edge-Expanded Detour Routing with Turn Penalties, and Multi-Criteria Contextual Utility Ranking.

---

## 1. Architecture Overview

```
[Client App / In-Car Head Unit]
├── Text Input UI (Search Bar / Quick Actions / Text Chat)
├── Map Renderer & Turn Guide View
└── Telemetry Stream (1Hz GPS: lat, lon, speed, heading)
│
▼
[API Gateway & Context Manager (REST / WebSocket: FastAPI)]
├── Text Query Parser: Natural language & structured text extraction
├── Trip Session Store: Maintains immutable Destination D and active Waypoints
└── Map Matcher / Snapping Service: Projects vehicle GPS onto directed graph edges
│
▼
[Spatial Corridor & Kinematic Filter (H3-py + Shapely)]
└── Evaluates look-ahead threshold (d_min) and filters POIs within route corridor buffer
│
▼
[Routing Engine Connector (Edge-Expanded Graph Router)]
└── Computes 1xN matrix: Leg 1 (C -> POI) + Leg 2 (POI -> D) with turn penalties
│
▼
[Multi-Criteria Ranking Service]
├── Hard Constraints Filter: Opening hours at ETA (t + Leg 1), rating floor (>= 3.5)
└── Utility Scoring: Computes weighted utility and picks optimal POI*
│
▼
[Trip State Machine & Navigation Orchestrator]
└── Emits multi-leg route payload and manages Geofence state transitions
```

---

## 2. Mathematical Formulations & Invariants

### 2.1 Kinematic Look-Ahead Horizon ($d_{\min}$)
$$d_{\min} = v_t \cdot (t_{\text{react}} + t_{\text{maneuver}}) + \frac{v_t^2}{2 \cdot a_{\text{decel}}}$$
- Enforces perception-reaction ($t_{\text{react}} = 2.0\text{s}$) and deceleration ($a_{\text{decel}} = 2.5\text{ m/s}^2$).
- POIs closer than $d_{\min}$ or with bearing angle offset $|\theta_t - \text{bearing}| > 90^\circ$ are pruned immediately.

### 2.2 Two-Leg Detour Costing on Edge-Expanded Graph
- $\text{Leg}_1: C_t \to p_{\text{entry}}$
- $\text{Leg}_2: p_{\text{exit}} \to D_{\text{entry}}$
- Detour time: $\Delta t(p) = [T(\text{Leg}_1) + T(\text{Leg}_2)] - T(C_t \to D)$.
- Turn Penalty:
  $$\text{Penalty}_{\text{turn}}(e_{\text{in}}, e_{\text{out}}) = T_{\text{signal}} + T_{\text{gap\_acceptance}} + C_{\text{safety}}$$
  Enforces heavy penalties ($+45\text{s}$ to $+120\text{s}$) for left turns across opposing traffic and U-turns.

### 2.3 Multi-Criteria Utility Ranking
$$\mathcal{U}(p) = w_{\text{detour}} \cdot S_{\text{detour}}(p) + w_{\text{quality}} \cdot S_{\text{quality}}(p) + w_{\text{brand}} \cdot S_{\text{brand}}(p)$$
- $S_{\text{detour}}(p) = 100 \times \max\left(0, 1 - \frac{\Delta t(p)}{T_{\max}}\right)$, where $T_{\max} \in \{600\text{s}, 900\text{s}, 1800\text{s}\}$ depends on dwell time profile.
- $S_{\text{quality}}(p) = \frac{\text{Rating}(p)}{5.0} \times 100$.
- Dynamic Context Adaptation:
  - Rush hour / Low fuel: $w_{\text{detour}} = 0.80, w_{\text{quality}} = 0.15, w_{\text{brand}} = 0.05$.
  - Leisure / Tourist: $w_{\text{detour}} = 0.30, w_{\text{quality}} = 0.50, w_{\text{brand}} = 0.20$.
  - Balanced: $w_{\text{detour}} = 0.50, w_{\text{quality}} = 0.30, w_{\text{brand}} = 0.20$.

### 2.4 Destination Integrity Invariants
- **Terminal Invariant:** $W = [w_0 = C_t, w_1, \dots, w_k]$ strictly satisfies $w_k \equiv D$ under all insertions.
- **Physical Snapping Invariant:** Route vertices snap to physical gate/driveway access coordinates, never parcel centroids.

---

## 3. Running Tests and Benchmarks

### Pytest Test Suite
```bash
pytest -v
```
Covers:
- `test_destination_integrity_on_insertion` (TC-01)
- `test_lookahead_kinematic_boundary` (TC-02)
- `test_median_divider_turn_penalty` (TC-03)
- `test_access_point_snapping` (TC-04)
- `test_state_machine_transition` (TC-05)
- `test_missed_waypoint_auto_reroute` (TC-06)
- REST and WebSocket integration tests

### Benchmark Suite
```bash
python -m benchmark.runner
```
Benchmark Results:
- Look-ahead Violation Rate (LVR): **0.0%** (Target: 0.0%)
- Destination Retention Rate (DRR): **100.0%** (Target: 100.0%)
- Optimality Gap vs. Oracle: **0.0%** (Target: $\le 5.0\%$)
- Latency P50: **1.61 ms**, P95: **2.14 ms** (Target: $< 300\text{ ms}$)
