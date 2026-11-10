from __future__ import annotations
import pytest
from benchmark.schemas import (
    ScenarioArchetype,
    ScenarioTestCase,
    ScenarioTestSuite,
    SuiteMetadata,
    GroundTruthAnnotation,
    ScenarioInvariants,
    RankedCandidate,
    BatchEvaluationSummary,
)
from benchmark.serializers.json_serializer import JSONSuiteSerializer
from benchmark.serializers.csv_serializer import CSVSuiteSerializer
from models.query import RecommendPOIRequest, TextQuery, TripContext
from models.destination import Destination
from models.telemetry import VehicleTelemetry, Coordinate, VehicleProfile
from models.poi import POICategory


def test_schema_serialization_and_deserialization(tmp_path):
    dest = Destination(
        place_id="DEST_01",
        name="Test Destination",
        access_coordinate=Coordinate(latitude=21.0, longitude=105.8)
    )
    req = RecommendPOIRequest(
        trip_id="trip_test_01",
        vehicle_telemetry=VehicleTelemetry(
            latitude=21.01,
            longitude=105.81,
            speed_mps=16.67,
            heading_deg=90.0,
            vehicle_profile=VehicleProfile.CAR
        ),
        destination=dest,
        query=TextQuery(
            text="tìm cây xăng",
            category=POICategory.FUEL,
            preferred_brands=["Petrolimex"]
        )
    )

    tc = ScenarioTestCase(
        scenario_id="SCN_001",
        archetype=ScenarioArchetype.KINEMATIC_HORIZON,
        description="Test case for kinematic lookahead",
        input_payload=req,
        ground_truth=GroundTruthAnnotation(
            oracle_eval_time_epoch=1700000000.0,
            optimal_poi_id="POI_01",
            optimal_poi_name="Petrolimex Test",
            optimal_detour_sec=45.0,
            optimal_utility_score=92.5,
            ranked_top_k=[
                RankedCandidate(
                    rank=1,
                    place_id="POI_01",
                    name="Petrolimex Test",
                    detour_sec=45.0,
                    utility_score=92.5
                )
            ],
            invariants=ScenarioInvariants(
                min_lookahead_distance_m=88.9,
                forbidden_poi_ids=["POI_TOO_CLOSE"],
                must_retain_destination=True
            ),
            candidate_count_evaluated=5
        ),
        tags=["kinematic", "unit_test"]
    )

    suite = ScenarioTestSuite(
        metadata=SuiteMetadata(
            suite_id="SUITE_TEST",
            version="1.0.0",
            created_at="2026-11-10T12:00:00Z",
            seed=42,
            scenario_count=1,
            archetype_distribution={"KINEMATIC_HORIZON": 1}
        ),
        scenarios=[tc]
    )

    # Test JSON export & load
    json_file = tmp_path / "test_suite.json"
    JSONSuiteSerializer.export_to_json(suite, json_file)
    loaded_suite = JSONSuiteSerializer.load_from_json(json_file)

    assert loaded_suite.metadata.suite_id == "SUITE_TEST"
    assert len(loaded_suite.scenarios) == 1
    assert loaded_suite.scenarios[0].scenario_id == "SCN_001"
    assert loaded_suite.scenarios[0].ground_truth.optimal_poi_id == "POI_01"

    # Test CSV export & load
    csv_file = tmp_path / "test_suite.csv"
    CSVSuiteSerializer.export_to_csv(suite, csv_file)
    rows = CSVSuiteSerializer.load_rows_from_csv(csv_file)
    assert len(rows) == 1
    assert rows[0]["scenario_id"] == "SCN_001"
    assert rows[0]["archetype"] == "KINEMATIC_HORIZON"
    assert rows[0]["gt_optimal_poi_id"] == "POI_01"
