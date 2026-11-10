from __future__ import annotations
from enum import Enum
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field
from models.telemetry import Coordinate


class LegType(str, Enum):
    LEG_DIRECT_TO_DESTINATION = "LEG_DIRECT_TO_DESTINATION"
    LEG_TO_WAYPOINT = "LEG_TO_WAYPOINT"
    LEG_TO_FINAL_DESTINATION = "LEG_TO_FINAL_DESTINATION"


class RouteTarget(BaseModel):
    name: str
    latitude: float
    longitude: float

    @property
    def coordinate(self) -> Coordinate:
        return Coordinate(latitude=self.latitude, longitude=self.longitude)


class RouteLeg(BaseModel):
    leg_index: int
    type: LegType
    origin: Coordinate
    target: RouteTarget
    duration_sec: float
    distance_meters: float
    geometry_polyline: str
    edge_ids: List[str] = Field(default_factory=list)


class NavigationPlan(BaseModel):
    total_duration_sec: float
    total_distance_meters: float
    terminal_destination_intact: bool = True
    legs: List[RouteLeg]
    baseline_polyline: Optional[str] = None


class SelectedPOI(BaseModel):
    place_id: str
    name: str
    rating: float
    detour_seconds: float
    access_entry: Coordinate
    access_exit: Coordinate
    utility_score: Optional[float] = None


class CandidateSummary(BaseModel):
    place_id: str
    name: str
    category: str
    brand: Optional[str] = None
    rating: float
    detour_seconds: float
    utility_score: float
    access_entry: Coordinate
    is_selected: bool = False
    disqualified_reason: Optional[str] = None


class RecommendPOIResponse(BaseModel):
    trip_id: str
    status: str = Field(..., description="SUCCESS | NO_CANDIDATE_FOUND | ERROR")
    selected_poi: Optional[SelectedPOI] = None
    navigation_plan: Optional[NavigationPlan] = None
    text_notification: str
    baseline_polyline: Optional[str] = None
    candidate_summaries: List[CandidateSummary] = Field(default_factory=list)
