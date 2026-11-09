from __future__ import annotations
from typing import List, Tuple
from models.telemetry import Coordinate
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.destination import Destination
from models.graph import GraphNode, DirectedEdge, TurnRestriction
from services.routing_engine import EdgeExpandedRouter


def create_hanoi_network() -> Tuple[EdgeExpandedRouter, List[POI], Destination]:
    """
    Constructs a high-fidelity road network for the Hanoi - Co Linh - Gia Lam - VinUniversity corridor,
    including median barriers, U-turn openings, arterial roads, and candidate POIs.
    """
    router = EdgeExpandedRouter()

    # Define Road Nodes
    nodes = [
        # N0: Start area (Near Vinh Tuy / Co Linh interchange)
        GraphNode(node_id="N_START", coordinate=Coordinate(latitude=21.01234, longitude=105.82115)),
        # N1: Co Linh North Entry
        GraphNode(node_id="N_COLINH_1", coordinate=Coordinate(latitude=21.01800, longitude=105.86000)),
        # N2: Co Linh Mid North (Before Aeon Mall)
        GraphNode(node_id="N_COLINH_2", coordinate=Coordinate(latitude=21.02050, longitude=105.89000)),
        # N3_SOUTH: Co Linh Southbound lane at Station 02
        GraphNode(node_id="N_COLINH_3_SOUTH", coordinate=Coordinate(latitude=21.02140, longitude=105.90100)),
        # N3_NORTH: Co Linh Northbound lane (opposite side of median)
        GraphNode(node_id="N_COLINH_3_NORTH", coordinate=Coordinate(latitude=21.02140, longitude=105.90160)),
        # N_UTURN_EAST: Median opening / U-turn intersection East of Station 02 (800m ahead)
        GraphNode(node_id="N_UTURN_EAST", coordinate=Coordinate(latitude=21.02300, longitude=105.91500)),
        # N_UTURN_WEST: Median opening / U-turn intersection West of Station 02 (800m behind)
        GraphNode(node_id="N_UTURN_WEST", coordinate=Coordinate(latitude=21.01950, longitude=105.88000)),
        # N4: Co Linh - Hanoi-Hai Phong Expressway connector
        GraphNode(node_id="N_COLINH_4", coordinate=Coordinate(latitude=21.01500, longitude=105.92500)),
        # N5: Vinhomes Ocean Park Main Gate interchange
        GraphNode(node_id="N_OCEANPARK_GATE", coordinate=Coordinate(latitude=20.99500, longitude=105.93800)),
        # N6: VinUniversity Main Access Driveway
        GraphNode(node_id="N_VINUNI_ENTRY", coordinate=Coordinate(latitude=20.98560, longitude=105.94500)),
        # N_MISSED_DIVERSION: Continue straight on highway bypassing Co Linh turn
        GraphNode(node_id="N_MISSED_BYPASS", coordinate=Coordinate(latitude=21.01000, longitude=105.84000)),
        GraphNode(node_id="N_DIRECT_HIGHWAY_RAMP", coordinate=Coordinate(latitude=20.99000, longitude=105.93000)),
    ]

    for n in nodes:
        router.add_node(n)

    # Define Road Edges
    edges = [
        # E0: N_START -> N_COLINH_1 (Main arterial flow)
        DirectedEdge(
            edge_id="E_START_CL1",
            from_node="N_START",
            to_node="N_COLINH_1",
            distance_m=4100.0,
            speed_limit_mps=16.67,  # 60 km/h
            travel_time_sec=246.0,
            bearing_deg=80.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E1: N_COLINH_1 -> N_COLINH_2
        DirectedEdge(
            edge_id="E_CL1_CL2",
            from_node="N_COLINH_1",
            to_node="N_COLINH_2",
            distance_m=3200.0,
            speed_limit_mps=16.67,
            travel_time_sec=192.0,
            bearing_deg=85.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E2: N_COLINH_2 -> N_COLINH_3_SOUTH (On-side lane heading East/South toward Ocean Park)
        DirectedEdge(
            edge_id="E_CL2_CL3S",
            from_node="N_COLINH_2",
            to_node="N_COLINH_3_SOUTH",
            distance_m=1200.0,
            speed_limit_mps=16.67,
            travel_time_sec=72.0,
            bearing_deg=85.0,
            is_median_divided=True,
            has_physical_divider=True,  # Continuous concrete divider!
            lanes=3,
        ),
        # E3: N_COLINH_3_SOUTH -> N_UTURN_EAST
        DirectedEdge(
            edge_id="E_CL3S_UTURNE",
            from_node="N_COLINH_3_SOUTH",
            to_node="N_UTURN_EAST",
            distance_m=1500.0,
            speed_limit_mps=16.67,
            travel_time_sec=90.0,
            bearing_deg=85.0,
            is_median_divided=True,
            has_physical_divider=True,
            lanes=3,
        ),
        # E4: U-Turn at East Median opening: N_UTURN_EAST connects South lane to North lane
        DirectedEdge(
            edge_id="E_UTURN_EAST_CROSS",
            from_node="N_UTURN_EAST",
            to_node="N_COLINH_3_NORTH",
            distance_m=1500.0,
            speed_limit_mps=11.11,  # Slower U-turn and return
            travel_time_sec=135.0,
            bearing_deg=265.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E5: U-Turn return from North lane back to South lane via West opening:
        DirectedEdge(
            edge_id="E_CL3N_UTURNW",
            from_node="N_COLINH_3_NORTH",
            to_node="N_UTURN_WEST",
            distance_m=2200.0,
            speed_limit_mps=16.67,
            travel_time_sec=132.0,
            bearing_deg=265.0,
            is_median_divided=True,
            lanes=3,
        ),
        DirectedEdge(
            edge_id="E_UTURNW_CL2",
            from_node="N_UTURN_WEST",
            to_node="N_COLINH_2",
            distance_m=1100.0,
            speed_limit_mps=13.89,
            travel_time_sec=79.0,
            bearing_deg=85.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E6: N_COLINH_3_SOUTH -> N_COLINH_4 (Direct forward flow toward Gia Lam / Expressway)
        DirectedEdge(
            edge_id="E_CL3S_CL4",
            from_node="N_COLINH_3_SOUTH",
            to_node="N_COLINH_4",
            distance_m=2600.0,
            speed_limit_mps=16.67,
            travel_time_sec=156.0,
            bearing_deg=105.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E7: N_UTURN_EAST -> N_COLINH_4 (From U-turn area directly to N4)
        DirectedEdge(
            edge_id="E_UTURNE_CL4",
            from_node="N_UTURN_EAST",
            to_node="N_COLINH_4",
            distance_m=1400.0,
            speed_limit_mps=16.67,
            travel_time_sec=84.0,
            bearing_deg=110.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E8: N_COLINH_4 -> N_OCEANPARK_GATE
        DirectedEdge(
            edge_id="E_CL4_OPGATE",
            from_node="N_COLINH_4",
            to_node="N_OCEANPARK_GATE",
            distance_m=2500.0,
            speed_limit_mps=22.22,  # 80 km/h expressway connector
            travel_time_sec=112.5,
            bearing_deg=135.0,
            is_median_divided=True,
            lanes=3,
        ),
        # E9: N_OCEANPARK_GATE -> N_VINUNI_ENTRY
        DirectedEdge(
            edge_id="E_OPGATE_VINUNI",
            from_node="N_OCEANPARK_GATE",
            to_node="N_VINUNI_ENTRY",
            distance_m=1300.0,
            speed_limit_mps=11.11,  # 40 km/h campus boulevard
            travel_time_sec=117.0,
            bearing_deg=145.0,
            is_median_divided=False,
            lanes=2,
        ),
        # Alternate branch for missed waypoint bypass:
        DirectedEdge(
            edge_id="E_START_MISSED",
            from_node="N_START",
            to_node="N_MISSED_BYPASS",
            distance_m=1200.0,
            speed_limit_mps=22.22,
            travel_time_sec=54.0,
            bearing_deg=180.0,
            is_median_divided=True,
            lanes=3,
        ),
        DirectedEdge(
            edge_id="E_MISSED_DIRECT_RAMP",
            from_node="N_MISSED_BYPASS",
            to_node="N_DIRECT_HIGHWAY_RAMP",
            distance_m=14500.0,
            speed_limit_mps=16.67,
            travel_time_sec=1200.0,
            bearing_deg=140.0,
            is_median_divided=True,
            lanes=3,
        ),
        DirectedEdge(
            edge_id="E_DIRECT_RAMP_VINUNI",
            from_node="N_DIRECT_HIGHWAY_RAMP",
            to_node="N_VINUNI_ENTRY",
            distance_m=1600.0,
            speed_limit_mps=13.89,
            travel_time_sec=115.0,
            bearing_deg=130.0,
            is_median_divided=False,
            lanes=2,
        ),
    ]

    for e in edges:
        router.add_edge(e)

    # Continuous Median Restriction: Direct crossing from South lane into North lane at N_COLINH_3 is strictly forbidden!
    router.add_turn_restriction(
        TurnRestriction(
            from_edge="E_CL2_CL3S",
            to_edge="E_CL3N_UTURNW",
            via_node="N_COLINH_3_SOUTH",
            is_forbidden=True
        )
    )

    router.build_expanded_graph()

    # Destination definition
    destination = Destination(
        place_id="DEST_VINUNI_GIALAM",
        name="VinUniversity",
        polygon_centroid=Coordinate(latitude=20.98500, longitude=105.94600),
        access_coordinate=Coordinate(latitude=20.98560, longitude=105.94500),
        access_node_id="N_VINUNI_ENTRY"
    )

    # Candidate POIs
    pois = [
        # 1. Optimal Petrolimex on the right side of the road (on-side, no median crossing required)
        POI(
            place_id="POI_PETRO_COLINH_02",
            name="Petrolimex Station Co Linh",
            category=POICategory.FUEL,
            brand="Petrolimex",
            rating=4.6,
            polygon_centroid=Coordinate(latitude=21.02100, longitude=105.90080),
            access_entry=Coordinate(latitude=21.02140, longitude=105.90100),
            access_exit=Coordinate(latitude=21.02150, longitude=105.90110),
            opening_hours=OpeningHours(is_24_7=True),
            dwell_time_profile=DwellTimeProfile.QUICK_STOP,
        ),
        # 2. Identical Petrolimex on the OPPOSITE side of median (requires U-turn to access, heavy turn penalty)
        POI(
            place_id="POI_PETRO_COLINH_OPPOSITE",
            name="Petrolimex Station Co Linh (Opposite Side)",
            category=POICategory.FUEL,
            brand="Petrolimex",
            rating=4.6,
            polygon_centroid=Coordinate(latitude=21.02150, longitude=105.90200),
            access_entry=Coordinate(latitude=21.02140, longitude=105.90160),
            access_exit=Coordinate(latitude=21.02140, longitude=105.90160),
            opening_hours=OpeningHours(is_24_7=True),
            dwell_time_profile=DwellTimeProfile.QUICK_STOP,
        ),
        # 3. PVOIL Gas Station slightly further on route
        POI(
            place_id="POI_PVOIL_LONG_BIEN",
            name="PVOIL Long Bien",
            category=POICategory.FUEL,
            brand="PVOIL",
            rating=4.2,
            polygon_centroid=Coordinate(latitude=21.01550, longitude=105.92400),
            access_entry=Coordinate(latitude=21.01510, longitude=105.92480),
            access_exit=Coordinate(latitude=21.01490, longitude=105.92520),
            opening_hours=OpeningHours(open_hour=5.0, close_hour=23.0),
            dwell_time_profile=DwellTimeProfile.QUICK_STOP,
        ),
        # 4. VinFast EV Charging Station
        POI(
            place_id="POI_VINFAST_CHARGING_AEON",
            name="VinFast Charging Aeon Mall Long Bien",
            category=POICategory.EV_CHARGING,
            brand="VinFast",
            rating=4.8,
            polygon_centroid=Coordinate(latitude=21.02000, longitude=105.89500),
            access_entry=Coordinate(latitude=21.02040, longitude=105.89050),
            access_exit=Coordinate(latitude=21.02060, longitude=105.89100),
            opening_hours=OpeningHours(is_24_7=True),
            dwell_time_profile=DwellTimeProfile.SHORT_STAY,
        ),
        # 5. Highlands Coffee
        POI(
            place_id="POI_HIGHLANDS_COLINH",
            name="Highlands Coffee Co Linh",
            category=POICategory.CAFE,
            brand="Highlands",
            rating=4.5,
            polygon_centroid=Coordinate(latitude=21.02080, longitude=105.89200),
            access_entry=Coordinate(latitude=21.02055, longitude=105.89020),
            access_exit=Coordinate(latitude=21.02055, longitude=105.89020),
            opening_hours=OpeningHours(open_hour=7.0, close_hour=22.5),
            dwell_time_profile=DwellTimeProfile.SHORT_STAY,
        ),
        # 6. Low rating fuel station (fails rating floor < 3.5)
        POI(
            place_id="POI_SUBPAR_GAS",
            name="Subpar Gas Station",
            category=POICategory.FUEL,
            brand="Independent",
            rating=2.8,  # Below 3.5 floor!
            polygon_centroid=Coordinate(latitude=21.02100, longitude=105.90000),
            access_entry=Coordinate(latitude=21.02130, longitude=105.90050),
            access_exit=Coordinate(latitude=21.02130, longitude=105.90050),
            opening_hours=OpeningHours(is_24_7=True),
            dwell_time_profile=DwellTimeProfile.QUICK_STOP,
        ),
        # 7. Closed gas station (closed during current time)
        POI(
            place_id="POI_NIGHT_ONLY_GAS",
            name="Night Owl Fuel",
            category=POICategory.FUEL,
            brand="Petrolimex",
            rating=4.5,
            polygon_centroid=Coordinate(latitude=21.02100, longitude=105.90000),
            access_entry=Coordinate(latitude=21.02130, longitude=105.90080),
            access_exit=Coordinate(latitude=21.02130, longitude=105.90080),
            opening_hours=OpeningHours(open_hour=1.0, close_hour=4.0),  # Only open 1 AM - 4 AM
            dwell_time_profile=DwellTimeProfile.QUICK_STOP,
        ),
    ]

    return router, pois, destination
