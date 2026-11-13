from __future__ import annotations
from dataclasses import dataclass
from enum import Enum
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field
from models.telemetry import Coordinate, VehicleTelemetry
from models.destination import Destination
from models.poi import POI
from models.route import NavigationPlan


class TripState(str, Enum):
    INIT = "INIT"
    NAVIGATING_DIRECT = "NAVIGATING_DIRECT"
    NAVIGATING_LEG_1 = "NAVIGATING_LEG_1"
    AT_WAYPOINT = "AT_WAYPOINT"
    NAVIGATING_LEG_2 = "NAVIGATING_LEG_2"
    MISSED_WAYPOINT_HANDLER = "MISSED_WAYPOINT_HANDLER"
    TRIP_COMPLETED = "TRIP_COMPLETED"


class TransitionEvent(str, Enum):
    TRIP_STARTED = "TRIP_STARTED"
    WAYPOINT_ACCEPTED = "WAYPOINT_ACCEPTED"
    WAYPOINT_REPLACED = "WAYPOINT_REPLACED"
    WAYPOINT_CANCELLED = "WAYPOINT_CANCELLED"
    WAYPOINT_ARRIVED = "WAYPOINT_ARRIVED"
    WAYPOINT_RESUMED = "WAYPOINT_RESUMED"
    WAYPOINT_AUTO_RESUMED = "WAYPOINT_AUTO_RESUMED"
    MISSED_WAYPOINT_SKIPPED = "MISSED_WAYPOINT_SKIPPED"
    TRIP_COMPLETED = "TRIP_COMPLETED"


@dataclass
class TransitionResult:
    state: TripState
    transient_state: Optional[TripState] = None
    transition_event: Optional[TransitionEvent] = None
    notification: Optional[str] = None


class TripNotification(BaseModel):
    trip_id: str
    state: TripState
    message: str
    timestamp: float
    transient_state: Optional[TripState] = None
    transition_event: Optional[TransitionEvent] = None


class TripSession(BaseModel):
    trip_id: str
    state: TripState = Field(default=TripState.INIT)
    terminal_destination: Destination
    active_waypoint: Optional[POI] = None
    diversion_node_id: Optional[str] = None
    diversion_coordinate: Optional[Coordinate] = None
    last_telemetry: Optional[VehicleTelemetry] = None
    min_distance_to_waypoint: float = float("inf")
    consecutive_increasing_distance_count: int = 0
    active_plan: Optional[NavigationPlan] = None
    terminal_destination_intact: bool = True
    notifications_log: List[str] = Field(default_factory=list)

    def verify_destination_integrity(self) -> bool:
        """
        Terminal Invariant verification:
        Ensures terminal_destination is non-null, valid, and unchanged.
        """
        if not self.terminal_destination or not self.terminal_destination.place_id:
            return False
        if self.active_plan and self.active_plan.legs:
            final_leg = self.active_plan.legs[-1]
            if final_leg.target.name != self.terminal_destination.name:
                return False
        return True
