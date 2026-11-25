#!/usr/bin/env python3
"""
Automated Mutation Testing Runner for Lit Factory.
Injects structural mutations in an isolated temporary sandbox and verifies
that contract tests actively kill each mutant.
"""
from __future__ import annotations
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Any

ROOT_DIR = Path(__file__).resolve().parent.parent

# Defined structural mutants for Slice 1
SLICE1_MUTANTS = [
    {
        "id": "MUT-01-BEARING-OFF-BY-ONE",
        "name": "Off-by-one threshold shift in bearing angle prune",
        "description": "Changes 'angular_offset > 90.0' to 'angular_offset >= 90.0'",
        "target_file": "services/spatial_corridor.py",
        "find": "if angular_offset > 90.0:",
        "replace": "if angular_offset >= 90.0:"
    },
    {
        "id": "MUT-02-DISABLE-DENSIFICATION",
        "name": "Bypass 200m polyline densification along corridor",
        "description": "Disables 'if dist > 200.0:' by replacing with 'if False and dist > 200.0:'",
        "target_file": "services/spatial_corridor.py",
        "find": "if dist > 200.0:",
        "replace": "if False and dist > 200.0:"
    },
    {
        "id": "MUT-03-CENTROID-INGRESS-LEAK",
        "name": "Centroid evaluated instead of access entry in kinematic feasibility",
        "description": "Replaces 'poi.access_entry' with 'poi.polygon_centroid'",
        "target_file": "services/spatial_corridor.py",
        "find": "entry = poi.access_entry",
        "replace": "entry = poi.polygon_centroid"
    },
    {
        "id": "MUT-04-INVERT-BRAKING-TERM",
        "name": "Braking distance subtraction error",
        "description": "Subtracts braking distance instead of adding it",
        "target_file": "services/spatial_corridor.py",
        "find": "return reaction_dist + braking_dist",
        "replace": "return reaction_dist - braking_dist"
    },
    {
        "id": "MUT-05-ZERO-SPEED-LEAK",
        "name": "Zero/negative speed non-zero fallback",
        "description": "Returns 50.0m instead of 0.0m when speed <= 0",
        "target_file": "services/spatial_corridor.py",
        "find": "if speed_mps <= 0.0:\n        return 0.0",
        "replace": "if speed_mps <= 0.0:\n        return 50.0"
    }
]


SLICE_MUTANTS: Dict[str, List[Dict[str, str]]] = {
    "slice1_kinematic_corridor": SLICE1_MUTANTS,
    "slice2_routing_engine": [
        {
            "id": "MUT-S2-01-PHYSICAL-DIVIDER-LEFT-TURN",
            "name": "Allow left turn across physical median divider",
            "description": "Disables physical divider barrier check on left turns in models/graph.py",
            "target_file": "models/graph.py",
            "find": "if -120.0 <= delta < -30.0:\n            if has_physical_divider:",
            "replace": "if -120.0 <= delta < -30.0:\n            if False and has_physical_divider:"
        },
        {
            "id": "MUT-S2-02-EXPLICIT-TURN-RESTRICTION",
            "name": "Ignore explicit turn_restrictions in build_expanded_graph",
            "description": "Bypass turn_restrictions check in services/routing_engine.py",
            "target_file": "services/routing_engine.py",
            "find": "if (e_in_id, e_out_id) in self.turn_restrictions:\n                    continue",
            "replace": "if False and (e_in_id, e_out_id) in self.turn_restrictions:\n                    continue"
        },
        {
            "id": "MUT-S2-03-OPPOSING-HEADING-SNAP",
            "name": "Disable heading alignment penalty in find_nearest_edge",
            "description": "Sets heading_penalty to 0.0 when angular_diff > 90.0",
            "target_file": "services/routing_engine.py",
            "find": "if angular_diff > 90.0:\n                    heading_penalty = 5000.0",
            "replace": "if angular_diff > 90.0:\n                    heading_penalty = 0.0"
        },
        {
            "id": "MUT-S2-04-DETOUR-CLAMP-REMOVED",
            "name": "Allow negative detour_time_sec when two-leg is faster than baseline",
            "description": "Removes max(0.0, ...) clamping on detour_time_sec",
            "target_file": "services/routing_engine.py",
            "find": "detour_time_sec = max(0.0, total_two_leg_time - baseline_time_sec)",
            "replace": "detour_time_sec = total_two_leg_time - baseline_time_sec"
        },
        {
            "id": "MUT-S2-05-WRONG-ACCESS-SNAP",
            "name": "Snap Leg 1 to polygon_centroid instead of access_entry",
            "description": "Uses poi.polygon_centroid in compute_two_leg_detour",
            "target_file": "services/routing_engine.py",
            "find": "poi_entry_node = self.find_nearest_node(poi.access_entry)",
            "replace": "poi_entry_node = self.find_nearest_node(poi.polygon_centroid)"
        }
    ],
    "slice3_contextual_ranking": [
        {
            "id": "MUT-S3-01-IGNORE-RATING-FLOOR",
            "name": "Bypass min_rating hard constraint",
            "description": "Disables poi.rating < query.min_rating check in services/ranking.py",
            "target_file": "services/ranking.py",
            "find": "if poi.rating < query.min_rating:\n            return False",
            "replace": "if False and poi.rating < query.min_rating:\n            return False"
        },
        {
            "id": "MUT-S3-02-IGNORE-ETA-CLOSING-TIME",
            "name": "Evaluate opening hours at current_time instead of arrival ETA",
            "description": "Drops leg1.duration_sec from arrival_epoch calculation",
            "target_file": "services/ranking.py",
            "find": "arrival_epoch = current_time_sec + leg1.duration_sec",
            "replace": "arrival_epoch = current_time_sec"
        },
        {
            "id": "MUT-S3-03-SWAP-CONTEXT-WEIGHTS",
            "name": "Return balanced weights for rush hour / low fuel",
            "description": "Breaks dynamic context adaptation in get_context_weights",
            "target_file": "services/ranking.py",
            "find": "if context in (TripContext.COMMUTE_RUSH_HOUR, TripContext.LOW_FUEL):\n            return 0.80, 0.15, 0.05",
            "replace": "if context in (TripContext.COMMUTE_RUSH_HOUR, TripContext.LOW_FUEL):\n            return 0.30, 0.50, 0.20"
        },
        {
            "id": "MUT-S3-04-INVERT-TIE-BREAKER-DETOUR",
            "name": "Prefer larger detour on utility tie",
            "description": "Removes minus sign on c.detour_seconds in rank_candidates",
            "target_file": "services/ranking.py",
            "find": "key=lambda c: (c.utility_score, -c.detour_seconds, c.poi.rating),",
            "replace": "key=lambda c: (c.utility_score, c.detour_seconds, c.poi.rating),"
        },
        {
            "id": "MUT-S3-05-MIDNIGHT-SPAN-BUG",
            "name": "Break overnight OpeningHours span check",
            "description": "Changes 'or' to 'and' in overnight OpeningHours check in models/poi.py",
            "target_file": "models/poi.py",
            "find": "return h >= self.open_hour or h <= self.close_hour",
            "replace": "return h >= self.open_hour and h <= self.close_hour"
        }
    ],
    "slice4_trip_state_machine": [
        {
            "id": "MUT-S4-01-DISABLE-STALE-GUARD",
            "name": "Process out-of-order stale telemetry ticks",
            "description": "Disables timestamp < last_telemetry.timestamp guard in services/state_machine.py",
            "target_file": "services/state_machine.py",
            "find": "if session.last_telemetry is not None and telemetry.timestamp < session.last_telemetry.timestamp:\n            return TransitionResult(state=session.state)",
            "replace": "if False and session.last_telemetry is not None and telemetry.timestamp < session.last_telemetry.timestamp:\n            return TransitionResult(state=session.state)"
        },
        {
            "id": "MUT-S4-02-SKIP-ROLLBACK-ON-INV1",
            "name": "Skip atomic rollback when destination integrity fails",
            "description": "Removes session.state = prev_state rollback in accept_waypoint",
            "target_file": "services/state_machine.py",
            "find": "if not session.verify_destination_integrity():\n            session.state = prev_state",
            "replace": "if not session.verify_destination_integrity():\n            session.state = session.state"
        },
        {
            "id": "MUT-S4-03-IGNORE-SPEED-ON-ARRIVAL",
            "name": "Trigger arrival even at highway speed",
            "description": "Removes telemetry.speed_mps < 0.5 check on waypoint arrival",
            "target_file": "services/state_machine.py",
            "find": "if dist_to_poi <= 30.0 and telemetry.speed_mps < 0.5:",
            "replace": "if dist_to_poi <= 30.0:"
        },
        {
            "id": "MUT-S4-04-BREAK-EGRESS-HYSTERESIS",
            "name": "Trigger auto-resume prematurely inside 50m geofence",
            "description": "Changes dist_to_poi > 50.0 to dist_to_poi > 5.0",
            "target_file": "services/state_machine.py",
            "find": "if resume_signal or dist_to_poi > 50.0:",
            "replace": "if resume_signal or dist_to_poi > 5.0:"
        },
        {
            "id": "MUT-S4-05-DISABLE-TERMINAL-SINK",
            "name": "Process telemetry ticks after TRIP_COMPLETED",
            "description": "Disables TRIP_COMPLETED sink guard in process_telemetry",
            "target_file": "services/state_machine.py",
            "find": "# Terminal sink guard (Spec §4.1.3)\n        if session.state == TripState.TRIP_COMPLETED:",
            "replace": "# Terminal sink guard (Spec §4.1.3)\n        if False and session.state == TripState.TRIP_COMPLETED:"
        }
    ],
    "slice5_transport_ingest": [
        {
            "id": "MUT-S5-01-BREAK-MINUTE-MULTIPLIER",
            "name": "Return minutes instead of seconds in TextQueryParser",
            "description": "Drops * 60.0 conversion on detour minute regex match",
            "target_file": "services/query_parser.py",
            "find": "max_detour = float(minute_match.group(1)) * 60.0",
            "replace": "max_detour = float(minute_match.group(1))"
        },
        {
            "id": "MUT-S5-02-BREAK-GEMINI-OFFLINE-FALLBACK",
            "name": "Return unparsed raw_query when Gemini API key is absent",
            "description": "Bypasses TextQueryParser.parse fallback in GeminiQueryParser",
            "target_file": "services/gemini_parser.py",
            "find": "if not self.is_ai_enabled:\n            return TextQueryParser.parse(raw_query)",
            "replace": "if not self.is_ai_enabled:\n            return raw_query"
        },
        {
            "id": "MUT-S5-03-DROP-WRAPPED-WS-PAYLOAD",
            "name": "Ignore wrapped 'payload' envelope in WebSocket handler",
            "description": "Breaks wrapped payload unwrapping in main.py",
            "target_file": "main.py",
            "find": 'if isinstance(data, dict) and "payload" in data and isinstance(data["payload"], dict):\n                frame_payload = data["payload"]',
            "replace": 'if False and isinstance(data, dict) and "payload" in data and isinstance(data["payload"], dict):\n                frame_payload = data["payload"]'
        },
        {
            "id": "MUT-S5-04-DISABLE-ACCEPT-422-GUARD",
            "name": "Return 200/500 instead of 422 when POI is omitted in accept_waypoint",
            "description": "Disables 422 HTTPException guard in main.py",
            "target_file": "main.py",
            "find": 'if poi is None:\n        raise HTTPException(status_code=422, detail="Either selected_poi or waypoint must be provided.")',
            "replace": 'if False and poi is None:\n        raise HTTPException(status_code=422, detail="Either selected_poi or waypoint must be provided.")'
        },
        {
            "id": "MUT-S5-05-DROP-WS-UNKNOWN-SESSION-ERROR",
            "name": "Silently swallow unknown trip_id in WebSocket telemetry",
            "description": "Suppresses structured ERROR frame on KeyError in main.py",
            "target_file": "main.py",
            "find": '                except KeyError:\n                    await websocket.send_json({\n                        "type": "ERROR",',
            "replace": '                except KeyError:\n                    pass\n                    if False: await websocket.send_json({\n                        "type": "ERROR",'
        }
    ],
    "slice6_benchmark_oracle": [
        {
            "id": "MUT-S6-01-ORACLE-ALLOW-LVR",
            "name": "Allow POIs inside d_min in GroundTruthOracle",
            "description": "Disables dist_to_entry < d_min forbidden check in ground_truth_oracle.py",
            "target_file": "benchmark/ground_truth_oracle.py",
            "find": "if dist_to_entry < d_min:\n                forbidden_ids.append(poi.place_id)",
            "replace": "if False and dist_to_entry < d_min:\n                forbidden_ids.append(poi.place_id)"
        },
        {
            "id": "MUT-S6-02-EVAL-IGNORE-LVR",
            "name": "Never flag LVR violation in BatchEvaluator",
            "description": "Sets lvr_violated = False unconditionally in benchmark/evaluator.py",
            "target_file": "benchmark/evaluator.py",
            "find": "lvr_violated = dist_to_entry < d_min",
            "replace": "lvr_violated = False"
        },
        {
            "id": "MUT-S6-03-EVAL-IGNORE-DRR",
            "name": "Report DRR retained even when destination name mismatches",
            "description": "Removes final leg destination name check in benchmark/evaluator.py",
            "target_file": "benchmark/evaluator.py",
            "find": "and plan.legs[-1].target.name == req.destination.name",
            "replace": "and True"
        },
        {
            "id": "MUT-S6-04-BYPASS-QUALITY-GATE",
            "name": "Ignore LVR quality gate threshold failure",
            "description": "Disables LVR gate failure append in evaluate_suite",
            "target_file": "benchmark/evaluator.py",
            "find": "if lvr_pct > self.quality_gates[\"max_lvr_pct\"]:",
            "replace": "if False and lvr_pct > self.quality_gates[\"max_lvr_pct\"]:"
        },
        {
            "id": "MUT-S6-05-IGNORE-BASELINE-REGRESSION",
            "name": "Ignore Hit@1 baseline regression in compare_with_baseline",
            "description": "Disables Hit@1 drop check in compare_with_baseline",
            "target_file": "benchmark/evaluator.py",
            "find": "if current.hit1_rate_pct < baseline.hit1_rate_pct - 3.0:",
            "replace": "if False and current.hit1_rate_pct < baseline.hit1_rate_pct - 3.0:"
        }
    ],
}


def run_mutation_pass(slice_id: str, contract_test_file: str) -> Dict[str, Any]:
    test_path = ROOT_DIR / contract_test_file
    if not test_path.exists():
        raise FileNotFoundError(f"Contract test file {contract_test_file} does not exist.")

    mutants = SLICE_MUTANTS.get(slice_id, [])
    if not mutants:
        for key, val in SLICE_MUTANTS.items():
            if key in slice_id:
                mutants = val
                break
    if not mutants:
        return {
            "slice_id": slice_id,
            "total_mutants": 0,
            "killed": 0,
            "survived": 0,
            "kill_rate": 1.0,
            "mutants": []
        }

    results: List[Dict[str, Any]] = []
    output_dir = ROOT_DIR / "tests" / "eval_scratch"
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"=== Running Automated Mutation Probes on {slice_id} ===")
    print(f"Contract Test: {contract_test_file}")
    print(f"Total Mutants to Evaluate: {len(mutants)}\n")

    for m in mutants:
        m_id = m["id"]
        rel_target = m["target_file"]
        src_file = ROOT_DIR / rel_target
        
        with open(src_file, "r", encoding="utf-8") as f:
            original_code = f.read()

        if m["find"] not in original_code:
            print(f"[!] Warning: Pattern '{m['find']}' not found in {rel_target}. Skipping {m_id}.")
            continue

        mutated_code = original_code.replace(m["find"], m["replace"], 1)

        # Run test against mutated code in an isolated temp copy
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_root = Path(tmp_dir)
            
            # Copy Python codebase into temporary directory (skip large binary/asset dirs)
            shutil.copytree(
                ROOT_DIR,
                tmp_root / "project",
                ignore=shutil.ignore_patterns(
                    ".git", "__pycache__", ".pytest_cache", "node_modules",
                    ".venv", "data", "frontend", ".ua", ".import_linter_cache"
                )
            )
            if (ROOT_DIR / "data").exists():
                os.symlink(ROOT_DIR / "data", tmp_root / "project" / "data")
            
            # Write mutated file inside temp copy
            temp_target = tmp_root / "project" / rel_target
            with open(temp_target, "w", encoding="utf-8") as f:
                f.write(mutated_code)

            # Execute pytest inside temp copy with timeout to catch deadlocks/infinite loops
            try:
                res = subprocess.run(
                    [sys.executable, "-m", "pytest", contract_test_file, "-v", "--tb=line"],
                    cwd=tmp_root / "project",
                    capture_output=True,
                    text=True,
                    timeout=20,
                    env={**os.environ, "PYTHONPATH": str(tmp_root / "project")}
                )
                returncode = res.returncode
                stderr_snippet = res.stderr[:300] if res.stderr else res.stdout[:300]
            except subprocess.TimeoutExpired:
                returncode = 124
                stderr_snippet = "TimeoutExpired (20s): mutant induced deadlock or infinite loop"

            # If pytest returns non-zero (or times out), the mutant was KILLED (Good!)
            # If pytest returns 0, the mutant SURVIVED (Blind spot in test!)
            if returncode != 0:
                status = "KILLED"
                reason = "Timeout/Deadlock" if returncode == 124 else f"Exit code {returncode}"
                print(f"[+] {m_id}: KILLED ({reason}) - {m['name']}")
            else:
                status = "SURVIVED"
                print(f"[-] {m_id}: SURVIVED (Exit code 0) - {m['name']} <-- TEST BLIND SPOT!")

            results.append({
                "id": m_id,
                "name": m["name"],
                "description": m["description"],
                "status": status,
                "exit_code": returncode,
                "stderr_snippet": stderr_snippet
            })

    total = len(results)
    killed = sum(1 for r in results if r["status"] == "KILLED")
    survived = total - killed
    kill_rate = (killed / total) if total > 0 else 1.0

    scorecard = {
        "slice_id": slice_id,
        "total_mutants": total,
        "killed": killed,
        "survived": survived,
        "mutation_score": round(kill_rate * 100, 2),
        "verdict": "APPROVED" if survived == 0 else "REJECTED",
        "mutants": results
    }

    scorecard_path = output_dir / f"mutation_scorecard_{slice_id}.json"
    with open(scorecard_path, "w", encoding="utf-8") as f:
        json.dump(scorecard, f, indent=2)

    print(f"\nScorecard written to: {scorecard_path.relative_to(ROOT_DIR)}")
    print(f"Mutation Score: {scorecard['mutation_score']}% ({killed}/{total} killed)")
    return scorecard


def main() -> int:
    parser = argparse.ArgumentParser(description="Automated Mutation Testing Runner")
    parser.add_argument("slice_id", help="Slice identifier (e.g. slice1_kinematic_corridor)")
    parser.add_argument("contract_test", help="Path to contract test file")
    args = parser.parse_args()

    scorecard = run_mutation_pass(args.slice_id, args.contract_test)
    return 0 if scorecard["survived"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
