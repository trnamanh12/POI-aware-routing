from __future__ import annotations
import csv
from pathlib import Path
from typing import Union, List, Dict, Any
from benchmark.schemas import ScenarioTestSuite


class CSVSuiteSerializer:
    """Handles exporting ScenarioTestSuite to flattened tabular CSV format for QA and data analysis."""

    CSV_HEADERS = [
        "scenario_id",
        "archetype",
        "description",
        "speed_kmh",
        "heading_deg",
        "vehicle_lat",
        "vehicle_lon",
        "destination_name",
        "query_text",
        "query_category",
        "preferred_brands",
        "trip_context",
        "gt_optimal_poi_id",
        "gt_optimal_poi_name",
        "gt_detour_sec",
        "gt_utility_score",
        "gt_min_lookahead_m",
        "gt_top_k_ids",
        "tags"
    ]

    @staticmethod
    def export_to_csv(suite: ScenarioTestSuite, filepath: Union[str, Path]) -> None:
        path = Path(filepath)
        path.parent.mkdir(parents=True, exist_ok=True)

        with open(path, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=CSVSuiteSerializer.CSV_HEADERS)
            writer.writeheader()

            for sc in suite.scenarios:
                telemetry = sc.input_payload.vehicle_telemetry
                query = sc.input_payload.query
                dest = sc.input_payload.destination
                gt = sc.ground_truth

                top_k_ids = "|".join([c.place_id for c in gt.ranked_top_k])
                preferred = "|".join(query.preferred_brands)
                tags = "|".join(sc.tags)

                row = {
                    "scenario_id": sc.scenario_id,
                    "archetype": sc.archetype.value,
                    "description": sc.description,
                    "speed_kmh": round(telemetry.speed_mps * 3.6, 2),
                    "heading_deg": round(telemetry.heading_deg, 2),
                    "vehicle_lat": round(telemetry.latitude, 6),
                    "vehicle_lon": round(telemetry.longitude, 6),
                    "destination_name": dest.name,
                    "query_text": query.text,
                    "query_category": query.category.value if query.category else "",
                    "preferred_brands": preferred,
                    "trip_context": query.trip_context.value if query.trip_context else "",
                    "gt_optimal_poi_id": gt.optimal_poi_id or "",
                    "gt_optimal_poi_name": gt.optimal_poi_name or "",
                    "gt_detour_sec": gt.optimal_detour_sec if gt.optimal_detour_sec is not None else "",
                    "gt_utility_score": gt.optimal_utility_score if gt.optimal_utility_score is not None else "",
                    "gt_min_lookahead_m": gt.invariants.min_lookahead_distance_m,
                    "gt_top_k_ids": top_k_ids,
                    "tags": tags
                }
                writer.writerow(row)

    @staticmethod
    def load_rows_from_csv(filepath: Union[str, Path]) -> List[Dict[str, str]]:
        path = Path(filepath)
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            return list(reader)
