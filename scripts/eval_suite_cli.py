from __future__ import annotations
import argparse
import sys
import json
from pathlib import Path
from typing import Optional

from benchmark.generators.suite_generator import BenchmarkSuiteGenerator
from benchmark.serializers.json_serializer import JSONSuiteSerializer
from benchmark.serializers.csv_serializer import CSVSuiteSerializer
from benchmark.evaluator import (
    BatchEvaluator,
    InProcessRecommendationAdapter,
    HTTPRecommendationAdapter,
)
from benchmark.schemas import BatchEvaluationSummary, ScenarioTestSuite
from services.recommendation_service import RecommendationService
from data.sample_hanoi_network import create_hanoi_network


def format_markdown_report(summary: BatchEvaluationSummary) -> str:
    """Formats an evaluation summary into a comprehensive Markdown report."""
    status_emoji = "✅ PASSED" if summary.passed_quality_gates else "❌ FAILED"
    report = [
        f"# Benchmark Evaluation Report: {summary.suite_id}",
        "",
        f"**Quality Gate Status:** {status_emoji}",
        "",
        "## Overall KPIs",
        "",
        "| Metric | Result | Target / Threshold | Status |",
        "| :--- | :--- | :--- | :--- |",
        f"| **Destination Retention Rate (DRR)** | {summary.drr_pct}% | 100.0% | {'✅' if summary.drr_pct >= 100.0 else '❌'} |",
        f"| **Look-ahead Violation Rate (LVR)** | {summary.lvr_pct}% | 0.0% | {'✅' if summary.lvr_pct == 0.0 else '❌'} |",
        f"| **Hit@1 Accuracy vs. Oracle** | {summary.hit1_rate_pct}% | >= 80.0% | {'✅' if summary.hit1_rate_pct >= 80.0 else '❌'} |",
        f"| **Hit@3 Accuracy vs. Oracle** | {summary.hit3_rate_pct}% | >= 95.0% | {'✅' if summary.hit3_rate_pct >= 95.0 else '❌'} |",
        f"| **Mean Optimality Gap** | {summary.mean_optimality_gap_pct}% | <= 5.0% | {'✅' if summary.mean_optimality_gap_pct <= 5.0 else '❌'} |",
        f"| **Latency P50** | {summary.latency_p50_ms} ms | - | ℹ️ |",
        f"| **Latency P95** | {summary.latency_p95_ms} ms | < 300.0 ms | {'✅' if summary.latency_p95_ms <= 300.0 else '❌'} |",
        f"| **Latency P99** | {summary.latency_p99_ms} ms | - | ℹ️ |",
        f"| **Success Rate** | {summary.success_rate_pct}% ({summary.evaluable_scenarios}/{summary.total_scenarios}) | - | ℹ️ |",
        "",
        "## Archetype Breakdown",
        "",
        "| Archetype | Total | Success % | Hit@1 % | Hit@3 % | LVR Violations | Mean Gap % |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |"
    ]

    for arch, stats in summary.archetype_breakdown.items():
        report.append(
            f"| `{arch}` | {int(stats['total'])} | {stats['success_rate_pct']}% | "
            f"{stats['hit1_rate_pct']}% | {stats['hit3_rate_pct']}% | "
            f"{int(stats['lvr_violations'])} | {stats['mean_gap_pct']}% |"
        )

    if summary.gate_failures:
        report.extend([
            "",
            "## ⚠️ Gate Failures & Violations",
            ""
        ])
        for failure in summary.gate_failures:
            report.append(f"- ❌ {failure}")

    report.append("")
    return "\n".join(report)


def print_cli_summary(summary: BatchEvaluationSummary) -> None:
    print("\n" + "=" * 70)
    print(f"BENCHMARK EVALUATION SUMMARY: {summary.suite_id}")
    print("=" * 70)
    print(f"Total Scenarios: {summary.total_scenarios} | Evaluable: {summary.evaluable_scenarios} ({summary.success_rate_pct}%)")
    print(f"DRR (Destination Retention): {summary.drr_pct}% (Target: 100.0%)")
    print(f"LVR (Lookahead Violation):  {summary.lvr_pct}% (Target: 0.0%)")
    print(f"Hit@1 Rate vs Oracle:        {summary.hit1_rate_pct}% (Target: >= 80.0%)")
    print(f"Hit@3 Rate vs Oracle:        {summary.hit3_rate_pct}% (Target: >= 95.0%)")
    print(f"Mean Optimality Gap:         {summary.mean_optimality_gap_pct}% (Target: <= 5.0%)")
    print(f"Latency P50: {summary.latency_p50_ms:.2f}ms | P95: {summary.latency_p95_ms:.2f}ms | P99: {summary.latency_p99_ms:.2f}ms")
    print("-" * 70)
    if summary.passed_quality_gates:
        print(">>> RESULT: ALL QUALITY GATES PASSED [PASS] <<<")
    else:
        print(">>> RESULT: QUALITY GATES FAILED [FAIL] <<<")
        for f in summary.gate_failures:
            print(f"    - {f}")
    print("=" * 70 + "\n")


def cmd_generate(args: argparse.Namespace) -> int:
    print(f"[Generator] Generating suite with {args.count} scenarios (seed={args.seed})...")
    generator = BenchmarkSuiteGenerator(seed=args.seed)
    suite = generator.generate_suite(scenario_count=args.count, suite_id=args.suite_id)

    json_path = Path(args.json_out)
    JSONSuiteSerializer.export_to_json(suite, json_path)
    print(f"[Generator] Exported JSON to: {json_path}")

    if args.csv_out:
        csv_path = Path(args.csv_out)
        CSVSuiteSerializer.export_to_csv(suite, csv_path)
        print(f"[Generator] Exported CSV to: {csv_path}")

    print(f"[Generator] Successfully created suite: {suite.metadata.suite_id} ({len(suite.scenarios)} scenarios)")
    return 0


def cmd_evaluate(args: argparse.Namespace) -> int:
    json_path = Path(args.input)
    if not json_path.exists():
        print(f"[Error] Test suite file does not exist: {json_path}", file=sys.stderr)
        return 1

    print(f"[Evaluator] Loading scenario suite from: {json_path}...")
    suite = JSONSuiteSerializer.load_from_json(json_path)

    # Initialize adapter
    if args.mode == "http":
        print(f"[Evaluator] Using HTTP endpoint: {args.api_url}")
        import httpx
        client = httpx.Client(base_url=args.api_url, timeout=10.0)
        adapter = HTTPRecommendationAdapter(client=client)
    else:
        print("[Evaluator] Using In-Process RecommendationService...")
        from services.query_parser import TextQueryParser
        generator = BenchmarkSuiteGenerator(seed=suite.metadata.seed)
        service = RecommendationService(
            router=generator.router,
            poi_database=generator.pois,
            query_parser=TextQueryParser
        )
        adapter = InProcessRecommendationAdapter(service=service)

    evaluator = BatchEvaluator(adapter=adapter)
    print(f"[Evaluator] Running batch evaluation on {len(suite.scenarios)} scenarios...")
    summary, _ = evaluator.evaluate_suite(suite)

    print_cli_summary(summary)

    # Export summary JSON if requested
    if args.summary_out:
        s_path = Path(args.summary_out)
        s_path.parent.mkdir(parents=True, exist_ok=True)
        with open(s_path, "w", encoding="utf-8") as f:
            f.write(summary.model_dump_json(indent=2))
        print(f"[Evaluator] Saved summary JSON to: {s_path}")

    # Export Markdown report if requested
    if args.report_out:
        r_path = Path(args.report_out)
        r_path.parent.mkdir(parents=True, exist_ok=True)
        report_md = format_markdown_report(summary)
        with open(r_path, "w", encoding="utf-8") as f:
            f.write(report_md)
        print(f"[Evaluator] Saved Markdown report to: {r_path}")

    # Baseline comparison if provided
    has_regressions = False
    if args.baseline:
        b_path = Path(args.baseline)
        if b_path.exists():
            with open(b_path, "r", encoding="utf-8") as f:
                baseline_data = json.load(f)
            baseline_summary = BatchEvaluationSummary.model_validate(baseline_data)
            comparison = BatchEvaluator.compare_with_baseline(summary, baseline_summary)
            if comparison["has_regressions"]:
                has_regressions = True
                print("[Regression Warning] Detected regressions vs baseline:")
                for reg in comparison["regressions"]:
                    print(f"  ❌ {reg}")
            else:
                print("✅ No regressions detected compared to baseline.")

    if args.strict and (not summary.passed_quality_gates or has_regressions):
        return 1

    return 0



def main() -> None:
    parser = argparse.ArgumentParser(
        description="Scenario Test Suite Generator & Batch Evaluation CLI",
        prog="eval_suite_cli"
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Subcommand: generate
    p_gen = subparsers.add_parser("generate", help="Generate scenario test suite with ground truth")
    p_gen.add_argument("--count", type=int, default=50, help="Number of scenarios to generate")
    p_gen.add_argument("--seed", type=int, default=42, help="Deterministic random seed")
    p_gen.add_argument("--suite-id", type=str, default=None, help="Custom suite ID")
    p_gen.add_argument("--json-out", type=str, default="data/benchmark_suite.json", help="Path for JSON output")
    p_gen.add_argument("--csv-out", type=str, default=None, help="Path for optional CSV output")
    p_gen.set_defaults(func=cmd_generate)

    # Subcommand: evaluate
    p_eval = subparsers.add_parser("evaluate", help="Evaluate system against a scenario test suite")
    p_eval.add_argument("--input", type=str, required=True, help="Path to input test suite JSON")
    p_eval.add_argument("--mode", choices=["in-process", "http"], default="in-process", help="Execution mode")
    p_eval.add_argument("--api-url", type=str, default="http://localhost:8000", help="Base URL if mode=http")
    p_eval.add_argument("--summary-out", type=str, default=None, help="Path to export evaluation summary JSON")
    p_eval.add_argument("--report-out", type=str, default=None, help="Path to export Markdown report")
    p_eval.add_argument("--baseline", type=str, default=None, help="Path to baseline summary JSON for diff")
    p_eval.add_argument("--strict", action="store_true", help="Exit code 1 if quality gates fail")
    p_eval.set_defaults(func=cmd_evaluate)

    args = parser.parse_args()
    sys.exit(args.func(args))


if __name__ == "__main__":
    main()
