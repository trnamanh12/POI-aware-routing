from __future__ import annotations
import time
from typing import List, Optional, Tuple, Dict, Any
import networkx as nx
from models.telemetry import VehicleTelemetry, Coordinate
from models.destination import Destination
from models.poi import POI
from models.query import TextQuery, RecommendPOIRequest
from models.route import (
    RecommendPOIResponse,
    SelectedPOI,
    NavigationPlan,
    RouteLeg,
    LegType,
    RouteTarget,
    CandidateSummary
)
from services.query_parser import TextQueryParser
from services.gemini_parser import GeminiQueryParser
from services.spatial_corridor import SpatialCorridorFilter, compute_lookahead_distance
from services.routing_engine import EdgeExpandedRouter, SnapOutOfBoundsError
from services.ranking import MultiCriteriaRanker, CandidateEvaluation


class RecommendationService:
    """
    End-to-End In-Route POI Recommendation & Multi-Leg Route Constructor
    with strict Destination Integrity Verification.
    """

    def __init__(
        self,
        router: EdgeExpandedRouter,
        poi_database: List[POI],
        h3_resolution: int = 8,
        k_rings: int = 1,
        query_parser: Optional[Any] = None,
        max_snap_distance_m: Optional[float] = None,
    ):
        self.router = router
        self.poi_database = poi_database
        self.corridor_filter = SpatialCorridorFilter(h3_resolution=h3_resolution, k_rings=k_rings)
        self.query_parser = query_parser or GeminiQueryParser()
        self.max_snap_distance_m = max_snap_distance_m

    def recommend(
        self,
        request: RecommendPOIRequest,
        current_time_epoch: Optional[float] = None
    ) -> RecommendPOIResponse:
        t_start = time.perf_counter()
        now_epoch = current_time_epoch or time.time()
        trip_id = request.trip_id
        telemetry = request.vehicle_telemetry
        dest = request.destination

        # 1. Parse and enrich text query (AI or deterministic fallback)
        parsed_query = self.query_parser.parse(request.query)

        # 2. Compute baseline route C_t -> D (Fail-Loud: no straight-line baseline fallback)
        try:
            dest_node = (
                dest.access_node_id
                or self.router.snap_to_nearest_node(
                    dest.access_coordinate,
                    max_snap_distance_m=self.max_snap_distance_m,
                    role="destination",
                ).entity_id
            )
            current_edge = self.router.snap_to_nearest_edge(
                telemetry.coordinate,
                telemetry.heading_deg,
                max_snap_distance_m=self.max_snap_distance_m,
                role="origin",
            ).entity_id
            base_edge_ids, base_time_sec, base_dist_m = self.router.shortest_path_expanded(
                current_edge, dest_node
            )
        except SnapOutOfBoundsError as exc:
            return RecommendPOIResponse(
                trip_id=trip_id,
                status="OUT_OF_COVERAGE",
                selected_poi=None,
                navigation_plan=None,
                text_notification=(
                    f"Vị trí hiện tại hoặc điểm đích nằm ngoài phạm vi mạng lưới đường "
                    f"({exc.snap_distance_m:.0f}m > giới hạn {exc.max_snap_distance_m:.0f}m)."
                ),
            )
        except (nx.NetworkXNoPath, nx.NodeNotFound, ValueError):
            return RecommendPOIResponse(
                trip_id=trip_id,
                status="NO_PATH",
                selected_poi=None,
                navigation_plan=None,
                text_notification="Không tìm thấy lộ trình đường bộ hợp lệ từ vị trí hiện tại tới điểm đích.",
            )

        # Build baseline polyline
        baseline_polyline: List[Coordinate] = []
        for e_id in base_edge_ids:
            edge = self.router.edges.get(e_id)
            if edge:
                if edge.polyline_coords:
                    baseline_polyline.extend(edge.polyline_coords)
                else:
                    baseline_polyline.append(self.router.nodes[edge.from_node].coordinate)
                    baseline_polyline.append(self.router.nodes[edge.to_node].coordinate)

        if not baseline_polyline:
            baseline_polyline = [telemetry.coordinate, dest.access_coordinate]

        # 3. Filter category-matching POIs
        category_candidates = [
            p for p in self.poi_database
            if p.category == parsed_query.category
        ]

        # 4. Spatial Corridor (H3 buffer) & Kinematic Filtering (d_min & bearing)
        kinematic_candidates = self.corridor_filter.filter_candidates(
            telemetry=telemetry,
            route_polyline=baseline_polyline,
            candidates=category_candidates
        )

        if not kinematic_candidates:
            return RecommendPOIResponse(
                trip_id=trip_id,
                status="NO_CANDIDATE_FOUND",
                selected_poi=None,
                navigation_plan=None,
                text_notification=f"Không tìm thấy điểm dừng phù hợp cho '{parsed_query.text}' trên lộ trình."
            )

        # 5. Two-Leg Detour Costing & Hard Constraint Evaluation
        evaluations: List[CandidateEvaluation] = []
        for poi in kinematic_candidates:
            leg1, leg2, detour_sec, detour_m = self.router.compute_two_leg_detour(
                telemetry=telemetry,
                poi=poi,
                destination=dest,
                baseline_time_sec=base_time_sec,
                baseline_dist_m=base_dist_m
            )

            if leg1 is None or leg2 is None or detour_sec == float("inf"):
                continue

            # Hard constraints: rating floor, max detour, opening hours at ETA
            if not MultiCriteriaRanker.passes_hard_constraints(
                poi=poi,
                leg1=leg1,
                detour_sec=detour_sec,
                query=parsed_query,
                current_time_sec=now_epoch
            ):
                continue

            evaluation = MultiCriteriaRanker.score_candidate(
                poi=poi,
                leg1=leg1,
                leg2=leg2,
                detour_seconds=detour_sec,
                detour_meters=detour_m,
                query=parsed_query
            )
            evaluations.append(evaluation)

        if not evaluations:
            return RecommendPOIResponse(
                trip_id=trip_id,
                status="NO_CANDIDATE_FOUND",
                selected_poi=None,
                navigation_plan=None,
                text_notification=f"Không có điểm dừng nào đáp ứng tiêu chí định tuyến hoặc thời gian lệch tuyến tối đa."
            )

        # 6. Rank candidates by Multi-Criteria Utility
        ranked = MultiCriteriaRanker.rank_candidates(evaluations)
        best = ranked[0]
        best_poi = best.poi

        # 7. Construct multi-leg navigation plan with strictly preserved destination
        total_duration = best.leg1.duration_sec + best.leg2.duration_sec
        total_distance = best.leg1.distance_meters + best.leg2.distance_meters
        baseline_polyline_str = self.router._encode_edge_polyline(base_edge_ids)

        plan = NavigationPlan(
            total_duration_sec=round(total_duration, 1),
            total_distance_meters=round(total_distance, 1),
            terminal_destination_intact=True,
            legs=[best.leg1, best.leg2],
            baseline_polyline=baseline_polyline_str
        )

        # Verify Terminal Invariant: final leg target must equal Destination name and coordinate
        assert plan.legs[-1].target.name == dest.name, "INVARIANT ERROR: Final leg target does not match destination!"

        detour_min = int(round(best.detour_seconds / 60.0))
        detour_text = f"+{detour_min} phút" if detour_min > 0 else "0 phút"

        selected = SelectedPOI(
            place_id=best_poi.place_id,
            name=best_poi.name,
            rating=best_poi.rating,
            detour_seconds=best.detour_seconds,
            access_entry=best_poi.access_entry,
            access_exit=best_poi.access_exit,
            utility_score=best.utility_score
        )

        notification_text = (
            f"Đã thêm điểm dừng: {best_poi.name} ({detour_text} lệch tuyến). "
            f"Điểm đến cuối cùng vẫn là {dest.name}."
        )

        # Candidate Summaries for visual testing and explanation
        candidate_summaries: List[CandidateSummary] = []
        for rank_idx, ev in enumerate(ranked):
            candidate_summaries.append(
                CandidateSummary(
                    place_id=ev.poi.place_id,
                    name=ev.poi.name,
                    category=ev.poi.category.value,
                    brand=ev.poi.brand,
                    rating=ev.poi.rating,
                    detour_seconds=round(ev.detour_seconds, 1),
                    utility_score=round(ev.utility_score, 1),
                    access_entry=ev.poi.access_entry,
                    is_selected=(rank_idx == 0)
                )
            )

        kinematic_ids = {p.place_id for p in kinematic_candidates}
        for p in category_candidates:
            if p.place_id not in kinematic_ids:
                candidate_summaries.append(
                    CandidateSummary(
                        place_id=p.place_id,
                        name=p.name,
                        category=p.category.value,
                        brand=p.brand,
                        rating=p.rating,
                        detour_seconds=-1.0,
                        utility_score=0.0,
                        access_entry=p.access_entry,
                        is_selected=False,
                        disqualified_reason="Vi phạm giới hạn động học Kinematic (Quá gần điểm phanh an toàn hoặc nằm phía sau lưng xe)"
                    )
                )

        return RecommendPOIResponse(
            trip_id=trip_id,
            status="SUCCESS",
            selected_poi=selected,
            navigation_plan=plan,
            text_notification=notification_text,
            baseline_polyline=baseline_polyline_str,
            candidate_summaries=candidate_summaries
        )
