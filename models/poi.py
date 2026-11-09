from __future__ import annotations
from enum import Enum
from typing import Optional, Dict, Any
from pydantic import BaseModel, Field
from models.telemetry import Coordinate


class POICategory(str, Enum):
    FUEL = "fuel"
    EV_CHARGING = "ev_charging"
    RESTAURANT = "restaurant"
    CAFE = "cafe"
    ATM = "atm"
    CONVENIENCE = "convenience"
    PARKING = "parking"
    REST_AREA = "rest_area"


class DwellTimeProfile(str, Enum):
    QUICK_STOP = "quick_stop"    # Fuel, ATM, convenience: T_max = 600s (10 min)
    SHORT_STAY = "short_stay"    # Cafe, fast-food: T_max = 900s (15 min)
    SIT_DOWN = "sit_down"        # Sit-down dining: T_max = 1800s (30 min)

    @property
    def max_detour_sec(self) -> float:
        if self == DwellTimeProfile.QUICK_STOP:
            return 600.0
        elif self == DwellTimeProfile.SHORT_STAY:
            return 900.0
        elif self == DwellTimeProfile.SIT_DOWN:
            return 1800.0
        return 600.0


class OpeningHours(BaseModel):
    open_hour: float = Field(0.0, ge=0.0, lt=24.0, description="Opening hour in 24h format (e.g. 6.5 for 06:30)")
    close_hour: float = Field(24.0, ge=0.0, le=24.0, description="Closing hour in 24h format (e.g. 22.0 for 22:00)")
    is_24_7: bool = Field(False, description="True if open 24 hours every day")

    def is_open_at_hour(self, hour: float) -> bool:
        if self.is_24_7:
            return True
        h = hour % 24.0
        if self.open_hour <= self.close_hour:
            return self.open_hour <= h <= self.close_hour
        else:
            # Spans midnight (e.g. 18:00 to 02:00)
            return h >= self.open_hour or h <= self.close_hour


class POI(BaseModel):
    place_id: str = Field(..., description="Unique POI identifier")
    name: str = Field(..., description="Display name of the POI")
    category: POICategory = Field(..., description="POI classification")
    brand: Optional[str] = Field(None, description="Commercial brand name (e.g. Petrolimex, VinFast)")
    rating: float = Field(default=4.0, ge=0.0, le=5.0, description="Quality rating out of 5.0")
    polygon_centroid: Coordinate = Field(
        ...,
        description="Geometric centroid of POI land parcel/building. Strictly not used for navigation snapping!"
    )
    access_entry: Coordinate = Field(
        ...,
        description="Physical ingress / entry gate driveway coordinate on drivable road network."
    )
    access_exit: Coordinate = Field(
        ...,
        description="Physical egress / exit gate driveway coordinate rejoining drivable road network."
    )
    opening_hours: Optional[OpeningHours] = Field(
        default_factory=lambda: OpeningHours(is_24_7=True),
        description="Operating hours schedule"
    )
    dwell_time_profile: DwellTimeProfile = Field(
        default=DwellTimeProfile.QUICK_STOP,
        description="Expected dwell profile for detour elasticity"
    )
    h3_res8: Optional[str] = Field(None, description="Cached H3 cell index at resolution 8")
    h3_res9: Optional[str] = Field(None, description="Cached H3 cell index at resolution 9")
    extra_attributes: Dict[str, Any] = Field(default_factory=dict)
