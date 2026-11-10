from __future__ import annotations
from enum import Enum
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field
from models.query import RecommendPOIRequest, TripContext
from models.poi import POICategory


class ScenarioArchetype(str, Enum):
    KINEMATIC_HORIZON = "KINEMATIC_HORIZON"
    MEDIAN_DIVIDER = "MEDIAN_DIVIDER"
    DESTINATION_INTEGRITY = "DESTINATION_INTEGRITY"
    OPERATING_HOURS = "OPERATING_HOURS"
    MULTI_CRITERIA_TRADEOFF = "MULTI_CRITERIA_TRADEOFF"
    DENSE_CORRIDOR_STRESS = "DENSE_CORRIDOR_STRESS"


class RankedCandidate(BaseModel):
    rank: int = Field(..., ge=1)
    place_id: str
    name: str
    detour_sec: float
    utility_score: float


class ScenarioInvariants(BaseModel):
    min_lookahead_distance_m: float = Field(..., ge=0.0)
    forbidden_poi_ids: List[str] = Field(default_factory=list)
    must_retain_destination: bool = True
    max_allowed_detour_sec: Optional[float] = None


class GroundTruthAnnotation(BaseModel):
    oracle_eval_time_epoch: float
    optimal_poi_id: Optional[str] = None
    optimal_poi_name: Optional[str] = None
    optimal_detour_sec: Optional[float] = None
    optimal_utility_score: Optional[float] = None
    ranked_top_k: List[RankedCandidate] = Field(default_factory=list)
    invariants: ScenarioInvariants
    candidate_count_evaluated: int = 0


class ScenarioTestCase(BaseModel):
    scenario_id: str
    archetype: ScenarioArchetype
    description: str
    input_payload: RecommendPOIRequest
    ground_truth: GroundTruthAnnotation
    tags: List[str] = Field(default_factory=list)


class SuiteMetadata(BaseModel):
    suite_id: str
    version: str = "1.0.0"
    created_at: str
    seed: int
    scenario_count: int
    archetype_distribution: Dict[str, int] = Field(default_factory=dict)


class ScenarioTestSuite(BaseModel):
    metadata: SuiteMetadata
    scenarios: List[ScenarioTestCase]


class ScenarioEvaluationResult(BaseModel):
    scenario_id: str
    archetype: ScenarioArchetype
    status: str
    selected_poi_id: Optional[str] = None
    selected_poi_name: Optional[str] = None
    selected_detour_sec: Optional[float] = None
    latency_ms: float
    is_hit_top1: bool = False
    is_hit_top3: bool = False
    optimality_gap_pct: Optional[float] = None
    lvr_violated: bool = False
    destination_retained: bool = True
    error_message: Optional[str] = None


class BatchEvaluationSummary(BaseModel):
    suite_id: str
    total_scenarios: int
    evaluable_scenarios: int
    success_rate_pct: float
    drr_pct: float
    lvr_pct: float
    hit1_rate_pct: float
    hit3_rate_pct: float
    mean_optimality_gap_pct: float
    latency_p50_ms: float
    latency_p95_ms: float
    latency_p99_ms: float
    archetype_breakdown: Dict[str, Dict[str, float]] = Field(default_factory=dict)
    passed_quality_gates: bool = True
    gate_failures: List[str] = Field(default_factory=list)
