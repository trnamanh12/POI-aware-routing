# Slice 1 Specification: Kinematic Look-ahead Horizon & Spatial Corridor Filter

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice1_kinematic_corridor`
- **Owner Capability:** Spatial Filtering & Feasibility
- **Allowed Source Files (Implementer Allowlist):**
  - `models/telemetry.py`
  - `services/spatial_corridor.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice1_kinematic_corridor_contract.py`
- **Verification Path:** Brownfield (blind contract test must pass on valid code and kill all injected mutants)

---

## 2. Mathematical Invariants & Physical Equations

### 2.1 Kinematic Look-Ahead Horizon ($d_{\min}$)
$$d_{\min} = v_t \cdot (t_{\text{react}} + t_{\text{maneuver}}) + \frac{v_t^2}{2 \cdot a_{\text{decel}}}$$
- **Default Parameters:**
  - $t_{\text{react}} = 2.0\text{ s}$ (Driver perception-reaction delay)
  - $a_{\text{decel}} = 2.5\text{ m/s}^2$ (Comfortable deceleration limit)
  - $t_{\text{maneuver}} = 0.0\text{ s}$ (Base) or $\approx 22.8\text{ s}$ (Highway exit advance horizon)
- **Zero/Negative Velocity Boundary:**
  - When $v_t \le 0.0\text{ m/s}$, $d_{\min} = 0.0\text{ m}$ strictly. Must never raise `ZeroDivisionError` or return negative distances.

### 2.2 Pruning Conditions
1. **Distance Horizon:** Candidate POI with road distance $d < d_{\min}$ MUST be pruned.
2. **Bearing Semicircle Gate:** 
   - Compute angular difference $\Delta \theta = |\theta_{\text{heading}} - \theta_{\text{bearing}}| \pmod{360^\circ}$.
   - If $\Delta \theta > 90.0^\circ$, POI is behind the vehicle and MUST be pruned.
   - If $\Delta \theta \le 90.0^\circ$ (including exact $90.000^\circ$), POI is forward-facing and permitted.
3. **Physical Access Snapping Invariant:**
   - Feasibility and corridor inclusion MUST evaluate the driveway `access_entry` coordinate, NEVER the parcel `polygon_centroid`.
4. **Polyline Densification Invariant:**
   - Along route polylines, sampling MUST densify edges $> 200\text{ m}$ so that H3 hexagon indexing leaves zero coverage gaps along long road segments.

---

## 3. Public Seams & Signatures (Contract Surface)

```python
# models/telemetry.py
class Coordinate(BaseModel):
    latitude: float
    longitude: float
    def haversine_distance_m(self, other: Coordinate) -> float: ...
    def bearing_to(self, other: Coordinate) -> float: ...

class VehicleTelemetry(BaseModel):
    latitude: float
    longitude: float
    speed_mps: float
    heading_deg: float
    vehicle_profile: VehicleProfile
    @property
    def coordinate(self) -> Coordinate: ...

# services/spatial_corridor.py
def compute_lookahead_distance(speed_mps: float, t_react: float = 2.0, a_decel: float = 2.5, highway_maneuver_sec: float = 0.0) -> float: ...
def angular_difference_deg(angle1: float, angle2: float) -> float: ...

class SpatialCorridorFilter:
    def __init__(self, h3_resolution: int = 8, k_rings: int = 1): ...
    def coord_to_h3(self, coord: Coordinate) -> str: ...
    def build_corridor_h3_set(self, route_polyline: List[Coordinate]) -> Set[str]: ...
    def is_in_corridor(self, poi: POI, corridor_cells: Set[str]) -> bool: ...
    def evaluate_kinematic_feasibility(self, telemetry: VehicleTelemetry, poi: POI, d_min: float, road_distance_m: Optional[float] = None) -> bool: ...
    def filter_candidates(self, telemetry: VehicleTelemetry, route_polyline: List[Coordinate], candidates: Iterable[POI], ...) -> List[POI]: ...
```

---

## 4. Gate 1 Sign-Off & Open Questions Resolved
- **Q1:** Should $v = 0$ vehicles receive recommendations directly at their coordinates?
  - **Decision:** Yes. When stationary, $d_{\min} = 0.0$m, but bearing filter still enforces that POIs behind current heading are pruned.
- **Q2:** Is $90.0^\circ$ offset permitted or rejected?
  - **Decision:** Permitted ($\le 90.0^\circ$). Perpendicular driveway access directly off the road shoulder is kinematically accessible.
