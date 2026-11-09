from __future__ import annotations
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field
from models.telemetry import VehicleTelemetry
from models.destination import Destination
from models.poi import POICategory


class TripContext(str, Enum):
    COMMUTE_RUSH_HOUR = "commute_rush_hour"
    LOW_FUEL = "low_fuel"
    LEISURE_TRIP = "leisure_trip"
    TOURIST = "tourist"
    BALANCED = "balanced"


class TextQuery(BaseModel):
    text: str = Field(..., description="Natural language search or command string")
    category: Optional[POICategory] = Field(None, description="Inferred or explicitly specified category")
    preferred_brands: List[str] = Field(default_factory=list, description="List of preferred brand names")
    max_acceptable_detour_sec: float = Field(600.0, description="Upper bound for acceptable detour time in seconds")
    trip_context: TripContext = Field(default=TripContext.BALANCED, description="Contextual trip state")
    min_rating: float = Field(default=3.5, description="Quality rating floor")


class RecommendPOIRequest(BaseModel):
    trip_id: str
    vehicle_telemetry: VehicleTelemetry
    destination: Destination
    query: TextQuery
