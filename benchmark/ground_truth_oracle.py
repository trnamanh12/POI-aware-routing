from __future__ import annotations
from typing import List, Optional, Tuple
from models.query import RecommendPOIRequest, TextQuery
from models.poi import POI
from models.destination import Destination
from models.route import RouteLeg
from services.query_parser import TextQueryParser
from services.routing_engine import EdgeExpandedRouter
from services.ranking import MultiCriteriaRanker, CandidateEvaluation
from services.spatial_corridor import compute_lookahead_distance
from benchmark.schemas import GroundTruthAnnotation, RankedCandidate, ScenarioInvariants


class ExhaustiveGroundTruthOracle:
    """
    Exhaustive Ground Truth Oracle:
    Performs an unconstrained exhaustive Dijkstra evaluation across the ENTIRE candidate pool
    in the full road graph (no H3 spatial corridor pruning, no heuristic early rejection).
    Finds the provably optimal POI* and top-k rankings according to the mathematical utility formula.
    """

    def __init__(self, router: EdgeExpandedRouter, poi_database: List[POI]):
        self.router = router
        self.poi_database = poi_database

    def find_optimal_candidates(
        self,
        request: RecommendPOIRequest,
        current_time_epoch: float,
        top_k: int = 3
    ) -> List[CandidateEvaluation]:
        parsed_query = TextQueryParser.parse(request.query)
        telemetry = request.vehicle_telemetry
        dest = request.destination

        # Baseline route to destination
        dest_node = dest.access_node_id or self.router.find_nearest_node(dest.access_coordinate)
        current_edge = self.router.find_nearest_edge(telemetry.coordinate, telemetry.heading_deg)

        try:
            _, base_time, base_dist = self.router.shortest_path_expanded(current_edge, dest_node)
        except Exception:
            base_dist = telemetry.coordinate.haversine_distance_m(dest.access_coordinate)
            base_time = base_dist / max(5.0, telemetry.speed_mps)

        # Exhaustive evaluation of all category-matching POIs
        evaluations: List[CandidateEvaluation] = []
        category_pois = [p for p in self.poi_database if p.category == parsed_query.category]

        for poi in category_pois:
            leg1, leg2, detour_sec, detour_m = self.router.compute_two_leg_detour(
                telemetry=telemetry,
                poi=poi,
                destination=dest,
                baseline_time_sec=base_time,
                baseline_dist_m=base_dist
            )

            if leg1 is None or leg2 is None or detour_sec == float("inf"):
                continue

            if not MultiCriteriaRanker.passes_hard_constraints(
                poi=poi,
                leg1=leg1,
                detour_sec=detour_sec,
                query=parsed_query,
                current_time_sec=current_time_epoch
            ):
                continue

            ev = MultiCriteriaRanker.score_candidate(
                poi=poi,
                leg1=leg1,
                leg2=leg2,
                detour_seconds=detour_sec,
                detour_meters=detour_m,
                query=parsed_query
            )
            evaluations.append(ev)

        ranked = MultiCriteriaRanker.rank_candidates(evaluations)
        return ranked[:top_k]

    def evaluate_ground_truth(
        self,
        request: RecommendPOIRequest,
        current_time_epoch: float,
        top_k: int = 3
    ) -> GroundTruthAnnotation:
        d_min = compute_lookahead_distance(request.vehicle_telemetry.speed_mps)
        parsed_query = TextQueryParser.parse(request.query)
        telemetry = request.vehicle_telemetry
        dest = request.destination

        dest_node = dest.access_node_id or self.router.find_nearest_node(dest.access_coordinate)
        current_edge = self.router.find_nearest_edge(telemetry.coordinate, telemetry.heading_deg)

        try:
            _, base_time, base_dist = self.router.shortest_path_expanded(current_edge, dest_node)
        except Exception:
            base_dist = telemetry.coordinate.haversine_distance_m(dest.access_coordinate)
            base_time = base_dist / max(5.0, telemetry.speed_mps)

        evaluations: List[CandidateEvaluation] = []
        forbidden_ids: List[str] = []
        category_pois = [p for p in self.poi_database if p.category == parsed_query.category]

        for poi in category_pois:
            dist_to_entry = telemetry.coordinate.haversine_distance_m(poi.access_entry)
            if dist_to_entry < d_min:
                forbidden_ids.append(poi.place_id)
                continue

            leg1, leg2, detour_sec, detour_m = self.router.compute_two_leg_detour(
                telemetry=telemetry,
                poi=poi,
                destination=dest,
                baseline_time_sec=base_time,
                baseline_dist_m=base_dist
            )

            if leg1 is None or leg2 is None or detour_sec == float("inf"):
                forbidden_ids.append(poi.place_id)
                continue

            if not MultiCriteriaRanker.passes_hard_constraints(
                poi=poi,
                leg1=leg1,
                detour_sec=detour_sec,
                query=parsed_query,
                current_time_sec=current_time_epoch
            ):
                forbidden_ids.append(poi.place_id)
                continue

            ev = MultiCriteriaRanker.score_candidate(
                poi=poi,
                leg1=leg1,
                leg2=leg2,
                detour_seconds=detour_sec,
                detour_meters=detour_m,
                query=parsed_query
            )
            evaluations.append(ev)

        ranked = MultiCriteriaRanker.rank_candidates(evaluations)
        top_ranked = ranked[:top_k]

        ranked_candidates = [
            RankedCandidate(
                rank=idx + 1,
                place_id=c.poi.place_id,
                name=c.poi.name,
                detour_sec=round(c.detour_seconds, 2),
                utility_score=round(c.utility_score, 2)
            )
            for idx, c in enumerate(top_ranked)
        ]

        optimal = top_ranked[0] if top_ranked else None

        return GroundTruthAnnotation(
            oracle_eval_time_epoch=current_time_epoch,
            optimal_poi_id=optimal.poi.place_id if optimal else None,
            optimal_poi_name=optimal.poi.name if optimal else None,
            optimal_detour_sec=round(optimal.detour_seconds, 2) if optimal else None,
            optimal_utility_score=round(optimal.utility_score, 2) if optimal else None,
            ranked_top_k=ranked_candidates,
            invariants=ScenarioInvariants(
                min_lookahead_distance_m=round(d_min, 2),
                forbidden_poi_ids=forbidden_ids,
                must_retain_destination=True,
                max_allowed_detour_sec=parsed_query.max_acceptable_detour_sec
            ),
            candidate_count_evaluated=len(category_pois)
        )
