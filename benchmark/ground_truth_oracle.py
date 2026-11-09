from __future__ import annotations
from typing import List, Optional, Tuple
from models.query import RecommendPOIRequest, TextQuery
from models.poi import POI
from models.destination import Destination
from models.route import RouteLeg
from services.query_parser import TextQueryParser
from services.routing_engine import EdgeExpandedRouter
from services.ranking import MultiCriteriaRanker, CandidateEvaluation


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
