import pytest
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.query import RecommendPOIRequest, TextQuery, TripContext
from services.ranking import MultiCriteriaRanker


def test_median_divider_turn_penalty(hanoi_network):
    """
    TC-03: Median Divider & Turn Penalty.
    Given two identical POIs (same brand Petrolimex, same rating 4.6):
    - POI_PETRO_COLINH_02 is on the right side of the road (on-side, direct access).
    - POI_PETRO_COLINH_OPPOSITE is across a continuous median divider requiring a multi-kilometer
      diversion to an authorized U-turn opening and signal/gap acceptance penalties.
    Verify that the on-side POI is ranked #1 due to Turn Penalties and lower detour overhead.
    """
    router, pois, destination = hanoi_network

    telemetry = VehicleTelemetry(
        latitude=21.01800,
        longitude=105.86000,
        speed_mps=16.67,
        heading_deg=85.0,
        vehicle_profile=VehicleProfile.CAR
    )

    poi_on_side = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_02")
    poi_opposite = next(p for p in pois if p.place_id == "POI_PETRO_COLINH_OPPOSITE")

    # Baseline time from vehicle current position to destination
    dest_node = destination.access_node_id or router.find_nearest_node(destination.access_coordinate)
    curr_edge = router.find_nearest_edge(telemetry.coordinate, telemetry.heading_deg)
    _, base_time, base_dist = router.shortest_path_expanded(curr_edge, dest_node)

    # Compute two-leg detour for On-Side POI
    leg1_a, leg2_a, detour_sec_a, _ = router.compute_two_leg_detour(
        telemetry=telemetry,
        poi=poi_on_side,
        destination=destination,
        baseline_time_sec=base_time,
        baseline_dist_m=base_dist
    )

    # Compute two-leg detour for Opposite POI across median
    leg1_b, leg2_b, detour_sec_b, _ = router.compute_two_leg_detour(
        telemetry=telemetry,
        poi=poi_opposite,
        destination=destination,
        baseline_time_sec=base_time,
        baseline_dist_m=base_dist
    )

    assert leg1_a is not None and leg2_a is not None
    assert leg1_b is not None and leg2_b is not None

    # The opposite side POI detour time must be significantly higher due to U-turns & median bypass
    assert detour_sec_a < detour_sec_b, (
        f"Expected on-side detour ({detour_sec_a}s) < opposite-side detour ({detour_sec_b}s)"
    )

    # Now score both candidates with MultiCriteriaRanker
    query = TextQuery(
        text="tìm cây xăng Petrolimex",
        preferred_brands=["Petrolimex"],
        trip_context=TripContext.COMMUTE_RUSH_HOUR
    )

    eval_a = MultiCriteriaRanker.score_candidate(
        poi=poi_on_side,
        leg1=leg1_a,
        leg2=leg2_a,
        detour_seconds=detour_sec_a,
        detour_meters=0.0,
        query=query
    )

    eval_b = MultiCriteriaRanker.score_candidate(
        poi=poi_opposite,
        leg1=leg1_b,
        leg2=leg2_b,
        detour_seconds=detour_sec_b,
        detour_meters=0.0,
        query=query
    )

    ranked = MultiCriteriaRanker.rank_candidates([eval_a, eval_b])

    assert ranked[0].poi.place_id == poi_on_side.place_id, (
        f"Expected On-Side POI to rank #1, but ranked #1 was {ranked[0].poi.place_id}"
    )
    assert ranked[0].utility_score > ranked[1].utility_score
