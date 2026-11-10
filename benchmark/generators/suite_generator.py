from __future__ import annotations
import random
import time
from datetime import datetime, timezone
from typing import List, Optional, Dict
from models.telemetry import Coordinate
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.destination import Destination
from services.routing_engine import EdgeExpandedRouter
from data.sample_hanoi_network import create_hanoi_network
from benchmark.schemas import (
    ScenarioArchetype,
    ScenarioTestCase,
    SuiteMetadata,
    ScenarioTestSuite,
)
from benchmark.ground_truth_oracle import ExhaustiveGroundTruthOracle
from benchmark.generators.archetypes import ArchetypeScenarioBuilder


class BenchmarkSuiteGenerator:
    """
    Orchestrates the generation of comprehensive benchmark suites containing
    diverse, mathematically labeled scenario test cases across all archetypes.
    """

    def __init__(
        self,
        seed: int = 42,
        num_synthetic_pois: int = 50
    ):
        self.seed = seed
        self.rng = random.Random(seed)
        self.router, base_pois, self.destination = create_hanoi_network()
        self.pois = self._generate_expanded_poi_pool(base_pois, num_synthetic_pois)
        self.oracle = ExhaustiveGroundTruthOracle(router=self.router, poi_database=self.pois)
        self.builder = ArchetypeScenarioBuilder(
            oracle=self.oracle,
            destination=self.destination,
            rng=self.rng
        )

    def _generate_expanded_poi_pool(
        self,
        base_pois: List[POI],
        num_synthetic: int
    ) -> List[POI]:
        """Expands base POIs with realistic synthetic candidates along the corridor."""
        expanded = list(base_pois)
        categories = [
            POICategory.FUEL,
            POICategory.EV_CHARGING,
            POICategory.CAFE,
            POICategory.RESTAURANT
        ]
        brands = {
            POICategory.FUEL: ["Petrolimex", "PVOIL", "Mipec"],
            POICategory.EV_CHARGING: ["VinFast", "EVN"],
            POICategory.CAFE: ["Highlands", "Starbucks", "The Coffee House"],
            POICategory.RESTAURANT: ["Pho Thin", "KFC", "Lotteria"]
        }

        for i in range(num_synthetic):
            cat = self.rng.choice(categories)
            brand = self.rng.choice(brands[cat])
            # Spread around Hanoi - Co Linh - Ocean Park corridor
            lat = 21.0100 + self.rng.uniform(-0.02, 0.02)
            lon = 105.8500 + self.rng.uniform(0.0, 0.09)
            rating = round(self.rng.uniform(3.0, 5.0), 1)

            # Assign realistic operating hours (some 24/7, some standard, some closing early)
            if cat in (POICategory.FUEL, POICategory.EV_CHARGING):
                is_24_7 = self.rng.random() < 0.7
                open_h, close_h = (0.0, 24.0) if is_24_7 else (5.0, 23.0)
            elif cat == POICategory.CAFE:
                is_24_7 = False
                open_h, close_h = (7.0, 22.0)
            else:
                is_24_7 = False
                open_h, close_h = (10.0, 22.0)

            dwell = (
                DwellTimeProfile.QUICK_STOP if cat == POICategory.FUEL
                else (DwellTimeProfile.SHORT_STAY if cat in (POICategory.CAFE, POICategory.EV_CHARGING)
                      else DwellTimeProfile.SIT_DOWN)
            )

            expanded.append(
                POI(
                    place_id=f"POI_SYNTH_{i:04d}",
                    name=f"{brand} Synthetic {i:03d}",
                    category=cat,
                    brand=brand,
                    rating=rating,
                    polygon_centroid=Coordinate(latitude=lat + 0.0003, longitude=lon + 0.0003),
                    access_entry=Coordinate(latitude=lat, longitude=lon),
                    access_exit=Coordinate(latitude=lat + 0.0001, longitude=lon + 0.0001),
                    opening_hours=OpeningHours(open_hour=open_h, close_hour=close_h, is_24_7=is_24_7),
                    dwell_time_profile=dwell
                )
            )
        return expanded

    def generate_suite(
        self,
        scenario_count: int = 50,
        suite_id: Optional[str] = None
    ) -> ScenarioTestSuite:
        """
        Generates a balanced test suite with ground truth annotations.
        """
        now_epoch = time.time()
        created_iso = datetime.now(timezone.utc).isoformat()
        sid = suite_id or f"SUITE_{int(now_epoch)}"

        archetypes = [
            ScenarioArchetype.KINEMATIC_HORIZON,
            ScenarioArchetype.MEDIAN_DIVIDER,
            ScenarioArchetype.DESTINATION_INTEGRITY,
            ScenarioArchetype.OPERATING_HOURS,
            ScenarioArchetype.MULTI_CRITERIA_TRADEOFF,
            ScenarioArchetype.DENSE_CORRIDOR_STRESS,
        ]

        scenarios: List[ScenarioTestCase] = []
        counts: Dict[str, int] = {arch.value: 0 for arch in archetypes}

        for idx in range(scenario_count):
            arch = archetypes[idx % len(archetypes)]
            scenario_id = f"SCN_{arch.value[:4]}_{idx+1:04d}"

            if arch == ScenarioArchetype.KINEMATIC_HORIZON:
                sc = self.builder.build_kinematic_horizon_scenario(scenario_id, now_epoch)
            elif arch == ScenarioArchetype.MEDIAN_DIVIDER:
                sc = self.builder.build_median_divider_scenario(scenario_id, now_epoch)
            elif arch == ScenarioArchetype.DESTINATION_INTEGRITY:
                sc = self.builder.build_destination_integrity_scenario(scenario_id, now_epoch)
            elif arch == ScenarioArchetype.OPERATING_HOURS:
                sc = self.builder.build_operating_hours_scenario(scenario_id, now_epoch)
            elif arch == ScenarioArchetype.MULTI_CRITERIA_TRADEOFF:
                sc = self.builder.build_multi_criteria_tradeoff_scenario(scenario_id, now_epoch)
            else:
                sc = self.builder.build_dense_corridor_stress_scenario(scenario_id, now_epoch)

            scenarios.append(sc)
            counts[arch.value] += 1

        metadata = SuiteMetadata(
            suite_id=sid,
            version="1.0.0",
            created_at=created_iso,
            seed=self.seed,
            scenario_count=len(scenarios),
            archetype_distribution=counts
        )

        return ScenarioTestSuite(metadata=metadata, scenarios=scenarios)
