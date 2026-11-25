# Slice 6 Specification: Ground Truth Oracle & Benchmark Evaluation Suite

## 1. Metadata & Allowed Boundaries
- **Slice ID:** `slice6_benchmark_oracle`
- **Owner Capability:** Exhaustive Ground Truth Oracle, Quality Gate Enforcement & Baseline Regression Detection
- **Allowed Source Files (Implementer Allowlist):**
  - `benchmark/schemas.py`
  - `benchmark/ground_truth_oracle.py`
  - `benchmark/evaluator.py`
- **Contract Test Target:**
  - `tests/contracts/test_slice6_benchmark_oracle_contract.py`
- **Verification Path:** Brownfield (blind contract test + 100% mutant kill verification)

---

## 2. Mathematical Invariants & Quality Gates

### 2.1 Ground Truth Oracle (`ExhaustiveGroundTruthOracle`)
- MUST mark any POI closer than $d_{\min}(v_t)$ (`dist_to_entry < d_min`) as forbidden (`invariants.forbidden_poi_ids`) and exclude it from optimal candidates.
- MUST compute provably optimal `optimal_poi_id` and `ranked_top_k` over all reachable, constraint-satisfying POIs without H3 spatial corridor pruning.

### 2.2 Scenario Evaluation (`BatchEvaluator.evaluate_scenario`)
- **Destination Retention (DRR):** `destination_retained` is `True` ONLY when `plan.terminal_destination_intact` and `plan.legs[-1].target.name == req.destination.name`.
- **Look-ahead Violation (LVR):** `lvr_violated` is `True` whenever `haversine(C_t, selected.access_entry) < d_min`.
- **Optimality Gap:** $\max(0.0, (\text{detour}_{\text{SUT}} - \text{detour}_{\text{Oracle}}) / \max(1.0, \text{detour}_{\text{Oracle}})) \times 100$.

### 2.3 Suite Quality Gates & Regression Detection (`BatchEvaluator`)
- `evaluate_suite()` MUST fail `passed_quality_gates` if LVR exceeds `max_lvr_pct`, DRR drops below `min_drr_pct`, or P95 latency / Hit@1 / Hit@3 fail thresholds.
- `compare_with_baseline()` MUST flag `has_regressions = True` on any increase in `lvr_pct`, drop in `drr_pct`, $>3\%$ drop in Hit@1, $>2\%$ widening in optimality gap, or P95 latency exceeding `1 + latency_tolerance_pct / 100`.
