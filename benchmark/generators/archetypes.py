from __future__ import annotations
import random
from typing import List, Tuple, Optional
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.query import RecommendPOIRequest, TextQuery, TripContext
from services.spatial_corridor import compute_lookahead_distance
from benchmark.schemas import (
    ScenarioArchetype,
    ScenarioTestCase,
    GroundTruthAnnotation,
)
from benchmark.ground_truth_oracle import ExhaustiveGroundTruthOracle


class ArchetypeScenarioBuilder:
    """
    Builder responsible for generating high-fidelity test scenarios for each
    of the 6 core scenario archetypes with mathematically sound ground truth.
    """

    def __init__(
        self,
        oracle: ExhaustiveGroundTruthOracle,
        destination: Destination,
        rng: Optional[random.Random] = None
    ):
        self.oracle = oracle
        self.destination = destination
        self.rng = rng or random.Random(42)

    def build_kinematic_horizon_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 1: Kinematic Horizon & Late-Decision Boundary.
        Tests whether the system strictly prunes POIs inside the lookahead horizon d_min.
        """
        # Vehicle running at 60 km/h (16.67 m/s) or 80 km/h (22.22 m/s)
        speed = self.rng.choice([16.67, 22.22])
        d_min = compute_lookahead_distance(speed)

        # Place vehicle on Co Linh corridor heading East (85 degrees)
        lat = 21.01800 + self.rng.uniform(-0.0005, 0.0005)
        lon = 105.86500 + self.rng.uniform(-0.0005, 0.0005)
        heading = 85.0

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        query = TextQuery(
            text="tìm cây xăng Petrolimex gấp",
            category=POICategory.FUEL,
            preferred_brands=["Petrolimex"],
            max_acceptable_detour_sec=600.0,
            trip_context=TripContext.COMMUTE_RUSH_HOUR
        )

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=eval_time_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.KINEMATIC_HORIZON,
            description=f"Kinematic horizon boundary at v={round(speed*3.6)}km/h (d_min={round(d_min,1)}m)",
            input_payload=req,
            ground_truth=gt,
            tags=["kinematic", "lookahead", "safety_invariant"]
        )

    def build_median_divider_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 2: Median Divider & U-Turn Penalty Traps.
        Tests proper routing with turn penalties when candidate POIs are across a divided highway.
        """
        speed = 13.89  # 50 km/h
        # Position vehicle right before Station 02 on Southbound lane
        lat = 21.02050
        lon = 105.89000
        heading = 85.0

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        query = TextQuery(
            text="tìm trạm xăng tiện đường nhất",
            category=POICategory.FUEL,
            preferred_brands=["Petrolimex"],
            max_acceptable_detour_sec=600.0,
            trip_context=TripContext.COMMUTE_RUSH_HOUR
        )

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=eval_time_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.MEDIAN_DIVIDER,
            description="Median divider trap on Co Linh corridor requiring turn penalty costing",
            input_payload=req,
            ground_truth=gt,
            tags=["median_divider", "turn_penalty", "u_turn"]
        )

    def build_destination_integrity_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 3: Destination Retention & Multi-Leg Sequencing.
        Tests that intermediate waypoints do not mutate or drop the terminal destination D.
        """
        lat = 21.01500 + self.rng.uniform(-0.001, 0.001)
        lon = 105.84000 + self.rng.uniform(-0.001, 0.001)
        speed = 11.11  # 40 km/h
        heading = 80.0

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        query = TextQuery(
            text="tìm trạm sạc VinFast trên đường tới trường",
            category=POICategory.EV_CHARGING,
            preferred_brands=["VinFast"],
            max_acceptable_detour_sec=900.0,
            trip_context=TripContext.BALANCED
        )

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=eval_time_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.DESTINATION_INTEGRITY,
            description="Terminal destination integrity verification under EV charging detour insertion",
            input_payload=req,
            ground_truth=gt,
            tags=["destination_integrity", "multi_leg", "terminal_invariant"]
        )

    def build_operating_hours_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 4: Temporal & Operating Hours Boundary Traps.
        Tests that POIs closing before dynamic arrival ETA are pruned.
        """
        # Test late evening: 22:30 PM (22.5 hours)
        evening_epoch = eval_time_epoch - (eval_time_epoch % 86400) + (22.5 * 3600)

        lat = 21.01800
        lon = 105.86000
        speed = 13.89
        heading = 85.0

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        # Alternates between FUEL (where 24/7 Petrolimex exists) and CAFE (where venues are closed)
        test_fuel = self.rng.random() < 0.5
        if test_fuel:
            query = TextQuery(
                text="tìm cây xăng mở cửa ban đêm 24/7",
                category=POICategory.FUEL,
                preferred_brands=["Petrolimex"],
                max_acceptable_detour_sec=600.0,
                trip_context=TripContext.COMMUTE_RUSH_HOUR
            )
            desc = "Operating hours filter: 24/7 fuel station open at 22:30"
        else:
            query = TextQuery(
                text="quán cà phê mở cửa muộn",
                category=POICategory.CAFE,
                preferred_brands=[],
                max_acceptable_detour_sec=900.0,
                trip_context=TripContext.LEISURE_TRIP
            )
            desc = "Operating hours boundary trap at 22:30: closed cafes correctly rejected"

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=evening_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.OPERATING_HOURS,
            description=desc,
            input_payload=req,
            ground_truth=gt,
            tags=["opening_hours", "temporal_constraints", "eta_filter"]
        )

    def build_multi_criteria_tradeoff_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 5: Multi-Criteria Dynamic Trade-offs.
        Tests context weight adaptation between rush-hour detour vs leisure quality/brand.
        """
        context = self.rng.choice([
            TripContext.COMMUTE_RUSH_HOUR,
            TripContext.LEISURE_TRIP,
            TripContext.LOW_FUEL,
            TripContext.BALANCED
        ])

        lat = 21.01234 + self.rng.uniform(0.001, 0.005)
        lon = 105.82115 + self.rng.uniform(0.001, 0.005)
        speed = 13.89
        heading = 80.0

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        query = TextQuery(
            text="quán ăn nhà hàng ngon",
            category=POICategory.RESTAURANT,
            preferred_brands=["Pho Thin", "KFC"],
            max_acceptable_detour_sec=1200.0,
            trip_context=context
        )

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=eval_time_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.MULTI_CRITERIA_TRADEOFF,
            description=f"Multi-criteria trade-off under context={context.value}",
            input_payload=req,
            ground_truth=gt,
            tags=["ranking", "utility_scoring", "context_adaptation", context.value]
        )

    def build_dense_corridor_stress_scenario(
        self,
        scenario_id: str,
        eval_time_epoch: float
    ) -> ScenarioTestCase:
        """
        Archetype 6: Dense Highway Corridor Stress.
        Tests candidate pruning efficiency, routing latency, and correctness with high candidate density.
        """
        lat = 21.01800 + self.rng.uniform(-0.002, 0.002)
        lon = 105.86000 + self.rng.uniform(-0.002, 0.002)
        speed = self.rng.choice([16.67, 22.22])
        heading = self.rng.uniform(70.0, 95.0)

        telemetry = VehicleTelemetry(
            latitude=lat,
            longitude=lon,
            speed_mps=speed,
            heading_deg=heading,
            vehicle_profile=VehicleProfile.CAR
        )

        cat = self.rng.choice([POICategory.FUEL, POICategory.CAFE, POICategory.EV_CHARGING])
        query = TextQuery(
            text=f"tìm điểm {cat.value} nhanh nhất",
            category=cat,
            preferred_brands=[],
            max_acceptable_detour_sec=600.0,
            trip_context=TripContext.COMMUTE_RUSH_HOUR
        )

        req = RecommendPOIRequest(
            trip_id=f"trip_{scenario_id}",
            vehicle_telemetry=telemetry,
            destination=self.destination,
            query=query
        )

        gt = self.oracle.evaluate_ground_truth(req, current_time_epoch=eval_time_epoch, top_k=3)

        return ScenarioTestCase(
            scenario_id=scenario_id,
            archetype=ScenarioArchetype.DENSE_CORRIDOR_STRESS,
            description=f"Dense corridor stress test for category {cat.value}",
            input_payload=req,
            ground_truth=gt,
            tags=["stress", "latency", "pruning_efficiency"]
        )
