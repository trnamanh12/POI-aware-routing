from __future__ import annotations
import json
import logging
import math
import os
from typing import Dict, List, Optional, Tuple, Any

from models.telemetry import Coordinate
from models.graph import GraphNode, DirectedEdge
from models.poi import POI, POICategory, DwellTimeProfile, OpeningHours
from models.destination import Destination
from services.routing_engine import EdgeExpandedRouter

logger = logging.getLogger(__name__)

# Default Hanoi - Gia Lam - Ocean Park Corridor Bounding Box
DEFAULT_HANOI_BBOX = {
    "lat_min": 20.95,
    "lon_min": 105.80,
    "lat_max": 21.08,
    "lon_max": 105.98,
}


class PBFCorridorHandler:
    """
    In-memory handler to collect nodes, ways, and POIs from an OSM PBF file.
    Only instantiated when pyosmium is installed.
    """
    def __init__(self, bbox: dict):
        self.bbox = bbox
        self.raw_nodes: Dict[int, Tuple[float, float]] = {}
        self.poi_raw: List[dict] = []
        self.ways_raw: List[dict] = []

    def in_bbox(self, lat: float, lon: float) -> bool:
        return (
            self.bbox["lat_min"] <= lat <= self.bbox["lat_max"]
            and self.bbox["lon_min"] <= lon <= self.bbox["lon_max"]
        )


class OSMPBFLoader:
    """
    Production-grade OpenStreetMap PBF Reader for offline road networks and POIs.
    Parses national-scale .osm.pbf extracts (such as Geofabrik vietnam-latest.osm.pbf)
    and extracts high-fidelity drivable corridors into EdgeExpandedRouter and POIs.
    """

    DRIVABLE_HIGHWAYS = {
        "motorway", "trunk", "primary", "secondary", "tertiary",
        "motorway_link", "trunk_link", "primary_link", "secondary_link"
    }

    CATEGORY_MAPPING = {
        "fuel": (POICategory.FUEL, DwellTimeProfile.QUICK_STOP),
        "charging_station": (POICategory.EV_CHARGING, DwellTimeProfile.SIT_DOWN),
        "cafe": (POICategory.CAFE, DwellTimeProfile.SHORT_STAY),
        "restaurant": (POICategory.RESTAURANT, DwellTimeProfile.SIT_DOWN),
        "fast_food": (POICategory.RESTAURANT, DwellTimeProfile.SHORT_STAY),
        "atm": (POICategory.ATM, DwellTimeProfile.QUICK_STOP),
        "bank": (POICategory.ATM, DwellTimeProfile.SHORT_STAY),
    }

    SPEED_DEFAULTS = {
        "motorway": 27.78,       # 100 km/h
        "trunk": 22.22,          # 80 km/h
        "primary": 16.67,        # 60 km/h
        "secondary": 13.89,      # 50 km/h
        "tertiary": 11.11,       # 40 km/h
        "motorway_link": 16.67,  # 60 km/h
        "trunk_link": 13.89,     # 50 km/h
        "primary_link": 11.11,   # 40 km/h
    }

    @classmethod
    def load_corridor(
        cls,
        pbf_path: str = "data/vietnam-261108.osm.pbf",
        cache_json_path: str = "data/hanoi_pbf_corridor.json",
        bbox: Optional[dict] = None,
        force_rebuild: bool = False
    ) -> Tuple[EdgeExpandedRouter, List[POI], Destination]:
        """
        Loads corridor from cached JSON if available, or extracts directly from OSM PBF.
        """
        if not force_rebuild and os.path.exists(cache_json_path):
            logger.info(f"Loading cached real corridor from {cache_json_path}")
            from services.osm_importer import OSMImporter
            return OSMImporter.load_from_json_file(cache_json_path)

        if not os.path.exists(pbf_path):
            raise FileNotFoundError(f"OSM PBF file not found at: {pbf_path}")

        bbox = bbox or DEFAULT_HANOI_BBOX
        logger.info(f"Extracting real geographic corridor from {pbf_path} for bbox: {bbox}")

        try:
            import osmium
        except ImportError:
            raise ImportError("pyosmium is required to parse .osm.pbf files. Install with: pip install osmium")

        class _ExtractHandler(osmium.SimpleHandler):
            def __init__(self, bbox_bounds):
                super().__init__()
                self.b = bbox_bounds
                self.nodes_in_scope: Dict[int, Tuple[float, float, dict]] = {}
                self.ways_in_scope: List[dict] = []
                self.pois_in_scope: List[dict] = []

            def node(self, n):
                if not (self.b["lat_min"] <= n.location.lat <= self.b["lat_max"] and
                        self.b["lon_min"] <= n.location.lon <= self.b["lon_max"]):
                    return

                tags = {t.k: t.v for t in n.tags}
                if "amenity" in tags and tags["amenity"] in OSMPBFLoader.CATEGORY_MAPPING:
                    self.pois_in_scope.append({
                        "id": n.id,
                        "lat": n.location.lat,
                        "lon": n.location.lon,
                        "tags": tags
                    })

            def way(self, w):
                tags = {t.k: t.v for t in w.tags}
                hw = tags.get("highway")
                if hw not in OSMPBFLoader.DRIVABLE_HIGHWAYS:
                    return

                # Check if any node in way falls in bbox
                coords = []
                in_bound = False
                for node_ref in w.nodes:
                    try:
                        lat, lon = node_ref.lat, node_ref.lon
                        if not in_bound and (self.b["lat_min"] <= lat <= self.b["lat_max"] and
                                             self.b["lon_min"] <= lon <= self.b["lon_max"]):
                            in_bound = True
                        coords.append((node_ref.ref, lat, lon))
                    except Exception:
                        continue

                if in_bound and len(coords) >= 2:
                    self.ways_in_scope.append({
                        "id": w.id,
                        "tags": tags,
                        "nodes": coords
                    })

        handler = _ExtractHandler(bbox)
        handler.apply_file(pbf_path, locations=True, idx="flex_mem")

        # Convert extracted elements into standardized OSM JSON format
        elements = []
        registered_node_ids = set()

        for w in handler.ways_in_scope:
            node_ids = []
            for ref, lat, lon in w["nodes"]:
                node_ids.append(ref)
                if ref not in registered_node_ids:
                    registered_node_ids.add(ref)
                    elements.append({
                        "type": "node",
                        "id": ref,
                        "lat": lat,
                        "lon": lon,
                        "tags": {}
                    })
            elements.append({
                "type": "way",
                "id": w["id"],
                "nodes": node_ids,
                "tags": w["tags"]
            })

        for p in handler.pois_in_scope:
            elements.append({
                "type": "node",
                "id": p["id"],
                "lat": p["lat"],
                "lon": p["lon"],
                "tags": p["tags"]
            })

        osm_export = {
            "version": 0.6,
            "generator": f"OSMPBFLoader from {pbf_path}",
            "elements": elements
        }

        # Save to cache JSON
        os.makedirs(os.path.dirname(os.path.abspath(cache_json_path)), exist_ok=True)
        with open(cache_json_path, "w", encoding="utf-8") as f:
            json.dump(osm_export, f)
        logger.info(f"Saved {len(elements)} elements to {cache_json_path}")

        from services.osm_importer import OSMImporter
        return OSMImporter.parse_osm_data(osm_export)
