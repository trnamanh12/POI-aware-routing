from __future__ import annotations
from typing import Optional
from pydantic import BaseModel, Field
from models.telemetry import Coordinate


class Destination(BaseModel):
    place_id: str = Field(..., description="Unique destination identifier")
    name: str = Field(..., description="Name of final destination")
    polygon_centroid: Optional[Coordinate] = Field(
        None,
        description="Parcel centroid (for display/reference only, never snapped for routing)"
    )
    access_coordinate: Coordinate = Field(
        ...,
        description="Physical drivable access gate / entry point for the destination"
    )
    access_node_id: Optional[str] = Field(
        None,
        description="Graph road node ID corresponding to access coordinate"
    )
