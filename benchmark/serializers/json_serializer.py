from __future__ import annotations
import json
from pathlib import Path
from typing import Union
from benchmark.schemas import ScenarioTestSuite


class JSONSuiteSerializer:
    """Handles serialization and deserialization of ScenarioTestSuite to/from JSON."""

    @staticmethod
    def export_to_json(suite: ScenarioTestSuite, filepath: Union[str, Path], indent: int = 2) -> None:
        path = Path(filepath)
        path.parent.mkdir(parents=True, exist_ok=True)
        json_data = suite.model_dump_json(indent=indent)
        with open(path, "w", encoding="utf-8") as f:
            f.write(json_data)

    @staticmethod
    def load_from_json(filepath: Union[str, Path]) -> ScenarioTestSuite:
        path = Path(filepath)
        with open(path, "r", encoding="utf-8") as f:
            raw_text = f.read()
        return ScenarioTestSuite.model_validate_json(raw_text)
