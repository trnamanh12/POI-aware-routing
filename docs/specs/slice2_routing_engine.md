# Slice 2 Specification: Edge-Expanded Routing Engine & Turn Penalties

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice2_routing_engine`
- **Owner Capability:** Directed Graph Routing, Turn Penalties & Two-Leg Detour Costing
- **Allowed Source Files (Implementer Allowlist):**
  - `models/graph.py`
  - `models/route.py`
  - `services/routing_engine.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice2_routing_engine_contract.py`
- **Verification Path:** Brownfield (blind contract test + 100% mutant kill verification)

---

## 2. Mathematical Invariants & Physical Rules

### 2.1 Turn Penalty Calculation (`TurnPenalty.calculate`)
- Deflection angle $\Delta = (\theta_{\text{out}} - \theta_{\text{in}} + 180) \pmod{360} - 180 \in [-180, 180)$.
- **Straight ($|\Delta| \le 30^\circ$):** Minor signal delay ($2.0\text{ s}$).
- **Right Turn ($30^\circ < \Delta \le 120^\circ$):** Low conflict ($15.0\text{ s}$).
- **Left Turn ($-120^\circ \le \Delta < -30^\circ$):**
  - If `has_physical_divider == True`: Forbidden ($\ge 90000\text{ s}$, edge omitted from expanded graph).
  - Otherwise: Heavy gap-acceptance & safety penalty ($60.0 + 10.0 \times \text{opposing\_lanes}$).
- **U-Turn ($|\Delta| \ge 150^\circ$):**
  - If `has_physical_divider == True`: Forbidden ($\ge 90000\text{ s}$, edge omitted).
  - Otherwise: Heavy U-turn penalty ($15\text{ or }30 + 40 + 10 \times \text{opposing\_lanes} + 25$).

### 2.2 Edge-Expanded Graph & Restrictions
- `build_expanded_graph()` MUST omit any transition `(e_in, e_out)` listed in `turn_restrictions` OR whose turn penalty is $\ge 90000\text{ s}$.
- `find_nearest_edge(coord, heading_deg)` MUST heavily penalize edges oriented $> 90^\circ$ off the vehicle's heading ($+5000.0\text{ m}$ equivalent) so vehicles never snap onto opposing carriageway lanes.
- `shortest_path_expanded()` MUST raise `networkx.NetworkXNoPath` when no legal path exists (never return silent empty routes).

### 2.3 Two-Leg Detour Costing & Physical Snapping
- $\text{Leg}_1$: $C_t \to p_{\text{access\_entry}}$ (`LegType.LEG_TO_WAYPOINT`, `leg_index = 0`).
- $\text{Leg}_2$: $p_{\text{access\_exit}} \to D_{\text{access\_coordinate}}$ (`LegType.LEG_TO_FINAL_DESTINATION`, `leg_index = 1`).
- Detour duration $\Delta t(p) = \max(0.0, (T_{\text{Leg1}} + T_{\text{Leg2}}) - T_{\text{baseline}})$.
- Unreachable POI or destination MUST return `(None, None, inf, inf)` rather than crashing.

---

## 3. Gate 1 Decisions
- **Q1:** Should a two-leg detour where `(leg1 + leg2) < baseline` yield a negative detour?
  - **Decision:** No. Clamp $\Delta t \ge 0.0$ and $\Delta d \ge 0.0$ so utility ranking stays bounded in $[0, 100]$.
