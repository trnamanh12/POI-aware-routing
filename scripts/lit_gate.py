#!/usr/bin/env python3
"""
Production Lit Factory Gate Referee for direction-eval.
Implements the complete state machine:
  S0_SPEC_LOCK -> S1_TEST_CONTRACT (Dual Path) -> S2_TEST_FROZEN ->
  S3_IMPLEMENT (Slice Allowlist Fencing) -> S4_DETERMINISTIC_REF ->
  S5_SKEPTICAL_EVAL (Tier 2 Holdouts) -> S6_DISPUTE_TRIGGERED ->
  S7_ESCALATE_HUMAN -> S8_RATCHET_AND_GATE3
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path
from typing import Dict, Any, List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
MANIFEST_FILE = ROOT_DIR / "tests" / ".frozen_hashes.json"
STATE_FILE = ROOT_DIR / ".lit_factory_state.json"
REGRESSIONS_FILE = ROOT_DIR / "tests" / "regressions" / "test_mistake_book.py"


def calculate_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(8192):
            h.update(chunk)
    return h.hexdigest()


def load_manifest() -> Dict[str, str]:
    if MANIFEST_FILE.exists():
        with open(MANIFEST_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_manifest(manifest: Dict[str, str]) -> None:
    MANIFEST_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(MANIFEST_FILE, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)


def load_state() -> Dict[str, Any]:
    if STATE_FILE.exists():
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {
        "slice_id": None,
        "state": "S0_SPEC_LOCK",
        "allowed_files": [],
        "retry_count": 0,
        "max_retries": 3,
        "last_error_hash": None,
        "error_repeat_count": 0
    }


def save_state(state: Dict[str, Any]) -> None:
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


# ============================================================================
# S0: SPEC LOCK & INITIALIZATION
# ============================================================================

def cmd_init_slice(slice_id: str, spec_file: str) -> int:
    """
    Initializes a slice from its approved specification under docs/specs/.
    Parses the Allowed Source Files list to fence the implementer.
    """
    spec_path = ROOT_DIR / spec_file
    if not spec_path.exists():
        print(f"[-] ERROR: Spec file {spec_file} does not exist.", file=sys.stderr)
        return 1

    with open(spec_path, "r", encoding="utf-8") as f:
        content = f.read()

    # Parse allowed files from spec
    allowed: List[str] = []
    in_allowlist = False
    for line in content.splitlines():
        if "Allowed Source Files" in line:
            in_allowlist = True
            continue
        if in_allowlist:
            if line.strip().startswith("- `") and line.strip().endswith("`"):
                file_rel = line.strip()[3:-1]
                allowed.append(file_rel)
            elif line.startswith("#") or (line.strip() and not line.strip().startswith("-")):
                in_allowlist = False

    if not allowed:
        print(f"[!] Warning: No explicit allowlist parsed in {spec_file}. Defaulting to services/ and models/.")
        allowed = ["services/", "models/"]

    state = {
        "slice_id": slice_id,
        "spec_file": spec_file,
        "state": "S1_TEST_CONTRACT",
        "allowed_files": allowed,
        "retry_count": 0,
        "max_retries": 3,
        "last_error_hash": None,
        "error_repeat_count": 0
    }
    save_state(state)
    print(f"[+] Initialized Slice '{slice_id}' -> State: S1_TEST_CONTRACT")
    print(f"    Implementer Allowlist: {allowed}")
    return 0


# ============================================================================
# S1: DUAL-PATH CONTRACT VALIDATION (Path A: Red, Path B: Brownfield Mutation)
# ============================================================================

def cmd_check_contract(test_file: str, mode: str = "auto") -> int:
    path = Path(test_file).resolve()
    if not path.exists():
        print(f"[-] ERROR: Test file {test_file} not found.", file=sys.stderr)
        return 1

    rel_path = str(path.relative_to(ROOT_DIR))
    print(f"[*] Checking contract test: {rel_path} (Mode: {mode})")

    res = subprocess.run(
        [sys.executable, "-m", "pytest", str(path), "-v", "--tb=short"],
        cwd=ROOT_DIR,
        capture_output=True,
        text=True
    )

    stdout = res.stdout
    stderr = res.stderr

    if "SyntaxError" in stderr or "SyntaxError" in stdout:
        print("[-] FAILED: Test contains SyntaxError.", file=sys.stderr)
        return 1
    if "ModuleNotFoundError" in stderr or "ImportError" in stderr:
        print("[-] FAILED: Test contains ModuleNotFoundError/ImportError.", file=sys.stderr)
        return 1

    # PATH A: Fails on current code -> Right Red Verified
    if res.returncode != 0:
        if "FAILED" in stdout or "AssertionError" in stdout:
            print("[+] PATH A (Right Red): Test fails strictly on behavioral assertion against baseline.")
            print("    Ready to be frozen for implementer.")
            return 0
        print("[-] FAILED: Test failed for an unexpected execution reason.", file=sys.stderr)
        return 1

    # PATH B: Passes on current code -> Brownfield Verification
    print("[+] Test PASSED on current codebase.")
    print("[*] Engaging PATH B (Brownfield Oracle Verification): Running Automated Mutation Testing...")

    state = load_state()
    slice_id = state.get("slice_id") or "slice1_kinematic_corridor"

    mut_res = subprocess.run(
        [sys.executable, str(ROOT_DIR / "scripts" / "run_mutations.py"), slice_id, rel_path],
        cwd=ROOT_DIR
    )

    if mut_res.returncode != 0:
        print("[-] PATH B REJECTED: Test allowed behavioral mutants to survive! It has blind spots.", file=sys.stderr)
        return 1

    print("[+] PATH B VERIFIED: Test killed 100% of injected mutants. High-sensitivity oracle confirmed.")
    return 0


# ============================================================================
# S2: FREEZE & LOCK
# ============================================================================

def cmd_freeze(test_file: str) -> int:
    path = Path(test_file).resolve()
    if not path.exists():
        print(f"[-] ERROR: Test file {test_file} not found.", file=sys.stderr)
        return 1

    rel_path = str(path.relative_to(ROOT_DIR))
    sha = calculate_sha256(path)
    manifest = load_manifest()
    manifest[rel_path] = sha
    save_manifest(manifest)

    # Set file read-only
    os.chmod(path, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)

    state = load_state()
    state["state"] = "S2_TEST_FROZEN"
    state["frozen_test"] = rel_path
    save_state(state)

    print(f"[+] S2_TEST_FROZEN: {rel_path} locked with SHA-256: {sha[:12]}...")
    return 0


# ============================================================================
# S3: IMPLEMENTATION FENCING (Allowlist & Git Integrity)
# ============================================================================

def cmd_pre_implement() -> int:
    """Verifies no unauthorized git modifications exist before implementer runs."""
    res = subprocess.run(["git", "diff", "--name-only"], cwd=ROOT_DIR, capture_output=True, text=True)
    changed = [f.strip() for f in res.stdout.splitlines() if f.strip()]

    # Deny changes in tests/contracts or docs/specs
    forbidden = [f for f in changed if f.startswith("tests/contracts/") or f.startswith("docs/specs/")]
    if forbidden:
        print(f"[-] SECURITY VIOLATION: Unauthorized edits to protected paths: {forbidden}", file=sys.stderr)
        return 2

    state = load_state()
    state["state"] = "S3_IMPLEMENT"
    save_state(state)
    print(f"[+] S3_IMPLEMENT: Pre-check OK. Implementer permitted to edit: {state.get('allowed_files')}")
    return 0


def cmd_post_implement() -> int:
    """Verifies that only allowed slice files were modified in git."""
    state = load_state()
    allowed = state.get("allowed_files", [])

    res = subprocess.run(["git", "diff", "--name-only"], cwd=ROOT_DIR, capture_output=True, text=True)
    changed = [f.strip() for f in res.stdout.splitlines() if f.strip()]

    violations = []
    for f in changed:
        if not any(f == a or f.startswith(a) for a in allowed):
            violations.append(f)

    if violations:
        print("[-] SECURITY VIOLATION: Implementer modified files outside slice allowlist!", file=sys.stderr)
        for v in violations:
            print(f"    - {v}", file=sys.stderr)
        return 2

    print(f"[+] S3_IMPLEMENT: Post-check OK. All {len(changed)} changed files remain within slice allowlist.")
    return 0


# ============================================================================
# S6 / S7: LOOP BREAKER & DISPUTE PROTOCOL
# ============================================================================

def cmd_record_failure(failing_output: str) -> int:
    state = load_state()
    state["retry_count"] = state.get("retry_count", 0) + 1

    # Hash failure message
    err_hash = hashlib.sha256(failing_output.strip().encode("utf-8")).hexdigest()[:12]
    last_hash = state.get("last_error_hash")

    if err_hash == last_hash:
        state["error_repeat_count"] = state.get("error_repeat_count", 0) + 1
    else:
        state["error_repeat_count"] = 1
        state["last_error_hash"] = err_hash

    save_state(state)

    retry_count = state["retry_count"]
    max_retries = state["max_retries"]
    repeat_count = state["error_repeat_count"]

    print(f"[*] Attempt {retry_count}/{max_retries} failed. (Error Hash: {err_hash}, Consecutive: {repeat_count})")

    # Check loop breaker triggers
    if retry_count >= max_retries or repeat_count >= 2:
        state["state"] = "S6_DISPUTE_TRIGGERED"
        save_state(state)
        print("\n" + "=" * 60)
        print("[-] STOP_AND_DISPUTE TRIGGERED: Loop breaker engaged!")
        print(f"    Reason: {'Max retry cap (3) reached' if retry_count >= max_retries else 'Identical failure repeated twice'}")
        print("=" * 60)
        print("\n--- HUMAN ESCALATION PAYLOAD ---")
        print(f"requirement_id: {state.get('slice_id')}")
        print(f"frozen_test_location: {state.get('frozen_test')}")
        print(f"observed_failure_hash: {err_hash}")
        print(f"retry_count: {retry_count}/{max_retries}")
        print(f"consecutive_repeat: {repeat_count}")
        print(f"candidate_diff_summary: {state.get('allowed_files')}")
        print("=" * 60 + "\n")
        return 3

    return 0


# ============================================================================
# S4: DETERMINISTIC REFEREE GATES
# ============================================================================

def check_linter_suppressions() -> List[str]:
    violations: List[str] = []
    for folder in ["models", "services"]:
        target_dir = ROOT_DIR / folder
        if not target_dir.exists():
            continue
        for py_file in target_dir.glob("**/*.py"):
            rel_path = str(py_file.relative_to(ROOT_DIR))
            with open(py_file, "r", encoding="utf-8") as f:
                for idx, line in enumerate(f, start=1):
                    if "# type: ignore" in line or "# noqa" in line:
                        violations.append(f"{rel_path}:{idx}: '{line.strip()}'")
    return violations


def cmd_verify() -> int:
    print("=== LIT FACTORY: Deterministic Verification Gate ===")
    manifest = load_manifest()

    # 1. Check frozen test hashes
    tampered: List[str] = []
    for rel_path, expected_sha in manifest.items():
        full_path = ROOT_DIR / rel_path
        if not full_path.exists():
            tampered.append(f"Missing frozen test: {rel_path}")
            continue
        current_sha = calculate_sha256(full_path)
        if current_sha != expected_sha:
            tampered.append(f"Tampered frozen test: {rel_path}")

    if tampered:
        print("[-] SECURITY VIOLATION: Frozen tests have been modified or deleted!", file=sys.stderr)
        for t in tampered:
            print(f"    - {t}", file=sys.stderr)
        return 2

    print(f"[+] Integrity OK: {len(manifest)} frozen test files verified unchanged.")

    # 2. Run import-linter for architectural boundaries
    print("[*] Running import-linter boundary checks...")
    lint_res = subprocess.run(
        ["lint-imports"],
        cwd=ROOT_DIR,
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONPATH": str(ROOT_DIR)}
    )
    if lint_res.returncode != 0:
        print("[-] import-linter boundary check failed:", file=sys.stderr)
        print(lint_res.stdout)
        print(lint_res.stderr)
        return lint_res.returncode
    print("[+] import-linter OK: Architectural boundaries preserved.")

    # 3. Check for forbidden suppressions
    suppressions = check_linter_suppressions()
    if suppressions:
        print("[-] FAILED: Linter suppressions found in production code:", file=sys.stderr)
        for s in suppressions:
            print(f"    - {s}", file=sys.stderr)
        return 1
    print("[+] Linter suppressions check OK: 0 forbidden directives.")

    # 4. Run frozen contract tests + Tier 2 holdouts
    test_targets = list(manifest.keys())
    holdouts_dir = ROOT_DIR / "holdouts"
    if holdouts_dir.exists():
        for h in holdouts_dir.glob("test_*.py"):
            test_targets.append(str(h.relative_to(ROOT_DIR)))

    if REGRESSIONS_FILE.exists():
        test_targets.append(str(REGRESSIONS_FILE.relative_to(ROOT_DIR)))

    if not test_targets:
        print("[!] Note: No frozen tests or holdouts in manifest yet.")
        return 0

    print(f"[*] Running {len(test_targets)} verified test targets (contracts + holdouts)...")
    test_res = subprocess.run(
        [sys.executable, "-m", "pytest"] + test_targets + ["-v", "--tb=short"],
        cwd=ROOT_DIR
    )
    if test_res.returncode != 0:
        print(f"[-] Verification FAILED with exit code {test_res.returncode}", file=sys.stderr)
        return test_res.returncode

    state = load_state()
    state["state"] = "S5_SKEPTICAL_EVAL"
    save_state(state)
    print("\n[+] S4_DETERMINISTIC_REF PASSED (Exit Code: 0). Ready for S5 Skeptical Evaluation.")
    return 0


# ============================================================================
# S8: RATCHET MECHANISM
# ============================================================================

def cmd_ratchet(name: str, test_code: str) -> int:
    REGRESSIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
    if not REGRESSIONS_FILE.exists():
        with open(REGRESSIONS_FILE, "w", encoding="utf-8") as f:
            f.write("# Permanent Mistake Book Regression Suite\nimport pytest\n\n")

    with open(REGRESSIONS_FILE, "a", encoding="utf-8") as f:
        f.write(f"\n\n# Ratchet Regression: {name}\n")
        f.write(test_code.strip() + "\n")

    state = load_state()
    state["state"] = "S8_RATCHET_AND_GATE3"
    save_state(state)
    print(f"[+] Ratchet engaged: Recorded regression test '{name}' into {REGRESSIONS_FILE.relative_to(ROOT_DIR)}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Lit Factory Gate Referee")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # S0
    p_init = subparsers.add_parser("init-slice", help="Initialize slice from spec")
    p_init.add_argument("slice_id", help="Slice identifier")
    p_init.add_argument("spec_file", help="Path to spec file under docs/specs/")

    # S1
    p_check = subparsers.add_parser("check-contract", help="Check contract (Path A: Red, Path B: Brownfield)")
    p_check.add_argument("test_file", help="Path to contract test file")
    p_check.add_argument("--mode", default="auto", choices=["auto", "red", "brownfield"])

    # S2
    p_freeze = subparsers.add_parser("freeze", help="Freeze and lock test file")
    p_freeze.add_argument("test_file", help="Path to contract test file")

    # S3
    subparsers.add_parser("pre-implement", help="Run pre-implementation git integrity check")
    subparsers.add_parser("post-implement", help="Run post-implementation allowlist check")

    # S4
    subparsers.add_parser("verify", help="Run full deterministic referee verification")

    # S6
    p_fail = subparsers.add_parser("record-failure", help="Record failure and check dispute triggers")
    p_fail.add_argument("output", help="Failure output string")

    # S8
    p_ratchet = subparsers.add_parser("ratchet", help="Record failure into Mistake Book")
    p_ratchet.add_argument("name", help="Name of regression")
    p_ratchet.add_argument("code", help="Python test code string")

    args = parser.parse_args()

    if args.command == "init-slice":
        return cmd_init_slice(args.slice_id, args.spec_file)
    elif args.command == "check-contract":
        return cmd_check_contract(args.test_file, args.mode)
    elif args.command == "freeze":
        return cmd_freeze(args.test_file)
    elif args.command == "pre-implement":
        return cmd_pre_implement()
    elif args.command == "post-implement":
        return cmd_post_implement()
    elif args.command == "verify":
        return cmd_verify()
    elif args.command == "record-failure":
        return cmd_record_failure(args.output)
    elif args.command == "ratchet":
        return cmd_ratchet(args.name, args.code)
    return 1


if __name__ == "__main__":
    sys.exit(main())
