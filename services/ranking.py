from __future__ import annotations
import datetime
from typing import List, Optional, Tuple, Dict
from models.poi import POI, DwellTimeProfile
from models.query import TextQuery, TripContext
from models.route import RouteLeg


class CandidateEvaluation:
    def __init__(
        self,
        poi: POI,
        leg1: RouteLeg,
        leg2: RouteLeg,
        detour_seconds: float,
        detour_meters: float,
        s_detour: float,
        s_quality: float,
        s_brand: float,
        utility_score: float
    ):
        self.poi = poi
        self.leg1 = leg1
        self.leg2 = leg2
        self.detour_seconds = detour_seconds
        self.detour_meters = detour_meters
        self.s_detour = s_detour
        self.s_quality = s_quality
        self.s_brand = s_brand
        self.utility_score = utility_score


class MultiCriteriaRanker:
    """
    Ranks POI candidates using multi-criteria utility formulation:
    U(p) = w_detour * S_detour + w_quality * S_quality + w_brand * S_brand

    Incorporates hard constraint pruning:
    - Operating hours verification at arrival ETA (t + Leg 1)
    - Quality rating floor (e.g., rating >= 3.5)
    - Upper bound detour threshold (Delta t <= max_acceptable_detour_sec)
    """

    @classmethod
    def get_context_weights(cls, context: TripContext) -> Tuple[float, float, float]:
        """
        Returns (w_detour, w_quality, w_brand) based on TripContext.
        """
        if context in (TripContext.COMMUTE_RUSH_HOUR, TripContext.LOW_FUEL):
            return 0.80, 0.15, 0.05
        elif context in (TripContext.LEISURE_TRIP, TripContext.TOURIST):
            return 0.30, 0.50, 0.20
        else:  # BALANCED
            return 0.50, 0.30, 0.20

    @classmethod
    def passes_hard_constraints(
        cls,
        poi: POI,
        leg1: RouteLeg,
        detour_sec: float,
        query: TextQuery,
        current_time_sec: float
    ) -> bool:
        """
        Evaluates hard constraints:
        1. Rating floor (poi.rating >= min_rating)
        2. Max acceptable detour (detour_sec <= max_acceptable_detour_sec)
        3. Operating hours at ETA: arrival_time = current_time + leg1.duration_sec
        """
        # Rating floor
        if poi.rating < query.min_rating:
            return False

        # Max detour threshold
        if detour_sec > query.max_acceptable_detour_sec:
            return False

        # Opening hours at arrival ETA
        if poi.opening_hours is not None:
            arrival_epoch = current_time_sec + leg1.duration_sec
            arrival_dt = datetime.datetime.fromtimestamp(arrival_epoch)
            arrival_hour = arrival_dt.hour + (arrival_dt.minute / 60.0)
            if not poi.opening_hours.is_open_at_hour(arrival_hour):
                return False

        return True

    @classmethod
    def score_candidate(
        cls,
        poi: POI,
        leg1: RouteLeg,
        leg2: RouteLeg,
        detour_seconds: float,
        detour_meters: float,
        query: TextQuery
    ) -> CandidateEvaluation:
        """
        Computes normalized sub-scores (0..100) and final utility U(p).
        """
        t_max = poi.dwell_time_profile.max_detour_sec
        # S_detour = 100 * max(0, 1 - (detour / T_max))
        s_detour = 100.0 * max(0.0, 1.0 - (detour_seconds / t_max))

        # S_quality = (rating / 5.0) * 100
        s_quality = (min(5.0, max(0.0, poi.rating)) / 5.0) * 100.0

        # S_brand = 100 if preferred, 0 otherwise
        s_brand = 0.0
        if query.preferred_brands and poi.brand:
            for b in query.preferred_brands:
                if b.lower() in poi.brand.lower() or poi.brand.lower() in b.lower():
                    s_brand = 100.0
                    break

        w_detour, w_quality, w_brand = cls.get_context_weights(query.trip_context)
        utility = (w_detour * s_detour) + (w_quality * s_quality) + (w_brand * s_brand)

        return CandidateEvaluation(
            poi=poi,
            leg1=leg1,
            leg2=leg2,
            detour_seconds=detour_seconds,
            detour_meters=detour_meters,
            s_detour=round(s_detour, 2),
            s_quality=round(s_quality, 2),
            s_brand=round(s_brand, 2),
            utility_score=round(utility, 2)
        )

    @classmethod
    def rank_candidates(
        cls,
        evaluated: List[CandidateEvaluation]
    ) -> List[CandidateEvaluation]:
        """
        Sorts candidates descending by utility score.
        Tie-breaker: lower detour time, higher rating.
        """
        return sorted(
            evaluated,
            key=lambda c: (c.utility_score, -c.detour_seconds, c.poi.rating),
            reverse=True
        )
