from __future__ import annotations
import random
from typing import List, Tuple
from models.telemetry import Coordinate, VehicleTelemetry, VehicleProfile
from models.destination import Destination
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.query import RecommendPOIRequest, TextQuery, TripContext
from services.routing_engine import EdgeExpandedRouter
from data.sample_hanoi_network import create_hanoi_network


def generate_benchmark_scenarios(
    num_scenarios: int = 50
) -> Tuple[EdgeExpandedRouter, List[POI], Destination, List[RecommendPOIRequest]]:
    """
    Generates a realistic suite of test queries and vehicle telemetry states
    along the Hanoi - Co Linh - Gia Lam - VinUniversity navigation corridor.
    """
    router, base_pois, destination = create_hanoi_network()

    # Expand POI dataset with additional realistic candidates in the region
    expanded_pois = list(base_pois)
    categories = [POICategory.FUEL, POICategory.EV_CHARGING, POICategory.CAFE, POICategory.RESTAURANT]
    brands = {
        POICategory.FUEL: ["Petrolimex", "PVOIL", "Mipec"],
        POICategory.EV_CHARGING: ["VinFast", "EVN"],
        POICategory.CAFE: ["Highlands", "Starbucks", "The Coffee House"],
        POICategory.RESTAURANT: ["Pho Thin", "KFC", "Lotteria"]
    }

    # Add 40 synthetic POIs scattered around Hanoi corridor
    for i in range(40):
        cat = random.choice(categories)
        brand = random.choice(brands[cat])
        lat = 21.0100 + random.uniform(-0.02, 0.02)
        lon = 105.8500 + random.uniform(0.0, 0.08)
        rating = round(random.uniform(3.0, 5.0), 1)

        expanded_pois.append(
            POI(
                place_id=f"POI_SYNTH_{i:03d}",
                name=f"{brand} Synthetic {i}",
                category=cat,
                brand=brand,
                rating=rating,
                polygon_centroid=Coordinate(latitude=lat + 0.0003, longitude=lon + 0.0003),
                access_entry=Coordinate(latitude=lat, longitude=lon),
                access_exit=Coordinate(latitude=lat + 0.0001, longitude=lon + 0.0001),
                opening_hours=OpeningHours(open_hour=6.0, close_hour=23.0),
                dwell_time_profile=(
                    DwellTimeProfile.QUICK_STOP if cat == POICategory.FUEL
                    else (DwellTimeProfile.SHORT_STAY if cat in (POICategory.CAFE, POICategory.EV_CHARGING)
                          else DwellTimeProfile.SIT_DOWN)
                )
            )
        )

    # Waypoints along main arterial corridor to generate telemetry from
    corridor_waypoints = [
        Coordinate(latitude=21.01234, longitude=105.82115),
        Coordinate(latitude=21.01500, longitude=105.84000),
        Coordinate(latitude=21.01800, longitude=105.86000),
        Coordinate(latitude=21.02000, longitude=105.88000),
        Coordinate(latitude=21.02050, longitude=105.89000),
    ]

    queries_templates = [
        ("tìm cây xăng Petrolimex tiện đường nhất", POICategory.FUEL, ["Petrolimex"], TripContext.COMMUTE_RUSH_HOUR),
        ("trạm sạc VinFast gần đây", POICategory.EV_CHARGING, ["VinFast"], TripContext.BALANCED),
        ("quán cà phê Highlands", POICategory.CAFE, ["Highlands"], TripContext.LEISURE_TRIP),
        ("quán ăn ngon trên đường", POICategory.RESTAURANT, [], TripContext.BALANCED),
        ("cây xăng PVOIL nhanh nhất", POICategory.FUEL, ["PVOIL"], TripContext.COMMUTE_RUSH_HOUR),
    ]

    requests: List[RecommendPOIRequest] = []
    for idx in range(num_scenarios):
        pt = random.choice(corridor_waypoints)
        # Jitter position slightly
        lat = pt.latitude + random.uniform(-0.001, 0.001)
        lon = pt.longitude + random.uniform(-0.001, 0.001)
        speed = random.choice([8.33, 13.89, 16.67, 22.22])  # 30, 50, 60, 80 km/h
        heading = random.uniform(75.0, 95.0)  # Eastward along Co Linh corridor

        q_text, cat, p_brands, ctx = random.choice(queries_templates)

        req = RecommendPOIRequest(
            trip_id=f"trip_bench_{idx:04d}",
            vehicle_telemetry=VehicleTelemetry(
                latitude=lat,
                longitude=lon,
                speed_mps=speed,
                heading_deg=heading,
                vehicle_profile=VehicleProfile.CAR
            ),
            destination=destination,
            query=TextQuery(
                text=q_text,
                category=cat,
                preferred_brands=p_brands,
                max_acceptable_detour_sec=600.0,
                trip_context=ctx
            )
        )
        requests.append(req)

    return router, expanded_pois, destination, requests
