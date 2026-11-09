from __future__ import annotations
import math
from enum import Enum
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field
from models.telemetry import Coordinate


class TurnType(str, Enum):
    STRAIGHT = "STRAIGHT"
    SLIGHT_RIGHT = "SLIGHT_RIGHT"
    RIGHT = "RIGHT"
    SHARP_RIGHT = "SHARP_RIGHT"
    SLIGHT_LEFT = "SLIGHT_LEFT"
    LEFT = "LEFT"
    SHARP_LEFT = "SHARP_LEFT"
    U_TURN = "U_TURN"


class GraphNode(BaseModel):
    node_id: str
    coordinate: Coordinate
    tags: Dict[str, Any] = Field(default_factory=dict)


class DirectedEdge(BaseModel):
    edge_id: str
    from_node: str
    to_node: str
    distance_m: float
    speed_limit_mps: float = 13.89  # Default ~50 km/h
    travel_time_sec: float
    bearing_deg: float
    is_median_divided: bool = False
    has_physical_divider: bool = False
    lanes: int = 2
    polyline_coords: List[Coordinate] = Field(default_factory=list)


class TurnRestriction(BaseModel):
    from_edge: str
    to_edge: str
    via_node: str
    is_forbidden: bool = True  # e.g., No Left Turn, No U-Turn across median


class TurnPenalty(BaseModel):
    T_signal: float = Field(default=0.0, description="Signal wait time in seconds")
    T_gap_acceptance: float = Field(default=0.0, description="Waiting for gaps in opposing traffic")
    C_safety: float = Field(default=0.0, description="Safety impedance cost")
    total_penalty_sec: float = Field(default=0.0)

    @classmethod
    def calculate(
        cls,
        in_bearing: float,
        out_bearing: float,
        is_median_divided: bool = False,
        has_physical_divider: bool = False,
        opposing_lanes: int = 2
    ) -> TurnPenalty:
        """
        Calculates turn penalties based on deflection angle and traffic conflicts:
        - Straight/slight bend: 0-5s
        - Right turn (in right-hand driving): 5-15s
        - Left turn across opposing traffic: +45s to +90s
        - U-turn across median: +60s to +120s (or infinite if physical barrier)
        """
        # Turn angle: positive = right, negative = left
        delta = (out_bearing - in_bearing + 180.0) % 360.0 - 180.0
        abs_delta = abs(delta)

        # U-turn
        if abs_delta >= 150.0:
            if has_physical_divider:
                # Impossible to cross continuous physical barrier
                return cls(T_signal=99999.0, T_gap_acceptance=99999.0, C_safety=99999.0, total_penalty_sec=999999.0)
            # Permitted U-turn at opening
            t_sig = 30.0 if is_median_divided else 15.0
            t_gap = 40.0 + (opposing_lanes * 10.0)
            c_safe = 25.0
            return cls(T_signal=t_sig, T_gap_acceptance=t_gap, C_safety=c_safe, total_penalty_sec=t_sig + t_gap + c_safe)

        # Straight / minor deflection
        if abs_delta <= 30.0:
            return cls(T_signal=2.0, T_gap_acceptance=0.0, C_safety=0.0, total_penalty_sec=2.0)

        # Right turn (right-hand traffic, no opposing traffic to cross)
        if 30.0 < delta <= 120.0:
            t_sig = 10.0
            t_gap = 5.0
            c_safe = 0.0
            return cls(T_signal=t_sig, T_gap_acceptance=t_gap, C_safety=c_safe, total_penalty_sec=t_sig + t_gap + c_safe)

        # Left turn (crosses opposing traffic)
        if -120.0 <= delta < -30.0:
            if has_physical_divider:
                # Left turn blocked by physical median barrier
                return cls(T_signal=99999.0, T_gap_acceptance=99999.0, C_safety=99999.0, total_penalty_sec=999999.0)
            t_sig = 25.0
            t_gap = 20.0 + (opposing_lanes * 10.0)  # Heavy gap acceptance waiting
            c_safe = 15.0  # Conflict risk cost
            return cls(T_signal=t_sig, T_gap_acceptance=t_gap, C_safety=c_safe, total_penalty_sec=t_sig + t_gap + c_safe)

        # Sharp turns
        return cls(T_signal=15.0, T_gap_acceptance=15.0, C_safety=10.0, total_penalty_sec=40.0)
