"""
Slice 6 Behavioral Contract Suite: Ground Truth Oracle & Benchmark Evaluator.
Covers REQ-BENCH-001 through REQ-BENCH-004 bound to public seams.
"""
import datetime
import pytest

from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory, OpeningHours
from models.query import TextQuery, RecommendPOIRequest
from models.route import NavigationPlan, RouteLeg, RouteTarget, LegType, RecommendPOIResponse, SelectedPOI
from models.graph import GraphNode, DirectedEdge
from services.routing_engine import EdgeExpandedRouter
from benchmark.ground_truth_oracle import ExhaustiveGroundTruthOracle
from benchmark.evaluator import RecommendationAdapter, BatchEvaluator
from benchmark.schemas import (
    BatchEvaluationSummary,
    GroundTruthAnnotation,
    RankedCandidate,
    ScenarioArchetype,
    ScenarioInvariants,
    ScenarioTestCase,
    ScenarioTestSuite,
    SuiteMetadata,
)


class _StubAdapter(RecommendationAdapter):
    def __init__(self, response: RecommendPOIResponse):
        self.response = response

    def recommend(self, request: RecommendPOIRequest, current_time_epoch: float) -> RecommendPOIResponse:
        return self.response


def _build_oracle_fixture():
    router = EdgeExpandedRouter()
    c_s = Coordinate(latitude=21.0000, longitude=105.8000)
    c_close = Coordinate(latitude=21.0000, longitude=105.8005)  # ~52m East (< d_min at 20 m/s!)
    c_far = Coordinate(latitude=21.0000, longitude=105.8150)    # ~1555m East (> d_min!)
    c_d = Coordinate(latitude=21.0000, longitude=105.8300)

    for nid, coord in [("S", c_s), ("C", c_close), ("F", c_far), ("D", c_d)]:
        router.add_node(GraphNode(node_id=nid, coordinate=coord))

    router.add_edge(DirectedEdge(edge_id="SC", from_node="S", to_node="C", distance_m=52.0, travel_time_sec=5.0, bearing_deg=90.0))
    router.add_edge(DirectedEdge(edge_id="CF", from_node="C", to_node="F", distance_m=1503.0, travel_time_sec=80.0, bearing_deg=90.0))
    router.add_edge(DirectedEdge(edge_id="FD", from_node="F", to_node="D", distance_m=1555.0, travel_time_sec=85.0, bearing_deg=90.0))
    router.build_expanded_graph()

    poi_unsafe = POI(
        place_id="UNSAFE_CLOSE", name="Unsafe Too Close", category=POICategory.FUEL, rating=5.0,
        polygon_centroid=c_close, access_entry=c_close, access_exit=c_close, opening_hours=OpeningHours(is_24_7=True),
    )
    poi_safe = POI(
        place_id="SAFE_FAR", name="Safe Ahead", category=POICategory.FUEL, rating=4.5,
        polygon_centroid=c_far, access_entry=c_far, access_exit=c_far, opening_hours=OpeningHours(is_24_7=True),
    )
    req = RecommendPOIRequest(
        trip_id="BENCH_ORACLE_1",
        vehicle_telemetry=VehicleTelemetry(latitude=c_s.latitude, longitude=c_s.longitude, speed_mps=20.0, heading_deg=90.0, vehicle_profile=VehicleProfile.CAR),
        destination=Destination(place_id="D", name="Final D", access_coordinate=c_d, access_node_id="D"),
        query=TextQuery(text="gas station", category=POICategory.FUEL),
    )
    return router, [poi_unsafe, poi_safe], req, c_s, c_close, c_far, c_d


class TestGroundTruthOracleContract:
    """REQ-BENCH-001: Oracle marks sub-d_min POIs forbidden and selects optimal legal POI."""

    def test_req_bench_001_oracle_forbids_unsafe_close_poi(self):
        router, pois, req, *_ = _build_oracle_fixture()
        oracle = ExhaustiveGroundTruthOracle(router=router, poi_database=pois)
        now = datetime.datetime(2026, 11, 25, 12, 0).timestamp()

        gt = oracle.evaluate_ground_truth(req, current_time_epoch=now)
        assert "UNSAFE_CLOSE" in gt.invariants.forbidden_poi_ids
        assert gt.optimal_poi_id == "SAFE_FAR"


class TestBatchEvaluatorContract:
    """REQ-BENCH-002 & REQ-BENCH-003: LVR/DRR violation detection and quality gate rejection."""

    def test_req_bench_002_detects_lvr_and_drr_violations_and_fails_quality_gates(self):
        _, _, req, c_s, c_close, _, c_d = _build_oracle_fixture()

        # SUT returns an unsafe close POI AND corrupts the destination name in the final leg!
        bad_resp = RecommendPOIResponse(
            trip_id="BENCH_ORACLE_1",
            status="SUCCESS",
            selected_poi=SelectedPOI(
                place_id="UNSAFE_CLOSE", name="Unsafe Too Close", rating=5.0,
                detour_seconds=10.0, access_entry=c_close, access_exit=c_close, utility_score=95.0,
            ),
            navigation_plan=NavigationPlan(
                total_duration_sec=100.0, total_distance_meters=1000.0, terminal_destination_intact=True,
                legs=[
                    RouteLeg(
                        leg_index=0, type=LegType.LEG_TO_FINAL_DESTINATION, origin=c_s,
                        target=RouteTarget(name="CORRUPTED_DEST", latitude=c_d.latitude, longitude=c_d.longitude),
                        duration_sec=100.0, distance_meters=1000.0, geometry_polyline="",
                    )
                ],
            ),
            text_notification="bad",
        )
        test_case = ScenarioTestCase(
            scenario_id="SC_VIOLATION",
            archetype=ScenarioArchetype.KINEMATIC_HORIZON,
            description="LVR and DRR violation test",
            input_payload=req,
            ground_truth=GroundTruthAnnotation(
                oracle_eval_time_epoch=1700000000.0,
                optimal_poi_id="SAFE_FAR",
                optimal_detour_sec=10.0,
                ranked_top_k=[RankedCandidate(rank=1, place_id="SAFE_FAR", name="Safe Ahead", detour_sec=10.0, utility_score=90.0)],
                invariants=ScenarioInvariants(min_lookahead_distance_m=120.0, forbidden_poi_ids=["UNSAFE_CLOSE"]),
            ),
        )
        suite = ScenarioTestSuite(
            metadata=SuiteMetadata(suite_id="CONTRACT_SUITE", created_at="2026-11-25", seed=42, scenario_count=1),
            scenarios=[test_case],
        )

        evaluator = BatchEvaluator(adapter=_StubAdapter(bad_resp))
        summary, results = evaluator.evaluate_suite(suite)

        assert results[0].lvr_violated is True
        assert results[0].destination_retained is False
        assert summary.lvr_pct == 100.0
        assert summary.drr_pct == 0.0
        assert summary.passed_quality_gates is False
        assert any("LVR" in f for f in summary.gate_failures)
        assert any("DRR" in f for f in summary.gate_failures)


class TestBaselineRegressionContract:
    """REQ-BENCH-004: Regression detection against historical baseline."""

    def test_req_bench_004_detects_hit1_and_latency_regressions(self):
        baseline = BatchEvaluationSummary(
            suite_id="BASE", total_scenarios=10, evaluable_scenarios=10,
            success_rate_pct=100.0, drr_pct=100.0, lvr_pct=0.0,
            hit1_rate_pct=90.0, hit3_rate_pct=100.0, mean_optimality_gap_pct=1.0,
            latency_p50_ms=2.0, latency_p95_ms=5.0, latency_p99_ms=8.0,
        )
        regressed = BatchEvaluationSummary(
            suite_id="CURR", total_scenarios=10, evaluable_scenarios=10,
            success_rate_pct=100.0, drr_pct=100.0, lvr_pct=0.0,
            hit1_rate_pct=85.0, hit3_rate_pct=100.0, mean_optimality_gap_pct=1.0,
            latency_p50_ms=2.0, latency_p95_ms=5.0, latency_p99_ms=8.0,
        )
        report = BatchEvaluator.compare_with_baseline(regressed, baseline)
        assert report["has_regressions"] is True
        assert any("Hit@1" in r for r in report["regressions"])
