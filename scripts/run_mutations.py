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
            
            # Copy codebase into temporary directory (excluding venv/git/caches)
            shutil.copytree(
                ROOT_DIR,
                tmp_root / "project",
                ignore=shutil.ignore_patterns(".git", "__pycache__", ".pytest_cache", "node_modules", ".venv")
            )
            
            # Write mutated file inside temp copy
            temp_target = tmp_root / "project" / rel_target
            with open(temp_target, "w", encoding="utf-8") as f:
                f.write(mutated_code)

            # Execute pytest inside temp copy
            res = subprocess.run(
                [sys.executable, "-m", "pytest", contract_test_file, "-v", "--tb=line"],
                cwd=tmp_root / "project",
                capture_output=True,
                text=True,
                env={**os.environ, "PYTHONPATH": str(tmp_root / "project")}
            )

            # If pytest returns non-zero, the mutant was KILLED (Good!)
            # If pytest returns 0, the mutant SURVIVED (Blind spot in test!)
            if res.returncode != 0:
                status = "KILLED"
                print(f"[+] {m_id}: KILLED (Exit code {res.returncode}) - {m['name']}")
            else:
                status = "SURVIVED"
                print(f"[-] {m_id}: SURVIVED (Exit code 0) - {m['name']} <-- TEST BLIND SPOT!")

            results.append({
                "id": m_id,
                "name": m["name"],
                "description": m["description"],
                "status": status,
                "exit_code": res.returncode,
                "stderr_snippet": res.stderr[:300] if res.stderr else res.stdout[:300]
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
