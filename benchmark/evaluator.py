from __future__ import annotations
import time
import statistics
from abc import ABC, abstractmethod
from typing import List, Optional, Dict, Any, Tuple
from models.query import RecommendPOIRequest
from models.route import RecommendPOIResponse
from services.recommendation_service import RecommendationService
from services.spatial_corridor import compute_lookahead_distance
from benchmark.schemas import (
    ScenarioTestCase,
    ScenarioTestSuite,
    ScenarioEvaluationResult,
    BatchEvaluationSummary,
    ScenarioArchetype,
)


class RecommendationAdapter(ABC):
    """Abstract adapter interface to support evaluating in-process services or HTTP endpoints."""

    @abstractmethod
    def recommend(self, request: RecommendPOIRequest, current_time_epoch: float) -> RecommendPOIResponse:
        pass


class InProcessRecommendationAdapter(RecommendationAdapter):
    """Direct in-memory Python invocation for ultra-fast evaluations."""

    def __init__(self, service: RecommendationService):
        self.service = service

    def recommend(self, request: RecommendPOIRequest, current_time_epoch: float) -> RecommendPOIResponse:
        return self.service.recommend(request, current_time_epoch=current_time_epoch)


class HTTPRecommendationAdapter(RecommendationAdapter):
    """Invokes the FastAPI endpoint over HTTP for true end-to-end integration benchmarking."""

    def __init__(self, client: Any, endpoint_path: str = "/api/v1/recommend"):
        self.client = client
        self.endpoint_path = endpoint_path

    def recommend(self, request: RecommendPOIRequest, current_time_epoch: float) -> RecommendPOIResponse:
        payload = request.model_dump(mode="json")
        response = self.client.post(self.endpoint_path, json=payload)
        response.raise_for_status()
        return RecommendPOIResponse.model_validate(response.json())


class BatchEvaluator:
    """
    Evaluates a ScenarioTestSuite against a RecommendationAdapter.
    Computes statistical KPIs, assesses compliance against invariant quality gates,
    and detects regressions against a baseline.
    """

    DEFAULT_GATES = {
        "max_lvr_pct": 0.0,
        "min_drr_pct": 100.0,
        "max_mean_optimality_gap_pct": 5.0,
        "max_latency_p95_ms": 300.0,
        "min_hit1_pct": 80.0,
        "min_hit3_pct": 95.0,
    }

    def __init__(
        self,
        adapter: RecommendationAdapter,
        quality_gates: Optional[Dict[str, float]] = None
    ):
        self.adapter = adapter
        self.quality_gates = dict(self.DEFAULT_GATES)
        if quality_gates:
            self.quality_gates.update(quality_gates)

    def evaluate_scenario(self, test_case: ScenarioTestCase) -> ScenarioEvaluationResult:
        req = test_case.input_payload
        gt = test_case.ground_truth
        eval_time = gt.oracle_eval_time_epoch

        t_start = time.perf_counter()
        try:
            response = self.adapter.recommend(req, current_time_epoch=eval_time)
            latency_ms = (time.perf_counter() - t_start) * 1000.0
        except Exception as exc:
            latency_ms = (time.perf_counter() - t_start) * 1000.0
            return ScenarioEvaluationResult(
                scenario_id=test_case.scenario_id,
                archetype=test_case.archetype,
                status="ERROR",
                latency_ms=round(latency_ms, 2),
                error_message=str(exc)
            )

        if response.status != "SUCCESS" or not response.selected_poi:
            # If oracle also found no candidates, this is a verified correct rejection!
            is_correct_rejection = (gt.optimal_poi_id is None and response.status in ("NO_CANDIDATES", "FAILED_NO_VALID_CANDIDATES", "NO_POI_FOUND"))
            return ScenarioEvaluationResult(
                scenario_id=test_case.scenario_id,
                archetype=test_case.archetype,
                status=response.status,
                latency_ms=round(latency_ms, 2),
                is_hit_top1=is_correct_rejection,
                is_hit_top3=is_correct_rejection,
                destination_retained=True
            )

        selected = response.selected_poi
        plan = response.navigation_plan

        # 1. Destination Retention (DRR)
        destination_retained = bool(
            plan
            and plan.terminal_destination_intact
            and plan.legs[-1].target.name == req.destination.name
        )

        # 2. Lookahead Violation (LVR)
        d_min = gt.invariants.min_lookahead_distance_m
        dist_to_entry = req.vehicle_telemetry.coordinate.haversine_distance_m(selected.access_entry)
        lvr_violated = dist_to_entry < d_min

        # 3. Optimality Gap & Top-K Hits
        is_hit_top1 = False
        is_hit_top3 = False
        optimality_gap_pct: Optional[float] = None

        if gt.optimal_poi_id:
            is_hit_top1 = (selected.place_id == gt.optimal_poi_id)
            oracle_top_ids = [c.place_id for c in gt.ranked_top_k[:3]]
            is_hit_top3 = (selected.place_id in oracle_top_ids)

            if gt.optimal_detour_sec is not None:
                detour_sut = selected.detour_seconds
                detour_oracle = gt.optimal_detour_sec
                gap = max(0.0, (detour_sut - detour_oracle) / max(1.0, detour_oracle)) * 100.0
                optimality_gap_pct = round(gap, 2)

        return ScenarioEvaluationResult(
            scenario_id=test_case.scenario_id,
            archetype=test_case.archetype,
            status="SUCCESS",
            selected_poi_id=selected.place_id,
            selected_poi_name=selected.name,
            selected_detour_sec=round(selected.detour_seconds, 2),
            latency_ms=round(latency_ms, 2),
            is_hit_top1=is_hit_top1,
            is_hit_top3=is_hit_top3,
            optimality_gap_pct=optimality_gap_pct,
            lvr_violated=lvr_violated,
            destination_retained=destination_retained
        )

    def evaluate_suite(
        self,
        suite: ScenarioTestSuite
    ) -> Tuple[BatchEvaluationSummary, List[ScenarioEvaluationResult]]:
        results: List[ScenarioEvaluationResult] = []
        latencies_ms: List[float] = []
        gaps: List[float] = []
        evaluable_count = 0
        drr_count = 0
        lvr_count = 0
        hit1_count = 0
        hit3_count = 0

        # Archetype grouping
        arch_stats: Dict[str, Dict[str, Any]] = {}
        for arch in ScenarioArchetype:
            arch_stats[arch.value] = {
                "total": 0,
                "success": 0,
                "hit1": 0,
                "hit3": 0,
                "lvr_violations": 0,
                "drr_retained": 0,
                "gaps": []
            }

        for sc in suite.scenarios:
            res = self.evaluate_scenario(sc)
            results.append(res)
            latencies_ms.append(res.latency_ms)

            arch_name = sc.archetype.value
            arch_stats[arch_name]["total"] += 1

            if res.status == "SUCCESS":
                evaluable_count += 1
                arch_stats[arch_name]["success"] += 1

                if res.destination_retained:
                    drr_count += 1
                    arch_stats[arch_name]["drr_retained"] += 1

                if res.lvr_violated:
                    lvr_count += 1
                    arch_stats[arch_name]["lvr_violations"] += 1

                if res.is_hit_top1:
                    hit1_count += 1
                    arch_stats[arch_name]["hit1"] += 1

                if res.is_hit_top3:
                    hit3_count += 1
                    arch_stats[arch_name]["hit3"] += 1

                if res.optimality_gap_pct is not None:
                    gaps.append(res.optimality_gap_pct)
                    arch_stats[arch_name]["gaps"].append(res.optimality_gap_pct)

        total_scenarios = len(suite.scenarios)
        success_rate = (evaluable_count / total_scenarios * 100.0) if total_scenarios > 0 else 0.0
        drr_pct = (drr_count / evaluable_count * 100.0) if evaluable_count > 0 else 100.0
        lvr_pct = (lvr_count / evaluable_count * 100.0) if evaluable_count > 0 else 0.0
        hit1_pct = (hit1_count / evaluable_count * 100.0) if evaluable_count > 0 else 100.0
        hit3_pct = (hit3_count / evaluable_count * 100.0) if evaluable_count > 0 else 100.0
        mean_gap = statistics.mean(gaps) if gaps else 0.0

        latencies_ms.sort()
        p50 = statistics.median(latencies_ms) if latencies_ms else 0.0
        p95 = latencies_ms[int(len(latencies_ms) * 0.95)] if latencies_ms else 0.0
        p99 = latencies_ms[int(len(latencies_ms) * 0.99)] if latencies_ms else 0.0

        # Build archetype breakdown
        breakdown: Dict[str, Dict[str, float]] = {}
        for k, v in arch_stats.items():
            tot = v["total"]
            succ = v["success"]
            breakdown[k] = {
                "total": float(tot),
                "success_rate_pct": round((succ / tot * 100.0) if tot > 0 else 0.0, 1),
                "hit1_rate_pct": round((v["hit1"] / succ * 100.0) if succ > 0 else 0.0, 1),
                "hit3_rate_pct": round((v["hit3"] / succ * 100.0) if succ > 0 else 0.0, 1),
                "lvr_violations": float(v["lvr_violations"]),
                "drr_retained_pct": round((v["drr_retained"] / succ * 100.0) if succ > 0 else 100.0, 1),
                "mean_gap_pct": round(statistics.mean(v["gaps"]) if v["gaps"] else 0.0, 2)
            }

        # Check Quality Gates
        gate_failures: List[str] = []
        if lvr_pct > self.quality_gates["max_lvr_pct"]:
            gate_failures.append(f"LVR violation: {lvr_pct:.2f}% > {self.quality_gates['max_lvr_pct']:.2f}%")
        if drr_pct < self.quality_gates["min_drr_pct"]:
            gate_failures.append(f"DRR dropped: {drr_pct:.2f}% < {self.quality_gates['min_drr_pct']:.2f}%")
        if mean_gap > self.quality_gates["max_mean_optimality_gap_pct"]:
            gate_failures.append(f"Mean Optimality Gap: {mean_gap:.2f}% > {self.quality_gates['max_mean_optimality_gap_pct']:.2f}%")
        if p95 > self.quality_gates["max_latency_p95_ms"]:
            gate_failures.append(f"P95 Latency: {p95:.2f}ms > {self.quality_gates['max_latency_p95_ms']:.2f}ms")
        if hit1_pct < self.quality_gates["min_hit1_pct"]:
            gate_failures.append(f"Hit@1 Rate: {hit1_pct:.2f}% < {self.quality_gates['min_hit1_pct']:.2f}%")
        if hit3_pct < self.quality_gates["min_hit3_pct"]:
            gate_failures.append(f"Hit@3 Rate: {hit3_pct:.2f}% < {self.quality_gates['min_hit3_pct']:.2f}%")

        summary = BatchEvaluationSummary(
            suite_id=suite.metadata.suite_id,
            total_scenarios=total_scenarios,
            evaluable_scenarios=evaluable_count,
            success_rate_pct=round(success_rate, 2),
            drr_pct=round(drr_pct, 2),
            lvr_pct=round(lvr_pct, 2),
            hit1_rate_pct=round(hit1_pct, 2),
            hit3_rate_pct=round(hit3_pct, 2),
            mean_optimality_gap_pct=round(mean_gap, 2),
            latency_p50_ms=round(p50, 2),
            latency_p95_ms=round(p95, 2),
            latency_p99_ms=round(p99, 2),
            archetype_breakdown=breakdown,
            passed_quality_gates=(len(gate_failures) == 0),
            gate_failures=gate_failures
        )

        return summary, results

    @staticmethod
    def compare_with_baseline(
        current: BatchEvaluationSummary,
        baseline: BatchEvaluationSummary,
        latency_tolerance_pct: float = 20.0
    ) -> Dict[str, Any]:
        """Compares current batch results against baseline metrics to detect regressions."""
        regressions: List[str] = []

        if current.lvr_pct > baseline.lvr_pct:
            regressions.append(f"LVR increased: {current.lvr_pct}% vs baseline {baseline.lvr_pct}%")

        if current.drr_pct < baseline.drr_pct:
            regressions.append(f"DRR dropped: {current.drr_pct}% vs baseline {baseline.drr_pct}%")

        if current.hit1_rate_pct < baseline.hit1_rate_pct - 3.0:
            regressions.append(f"Hit@1 dropped: {current.hit1_rate_pct}% vs baseline {baseline.hit1_rate_pct}%")

        if current.mean_optimality_gap_pct > baseline.mean_optimality_gap_pct + 2.0:
            regressions.append(f"Optimality Gap widened: {current.mean_optimality_gap_pct}% vs baseline {baseline.mean_optimality_gap_pct}%")

        allowed_p95 = baseline.latency_p95_ms * (1.0 + latency_tolerance_pct / 100.0)
        if current.latency_p95_ms > allowed_p95:
            regressions.append(f"P95 Latency regression: {current.latency_p95_ms}ms > {allowed_p95:.2f}ms (threshold +{latency_tolerance_pct}%)")

        return {
            "has_regressions": len(regressions) > 0,
            "regressions": regressions,
            "current_metrics": current.model_dump(),
            "baseline_metrics": baseline.model_dump()
        }
