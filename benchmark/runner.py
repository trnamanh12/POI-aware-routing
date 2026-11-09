from __future__ import annotations
import time
import statistics
from typing import Dict, Any, List
from models.route import RecommendPOIResponse
from services.recommendation_service import RecommendationService
from services.spatial_corridor import compute_lookahead_distance
from benchmark.scenario_generator import generate_benchmark_scenarios
from benchmark.ground_truth_oracle import ExhaustiveGroundTruthOracle


class BenchmarkRunner:
    """
    Automated Benchmarking Suite evaluating:
    1. Look-ahead Violation Rate (LVR) [Target: 0.0%]
    2. Destination Retention Rate (DRR) [Target: 100.0%]
    3. Detour Overhead Ratio (DOR)
    4. Optimality Gap vs. Exhaustive Oracle [Target: <= 5%]
    5. Hit@1 and Hit@3 Rates
    6. Latency Percentiles (P50, P95, P99) [Target: P95 < 300ms]
    """

    def __init__(self, num_scenarios: int = 50):
        self.num_scenarios = num_scenarios
        router, pois, dest, requests = generate_benchmark_scenarios(num_scenarios)
        self.router = router
        self.pois = pois
        self.destination = dest
        self.requests = requests
        self.recommendation_service = RecommendationService(router=router, poi_database=pois)
        self.oracle = ExhaustiveGroundTruthOracle(router=router, poi_database=pois)

    def run(self) -> Dict[str, Any]:
        latencies_ms: List[float] = []
        lvr_violations = 0
        destination_retained = 0
        total_evaluable = 0
        dors: List[float] = []
        optimality_gaps: List[float] = []
        hit1_count = 0
        hit3_count = 0

        now_epoch = time.time()

        for req in self.requests:
            t_start = time.perf_counter()
            response: RecommendPOIResponse = self.recommendation_service.recommend(req, current_time_epoch=now_epoch)
            elapsed_ms = (time.perf_counter() - t_start) * 1000.0
            latencies_ms.append(elapsed_ms)

            # Check Destination Retention Rate (DRR)
            if response.status == "SUCCESS":
                total_evaluable += 1
                plan = response.navigation_plan
                if (
                    plan
                    and plan.terminal_destination_intact
                    and plan.legs[-1].target.name == req.destination.name
                ):
                    destination_retained += 1

                # Check Look-ahead Violation Rate (LVR)
                selected = response.selected_poi
                d_min = compute_lookahead_distance(req.vehicle_telemetry.speed_mps)
                dist_to_entry = req.vehicle_telemetry.coordinate.haversine_distance_m(selected.access_entry)
                if dist_to_entry < d_min:
                    lvr_violations += 1

                # Compute DOR
                # Baseline trip duration:
                base_time = max(1.0, plan.total_duration_sec - selected.detour_seconds)
                dor = selected.detour_seconds / base_time
                dors.append(dor)

                # Query Oracle for Ground Truth comparison
                oracle_top = self.oracle.find_optimal_candidates(req, current_time_epoch=now_epoch, top_k=3)
                if oracle_top:
                    best_oracle = oracle_top[0]
                    # Gap = (detour_heuristic - detour_oracle) / (detour_oracle + 1e-5)
                    detour_heuristic = selected.detour_seconds
                    detour_oracle = best_oracle.detour_seconds
                    gap_pct = max(0.0, (detour_heuristic - detour_oracle) / max(1.0, detour_oracle)) * 100.0
                    optimality_gaps.append(gap_pct)

                    # Hit@1 & Hit@3
                    oracle_ids = [c.poi.place_id for c in oracle_top]
                    if selected.place_id == oracle_ids[0]:
                        hit1_count += 1
                    if selected.place_id in oracle_ids:
                        hit3_count += 1

        total_runs = len(self.requests)
        drr = (destination_retained / total_evaluable * 100.0) if total_evaluable > 0 else 100.0
        lvr = (lvr_violations / total_evaluable * 100.0) if total_evaluable > 0 else 0.0
        avg_dor = statistics.mean(dors) if dors else 0.0
        avg_gap = statistics.mean(optimality_gaps) if optimality_gaps else 0.0
        hit1_rate = (hit1_count / total_evaluable * 100.0) if total_evaluable > 0 else 100.0
        hit3_rate = (hit3_count / total_evaluable * 100.0) if total_evaluable > 0 else 100.0

        latencies_ms.sort()
        p50 = statistics.median(latencies_ms)
        p95 = latencies_ms[int(len(latencies_ms) * 0.95)] if latencies_ms else 0.0
        p99 = latencies_ms[int(len(latencies_ms) * 0.99)] if latencies_ms else 0.0

        results = {
            "total_requests": total_runs,
            "successful_recommendations": total_evaluable,
            "metrics": {
                "LVR_pct": round(lvr, 2),
                "DRR_pct": round(drr, 2),
                "avg_DOR": round(avg_dor, 4),
                "optimality_gap_pct": round(avg_gap, 2),
                "hit1_rate_pct": round(hit1_rate, 2),
                "hit3_rate_pct": round(hit3_rate, 2),
                "latency_p50_ms": round(p50, 2),
                "latency_p95_ms": round(p95, 2),
                "latency_p99_ms": round(p99, 2),
            },
            "status": "PASS" if (lvr == 0.0 and drr == 100.0 and p95 < 300.0 and avg_gap <= 5.0) else "WARN"
        }
        return results


def print_benchmark_report(results: Dict[str, Any]) -> None:
    m = results["metrics"]
    print("=" * 70)
    print(" DYNAMIC IN-ROUTE POI RECOMMENDATION BENCHMARK EVALUATION ")
    print("=" * 70)
    print(f"Total Test Runs              : {results['total_requests']}")
    print(f"Successful Recommendations  : {results['successful_recommendations']}")
    print("-" * 70)
    print(f"1. Look-ahead Violation Rate (LVR) : {m['LVR_pct']}%  [Target: 0.0%]")
    print(f"2. Destination Retention Rate (DRR): {m['DRR_pct']}%  [Target: 100.0%]")
    print(f"3. Detour Overhead Ratio (DOR)     : {m['avg_DOR']}")
    print(f"4. Optimality Gap vs. Oracle       : {m['optimality_gap_pct']}%  [Target: <= 5.0%]")
    print(f"5. Hit@1 Rate                      : {m['hit1_rate_pct']}%")
    print(f"   Hit@3 Rate                      : {m['hit3_rate_pct']}%")
    print("-" * 70)
    print(f"6. End-to-End Latency:")
    print(f"   P50 : {m['latency_p50_ms']} ms")
    print(f"   P95 : {m['latency_p95_ms']} ms  [Target: < 300.0 ms]")
    print(f"   P99 : {m['latency_p99_ms']} ms")
    print("-" * 70)
    print(f"BENCHMARK STATUS: {results['status']}")
    print("=" * 70)


if __name__ == "__main__":
    runner = BenchmarkRunner(num_scenarios=50)
    res = runner.run()
    print_benchmark_report(res)
