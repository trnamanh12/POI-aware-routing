from __future__ import annotations
import math
import time
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field, field_validator


class VehicleProfile(str, Enum):
    CAR = "car"
    MOTORCYCLE = "motorcycle"
    EV = "ev"
    TRUCK = "truck"


class Coordinate(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees")
    longitude: float = Field(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees")

    def haversine_distance_m(self, other: Coordinate) -> float:
        """Great circle distance in meters between two coordinates."""
        R = 6371000.0  # Earth radius in meters
        phi1 = math.radians(self.latitude)
        phi2 = math.radians(other.latitude)
        delta_phi = math.radians(other.latitude - self.latitude)
        delta_lambda = math.radians(other.longitude - self.longitude)

        a = (
            math.sin(delta_phi / 2.0) ** 2
            + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
        )
        c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
        return R * c

    def bearing_to(self, other: Coordinate) -> float:
        """Initial bearing (forward azimuth) from self to other in degrees [0, 360)."""
        phi1 = math.radians(self.latitude)
        phi2 = math.radians(other.latitude)
        delta_lambda = math.radians(other.longitude - self.longitude)

        y = math.sin(delta_lambda) * math.cos(phi2)
        x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(delta_lambda)
        bearing = math.degrees(math.atan2(y, x))
        return (bearing + 360.0) % 360.0


class VehicleTelemetry(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    speed_mps: float = Field(..., ge=0.0, description="Current speed in meters per second")
    heading_deg: float = Field(..., ge=0.0, lt=360.0, description="Heading in degrees [0, 360)")
    vehicle_profile: VehicleProfile = Field(default=VehicleProfile.CAR)
    timestamp: float = Field(default_factory=time.time, description="Unix timestamp in seconds")

    @property
    def coordinate(self) -> Coordinate:
        return Coordinate(latitude=self.latitude, longitude=self.longitude)

    @field_validator("heading_deg", mode="before")
    @classmethod
    def normalize_heading(cls, v: float) -> float:
        return float(v) % 360.0
