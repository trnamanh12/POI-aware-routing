from __future__ import annotations
import pytest
from benchmark.generators.suite_generator import BenchmarkSuiteGenerator
from benchmark.evaluator import BatchEvaluator, InProcessRecommendationAdapter
from benchmark.schemas import ScenarioArchetype
from services.recommendation_service import RecommendationService
from services.query_parser import TextQueryParser


def test_suite_generator_deterministic_output():
    gen1 = BenchmarkSuiteGenerator(seed=42, num_synthetic_pois=20)
    suite1 = gen1.generate_suite(scenario_count=12, suite_id="SUITE_DETERM_1")

    gen2 = BenchmarkSuiteGenerator(seed=42, num_synthetic_pois=20)
    suite2 = gen2.generate_suite(scenario_count=12, suite_id="SUITE_DETERM_1")

    assert len(suite1.scenarios) == 12
    assert len(suite2.scenarios) == 12

    for s1, s2 in zip(suite1.scenarios, suite2.scenarios):
        assert s1.scenario_id == s2.scenario_id
        assert s1.archetype == s2.archetype
        assert s1.ground_truth.optimal_poi_id == s2.ground_truth.optimal_poi_id
        assert s1.ground_truth.optimal_detour_sec == s2.ground_truth.optimal_detour_sec


def test_batch_evaluator_passes_quality_gates():
    generator = BenchmarkSuiteGenerator(seed=42, num_synthetic_pois=30)
    suite = generator.generate_suite(scenario_count=24, suite_id="SUITE_EVAL_TEST")

    service = RecommendationService(
        router=generator.router,
        poi_database=generator.pois,
        query_parser=TextQueryParser
    )
    adapter = InProcessRecommendationAdapter(service=service)
    evaluator = BatchEvaluator(adapter=adapter)

    summary, results = evaluator.evaluate_suite(suite)

    assert len(results) == 24
    assert summary.drr_pct == 100.0  # Terminal destination intact
    assert summary.lvr_pct == 0.0    # No lookahead violations
    assert summary.mean_optimality_gap_pct <= 5.0
    assert summary.latency_p95_ms < 300.0
    assert summary.passed_quality_gates is True


def test_baseline_regression_detection():
    generator = BenchmarkSuiteGenerator(seed=42, num_synthetic_pois=20)
    suite = generator.generate_suite(scenario_count=12, suite_id="SUITE_REGRESSION_TEST")

    service = RecommendationService(
        router=generator.router,
        poi_database=generator.pois,
        query_parser=TextQueryParser
    )
    adapter = InProcessRecommendationAdapter(service=service)
    evaluator = BatchEvaluator(adapter=adapter)

    summary, _ = evaluator.evaluate_suite(suite)

    # Compare with identical summary -> no regressions
    comp_clean = BatchEvaluator.compare_with_baseline(summary, summary)
    assert comp_clean["has_regressions"] is False

    # Simulate regressed summary with higher LVR and latency
    regressed_summary = summary.model_copy(deep=True)
    regressed_summary.lvr_pct = 5.0
    regressed_summary.latency_p95_ms = 450.0

    comp_regressed = BatchEvaluator.compare_with_baseline(regressed_summary, summary)
    assert comp_regressed["has_regressions"] is True
    assert any("LVR" in r for r in comp_regressed["regressions"])
    assert any("Latency" in r for r in comp_regressed["regressions"])
