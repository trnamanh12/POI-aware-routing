# Slice 3 Specification: Contextual Ranking, Opening Hours & Utility Scoring

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice3_contextual_ranking`
- **Owner Capability:** Hard Constraint Filtering, ETA Opening Hours & Multi-Criteria Utility Ranking
- **Allowed Source Files (Implementer Allowlist):**
  - `models/poi.py`
  - `models/query.py`
  - `services/ranking.py`
  - `services/recommendation_service.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice3_contextual_ranking_contract.py`
- **Verification Path:** Brownfield (blind contract test + 100% mutant kill verification)

---

## 2. Mathematical Invariants & Business Rules

### 2.1 Hard Constraint Pruning (`passes_hard_constraints`)
1. **Rating Floor:** Candidate MUST satisfy `poi.rating >= query.min_rating`.
2. **Detour Ceiling:** Candidate MUST satisfy `detour_sec <= query.max_acceptable_detour_sec`.
3. **Temporal Opening Hours at ETA:**
   - Compute arrival epoch: `arrival_epoch = current_time_sec + leg1.duration_sec`.
   - A POI that is open *now* at query time MUST be rejected if it closes before `arrival_epoch`.
   - Schedules spanning midnight (e.g., `open_hour=18.0`, `close_hour=2.0`) MUST evaluate correctly for both late-night (`23:00`) and post-midnight (`01:00`) arrivals.

### 2.2 Multi-Criteria Utility & Context Adaptation
$$\mathcal{U}(p) = w_{\text{detour}} \cdot S_{\text{detour}}(p) + w_{\text{quality}} \cdot S_{\text{quality}}(p) + w_{\text{brand}} \cdot S_{\text{brand}}(p)$$
- $S_{\text{detour}}(p) = 100 \times \max\left(0, 1 - \frac{\Delta t}{T_{\max}}\right)$, where $T_{\max} \in \{600, 900, 1800\}$ comes from `DwellTimeProfile`.
- $S_{\text{quality}}(p) = \frac{\text{Rating}(p)}{5.0} \times 100$.
- $S_{\text{brand}}(p) = 100.0$ if `poi.brand` matches `query.preferred_brands`, else `0.0`.
- **Dynamic Context Weights:**
  - `COMMUTE_RUSH_HOUR` / `LOW_FUEL`: $(0.80, 0.15, 0.05)$
  - `LEISURE_TRIP` / `TOURIST`: $(0.30, 0.50, 0.20)$
  - `BALANCED`: $(0.50, 0.30, 0.20)$
- **Tie-Breaking:** Higher `utility_score` $\to$ lower `detour_seconds` $\to$ higher `poi.rating`.

### 2.3 Orchestration & Destination Integrity (`RecommendationService.recommend`)
- When zero candidates pass kinematic or hard constraints, MUST return `status="NO_CANDIDATE_FOUND"` without raising.
- When `status="SUCCESS"`, `navigation_plan.legs[-1].target.name` MUST match `destination.name` (`terminal_destination_intact == True`).
