from __future__ import annotations
import json
import logging
import math
import os
import urllib.request
import urllib.parse
from typing import Dict, List, Optional, Tuple, Any

from models.telemetry import Coordinate
from models.graph import GraphNode, DirectedEdge, TurnRestriction
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.destination import Destination
from services.routing_engine import EdgeExpandedRouter

logger = logging.getLogger(__name__)


class OSMImporter:
    """
    OpenStreetMap Overpass API Importer and Real-World Corridor Builder.
    Converts real OSM JSON node, way, and amenity elements into high-fidelity
    DirectedGraph and candidate POI models with physical access coordinates.
    """

    HIGHWAY_SPEED_DEFAULTS_KMH = {
        "motorway": 100.0,
        "trunk": 80.0,
        "primary": 60.0,
        "secondary": 50.0,
        "tertiary": 40.0,
        "motorway_link": 60.0,
        "trunk_link": 50.0,
        "primary_link": 40.0,
        "secondary_link": 40.0,
        "tertiary_link": 40.0,
        "unclassified": 35.0,
        "residential": 30.0,
        "living_street": 20.0,
        "service": 20.0,
    }

    OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter"

    CATEGORY_MAP = {
        "fuel": (POICategory.FUEL, DwellTimeProfile.QUICK_STOP),
        "cafe": (POICategory.CAFE, DwellTimeProfile.SHORT_STAY),
        "charging_station": (POICategory.EV_CHARGING, DwellTimeProfile.SIT_DOWN),
        "restaurant": (POICategory.RESTAURANT, DwellTimeProfile.SIT_DOWN),
        "fast_food": (POICategory.RESTAURANT, DwellTimeProfile.SHORT_STAY),
        "atm": (POICategory.ATM, DwellTimeProfile.QUICK_STOP),
        "bank": (POICategory.ATM, DwellTimeProfile.SHORT_STAY),
    }

    @classmethod
    def load_from_json_file(cls, filepath: str) -> Tuple[EdgeExpandedRouter, List[POI], Destination]:
        """
        Loads pre-cached real OSM corridor data from a JSON file.
        """
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls.parse_osm_data(data)

    @classmethod
    def fetch_from_overpass(
        cls,
        south: float,
        west: float,
        north: float,
        east: float,
        timeout: int = 30
    ) -> Optional[dict]:
        """
        Queries OpenStreetMap Overpass API for real road networks and amenities
        within a bounding box.
        """
        query = f"""
        [out:json][timeout:{timeout}];
        (
          way["highway"~"motorway|trunk|primary|secondary|tertiary|residential"]({south},{west},{north},{east});
          node["amenity"~"fuel|cafe|restaurant|charging_station|bank|atm"]({south},{west},{north},{east});
        );
        out body;
        >;
        out skel qt;
        """
        try:
            url = f"{cls.OVERPASS_ENDPOINT}?data=" + urllib.parse.quote(query)
            req = urllib.request.Request(url, headers={"User-Agent": "AntigravityNavigationSystem/2.0"})
            with urllib.request.urlopen(req, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as e:
            logger.warning(f"Overpass API request failed ({e}); use local cached OSM dataset.")
            return None

    @classmethod
    def parse_osm_data(cls, osm_data: dict) -> Tuple[EdgeExpandedRouter, List[POI], Destination]:
        """
        Parses raw OSM JSON elements into EdgeExpandedRouter, List[POI], and default Destination.
        """
        router = EdgeExpandedRouter()
        elements = osm_data.get("elements", [])

        # 1. First pass: Index all OSM nodes
        raw_nodes: Dict[int, dict] = {}
        poi_nodes: List[dict] = []

        for elem in elements:
            if elem["type"] == "node":
                raw_nodes[elem["id"]] = elem
                if "tags" in elem and "amenity" in elem["tags"]:
                    poi_nodes.append(elem)

        # 2. Add Road Graph Nodes used by ways
        ways = [e for e in elements if e["type"] == "way" and "tags" in e and "highway" in e["tags"]]
        active_node_ids = set()
        for way in ways:
            for nid in way.get("nodes", []):
                active_node_ids.add(nid)

        for nid in active_node_ids:
            if nid in raw_nodes:
                n = raw_nodes[nid]
                graph_node = GraphNode(
                    node_id=f"OSM_N_{nid}",
                    coordinate=Coordinate(latitude=n["lat"], longitude=n["lon"])
                )
                router.add_node(graph_node)

        # 3. Create DirectedEdges from Ways
        created_edges: List[DirectedEdge] = []
        for way in ways:
            tags = way.get("tags", {})
            way_nodes = way.get("nodes", [])
            if len(way_nodes) < 2:
                continue

            # Speed limit (prefer explicit maxspeed, then highway-class hierarchy)
            highway_type = tags.get("highway", "")
            default_kmh = cls.HIGHWAY_SPEED_DEFAULTS_KMH.get(highway_type, 50.0)
            maxspeed_tag = tags.get("maxspeed")
            if maxspeed_tag:
                try:
                    speed_kmh = float(str(maxspeed_tag).split()[0])
                except ValueError:
                    speed_kmh = default_kmh
            else:
                speed_kmh = default_kmh
            speed_mps = speed_kmh / 3.6

            # Lanes & median
            lanes = int(tags.get("lanes", "2"))
            is_median = tags.get("median") == "yes" or tags.get("divider") == "yes"
            is_oneway = tags.get("oneway") == "yes" or tags.get("highway") == "motorway"

            for i in range(len(way_nodes) - 1):
                u_id, v_id = way_nodes[i], way_nodes[i + 1]
                if u_id not in raw_nodes or v_id not in raw_nodes:
                    continue

                u_coord = Coordinate(latitude=raw_nodes[u_id]["lat"], longitude=raw_nodes[u_id]["lon"])
                v_coord = Coordinate(latitude=raw_nodes[v_id]["lat"], longitude=raw_nodes[v_id]["lon"])

                dist_m = u_coord.haversine_distance_m(v_coord)
                if dist_m < 1.0:
                    dist_m = 1.0
                time_sec = dist_m / speed_mps
                bearing = u_coord.bearing_to(v_coord)

                # Forward edge
                fwd_edge_id = f"OSM_W_{way['id']}_{u_id}_{v_id}"
                fwd_edge = DirectedEdge(
                    edge_id=fwd_edge_id,
                    from_node=f"OSM_N_{u_id}",
                    to_node=f"OSM_N_{v_id}",
                    distance_m=dist_m,
                    speed_limit_mps=speed_mps,
                    travel_time_sec=time_sec,
                    bearing_deg=bearing,
                    is_median_divided=is_median,
                    lanes=lanes,
                )
                router.add_edge(fwd_edge)
                created_edges.append(fwd_edge)

                # Opposing edge if not oneway
                if not is_oneway:
                    rev_bearing = (bearing + 180.0) % 360.0
                    rev_edge_id = f"OSM_W_{way['id']}_{v_id}_{u_id}_REV"
                    rev_edge = DirectedEdge(
                        edge_id=rev_edge_id,
                        from_node=f"OSM_N_{v_id}",
                        to_node=f"OSM_N_{u_id}",
                        distance_m=dist_m,
                        speed_limit_mps=speed_mps,
                        travel_time_sec=time_sec,
                        bearing_deg=rev_bearing,
                        is_median_divided=False,
                        lanes=lanes,
                    )
                    router.add_edge(rev_edge)
                    created_edges.append(rev_edge)

        # 4. Parse Real Candidate POIs and snap to nearest roadway access edge
        pois: List[POI] = []
        for p in poi_nodes:
            tags = p.get("tags", {})
            amenity = tags.get("amenity", "fuel")
            cat, dwell = cls.CATEGORY_MAP.get(amenity, (POICategory.FUEL, DwellTimeProfile.QUICK_STOP))

            poi_coord = Coordinate(latitude=p["lat"], longitude=p["lon"])
            # Snap to nearest access edge
            nearest_edge = router.find_nearest_edge(poi_coord)

            # Physical access gate coordinate (entry & exit driveways)
            edge_obj = router.edges.get(nearest_edge)
            if edge_obj:
                from_coord = router.nodes[edge_obj.from_node].coordinate
                to_coord = router.nodes[edge_obj.to_node].coordinate
                # Access gate coordinate midpoint between node and POI
                access_coord = Coordinate(
                    latitude=(from_coord.latitude + to_coord.latitude) / 2.0,
                    longitude=(from_coord.longitude + to_coord.longitude) / 2.0,
                )
            else:
                access_coord = poi_coord

            # Parse rating
            stars = 4.5
            if "stars" in tags:
                try:
                    stars = float(tags["stars"])
                except ValueError:
                    pass

            # Opening hours
            hours_str = tags.get("opening_hours", "24/7")
            is_24_7 = hours_str == "24/7"

            poi_obj = POI(
                place_id=f"OSM_POI_{p['id']}",
                name=tags.get("name", f"OSM {cat.value.title()}"),
                category=cat,
                brand=tags.get("brand"),
                rating=stars,
                polygon_centroid=poi_coord,
                access_entry=access_coord,
                access_exit=access_coord,
                opening_hours=OpeningHours(is_24_7=is_24_7, open_hour=6.0, close_hour=23.0),
                dwell_time_profile=dwell,
                extra_attributes={"osm_id": p["id"], "raw_tags": tags}
            )
            pois.append(poi_obj)

        # 5. Create default destination from VinUniversity (Node 1008 if present, or last node)
        dest_node_id = "OSM_N_1008" if "OSM_N_1008" in router.nodes else list(router.nodes.keys())[-1]
        dest_coord = router.nodes[dest_node_id].coordinate
        destination = Destination(
            place_id="DEST_VINUNI_OSM",
            name="VinUniversity Ocean Park",
            polygon_centroid=dest_coord,
            access_coordinate=dest_coord,
            access_node_id=dest_node_id,
        )

        return router, pois, destination
