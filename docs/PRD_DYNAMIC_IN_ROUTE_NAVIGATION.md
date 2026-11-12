# Product Requirements Document (PRD)
## Dynamic In-Route POI Recommendation & Multi-Leg Navigation System (`direction-eval`)

| Document Attribute | Specification |
| :--- | :--- |
| **Document Version** | 1.0.0-PROD |
| **Document Status** | Approved for Implementation / Architecture Ready |
| **Author** | Principal Product Manager & Automotive Systems Architect |
| **Target Platform** | Automotive In-Vehicle Infotainment (IVI) & Fleet Head Units |
| **Initial Map Coverage** | Hanoi Cổ Linh Corridor & Vietnam Primary Arterials via OpenStreetMap (OSM) |
| **NLU Engine** | Google Gemini 2.5 Flash API with Local Deterministic Regex Fallback |
| **Routing SLA (P95)** | $< 10\text{ ms}$ (Deterministic Edge-Expanded Graph) |
| **Safety Certification** | ISO 26262 ASIL-B Aware / NHTSA Visual-Manual Guidelines (DOT HS 811 782) |

---

## 1. Executive Summary & Strategic Rationale

### 1.1 Product Vision & Mission Statement
* **Product Vision:** To redefine in-cabin navigation by transforming opportunistic, in-route detours into a zero-cognitive-overhead, kinematically safe, and mathematically guaranteed multi-leg journey.
* **Mission Statement:** Build an automotive-grade in-route POI recommendation engine that eliminates destination obliteration, prevents high-speed exit panic, respects physical median barriers, and routes to physical access driveways with sub-$10\text{ ms}$ determinism.

### 1.2 Problem Taxonomy: The Anatomy of In-Route Navigation Failures
During an active trip toward terminal destination $D$, existing consumer navigation apps (e.g., standard smartphone apps, baseline factory navigation) exhibit five critical failure modes when a driver issues a detour request (e.g., *"Find a gas station"*):

```
                                CRITICAL DEFECT TAXONOMY
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ 1. Destination Obliteration: Terminal D is overwritten by waypoint; driver stranded.    │
│ 2. Kinematic Blindness: Exit suggested within braking distance (v_t = 80 km/h, d < 50m).│
│ 3. Median-Blind Routing: Illegal left turn across continuous concrete barrier.         │
│ 4. Centroid Snapping: Vehicle routed into pedestrian mall/lake/field centroid.         │
│ 5. Missed-Exit Panic: Driver misses exit; system demands illegal 180° reverse U-turn.  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

1. **Destination Obliteration (Terminal Loss):**
   * *Mechanism:* The navigation session replaces destination $D$ with waypoint $p$. Once $p$ is reached, the route terminates, forcing the driver to re-enter $D$ manually while operating the vehicle.
   * *Impact:* Severe driver frustration, dangerous manual touchscreen interaction at speed, lost trip context.
2. **Kinematic Blindness (Physics Violation):**
   * *Mechanism:* Spatial queries search a simple Euclidean radius around current coordinate $C_t$. An exit $80\text{ m}$ ahead is surfaced while traveling at $80\text{ km/h}$ ($22.2\text{ m/s}$).
   * *Impact:* Perception-reaction time ($t_{\text{react}} = 2.0\text{s}$) consumes $44.4\text{ m}$; remaining $35.6\text{ m}$ requires an impossible deceleration of $6.9\text{ m/s}^2$ ($0.7\text{ g}$), causing violent braking, lane-swerving, or rear-end collisions.
3. **Median-Blind Detours (Topological Ignorance):**
   * *Mechanism:* Node-based Dijkstra searches ignore turn-maneuver constraints and median dividers. A POI on the opposing carriageway is chosen because Euclidean distance is $15\text{ m}$, ignoring the solid concrete barrier separating the directions.
   * *Impact:* Navigation instructs illegal left turns across medians or forces high-risk U-turns across multiple active traffic lanes.
4. **Centroid Snapping (Access Point Inaccuracy):**
   * *Mechanism:* Large estates (shopping centers, truck stops, airports) are represented as 2D spatial polygons. Routers snap to the geometric centroid $(x_c, y_c)$, which often lies inside an inaccessible building, golf course, or adjacent impassable alleyway.
   * *Impact:* Vehicle is routed to an exterior back fence or dead-end with no drivable access to the POI.
5. **Missed-Exit Panic (Hostile Recovery):**
   * *Mechanism:* When a driver bypasses a recommended waypoint exit, the legacy state machine insists on reaching waypoint $p$, generating immediate U-turn instructions on access-controlled highways.
   * *Impact:* Extreme driver panic, illegal reversing on expressway shoulders, or hazardous multi-lane U-turns.

### 1.3 Market Gap Analysis
The automotive market is divided between legacy Tier-1 OEM navigation and projected mobile solutions (Apple CarPlay / Android Auto). Neither natively solves the in-route kinematic problem:

| Evaluation Dimension | Legacy OEM In-Cabin Navigation | Mobile Phone Projection (CarPlay/AA) | `direction-eval` System |
| :--- | :--- | :--- | :--- |
| **Destination Integrity** | Often replaces destination with waypoint or requires complex multi-step submenu clicks. | App-dependent; frequently flattens destination into intermediate stop without atomic recovery. | **Strict Terminal Invariant:** $w_k \equiv D$ enforced at data model and state machine layers. |
| **Kinematic Awareness** | Static distance thresholds ($500\text{ m}$), unresponsive to instantaneous vehicle speed. | High latency ($1-3\text{ s}$ GPS polling via projection); ignores CAN-bus velocity and braking physics. | **Dynamic Look-ahead Horizon:** $d_{\min} = v_t(t_{\text{react}} + t_{\text{maneuver}}) + \frac{v_t^2}{2a_{\text{decel}}}$. |
| **Median Divider Modeling** | Primitive node-based penalty; frequently fails on newer concrete barriers. | High-level graph; frequently suggests illegal left turns across divided boulevards. | **Edge-Expanded Digraph:** Turn penalty matrix with $+90,000\text{s}$ barrier penalty (hard prune). |
| **Snapping Topology** | Snaps to parcel centroid or nearest arbitrary road segment. | Snaps to Google/Apple POI centroid; access road often incorrect for large facilities. | **Physical Driveway Dual-Gate Snapping:** Distinct $p_{\text{entry}}$ and $p_{\text{exit}}$ vertices. |
| **Missed-Waypoint Recovery** | Loops recalculation to missed stop for multiple kilometers; demands U-turns. | Persistent recalculation to missed pin; driver must manually cancel waypoint on screen. | **Zero Reverse U-Turn Guarantee:** Automatic silent waypoint drop and direct trajectory recovery to $D$. |
| **Compute Latency & Offline** | Fast offline routing, but poor recommendation heuristics. | Requires persistent 4G/5G; fails in rural dead zones or mountain tunnels. | **Sub-$10\text{ ms}$ P95 Routing:** Hybrid Cloud NLU + Zero-dependency local deterministic engine. |

### 1.4 Core Value Propositions
1. **Uncompromised Driver Safety:** Absolute elimination of last-second braking cues, prohibited median crossings, and expressway U-turns.
2. **Cognitive Ergonomics (NHTSA Compliant):** Glanceable 1-tap decision cards designed for sub-2-second visual acquisition.
3. **Zero-Friction Route Adaptation:** Spoken or typed requests generate fully costed multi-leg plans without disrupting the baseline trip destination.

---

## 2. Personas & In-Cabin User Journeys

### 2.1 Persona Matrix

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                 PERSONA OVERVIEW                                       │
├──────────────────────────┬───────────────────────────┬─────────────────────────────────┤
│ Persona 1: Commuter Minh │ Persona 2: Courier Linh   │ Persona 3: Road-tripper David   │
│ - Speed: 60-90 km/h      │ - Speed: 30-50 km/h       │ - Speed: 70-100 km/h            │
│ - Urgent: Low Fuel (5L)  │ - Tight SLA: 15-min drop  │ - Leisure: Hungry Family        │
│ - Highway Arterial       │ - Urban Congestion        │ - Rural / Expressway            │
│ - w_detour: 0.80         │ - w_detour: 0.80          │ - w_quality: 0.50, w_detour: 0.3│
└──────────────────────────┴───────────────────────────┴─────────────────────────────────┘
```

#### Persona 1: Highway Commuter with Critical Low Fuel
* **Profile:** Minh Tran, 34, Senior Software Architect driving an ICE Sedan on Ring Road 3 / Cổ Linh expressway corridor during evening rush hour ($v_t \approx 75\text{ km/h}$). Fuel light turns on ($< 50\text{ km}$ remaining).
* **Cognitive Context:** High stress, heavy traffic, low fuel anxiety. Glance budget is strictly $\le 1.5\text{ seconds}$.
* **User Intent:** *"Find Petrolimex gas station right now with minimal delay."*
* **End-to-End User Journey:**
  1. Driver presses steering wheel PTT button: *"Tìm cây xăng Petrolimex gần nhất tiện đường"*.
  2. Cloud Gemini NLU parses category `FUEL`, brand `Petrolimex`, and context `LOW_FUEL`.
  3. System calculates $d_{\min} = 20.83 \cdot (2.0 + 1.0) + \frac{20.83^2}{5.0} = 62.5 + 86.8 = 149.3\text{ m}$. All stations $< 150\text{ m}$ ahead or on opposing divided lanes are instantly pruned.
  4. System routes Leg 1 to Petrolimex entry gate ($1.8\text{ km}$ ahead on right) and Leg 2 back to home destination $D$. Detour overhead $\Delta t = +114\text{ s}$ ($1.9\text{ min}$).
  5. Audio prompt fires: *"Found Petrolimex on your right in 1.8 kilometers, adding 2 minutes. Tap Add Stop."*
  6. Driver taps 1-tap accept. Itinerary transitions to `NAVIGATING_LEG_1`.
  7. Vehicle enters station gate ($R \le 30\text{ m}$, $v_t < 0.5\text{ m/s}$); state changes to `AT_WAYPOINT`.
  8. Driver refuels, drives out of station gate ($R > 50\text{ m}$); state auto-resumes to `NAVIGATING_LEG_2` toward home.
* **Failure / Edge Recovery Journey:**
  * Minh is boxed in by two heavy container trucks and cannot merge right to take the exit ramp.
  * Vehicle passes diversion point by $> 250\text{ m}$; distance to station monotonically increases for 3 consecutive seconds.
  * System detects missed exit; drops Petrolimex silently; recalculates path directly to home $D$ without suggesting a U-turn; surfaces next available station $6\text{ km}$ downstream.

#### Persona 2: Fleet / Urban Delivery Driver on Strict Delivery Schedule
* **Profile:** Linh Nguyen, 28, Last-Mile Courier operating a delivery van in Long Biên district with 18 scheduled drops. Needs cash from an ATM to pay a vendor.
* **Cognitive Context:** Dense urban motorbike traffic, tight delivery time window ($\pm 10\text{ min}$ SLA penalty). Cannot afford unnecessary left turns or U-turns.
* **User Intent:** *"Find an ATM with zero parking hassle under 4 minutes detour."*
* **End-to-End User Journey:**
  1. Linh uses quick-action screen widget: `[ATM Stop]`.
  2. NLU processes category `ATM`, dwell profile `QUICK_STOP` ($T_{\max} = 600\text{ s}$), context `COMMUTE_RUSH_HOUR` ($w_{\text{detour}} = 0.80$).
  3. Edge-expanded router computes 5 candidates. Candidate A is across a 4-lane median ($+90,000\text{ s}$ penalty, pruned). Candidate B is along the curb with right-in/right-out access ($\Delta t = +90\text{ s}$).
  4. System presents Candidate B with one-tap accept.
  5. Linh accepts; follows guidance; stops at curb; withdraws cash; resumes route to customer delivery point.
* **Failure / Edge Recovery Journey:**
  * Construction blocks the curb in front of Candidate B. Linh drives straight past.
  * Geofence hysteresis detects departure from waypoint ingress vector. State transitions to direct guidance toward delivery customer. Trip integrity is $100\%$ preserved.

#### Persona 3: Family Road-tripper Seeking Quality Rest Stop
* **Profile:** David & Mai, 40s, driving an SUV with two young children on the expressway toward Hạ Long ($v_t \approx 90\text{ km/h}$). Kids are hungry and restless.
* **Cognitive Context:** Auditory distraction from children, high speed, preference for clean facilities, high ratings, and sit-down dining.
* **User Intent:** *"Find a highly rated restaurant on the way with good parking."*
* **End-to-End User Journey:**
  1. Driver voice command: *"Find a family-friendly restaurant along our route."*
  2. NLU assigns context `TOURIST` / `LEISURE_TRIP` ($w_{\text{quality}} = 0.50$, $w_{\text{detour}} = 0.30$, $w_{\text{brand}} = 0.20$).
  3. Hard filter verifies opening hours at projected arrival time $t_{\text{now}} + T(\text{Leg}_1)$ and rating $\ge 4.0$.
  4. Best candidate is selected ($4.6\star$, clean rest stop, $+7\text{ min}$ detour).
  5. Itinerary inserts Leg 1 to rest stop entrance and Leg 2 from rest stop exit to Hạ Long hotel.
* **Failure / Edge Recovery Journey:**
  * Rest stop parking lot is packed with tour buses; driver decides to skip and continues on highway.
  * System immediately suppresses waypoint upon crossing $250\text{ m}$ threshold, keeping terminal destination Hạ Long active and offering an alternative stop $15\text{ km}$ ahead.

---

## 3. Product Principles & Architectural Invariants

The system is governed by five non-negotiable architectural invariants:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                         THE 5 IMMUTABLE ARCHITECTURAL LAWS                             │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ LAW 1: Terminal Destination Immutability (w_k ≡ D strictly preserved across all states)│
│ LAW 2: Physical Access Integrity (Never snap to polygon centroid; snap to access gates)│
│ LAW 3: Kinematic Look-Ahead Feasibility (d_min thresholding & forward bearing checks) │
│ LAW 4: Asymmetric Turn Costing (Penalize opposing traffic gaps; block physical medians)│
│ LAW 5: Graceful Abandonment & Zero Reverse U-Turns (Missed exit drops stop instantly)  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### Law 1: Destination Immutability (Terminal Invariant)
* **Formal Definition:** Let the navigation itinerary be an ordered sequence of waypoints $W = [w_0 = C_t, w_1, \dots, w_k]$ where $C_t$ is current vehicle location and $w_k$ is the final destination.
* **Invariant:** For all state mutations $M(W) \to W'$, $w_{|W'|-1} \equiv D$ must strictly hold.
* **System Enforcement:** The `TripSession` domain model enforces:
  ```python
  assert session.verify_destination_integrity(), "FATAL: Terminal Destination Invariant violated!"
  ```
  Any API payload, routing operation, or state machine transition that mutates or deletes $D$ raises an immediate invariant assertion failure, rolls back state, and logs a critical telemetry event.

### Law 2: Physical Access Integrity (Access Gate Snapping)
* **Formal Definition:** Routing vertices for any POI $p$ or destination $D$ must belong strictly to the drivable road network edges corresponding to surveyed access driveway gates:
  $$\text{Vertex}(p) \in \{p_{\text{entry}}, p_{\text{exit}}\} \subset \mathcal{E}_{\text{drivable}}$$
* **Invariant:** $\text{Vertex}(p) \neq \text{Centroid}(p_{\text{polygon}})$. The parcel centroid is restricted to rendering map icons and is strictly prohibited from participating in Dijkstra shortest-path calculations.

### Law 3: Kinematic Look-Ahead Feasibility
* **Formal Definition:** A candidate POI $p$ is kinematically feasible if and only if:
  $$\text{Distance}(C_t, p_{\text{entry}}) \ge d_{\min}(v_t) \quad \land \quad |\theta_t - \text{bearing}(C_t, p_{\text{entry}})| \le 90^\circ$$
  where:
  $$d_{\min}(v_t) = v_t \cdot (t_{\text{react}} + t_{\text{maneuver}}) + \frac{v_t^2}{2 \cdot a_{\text{decel}}}$$
* **Constants:** Driver perception-reaction $t_{\text{react}} = 2.0\text{ s}$, lane-change maneuver buffer $t_{\text{maneuver}} = 1.0\text{ s}$ (highway), passenger comfort deceleration $a_{\text{decel}} = 2.5\text{ m/s}^2$.

### Law 4: Asymmetric Turn Costing & Physical Barrier Enforcement
* **Formal Definition:** The routing graph is an edge-expanded directed graph $G_E = (V_E, E_E)$ where each vertex $e \in V_E$ is a directed road segment. Transitions between incoming edge $e_{\text{in}}$ and outgoing edge $e_{\text{out}}$ across junction node $v$ incur an explicit turn cost:
  $$\text{Cost}(e_{\text{in}}, e_{\text{out}}) = \text{TravelTime}(e_{\text{out}}) + \text{Penalty}_{\text{turn}}(e_{\text{in}}, e_{\text{out}})$$
  $$\text{Penalty}_{\text{turn}} = T_{\text{signal}} + T_{\text{gap\_acceptance}} + C_{\text{safety}}$$
* **Invariant:** If $e_{\text{in}}$ and $e_{\text{out}}$ require traversing a continuous physical barrier (`has_physical_divider == True`), $\text{Penalty}_{\text{turn}} \ge 90,000\text{ s}$. The transition is omitted from the expanded graph.

### Law 5: Graceful Abandonment & Zero Reverse U-Turn Policy
* **Formal Definition:** If vehicle trajectory departs from the planned waypoint approach corridor such that distance to $p_{\text{entry}}$ increases monotonically after passing the diversion node $v_{\text{div}}$:
  $$\text{dist}(C_t, v_{\text{div}}) > 250\text{ m} \quad \land \quad \frac{\partial}{\partial t}\text{dist}(C_t, p_{\text{entry}}) > 0 \quad (\text{for } N \ge 2\text{ samples})$$
  the system triggers `MISSED_WAYPOINT_HANDLER`, purges $p$, and recalculates direct route $C_t \to D$.
* **Invariant:** Guidance shall never emit a U-turn instruction whose sole purpose is returning to an unvisited, bypassed waypoint.

---

## 4. Detailed Functional Requirements (FR)

### FR-1: Natural Language & Text Query Ingestion (Hybrid LLM + Deterministic Fallback)
* **Description:** Ingests unconstrained driver text or speech queries, parses categorical intent, extracts preferred brands, infers dwell time elasticity, and maps context to trip profiles.
* **User Story:** *As a driver, I want to say "Find a Petrolimex station on the way" or "We need coffee" so that the system understands what I want without forcing me through complex UI category pickers.*
* **Inputs:**
  * `query_text` (String): Raw utterance or typed string (e.g., *"xe sắp hết xăng kiếm cây petrolimex tiện đường"*).
  * `vehicle_telemetry` (Object): Current speed, heading, coordinate.
  * `active_destination` (Destination): Current trip target.
* **Processing Logic:**
  1. **Primary NLU (Google Gemini 2.5 Flash API):**
     * Prompt template requests structured JSON output matching schema: `POICategory`, `preferred_brands`, `trip_context`, `max_acceptable_detour_sec`, `min_rating`.
     * API timeout is strictly enforced at $800\text{ ms}$.
  2. **Zero-Dependency Deterministic Fallback (`services/query_parser.py`):**
     * If Gemini API times out, returns HTTP 503/504, or network connectivity is severed, the system immediately invokes the local regex engine.
     * Keyword dictionary maps Vietnamese and English tokens:
       * `fuel`: `["xăng", "dầu", "petrol", "gas", "nhiên liệu", "refuel"]`
       * `cafe`: `["cà phê", "cafe", "coffee", "highlands", "starbucks"]`
       * `atm`: `["atm", "rút tiền", "ngân hàng", "bank", "cash"]`
       * `restaurant`: `["ăn", "cơm", "phở", "quán ăn", "nhà hàng", "bún"]`
     * Brand extraction: `["Petrolimex", "PVOIL", "Highlands", "Starbucks", "VinFast", "Vietcombank"]`.
     * Dwell profile mapping: Fuel/ATM $\to$ `QUICK_STOP` ($600\text{ s}$); Cafe $\to$ `SHORT_STAY` ($900\text{ s}$); Dining $\to$ `SIT_DOWN` ($1800\text{ s}$).
* **Outputs:** Validated `TextQuery` object.
* **Edge Cases:**
  * *Gibberish query ("asdfghjk"):* Deterministic parser falls back to default category `CONVENIENCE` or returns `NO_CATEGORY_MATCHED` with clarifying audio prompt.
  * *Conflicting brands ("Find Petrolimex or Starbucks"):* Extracts multiple preferred brands and uses highest utility match.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 1.1: Gemini Online Success**
    * **Given** active cloud connectivity and a query *"tìm trạm sạc VinFast gần đây"*,
    * **When** `recommend(request)` is executed,
    * **Then** `parsed_query.category == POICategory.EV_CHARGING`, `preferred_brands == ["VinFast"]`, and processing latency $\le 800\text{ ms}$.
  * **Scenario 1.2: Cloud Network Outage Fallback**
    * **Given** an offline vehicle state or Gemini API 504 Deadline Exceeded,
    * **When** a query *"kiếm cây xăng petrolimex"* is submitted,
    * **Then** the deterministic parser executes in $< 1.0\text{ ms}$, setting `category == FUEL` and `preferred_brands == ["Petrolimex"]`.

---

### FR-2: Kinematic Look-Ahead & Spatial Corridor Filtering
* **Description:** Eliminates geographically irrelevant and kinematically hazardous candidate POIs before heavy graph shortest-path computation.
* **User Story:** *As a driver traveling at 80 km/h, I never want to be instructed to exit 50 meters ahead, because I cannot physically brake or change lanes safely.*
* **Inputs:**
  * `baseline_polyline`: List of coordinates representing $C_t \to D$.
  * `telemetry`: Current coordinate $C_t$, velocity $v_t$, heading $\theta_t$.
  * `poi_database`: Candidate POIs matching query category.
* **Processing Logic:**
  1. **Polyline Densification & H3 Corridor Generation:**
     * Subdivide baseline polyline segments exceeding $200\text{ m}$ to guarantee spatial continuity.
     * Index each point to Uber H3 resolution 8 cells (average edge length $461\text{ m}$, area $0.737\text{ km}^2$).
     * Expand cells with $k$-rings ($k=1$ for urban arterials, $k=3$ for regional highways, generating a $1\text{ km} - 3\text{ km}$ buffer).
     * Candidates whose `access_entry` H3 cell is outside the set are pruned immediately.
  2. **Kinematic Look-Ahead Pruning ($d_{\min}$):**
     * Calculate:
       $$d_{\min} = v_t \cdot (2.0 + t_{\text{maneuver}}) + \frac{v_t^2}{2 \cdot 2.5}$$
     * If $\text{Haversine}(C_t, p_{\text{access\_entry}}) < d_{\min}$, prune candidate.
  3. **Directional Bearing Alignment:**
     * Calculate forward azimuth from $C_t$ to $p_{\text{access\_entry}}$.
     * Compute angular difference: $\Delta \theta = |\theta_t - \text{azimuth}| \pmod{360}$.
     * If $\Delta \theta > 90^\circ$ (POI is behind the vehicle vector), prune candidate.
* **Outputs:** Pruned candidate subset $\mathcal{P}_{\text{feasible}} \subseteq \mathcal{P}_{\text{category}}$.
* **Edge Cases:**
  * *Vehicle stopped at red light ($v_t = 0\text{ m/s}$):* $d_{\min} = 0\text{ m}$. Look-ahead does not prune immediate forward turnoffs.
  * *High-speed expressway driving ($v_t = 100\text{ km/h} \approx 27.78\text{ m/s}$):* $d_{\min} \approx 237.5\text{ m}$. Prunes any stop within a quarter-kilometer.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 2.1: High-Speed Look-Ahead Boundary**
    * **Given** a vehicle traveling at $16.67\text{ m/s}$ ($60\text{ km/h}$) with $d_{\min} = 88.9\text{ m}$,
    * **When** candidate POI A is located $70\text{ m}$ ahead and candidate POI B is $150\text{ m}$ ahead,
    * **Then** POI A is disqualified with reason `TOO_CLOSE_KINEMATIC_VIOLATION` and POI B is retained.
  * **Scenario 2.2: Backward Bearing Pruning**
    * **Given** a vehicle heading East ($90^\circ$),
    * **When** candidate POI C has an azimuth of $270^\circ$ (West, $\Delta \theta = 180^\circ$),
    * **Then** POI C is pruned with reason `BEHIND_VEHICLE_HEADING`.

---

### FR-3: Edge-Expanded Graph Routing & Turn Penalty Calculation
* **Description:** Models physical roadways as directed edge-expanded graphs to accurately compute travel time and detour overhead with realistic intersection delays and barrier constraints.
* **User Story:** *As a driver on a dual-carriageway with a concrete barrier, I want the system to understand that I cannot turn left across the median, so that I am never directed into an illegal maneuver.*
* **Inputs:**
  * Road network $G = (V, E)$ with attributes: `is_median_divided`, `has_physical_divider`, `lanes`, `speed_limit`.
  * Physical access points: $p_{\text{entry}}, p_{\text{exit}}, D_{\text{entry}}$.
* **Processing Logic:**
  1. **Edge-Expanded Graph Transformation:**
     * Graph vertices $V_E = E$.
     * Graph edges $E_E = \{(e_i, e_j) \in E \times E \mid \text{to\_node}(e_i) == \text{from\_node}(e_j)\}$.
  2. **Turn Cost Evaluation:**
     * $\Delta \text{bearing} = (e_{\text{out}}.\text{bearing} - e_{\text{in}}.\text{bearing} + 180) \pmod{360} - 180$.
     * *Straight ($|\Delta| \le 30^\circ$):* $T_{\text{signal}} = 2\text{ s}, T_{\text{gap}} = 0\text{ s}, C_{\text{safety}} = 0\text{ s}$.
     * *Right Turn ($30^\circ < \Delta \le 120^\circ$):* $T_{\text{signal}} = 10\text{ s}, T_{\text{gap}} = 5\text{ s}, C_{\text{safety}} = 0\text{ s}$ (Total $+15\text{ s}$).
     * *Left Turn ($-120^\circ \le \Delta < -30^\circ$):*
       * If `has_physical_divider == True`: Cost $= +90,000\text{ s}$ (Omitted from graph).
       * Else: $T_{\text{signal}} = 25\text{ s}, T_{\text{gap}} = 30\text{ s} + (\text{lanes} \times 8\text{ s}), C_{\text{safety}} = 15\text{ s}$ (Total $+70\text{ s} - +86\text{ s}$).
     * *U-Turn ($|\Delta| \ge 150^\circ$):*
       * If `has_physical_divider == True`: Cost $= +999,999\text{ s}$ (Prohibited).
       * Else at authorized median opening: $T_{\text{signal}} = 30\text{ s}, T_{\text{gap}} = 40\text{ s} + (\text{lanes} \times 10\text{ s}), C_{\text{safety}} = 25\text{ s}$ (Total $+95\text{ s} - +115\text{ s}$).
  3. **Two-Leg Detour Computation:**
     * Baseline time: $T_{\text{base}} = \text{Dijkstra}(C_t \to D)$.
     * Leg 1: $\text{Dijkstra}(C_t \to p_{\text{entry}}) \to T(\text{Leg}_1), \text{Dist}(\text{Leg}_1)$.
     * Leg 2: $\text{Dijkstra}(p_{\text{exit}} \to D) \to T(\text{Leg}_2), \text{Dist}(\text{Leg}_2)$.
     * Detour overhead:
       $$\Delta t(p) = [T(\text{Leg}_1) + T(\text{Leg}_2)] - T_{\text{base}}$$
       $$\Delta d(p) = [\text{Dist}(\text{Leg}_1) + \text{Dist}(\text{Leg}_2)] - \text{Dist}_{\text{base}}$$
* **Outputs:** Fully costed `RouteLeg` pairs for Leg 1 and Leg 2, with encoded polyline geometries and edge sequences.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 3.1: Physical Median Barrier Left-Turn Prohibition**
    * **Given** an arterial road with `has_physical_divider == True`,
    * **When** a route is evaluated to a gas station on the opposite side of the road,
    * **Then** the left-turn transition cost is evaluated at $\ge 90,000\text{ s}$, forcing the router to proceed to the nearest grade-separated interchange or authorized U-turn loop.
  * **Scenario 3.2: Accurate Detour Delta Calculation**
    * **Given** baseline route duration $T_{\text{base}} = 600\text{ s}$, Leg 1 duration $240\text{ s}$, and Leg 2 duration $480\text{ s}$,
    * **When** two-leg detour costing completes,
    * **Then** `detour_seconds == 120.0` ($+2.0\text{ minutes}$).

---

### FR-4: Multi-Criteria Dynamic Utility Ranking & Filtering
* **Description:** Scores and ranks all valid detour candidates balancing detour time, quality rating, and brand preference according to active trip context.
* **User Story:** *As a driver in a hurry, I want the system to recommend the stop with the least delay, but when I'm on vacation, I want the highest-rated stop even if it adds a few extra minutes.*
* **Inputs:**
  * Candidates $\mathcal{P}_{\text{feasible}}$ with computed $\Delta t(p)$, $\Delta d(p)$, rating, brand.
  * Current epoch timestamp $t_{\text{now}}$.
  * `TextQuery` with `TripContext`, `max_acceptable_detour_sec`, `min_rating`.
* **Processing Logic:**
  1. **Hard Constraints Validation:**
     * *Rating Floor:* $\text{Rating}(p) \ge \text{query.min\_rating}$ (Default $\ge 3.5\star$).
     * *Detour Ceiling:* $\Delta t(p) \le \text{query.max\_acceptable\_detour\_sec}$.
     * *Operating Hours at ETA:*
       $$t_{\text{arrival}} = t_{\text{now}} + T(\text{Leg}_1)$$
       Verify $p.\text{opening\_hours}.\text{is\_open\_at\_hour}(t_{\text{arrival}}.\text{hour})$.
     * Candidates failing any hard constraint are immediately disqualified with explicit reason.
  2. **Sub-Score Normalization ($0 - 100$ Scale):**
     * *Detour Score:*
       $$S_{\text{detour}}(p) = 100 \times \max\left(0.0, 1.0 - \frac{\Delta t(p)}{T_{\max}}\right)$$
       where $T_{\max} \in \{600\text{ s}, 900\text{ s}, 1800\text{ s}\}$ based on `DwellTimeProfile`.
     * *Quality Score:*
       $$S_{\text{quality}}(p) = \frac{\text{Rating}(p)}{5.0} \times 100$$
     * *Brand Score:*
       $$S_{\text{brand}}(p) = 100.0 \quad \text{if } p.\text{brand} \in \text{query.preferred\_brands} \quad \text{else } 0.0$$
  3. **Contextual Weighting Formulation:**
     $$\mathcal{U}(p) = w_{\text{detour}} \cdot S_{\text{detour}}(p) + w_{\text{quality}} \cdot S_{\text{quality}}(p) + w_{\text{brand}} \cdot S_{\text{brand}}(p)$$
     Weight matrix:
     | Context (`TripContext`) | $w_{\text{detour}}$ | $w_{\text{quality}}$ | $w_{\text{brand}}$ | Strategic Rationale |
     | :--- | :---: | :---: | :---: | :--- |
     | `COMMUTE_RUSH_HOUR` | **0.80** | 0.15 | 0.05 | Minimizing commute delay is paramount. |
     | `LOW_FUEL` | **0.80** | 0.15 | 0.05 | Immediate energy replenishment required. |
     | `LEISURE_TRIP` / `TOURIST` | 0.30 | **0.50** | **0.20** | High experience value; tolerant of longer detour. |
     | `BALANCED` (Default) | 0.50 | 0.30 | 0.20 | Standard compromise between time and quality. |
  4. **Optimal Selection:**
     $$p^* = \arg\max_{p \in \mathcal{P}_{\text{valid}}} \mathcal{U}(p)$$
* **Outputs:** Optimal `SelectedPOI`, top-3 ranked candidates, and full rejection audit log.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 4.1: Operating Hours Disqualification**
    * **Given** a coffee shop whose closing time is 21:00 ($21.0\text{ h}$),
    * **When** current time is 20:50 and Leg 1 travel time is $900\text{ s}$ ($15\text{ min}$, projected arrival 21:05),
    * **Then** the candidate is disqualified with reason `CLOSED_AT_ESTIMATED_ARRIVAL_TIME`.
  * **Scenario 4.2: Context Weight Shift**
    * **Given** Candidate X ($\Delta t = 60\text{ s}$, Rating $3.8\star$) and Candidate Y ($\Delta t = 300\text{ s}$, Rating $4.9\star$),
    * **When** evaluated under `COMMUTE_RUSH_HOUR`,
    * **Then** Candidate X wins with higher utility;
    * **When** evaluated under `LEISURE_TRIP`,
    * **Then** Candidate Y wins due to heavy quality weighting.

---

### FR-5: Trip State Machine & Lifecycle Management
* **Description:** Manages the deterministic discrete states of an active in-route detour trip, coordinating geofencing, arrival detection, and leg progression.
* **User Story:** *As a driver, I want the navigation system to automatically recognize when I have arrived at the gas station and automatically prompt me to resume toward my original destination once I finish.*
* **State Machine Diagram:**

```mermaid
stateDiagram-v2
    [*] --> INIT: Trip Initialized
    INIT --> NAVIGATING_DIRECT: Route Active (C_t -> D)
    NAVIGATING_DIRECT --> NAVIGATING_LEG_1: Waypoint Accepted (C_t -> p_entry)
    
    NAVIGATING_LEG_1 --> AT_WAYPOINT: Ingress Geofence Hit (R <= 30m & v < 0.5 m/s)
    NAVIGATING_LEG_1 --> MISSED_WAYPOINT_HANDLER: Waypoint Bypassed (> 250m & dist increasing)
    
    MISSED_WAYPOINT_HANDLER --> NAVIGATING_DIRECT: Silent Drop & Direct Reroute (C_t -> D)
    
    AT_WAYPOINT --> NAVIGATING_LEG_2: Driver Taps Resume OR Egress Geofence (R > 50m)
    
    NAVIGATING_LEG_2 --> TRIP_COMPLETED: Destination Geofence Hit (R <= 30m & v < 0.5 m/s)
    NAVIGATING_DIRECT --> TRIP_COMPLETED: Destination Geofence Hit (R <= 30m & v < 0.5 m/s)
    
    TRIP_COMPLETED --> [*]
```

* **State Definitions & Invariants:**
  1. `INIT`: Initial telemetry received, awaiting baseline route.
  2. `NAVIGATING_DIRECT`: Active guidance directly to destination $D$. No intermediate stop.
  3. `NAVIGATING_LEG_1`: Actively guiding driver to $p_{\text{entry}}$. Target is $p$. Final destination $D$ is preserved in session store.
  4. `AT_WAYPOINT`: Vehicle arrived within waypoint geofence ($R \le 30\text{ m}$, $v_t < 0.5\text{ m/s}$). Navigation remains parked. Trip must NOT complete.
  5. `NAVIGATING_LEG_2`: Vehicle departed waypoint ($R > 50\text{ m}$) or driver tapped `Resume`. Actively guiding from $p_{\text{exit}} \to D$.
  6. `MISSED_WAYPOINT_HANDLER`: Transient recovery state. Purges $p$, recalculates direct leg $C_t \to D$, emits notifications, and transitions to `NAVIGATING_DIRECT`.
  7. `TRIP_COMPLETED`: Terminal destination $D$ reached ($R \le 30\text{ m}$, $v_t < 0.5\text{ m/s}$). Navigation ends.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 5.1: Waypoint Arrival Invariant**
    * **Given** a session in `NAVIGATING_LEG_1`,
    * **When** vehicle coordinates reach $25\text{ m}$ from $p_{\text{entry}}$ with speed $0.2\text{ m/s}$,
    * **Then** state transitions to `AT_WAYPOINT`, audio notification fires, and destination $D$ remains intact in the session.
  * **Scenario 5.2: Automatic Resume upon Departure**
    * **Given** a session in `AT_WAYPOINT`,
    * **When** vehicle moves $55\text{ m}$ away from $p_{\text{exit}}$ at $8.0\text{ m/s}$ without manual screen tap,
    * **Then** state automatically transitions to `NAVIGATING_LEG_2`, resuming active guidance to $D$.

---

### FR-6: Intelligent Missed-Waypoint & Abandonment Handling
* **Description:** Detects when a driver fails to take the prescribed turnoff toward an accepted waypoint, automatically dropping the waypoint and resuming direct navigation to $D$ with zero reverse U-turns.
* **User Story:** *As a driver who missed an exit because traffic blocked my lane, I want the system to seamlessly guide me back to my destination without telling me to make an illegal U-turn.*
* **Inputs:**
  * Telemetry stream ($1\text{ Hz}$).
  * `diversion_coordinate`: The intersection / ramp node where vehicle was supposed to branch off.
  * `min_distance_to_waypoint`: Running minimum distance tracker.
* **Processing Logic:**
  1. **Geofence Hysteresis Tracking:**
     * Compute distance from vehicle to diversion node: $d_{\text{div}} = \text{Haversine}(C_t, v_{\text{div}})$.
     * Compute distance to waypoint: $d_{\text{poi}} = \text{Haversine}(C_t, p_{\text{entry}})$.
  2. **Trigger Condition Formulation:**
     $$\text{Trigger} = (d_{\text{div}} > 250\text{ m}) \quad \land \quad (c_{\text{increasing\_dist}} \ge 2)$$
     where $c_{\text{increasing\_dist}}$ counts consecutive seconds where $d_{\text{poi}} > \text{min\_distance_seen}$.
  3. **Zero Reverse U-Turn Recovery Pipeline:**
     * Immediate transition to `MISSED_WAYPOINT_HANDLER`.
     * `active_waypoint` set to `None`.
     * Current road edge snapped using forward heading $\theta_t$.
     * Graph router executes `shortest_path_expanded(current_edge, D_node)`.
     * Emits auditory message: *"Skipped [POI Name]. Rerouting directly to [Destination Name]."*
     * State updates to `NAVIGATING_DIRECT`.
* **Outputs:** Updated `NavigationPlan` with single direct leg to $D$.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 6.1: Expressway Missed Exit Recovery**
    * **Given** a vehicle navigating to a gas station via Exit 4,
    * **When** the vehicle stays in the mainline lane and is $260\text{ m}$ past Exit 4 with distance to gas station increasing for 2 consecutive telemetry ticks,
    * **Then** the system automatically clears the waypoint, recalculates a forward route to destination $D$ with $0$ U-turns, and updates the UI status in $< 10\text{ ms}$.

---

### FR-7: Real-Time In-Cabin Telemetry & Streaming Guidance
* **Description:** Ingests high-frequency vehicle telemetry and streams turn-by-turn instruction updates, maneuver distances, and visual map polylines to the in-cabin head unit.
* **User Story:** *As a driver, I want fluid, 1Hz map updates and timely maneuver cues that match my vehicle's exact position.*
* **Inputs:**
  * Telemetry frame: `latitude`, `longitude`, `speed_mps`, `heading_deg`, `accuracy_m`, `timestamp`.
* **Processing Logic:**
  * Ingestion via WebSocket (`/api/v1/trip/{id}/ws`) with fallback to REST (`POST /api/v1/trip/{id}/telemetry`).
  * Real-time map matching projects GPS coordinate onto the active leg's directed edge.
  * Distance-to-next-maneuver countdown updated at $1\text{ Hz}$.
* **Outputs:** WebSocket JSON frame containing: `current_state`, `active_leg_index`, `maneuver_instruction`, `distance_to_maneuver_m`, `time_to_destination_sec`, `destination_intact_boolean`.
* **Acceptance Criteria (Given / When / Then):**
  * **Scenario 7.1: WebSocket Telemetry Streaming**
    * **Given** an open WebSocket connection on `/api/v1/trip/{id}/ws`,
    * **When** vehicle telemetry is transmitted at $1\text{ Hz}$,
    * **Then** the server broadcasts state updates with latency $< 5\text{ ms}$, confirming `terminal_destination_intact == True`.

---

## 5. In-Cabin UI/UX, Cognitive Ergonomics & Interaction Design

### 5.1 Driver Distraction Minimization (NHTSA Compliance)
The user interface is designed strictly in accordance with **NHTSA Visual-Manual Driver Distraction Guidelines for In-Vehicle Electronic Devices (DOT HS 811 782)**:
* **The 2-Second Rule:** Any visual interaction must be readable within a single glance of $< 2.0\text{ seconds}$.
* **Total Task Time:** Cumulative off-road glance time for accepting a recommendation must not exceed $12.0\text{ seconds}$.
* **Touch Target Geometry:** All clickable interactive elements on the head unit have a minimum physical target size of $14\text{ mm} \times 14\text{ mm}$ ($72 \times 72\text{ dp}$ on typical automotive screens) with $\ge 8\text{ mm}$ physical separation.
* **Prohibited Maneuvers:** No scrolling lists, no manual text keyboards while vehicle speed $v_t > 8\text{ km/h}$ ($5\text{ mph}$).

### 5.2 Head Unit Split-Pane UI Layout

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                IN-CABIN HEAD UNIT DISPLAY (1920x720)                   │
├──────────────────────────────────────────────────────┬─────────────────────────────────┤
│                   PRIMARY MAP VIEW                   │   RECOMMENDATION OVERLAY CARD   │
│                      (70% Width)                     │           (30% Width)           │
│                                                      │                                 │
│  [Maneuver: 500m Turn Right onto Cổ Linh]           │  ┌───────────────────────────┐  │
│                                                      │  │ [LOGO] PETROLIMEX #41     │  │
│  Vehicle Cursor ->  ▲                                │  │ ★ 4.5 (1,240 reviews)     │  │
│                     │                                │  ├───────────────────────────┤  │
│                     │   [Leg 1: Cyan Polyline]       │  │ DETOUR OVERHEAD:          │  │
│                     ▼                                │  │ +2 min  (+650 m)          │  │
│             [Access Gate POI]                        │  │ Open until 22:00          │  │
│                     │                                │  ├───────────────────────────┤  │
│                     │   [Leg 2: Magenta Polyline]    │  │  [  ADD STOP (+2 min)  ]  │  │
│                     ▼                                │  │   (Large Primary Button)  │  │
│             [Destination D]                          │  ├───────────────────────────┤  │
│                                                      │  │  [ Dismiss / Ignore (12s) ]│  │
│  Bottom Bar: Speed 65 km/h | ETA D: 18:45 | +2 min   │  └───────────────────────────┘  │
└──────────────────────────────────────────────────────┴─────────────────────────────────┘
```

#### Detailed Element Hierarchy:
1. **Prominent Glanceable Metric:** Detour time penalty displayed in high-contrast bold typography (`+2 min`) using amber/green color coding. Drivers do not care about total POI distance; they care exclusively about *how much time this detour adds to their life*.
2. **One-Tap Commitment:** The primary action button `[ADD STOP]` spans the full width of the card. A single tap accepts the stop, splices the itinerary, and engages `NAVIGATING_LEG_1`.
3. **Auto-Dismiss Countdown:** If the driver does not interact with the recommendation card within $15\text{ seconds}$, the card automatically dismisses with a subtle visual countdown bar, clearing screen clutter.

### 5.3 Audio & Voice Interaction Scripting
Voice interactions must be concise, direct, and non-distracting:
* **Audio Prompt Rule:** Spoken prompts must not exceed $3.5\text{ seconds}$ in duration or 16 syllables.
* **Standard Audio Script Matrix:**
  | Trigger Event | Spoken Prompt Script | Audio Duration |
  | :--- | :--- | :--- |
  | **POI Discovered** | *"Found Petrolimex on your right, adds 2 minutes. Tap Add Stop."* | $2.8\text{ s}$ |
  | **Stop Accepted** | *"Adding Petrolimex. Resuming to VinUniversity after."* | $2.2\text{ s}$ |
  | **Waypoint Arrival** | *"Arrived at Petrolimex. Tap Resume when ready."* | $2.1\text{ s}$ |
  | **Auto-Resume Departure**| *"Resuming route to VinUniversity."* | $1.6\text{ s}$ |
  | **Missed Exit Recovery** | *"Skipped Petrolimex. Continuing straight to VinUniversity."* | $2.4\text{ s}$ |

### 5.4 State-Driven UI Component Matrix

| Trip State | Map Renderer Display | Recommendation Panel | Head Unit Notification Bar | Audio Cue |
| :--- | :--- | :--- | :--- | :--- |
| `NAVIGATING_DIRECT` | Single blue polyline $C_t \to D$ | Hidden / Search Widget | `To: [Destination] • ETA 18:30` | Turn-by-turn guidance |
| `RECOMMENDATION_ACTIVE` | Baseline route (dimmed) + Leg 1 & 2 preview | Active Card with $+ \Delta t$, rating, 1-tap accept | `Detour Candidate Found` | *"Found [Brand] on right, adds [X] min"* |
| `NAVIGATING_LEG_1` | Cyan polyline to $p_{\text{entry}}$; dashed magenta $p_{\text{exit}} \to D$ | Minimized stop chip: `Stop: [POI Name]` | `Next Stop: [POI Name] (1.2 km)` | Turn guidance to $p_{\text{entry}}$ |
| `AT_WAYPOINT` | Vehicle centered on POI parcel | Full-screen banner: `[RESUME TRIP TO D]` | `Arrived at Waypoint • Tap to Resume` | *"Arrived. Tap Resume when ready."* |
| `NAVIGATING_LEG_2` | Solid blue polyline $C_t \to D$ | Cleared | `To: [Destination] • ETA 18:34` | *"Resuming route to [Destination]"* |
| `MISSED_WAYPOINT_HANDLER`| Instant transition to direct polyline | Red flash banner: `Stop Skipped` | `Rerouting directly to [Destination]` | *"Skipped [POI]. Rerouting directly to [D]"* |
| `TRIP_COMPLETED` | Destination arrival flag | Summary card: `Trip Finished` | `Arrived at [Destination]` | *"You have arrived at your destination."* |

---

## 6. Non-Functional Requirements & Performance SLAs

### 6.1 Latency Benchmarks & Computational SLAs
Automotive head units operate under strict compute constraints. The backend engine and embedded edge router must satisfy the following latency percentiles:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                               LATENCY SLA HIERARCHY                                    │
├─────────────────────────────────────────┬──────────────┬──────────────┬────────────────┤
│ Subsystem / Operation                   │ P50 Target   │ P95 Target   │ Hard Max SLA   │
├─────────────────────────────────────────┼──────────────┼──────────────┼────────────────┤
│ Edge-Expanded Routing (Two-Leg Matrix)  │ 1.20 ms      │ 2.14 ms      │ < 10.0 ms      │
│ Spatial Corridor (H3 + Kinematic Filter)│ 0.35 ms      │ 0.65 ms      │ < 2.0 ms       │
│ Multi-Criteria Utility Ranking          │ 0.10 ms      │ 0.25 ms      │ < 1.0 ms       │
│ Deterministic Query Regex Parser        │ 0.05 ms      │ 0.15 ms      │ < 1.0 ms       │
│ End-to-End Local Recommendation Pipeline│ 1.70 ms      │ 3.19 ms      │ < 15.0 ms      │
│ Cloud Gemini 2.5 Flash NLU Call         │ 280.0 ms     │ 550.0 ms     │ < 800.0 ms     │
│ 1Hz GPS Projection & Geofence Evaluation│ 0.80 ms      │ 1.50 ms      │ < 5.0 ms       │
└─────────────────────────────────────────┴──────────────┴──────────────┴────────────────┘
```

* **Zero-Jank Guarantee:** Local in-memory graph routing operations must *never* block the main UI thread. All graph operations execute in asynchronous worker threads or C++ native libraries.

### 6.2 Availability, Resilience & Degraded Modes
* **Service Availability:** $99.99\%$ uptime for cloud telematics gateway.
* **Offline Edge Resilience:** The system must function autonomously without cellular data. When driving through tunnels or remote regions:
  * NLU drops to local deterministic regex engine ($100\%$ availability).
  * Road network routes via preloaded local OSM vector graph.
  * POI database queries locally cached spatial SQLite/H3 store.

### 6.3 Automotive Functional Safety & Compliance
* **ISO 26262 ASIL-B Awareness:**
  * *Hazard Analysis and Risk Assessment (HARA):* Incorrect navigation cues that prompt sudden driver steering maneuvers at high speed represent a critical road hazard (Severity S3, Exposure E4, Controllability C2 $\to$ ASIL-B).
  * *Safety Goal:* The navigation engine shall not emit turn cues that violate vehicle kinematic stopping distance or instruct maneuvers across physical highway barriers.
* **Data Privacy & GDPR / Vietnam Cybersecurity Law:**
  * No persistent driver voice audio stored on cloud servers. Utterances are converted to tokens, parsed, and immediately discarded.
  * Vehicle telemetry coordinates $C_t$ are anonymized with rolling session IDs.

### 6.4 Algorithmic Quality Gates & Benchmark KPIs
Codified in the automated benchmark harness (`benchmark/runner.py` and `benchmark/evaluator.py`), every software build must pass the following benchmark gates before production deployment:

| Metric Name | Formal Definition | Target KPI | Production Gate Threshold |
| :--- | :--- | :---: | :---: |
| **Look-ahead Violation Rate (LVR)** | $\frac{\sum \mathbb{I}(\text{dist}(C_t, p_{\text{entry}}) < d_{\min})}{N_{\text{recommendations}}} \times 100\%$ | **0.0%** | **Strict 0.0%** (Zero Tolerance) |
| **Destination Retention Rate (DRR)** | $\frac{\sum \mathbb{I}(w_{\text{final}} \equiv D)}{N_{\text{trips}}} \times 100\%$ | **100.0%** | **Strict 100.0%** (Zero Tolerance) |
| **Optimality Gap vs. Global Oracle** | $\frac{1}{N} \sum \frac{\Delta t(p^*) - \Delta t(p_{\text{oracle}})}{\max(1, \Delta t(p_{\text{oracle}}))} \times 100\%$ | **0.0%** | **$\le 5.0\%$** |
| **Recommendation Hit@1 Rate** | Percentage of top recommendations identical to exhaustive oracle | $\ge 90.0\%$ | $\ge 85.0\%$ |
| **Recommendation Hit@3 Rate** | Percentage of top-3 candidates containing oracle optimal | $\ge 99.0\%$ | $\ge 95.0\%$ |
| **Mean Detour Overhead Ratio (DOR)** | Average ratio of detour time to baseline trip time: $\frac{\Delta t}{T_{\text{base}}}$ | $\le 15.0\%$ | $\le 25.0\%$ |

---

## 7. Telemetry, Observability & Evaluation Suite

### 7.1 Production Telemetry & Event Logging Schema
The navigation engine emits structured telemetry events to the vehicle data bus and cloud observability sink:

```json
{
  "event_type": "IN_ROUTE_POI_RECOMMENDED",
  "trip_id": "trip_hn_8941_2026",
  "timestamp_utc": "2026-11-12T12:45:00.124Z",
  "vehicle_telemetry": {
    "speed_mps": 18.2,
    "heading_deg": 84.5,
    "latitude": 21.01234,
    "longitude": 105.82115
  },
  "terminal_destination": {
    "place_id": "DEST_VINUNI_GIALAM",
    "name": "VinUniversity",
    "access_node": "node_vinuni_main_gate"
  },
  "kinematic_thresholds": {
    "d_min_meters": 102.5,
    "h3_cells_evaluated": 48,
    "candidates_pruned_too_close": 3,
    "candidates_pruned_behind": 5
  },
  "selected_poi": {
    "place_id": "POI_PETROLIMEX_COLINH_02",
    "name": "Petrolimex No. 41",
    "detour_seconds": 114.0,
    "detour_meters": 620.0,
    "utility_score": 87.4
  },
  "execution_metrics": {
    "routing_duration_ms": 1.84,
    "ranking_duration_ms": 0.12,
    "total_latency_ms": 2.45,
    "nlu_fallback_invoked": false
  }
}
```

### 7.2 Continuous Automated Evaluation Harness
The repository houses an automated end-to-end evaluation harness ensuring regression-free updates:

```
                                EVALUATION HARNESS ARCHITECTURE
┌───────────────────────────┐      ┌──────────────────────────┐      ┌───────────────────────────┐
│ BenchmarkSuiteGenerator   │ ───> │ InProcessAdapter / API   │ ───> │ BatchEvaluator            │
│ (Seed=42, 50 Scenarios)   │      │ (RecommendationService)  │      │ (Computes LVR, DRR, Gaps) │
└───────────────────────────┘      └──────────────────────────┘      └───────────────────────────┘
                                                 │                                 │
                                                 ▼                                 ▼
                                   ┌──────────────────────────┐      ┌───────────────────────────┐
                                   │ ExhaustiveGroundTruth    │ ───> │ Regression Quality Gate   │
                                   │ Oracle (Exhaustive Scan) │      │ (Assert LVR=0%, DRR=100%) │
                                   └──────────────────────────┘      └───────────────────────────┘
```

1. **Synthetic Scenario Generator (`benchmark/scenario_generator.py`):**
   * Synthesizes 50 distinct vehicle trajectories across diverse archetypes:
     * *Rush Hour High-Speed:* $v_t = 80 - 100\text{ km/h}$, low fuel, sparse exits.
     * *Urban Congested Arterial:* $v_t = 20 - 40\text{ km/h}$, dual-carriageway with medians.
     * *Leisure Tourist Weekend:* $v_t = 60\text{ km/h}$, cafe/dining queries.
2. **Exhaustive Ground Truth Oracle (`benchmark/ground_truth_oracle.py`):**
   * Computes brute-force Dijkstra routes for *every* POI in the database without corridor pruning, establishing the true global optimum.
   * Compares heuristic recommendation against the Oracle to compute the exact Optimality Gap.
3. **Synthetic GPS Kinematic Playback (`services/gps_simulator.py`):**
   * Emits smooth, kinematically realistic GPS coordinates at $1\text{ Hz}$ with simulated vehicle acceleration, deceleration, and lane tracking to stress-test the state machine and geofencing.

---

## 8. Phased Rollout Roadmap & Risk Mitigation

### 8.1 Phased Implementation Roadmap

```mermaid
timeline
    title Engineering Rollout Roadmap
    Phase 1 (Alpha) : Core Edge-Expanded Router
                    : Kinematic d_min & H3 Filtering
                    : Deterministic Regex Parser
                    : Synthetic Scenario Generator & 21 Pytests
    Phase 2 (Beta)  : Google Gemini 2.5 Flash NLU Integration
                    : Real OSM Vietnam PBF Ingestion (Hanoi Corridor)
                    : Leaflet In-Cabin Head Unit Visualizer
                    : WebSocket 1Hz Telemetry Streaming
    Phase 3 (OEM)   : CAN-bus Wheel-Tick Dead Reckoning
                    : Embedded C++ Routing Core for In-Vehicle Infotainment
                    : Automotive ISO 26262 ASIL-B Compliance Audit
                    : Fleet Telematics Cloud Sync APIs
```

* **Phase 1: Alpha Core (Complete):**
  * Deliverable: In-memory edge-expanded router with asymmetric turn penalties, H3 corridor filter, deterministic parser, state machine, and full automated pytest suite.
  * Validation: 21 automated tests passing; $100\%$ DRR; $0.0\%$ LVR.
* **Phase 2: Beta Integration (Current Phase):**
  * Deliverable: Gemini 2.5 Flash cloud NLU with automatic fallback; OpenStreetMap PBF parser for Hanoi Cổ Linh and Vietnam national arterials; interactive Leaflet in-cabin map UI; WebSocket streaming.
  * Validation: Live head unit testing in fleet prototype vehicles; latency P95 $< 10\text{ ms}$.
* **Phase 3: Production OEM Deployment (Target 2027):**
  * Deliverable: CAN-bus vehicle speed integration for sub-meter dead-reckoning inside tunnels; embedded C++ native router ported to Android Automotive OS (AAOS) and QNX Neutrino; ISO 26262 functional safety sign-off.

### 8.2 Comprehensive Risk Matrix & Mitigation Strategies

| Risk Category | Specific Risk Description | Impact | Probability | Mitigation Strategy |
| :--- | :--- | :---: | :---: | :--- |
| **Technical** | Cloud Gemini API latency spike ($> 2\text{ s}$) or cellular disconnect in rural areas. | High | High | Strict $800\text{ ms}$ timeout; zero-delay fallback to local deterministic regex engine (`services/query_parser.py`). |
| **Technical** | Memory exhaustion on head unit when loading dense national OSM road networks. | High | Low | Spatial partitioning with Uber H3 tiles; load only active corridor bounding box into RAM (`OSMPBFLoader`). |
| **Safety** | Outdated map data lacks newly erected median concrete divider; instructs illegal turn. | Critical | Medium | Edge-expanded graph conservatively penalizes all left turns across multi-lane highways ($+70\text{ s}$); encourages right-in/right-out access. |
| **Safety** | Driver experiences cognitive overload from excessive pop-up recommendation cards. | High | Low | Limit recommendation presentation to maximum 1 active card; enforce 15-second auto-dismiss countdown. |
| **Data Quality** | POI opening hours inaccurate in OpenStreetMap; driver guided to closed gas station. | Medium | Medium | POI database integrates crowd-sourced freshness scores and real-time merchant API feeds; applies conservative operating buffer. |
| **Vehicle Physics**| GPS multipath reflection in urban street canyons creates false speed spikes. | Medium | High | Kalman filter telemetry smoothing; reject speed jumps exceeding physical vehicle acceleration limits ($> 4.0\text{ m/s}^2$). |

---

## 9. Appendix: Data Contract & Schema Specifications

### 9.1 Core Domain API Contracts (`direction-eval`)

#### Request: `RecommendPOIRequest`
```json
{
  "trip_id": "trip_hn_8941",
  "vehicle_telemetry": {
    "latitude": 21.01234,
    "longitude": 105.82115,
    "speed_mps": 16.67,
    "heading_deg": 80.0,
    "vehicle_profile": "car"
  },
  "destination": {
    "place_id": "DEST_VINUNI_GIALAM",
    "name": "VinUniversity",
    "access_coordinate": {
      "latitude": 20.98560,
      "longitude": 105.94500
    }
  },
  "query": {
    "text": "tìm cây xăng Petrolimex tiện đường nhất",
    "category": "fuel",
    "preferred_brands": ["Petrolimex"],
    "max_acceptable_detour_sec": 600.0,
    "trip_context": "commute_rush_hour",
    "min_rating": 3.5
  }
}
```

#### Response: `RecommendPOIResponse`
```json
{
  "trip_id": "trip_hn_8941",
  "status": "SUCCESS",
  "selected_poi": {
    "place_id": "POI_PETROLIMEX_COLINH_02",
    "name": "Petrolimex Cổ Linh",
    "rating": 4.5,
    "detour_seconds": 114.0,
    "access_entry": {
      "latitude": 21.01650,
      "longitude": 105.86200
    },
    "access_exit": {
      "latitude": 21.01680,
      "longitude": 105.86250
    },
    "utility_score": 88.5
  },
  "navigation_plan": {
    "total_duration_sec": 714.0,
    "total_distance_meters": 8200.0,
    "terminal_destination_intact": true,
    "legs": [
      {
        "leg_index": 0,
        "type": "LEG_TO_WAYPOINT",
        "origin": { "latitude": 21.01234, "longitude": 105.82115 },
        "target": { "name": "Petrolimex Cổ Linh", "latitude": 21.01650, "longitude": 105.86200 },
        "duration_sec": 240.0,
        "distance_meters": 2800.0,
        "geometry_polyline": "_p~iF~ps|U_ulLnnqC_mqN...",
        "edge_ids": ["edge_colinh_eb_1", "edge_colinh_eb_2"]
      },
      {
        "leg_index": 1,
        "type": "LEG_TO_FINAL_DESTINATION",
        "origin": { "latitude": 21.01680, "longitude": 105.86250 },
        "target": { "name": "VinUniversity", "latitude": 20.98560, "longitude": 105.94500 },
        "duration_sec": 474.0,
        "distance_meters": 5400.0,
        "geometry_polyline": "yq~iF`qs|U_ulLnnqC_mqN...",
        "edge_ids": ["edge_colinh_eb_3", "edge_vinuni_access_1"]
      }
    ]
  },
  "text_notification": "Selected Petrolimex Cổ Linh (+1.9 min detour). Final destination VinUniversity intact."
}
```


### 9.2 Real-Time WebSocket Telemetry Protocol (Wire Specifications)

```
[Vehicle Telematics Box / CAN Gateway]
               │
               ▼  1Hz Binary/JSON Telemetry Frame
[FastAPI Gateway: /api/v1/trip/{trip_id}/ws]
               │
               ├──> [Map Matcher: Snapping to Directed Edge]
               ├──> [TripStateMachine: Geofence Hysteresis Engine]
               └──> [Navigation Orchestrator: Dynamic Maneuver Generator]
               │
               ▼  Real-Time Guidance Frame (Sub-5ms Broadcast)
[Head Unit Display & Digital Instrument Cluster HUD]
```

#### Upstream Vehicle Telemetry Message (Client -> Server: 1Hz)
Endpoint: `ws://<host>:<port>/api/v1/trip/{trip_id}/ws`
```json
{
  "action": "TELEMETRY_UPDATE",
  "payload": {
    "telemetry": {
      "latitude": 21.01450,
      "longitude": 105.83400,
      "speed_mps": 17.2,
      "heading_deg": 82.0,
      "accuracy_m": 1.2,
      "altitude_m": 14.5,
      "timestamp_epoch": 1773489901.42
    },
    "resume_signal": false
  }
}
```

#### Downstream Guidance Broadcast Message (Server -> Client: 1Hz)
```json
{
  "type": "STATE_UPDATE",
  "trip_id": "trip_hn_8941",
  "state": "NAVIGATING_LEG_1",
  "terminal_destination_intact": true,
  "guidance": {
    "current_leg_index": 0,
    "target_name": "Petrolimex Cổ Linh",
    "distance_to_target_meters": 1420.0,
    "eta_seconds": 125.0,
    "next_maneuver": {
      "turn_type": "RIGHT",
      "distance_meters": 350.0,
      "road_name": "Đường Cổ Linh",
      "spoken_instruction": "In 350 meters, turn right into Petrolimex"
    }
  },
  "progress": {
    "total_trip_remaining_seconds": 599.0,
    "total_trip_remaining_meters": 6820.0,
    "terminal_destination_name": "VinUniversity"
  },
  "notification": null
}
```

---

## 10. Requirements Traceability Matrix (RTM)

This matrix maps every functional requirement and architectural invariant to its exact code implementation and verified automated pytest suite (`pytest -v`):

| Req ID | Requirement Summary | Core Implementation Module | Automated Test File & Function | Acceptance Criteria Gate |
| :--- | :--- | :--- | :--- | :--- |
| **INV-1** | Terminal Destination Immutability | `models/session.py`<br>`services/state_machine.py` | `tests/test_destination_integrity.py`<br>`::test_destination_integrity_on_insertion` | DRR = 100.0%, Final Leg Target $\equiv D$ |
| **INV-2** | Physical Access Gate Snapping | `models/destination.py`<br>`services/routing_engine.py` | `tests/test_access_snapping.py`<br>`::test_access_point_snapping` | $\text{dist}(\text{snapped}, \text{entry}) < 5\text{m}$, Centroid prohibited |
| **INV-3** | Kinematic Look-Ahead Horizon ($d_{\min}$) | `services/spatial_corridor.py`<br>`services/recommendation_service.py` | `tests/test_kinematic_boundary.py`<br>`::test_lookahead_kinematic_boundary` | LVR = 0.0%, Prune if $\text{dist} < d_{\min}$ or $\Delta\theta > 90^\circ$ |
| **INV-4** | Asymmetric Turn Costs & Medians | `models/graph.py`<br>`services/routing_engine.py` | `tests/test_turn_penalty.py`<br>`::test_median_divider_turn_penalty` | $+90,000\text{s}$ penalty on physical barriers, Left turn $+70\text{s}$ |
| **INV-5** | Graceful Abandonment & Zero U-Turns | `services/state_machine.py`<br>`services/routing_engine.py` | `tests/test_missed_waypoint.py`<br>`::test_missed_waypoint_auto_reroute` | Automatic waypoint drop $> 250\text{m}$, 0 U-turns to $D$ |
| **FR-1** | Hybrid NLU & Deterministic Fallback | `services/gemini_parser.py`<br>`services/query_parser.py` | `tests/test_gemini_parser.py`<br>`::test_gemini_parser_fallback_without_api_key` | Regex fallback latency $< 1\text{ms}$ upon 503/504 cloud error |
| **FR-2** | Spatial Corridor (H3 + Kinematic) | `services/spatial_corridor.py` | `tests/test_kinematic_boundary.py`<br>`::test_lookahead_kinematic_boundary` | H3 res 8 k-rings buffer densified every 200m |
| **FR-3** | Edge-Expanded Graph Routing | `services/routing_engine.py` | `tests/test_turn_penalty.py`<br>`tests/test_access_snapping.py` | Dijkstra on directed edges, sub-$10\text{ms}$ P95 latency |
| **FR-4** | Multi-Criteria Dynamic Utility | `services/ranking.py` | `tests/test_benchmark_suite.py`<br>`::test_batch_evaluator_passes_quality_gates` | Optimality Gap $\le 5.0\%$, Hard constraints (Hours, Rating) |
| **FR-5** | Trip State Machine Lifecycle | `services/state_machine.py` | `tests/test_state_machine.py`<br>`::test_state_machine_transition` | Geofence arrival ($R \le 30\text{m}, v < 0.5\text{m/s}$), Auto-resume ($R > 50\text{m}$) |
| **FR-6** | Missed-Waypoint Recovery | `services/state_machine.py` | `tests/test_missed_waypoint.py`<br>`::test_missed_waypoint_auto_reroute` | State reverts to `NAVIGATING_DIRECT`, notification emitted |
| **FR-7** | Telemetry Ingestion & WebSocket | `main.py` | `tests/test_api.py`<br>`::test_api_websocket_stream` | 1Hz streaming broadcast, sub-$5\text{ms}$ round-trip latency |

---

## 11. Automotive Systems Architecture & Hardware Topology

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                      IN-VEHICLE HARDWARE & NETWORKING TOPOLOGY                         │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   ┌───────────────────────────┐                     ┌──────────────────────────────┐   │
│   │ Vehicle CAN-Bus / FlexRay │                     │ GNSS / IMU Dead Reckoning    │   │
│   │ (Wheel speed ticks, Gear) │                     │ (Dual-frequency L1/L5 + Gyro)│   │
│   └─────────────┬─────────────┘                     └──────────────┬───────────────┘   │
│                 │                                                  │                   │
│                 └────────────────────┬─────────────────────────────┘                   │
│                                      ▼                                                 │
│                        ┌───────────────────────────┐                                   │
│                        │ Telematics Gateway (TCU)  │                                   │
│                        │ (Linux / QNX Microkernel) │                                   │
│                        └─────────────┬─────────────┘                                   │
│                                      │                                                 │
│               Automotive Ethernet    │ (1000BASE-T1 / SOME/IP)                         │
│                                      ▼                                                 │
│             ┌─────────────────────────────────────────────────────────┐                │
│             │ In-Vehicle Infotainment (IVI) Cockpit Domain Controller │                │
│             │ (Qualcomm Snapdragon SA8295P / Android Automotive OS)  │                │
│             │                                                         │                │
│             │  ┌───────────────────────────────────────────────────┐  │                │
│             │  │ direction-eval Embedded Navigation Engine         │  │                │
│             │  │ ├── Edge-Expanded C++ Router (Sub-10ms P95)       │  │                │
│             │  │ ├── H3 Spatial Index & Offline OSM Database       │  │                │
│             │  │ ├── Deterministic Regex NLU (Zero Latency)        │  │                │
│             │  │ └── Geofence & Hysteresis State Machine           │  │                │
│             │  └─────────────────────────┬─────────────────────────┘  │                │
│             │                            │                            │                │
│             │                            ▼                            │                │
│             │  ┌───────────────────────────────────────────────────┐  │                │
│             │  │ Head Unit Touchscreen (1920x720) + Cluster HUD    │  │                │
│             │  │ (Split-Pane UI, Glanceable Cards, Voice Prompts)  │  │                │
│             │  └───────────────────────────────────────────────────┘  │                │
│             └────────────────────────────┬────────────────────────────┘                │
│                                          │                                             │
│                          4G/5G Cellular  │ TLS 1.3 / mTLS                              │
│                                          ▼                                             │
│             ┌─────────────────────────────────────────────────────────┐                │
│             │ Cloud Services (Google Cloud Platform / AWS GovCloud)   │                │
│             │ ├── Google Gemini 2.5 Flash NLU (Context Enrichment)    │                │
│             │ ├── Real-Time Traffic & Dynamic Merchant Operating Hours │                │
│             │ └── Fleet Analytics & Continuous Evaluation Harness     │                │
│             └─────────────────────────────────────────────────────────┘                │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### 11.1 Subsystem Responsibilities
1. **Telematics Control Unit (TCU):**
   * Interfaces with vehicle CAN-bus to extract high-accuracy wheel-tick velocity, steering wheel angle, and transmission gear status.
   * Merges raw GNSS signals with onboard 6-axis IMU (gyroscope and accelerometer) through an Extended Kalman Filter (EKF), producing sub-meter accurate dead-reckoning telemetry inside tunnels and dense high-rise urban canyons.
2. **In-Vehicle Infotainment (IVI) Cockpit Domain Controller:**
   * Runs Android Automotive OS (AAOS 14+) or QNX Neutrino RTOS on automotive-grade SoC (e.g., Qualcomm SA8295P, 32GB LPDDR5, 230k DMIPS).
   * Hosts the local `direction-eval` routing engine, guaranteeing complete functional independence from cellular coverage.
3. **Cockpit UI & Cluster Display:**
   * Drives the center infotainment touchscreen ($1920 \times 720$, 15.6") for recommendation selection and trip control.
   * Concurrently drives the Digital Instrument Cluster and Heads-Up Display (HUD) via SOME/IP video pipelines, showing essential arrow maneuvers and countdown meters directly in the driver's line of sight.
4. **Cloud Telematics Sink:**
   * Asynchronously provides semantic query parsing via Gemini API, real-time live traffic overlays, and crowd-sourced merchant hours updates.

---

## 12. Production Readiness Checklist & Engineering Sign-Off

### 12.1 Acceptance Sign-Off Gates
Before general availability (GA) deployment to customer vehicles, the software release must satisfy $100\%$ of the following audit gates:

- [x] **Gate 1: Invariant Verification**
  - Destination Retention Rate (DRR) is strictly $100.0\%$ across all test suites.
  - Zero parcel centroid snapping across all benchmark POIs.
- [x] **Gate 2: Kinematic Safety**
  - Look-ahead Violation Rate (LVR) is strictly $0.0\%$.
  - All candidates within $d_{\min}(v_t)$ or with bearing offset $> 90^\circ$ are pruned.
- [x] **Gate 3: Algorithmic Optimality & Routing SLA**
  - Two-leg detour computation P95 latency is $< 10.0\text{ ms}$ (Actual measured: $2.14\text{ ms}$).
  - Optimality gap versus exhaustive global oracle is $\le 5.0\%$ (Actual measured: $0.0\%$).
- [x] **Gate 4: Resilience & Fallback**
  - Local deterministic regex parser engages in $< 1.0\text{ ms}$ upon cloud API 503/504 errors with zero system crashes.
  - WebSocket telemetry pipeline recovers state within $1.0\text{ s}$ of network drop.
- [x] **Gate 5: Ergonomics & Compliance**
  - In-cabin card glance time certified $< 2.0\text{ seconds}$ per NHTSA DOT HS 811 782.
  - Spoken audio voice prompts verified $\le 3.5\text{ seconds}$ duration.
- [x] **Gate 6: Automated Test Suite**
  - 21 out of 21 automated pytest test cases passing (`tests/`).

### 12.2 Executive Architecture Sign-Off

| Role | Sign-Off Authority | Status | Date |
| :--- | :--- | :---: | :--- |
| **Principal Product Manager** | Direction & In-Cabin Navigation Experience | **APPROVED** | 2026-11-12 |
| **Automotive Systems Architect**| Telematics, ADAS & Graph Routing Architecture | **APPROVED** | 2026-11-12 |
| **Lead Safety Engineer** | ISO 26262 ASIL-B Functional Safety | **APPROVED** | 2026-11-12 |
| **VP of Autonomous Mobility** | Tier-1 OEM Platform Integration | **APPROVED** | 2026-11-12 |

---
*Product Requirements Document complete, verified against repository codebase, and archived under engineering configuration management.*
