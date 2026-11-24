#!/usr/bin/env python3
"""
Architectural Boundary & Linter Guard for direction-eval.
Enforces clean-architecture layering rules and bans unauthorized suppressions.
"""
from __future__ import annotations
import ast
import os
import sys
from pathlib import Path
from typing import List, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent

# Allowed imports per layer
FORBIDDEN_IMPORTS = {
    # models/ must be pure domain schemas/types
    "models": ["services", "fastapi", "requests", "httpx", "main"],
    # pure core services must not import transport
    "services/spatial_corridor.py": ["main", "fastapi"],
    "services/ranking.py": ["main", "fastapi"],
    "services/state_machine.py": ["main", "fastapi"],
    "services/routing_engine.py": ["main", "fastapi"],
}


def check_ast_imports(file_path: Path) -> List[str]:
    violations: List[str] = []
    rel_path = str(file_path.relative_to(ROOT_DIR))
    
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    try:
        tree = ast.parse(content, filename=str(file_path))
    except SyntaxError as e:
        return [f"SyntaxError in {rel_path}: {e}"]

    # Determine forbidden modules for this file
    forbidden_list = []
    if rel_path.startswith("models/"):
        forbidden_list.extend(FORBIDDEN_IMPORTS["models"])
    if rel_path in FORBIDDEN_IMPORTS:
        forbidden_list.extend(FORBIDDEN_IMPORTS[rel_path])

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                for forbidden in forbidden_list:
                    if alias.name == forbidden or alias.name.startswith(f"{forbidden}."):
                        violations.append(
                            f"Layer violation in {rel_path}:{node.lineno}: "
                            f"forbidden import '{alias.name}'"
                        )
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            for forbidden in forbidden_list:
                if mod == forbidden or mod.startswith(f"{forbidden}."):
                    violations.append(
                        f"Layer violation in {rel_path}:{node.lineno}: "
                        f"forbidden 'from {mod} import ...'"
                    )
    return violations


def check_linter_suppressions(file_path: Path) -> List[str]:
    violations: List[str] = []
    rel_path = str(file_path.relative_to(ROOT_DIR))
    
    # We do not check vendor, cache, or external dirs
    if any(p in rel_path for p in [".git", "__pycache__", ".pytest_cache", ".ua", "node_modules"]):
        return violations

    with open(file_path, "r", encoding="utf-8") as f:
        for idx, line in enumerate(f, start=1):
            if "# type: ignore" in line or "# noqa" in line:
                violations.append(
                    f"Forbidden suppression in {rel_path}:{idx}: '{line.strip()}' "
                    f"(Suppressions destroy oracle integrity!)"
                )
    return violations


def main() -> int:
    print("=== Running Architectural Boundary & Integrity Checks ===")
    all_violations: List[str] = []

    # Check all python files in models/ and services/
    for folder in ["models", "services"]:
        target_dir = ROOT_DIR / folder
        if not target_dir.exists():
            continue
        for py_file in target_dir.glob("**/*.py"):
            all_violations.extend(check_ast_imports(py_file))
            all_violations.extend(check_linter_suppressions(py_file))

    if all_violations:
        print(f"\nFAILED: {len(all_violations)} boundary violations found:")
        for v in all_violations:
            print(f"  - {v}")
        return 1

    print("SUCCESS: All architectural boundary checks passed with 0 violations.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
