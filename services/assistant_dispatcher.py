from __future__ import annotations

import logging
import math
import re
from enum import Enum
from typing import Any, Dict, List, Optional, Sequence

import networkx as nx
from pydantic import BaseModel, Field

from models.destination import Destination
from models.poi import POI
from models.query import RecommendPOIRequest, TextQuery
from models.route import RecommendPOIResponse
from models.telemetry import Coordinate, VehicleTelemetry
from services.place_search import PlaceCandidate, PlaceSearchService
from services.query_parser import TextQueryParser
from services.recommendation_service import RecommendationService
from services.routing_engine import EdgeExpandedRouter, SnapOutOfBoundsError
from services.state_machine import TripStateMachine

logger = logging.getLogger(__name__)


class AssistantIntent(str, Enum):
    ROUTE_PLAN = "ROUTE_PLAN"
    POI_RECOMMEND = "POI_RECOMMEND"
    CLARIFICATION_REQUIRED = "CLARIFICATION_REQUIRED"


class ParsedAssistantCommand(BaseModel):
    intent: AssistantIntent
    origin_query: Optional[str] = None
    destination_query: Optional[str] = None
    poi_query: Optional[TextQuery] = None


class AssistantDispatchRequest(BaseModel):
    trip_id: str
    vehicle_telemetry: VehicleTelemetry
    current_origin: Optional[Coordinate] = None
    current_origin_name: Optional[str] = None
    destination: Destination
    query_text: str = Field(..., min_length=1)
    max_acceptable_detour_sec: float = 1800.0


class AssistantCommandClassifier:
    """
    Classifies natural-language cockpit commands into A->B route planning,
    mid-route POI recommendation, or explicit clarification (never silent FUEL fallback).
    """

    _FROM_TO_PATTERNS = (
        re.compile(
            r"(?:directions?|route|navigate|go|drive)?\s*\bfrom\s+(.+?)\s+\bto\s+(.+)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?:chỉ đường|tìm đường|dẫn đường|lộ trình|đi)?\s*(?:đi\s+)?\btừ\s+(.+?)\s+(?:đến|tới|sang|về)\s+(.+)",
            re.IGNORECASE,
        ),
    )

    _TO_ONLY_PATTERNS = (
        re.compile(
            r"^(?:directions?|route|navigate|take me|go|drive)\s+(?:me\s+)?to\s+(.+)",
            re.IGNORECASE,
        ),
        re.compile(
            r"^(?:chỉ đường|tìm đường|dẫn đường|lộ trình|đi)\s+(?:đi\s+)?(?:đến|tới|sang|về)\s+(.+)",
            re.IGNORECASE,
        ),
    )

    @classmethod
    def _clean_place_phrase(cls, raw: str) -> str:
        cleaned = raw.strip().strip(".,;!?\"'")
        cleaned = re.sub(r"^(?:the|bến|khu vực)\s+", "", cleaned, flags=re.IGNORECASE)
        return cleaned.strip()

    @classmethod
    def classify(cls, query_text: str, max_acceptable_detour_sec: float = 1800.0) -> ParsedAssistantCommand:
        text = query_text.strip()
        if not text:
            return ParsedAssistantCommand(intent=AssistantIntent.CLARIFICATION_REQUIRED)

        # 1. Explicit A -> B ("from S to D" / "từ S đến D")
        for pat in cls._FROM_TO_PATTERNS:
            m = pat.search(text)
            if m:
                origin_q = cls._clean_place_phrase(m.group(1))
                dest_q = cls._clean_place_phrase(m.group(2))
                if origin_q and dest_q:
                    return ParsedAssistantCommand(
                        intent=AssistantIntent.ROUTE_PLAN,
                        origin_query=origin_q,
                        destination_query=dest_q,
                    )

        # 2. Explicit -> D ("directions to D" / "chỉ đường đến D")
        for pat in cls._TO_ONLY_PATTERNS:
            m = pat.search(text)
            if m:
                dest_q = cls._clean_place_phrase(m.group(1))
                if dest_q:
                    return ParsedAssistantCommand(
                        intent=AssistantIntent.ROUTE_PLAN,
                        origin_query=None,
                        destination_query=dest_q,
                    )

        # 3. Explicit POI stop keywords or brands (no silent FUEL fallback)
        lowered = text.lower()
        matched_category = None
        for cat, patterns in TextQueryParser.CATEGORY_PATTERNS.items():
            if any(re.search(pat, lowered, re.IGNORECASE) for pat in patterns):
                matched_category = cat
                break

        has_brand = any(
            re.search(r"\b" + re.escape(brand.lower()) + r"\b", lowered, re.IGNORECASE)
            for brand in TextQueryParser.KNOWN_BRANDS
        )

        if matched_category is not None or has_brand:
            parsed_poi = TextQueryParser.parse(
                TextQuery(
                    text=text,
                    category=matched_category,
                    max_acceptable_detour_sec=max_acceptable_detour_sec,
                )
            )
            return ParsedAssistantCommand(
                intent=AssistantIntent.POI_RECOMMEND,
                poi_query=parsed_poi,
            )

        # 4. Unrecognized command -> fail loud with clarification
        return ParsedAssistantCommand(intent=AssistantIntent.CLARIFICATION_REQUIRED)


def _distinct_in_corridor_campuses(candidates: Sequence[PlaceCandidate]) -> List[PlaceCandidate]:
    """Returns distinct in-corridor candidates separated by > 1 km."""
    in_corr = [c for c in candidates if c.in_corridor]
    distinct: List[PlaceCandidate] = []
    for cand in in_corr:
        too_close = False
        for existing in distinct:
            dlat = (cand.latitude - existing.latitude) * 111000.0
            dlon = (cand.longitude - existing.longitude) * 111000.0 * math.cos(math.radians(cand.latitude))
            if math.hypot(dlat, dlon) < 1000.0:
                too_close = True
                break
        if not too_close:
            distinct.append(cand)
    return distinct


class AssistantDispatcher:
    """
    Routes natural-language assistant commands to A->B route planning or
    in-route POI recommendation with explicit disambiguation and fail-loud errors.
    """

    def __init__(
        self,
        *,
        router: EdgeExpandedRouter,
        pois: Sequence[POI],
        landmarks: Sequence[Dict[str, Any]],
        place_search: PlaceSearchService,
        recommendation_service: RecommendationService,
        state_machine: TripStateMachine,
        max_snap_distance_m: float = 500.0,
    ) -> None:
        self.router = router
        self.pois = list(pois)
        self.landmarks = list(landmarks)
        self.place_search = place_search
        self.recommendation_service = recommendation_service
        self.state_machine = state_machine
        self.max_snap_distance_m = max_snap_distance_m

    def _coverage_checker(self, lat: float, lon: float) -> bool:
        return self.router.is_within_coverage(
            Coordinate(latitude=lat, longitude=lon),
            self.max_snap_distance_m,
        )

    async def dispatch(self, request: AssistantDispatchRequest) -> Dict[str, Any]:
        cmd = AssistantCommandClassifier.classify(
            request.query_text,
            max_acceptable_detour_sec=request.max_acceptable_detour_sec,
        )

        if cmd.intent == AssistantIntent.CLARIFICATION_REQUIRED:
            return {
                "status": "CLARIFICATION_REQUIRED",
                "intent": cmd.intent.value,
                "message": (
                    "Chưa rõ yêu cầu. Hãy nhập lộ trình dạng 'Từ A đến B' / 'from A to B' "
                    "hoặc yêu cầu trạm dừng (trạm xăng, sạc EV, cà phê, quán ăn, ATM)."
                ),
            }

        if cmd.intent == AssistantIntent.POI_RECOMMEND:
            assert cmd.poi_query is not None
            rec_req = RecommendPOIRequest(
                trip_id=request.trip_id,
                vehicle_telemetry=request.vehicle_telemetry,
                destination=request.destination,
                query=cmd.poi_query,
            )
            rec_res: RecommendPOIResponse = self.recommendation_service.recommend(rec_req)
            if (
                request.trip_id not in self.state_machine.sessions
                and rec_res.status == "SUCCESS"
                and rec_res.selected_poi
                and rec_res.navigation_plan
            ):
                active_poi = next(
                    (p for p in self.pois if p.place_id == rec_res.selected_poi.place_id),
                    None,
                )
                self.state_machine.get_or_create_session(
                    trip_id=request.trip_id,
                    destination=request.destination,
                    active_plan=rec_res.navigation_plan,
                    waypoint=active_poi,
                    diversion_coord=request.vehicle_telemetry.coordinate,
                )
            return {
                "status": "POI_RECOMMENDED",
                "intent": cmd.intent.value,
                "recommendation": rec_res.model_dump(),
            }

        # Intent == ROUTE_PLAN
        origin_candidate: Optional[PlaceCandidate] = None
        if cmd.origin_query:
            origin_search = await self.place_search.search_with_meta(
                cmd.origin_query,
                local_pois=self.pois,
                local_landmarks=self.landmarks,
                coverage_checker=self._coverage_checker,
                limit=5,
            )
            in_corr_origins = [c for c in origin_search.results if c.in_corridor]
            if not in_corr_origins:
                return {
                    "status": "PLACE_NOT_FOUND",
                    "intent": cmd.intent.value,
                    "message": f"Không tìm thấy điểm xuất phát '{cmd.origin_query}' trong vùng bản đồ Hà Nội.",
                }
            origin_candidate = in_corr_origins[0]
            start_coord = Coordinate(latitude=origin_candidate.latitude, longitude=origin_candidate.longitude)
        else:
            start_coord = request.current_origin or request.vehicle_telemetry.coordinate
            origin_candidate = PlaceCandidate(
                place_id="CURRENT_ORIGIN",
                label=request.current_origin_name or "Vị trí hiện tại",
                subtitle="Điểm xuất phát hiện tại",
                latitude=start_coord.latitude,
                longitude=start_coord.longitude,
                source="corridor_poi",
                in_corridor=self._coverage_checker(start_coord.latitude, start_coord.longitude),
            )

        assert cmd.destination_query is not None
        dest_search = await self.place_search.search_with_meta(
            cmd.destination_query,
            local_pois=self.pois,
            local_landmarks=self.landmarks,
            coverage_checker=self._coverage_checker,
            limit=6,
        )
        distinct_dests = _distinct_in_corridor_campuses(dest_search.results)
        if not distinct_dests:
            return {
                "status": "PLACE_NOT_FOUND",
                "intent": cmd.intent.value,
                "message": f"Không tìm thấy điểm đích '{cmd.destination_query}' trong vùng bản đồ Hà Nội.",
            }

        if len(distinct_dests) > 1:
            return {
                "status": "DISAMBIGUATION_REQUIRED",
                "intent": cmd.intent.value,
                "message": f"Tìm thấy {len(distinct_dests)} cơ sở phù hợp cho '{cmd.destination_query}'. Vui lòng chọn cơ sở cụ thể.",
                "resolved_origin": origin_candidate.to_dict(),
                "destination_candidates": [c.to_dict() for c in distinct_dests],
            }

        dest_candidate = distinct_dests[0]
        dest_coord = Coordinate(latitude=dest_candidate.latitude, longitude=dest_candidate.longitude)

        try:
            plan = self.router.plan_route_detailed(
                start_coord=start_coord,
                dest_coord=dest_coord,
                max_snap_distance_m=self.max_snap_distance_m,
            )
        except (SnapOutOfBoundsError, nx.NetworkXNoPath, nx.NodeNotFound, ValueError) as exc:
            return {
                "status": "ROUTE_FAILED",
                "intent": cmd.intent.value,
                "message": f"Không thể lập lộ trình tới {dest_candidate.label}: {exc}",
            }

        return {
            "status": "ROUTE_PLANNED",
            "intent": cmd.intent.value,
            "message": f"Đã lập lộ trình từ {origin_candidate.label} đến {dest_candidate.label}.",
            "resolved_origin": origin_candidate.to_dict(),
            "resolved_destination": dest_candidate.to_dict(),
            "route_plan": {
                "status": "SUCCESS",
                "edge_ids": plan.edge_ids,
                "duration_sec": plan.duration_sec,
                "distance_meters": plan.distance_meters,
                "coordinates": [
                    {"latitude": c.latitude, "longitude": c.longitude}
                    for c in plan.coordinates
                ],
                "start_snap_distance_m": plan.start_snap.snap_distance_m,
                "dest_snap_distance_m": plan.dest_snap.snap_distance_m,
                "snapped_start": {
                    "latitude": plan.start_snap.snapped_coordinate.latitude,
                    "longitude": plan.start_snap.snapped_coordinate.longitude,
                },
                "snapped_destination": {
                    "latitude": plan.dest_snap.snapped_coordinate.latitude,
                    "longitude": plan.dest_snap.snapped_coordinate.longitude,
                },
                "max_snap_distance_m": self.max_snap_distance_m,
            },
        }
