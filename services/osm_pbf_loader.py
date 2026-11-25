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

# Default Greater Hanoi Bounding Box (Inner Hanoi, Long Bien, Gia Lam, Ocean Park, Ecopark)
DEFAULT_HANOI_BBOX = {
    "lat_min": 20.92,
    "lon_min": 105.72,
    "lat_max": 21.12,
    "lon_max": 106.02,
}

CACHE_SCHEMA_VERSION = 2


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
    def get_default_bbox(cls) -> Dict[str, float]:
        """
        Resolves the active OSM extraction bounding box from OSM_CORRIDOR_BBOX
        ('lat_min,lon_min,lat_max,lon_max') or falls back to DEFAULT_HANOI_BBOX.
        """
        raw_env = os.environ.get("OSM_CORRIDOR_BBOX", "").strip()
        if not raw_env:
            return dict(DEFAULT_HANOI_BBOX)

        parts = [p.strip() for p in raw_env.split(",")]
        if len(parts) != 4:
            raise ValueError(
                f"Invalid OSM_CORRIDOR_BBOX '{raw_env}': expected 'lat_min,lon_min,lat_max,lon_max'."
            )
        lat_min, lon_min, lat_max, lon_max = (float(p) for p in parts)
        if lat_min >= lat_max or lon_min >= lon_max:
            raise ValueError(
                f"Invalid OSM_CORRIDOR_BBOX '{raw_env}': min bounds must be strictly less than max bounds."
            )
        return {
            "lat_min": lat_min,
            "lon_min": lon_min,
            "lat_max": lat_max,
            "lon_max": lon_max,
        }

    @classmethod
    def _is_cache_valid(
        cls,
        cached_data: Dict[str, Any],
        target_bbox: Dict[str, float],
        pbf_path: str,
    ) -> Tuple[bool, str]:
        meta = cached_data.get("metadata")
        if not isinstance(meta, dict):
            return False, "missing cache metadata"
        if meta.get("schema_version") != CACHE_SCHEMA_VERSION:
            return False, f"schema_version mismatch ({meta.get('schema_version')} != {CACHE_SCHEMA_VERSION})"

        cached_bbox = meta.get("bbox")
        if not isinstance(cached_bbox, dict):
            return False, "missing metadata.bbox"
        for key in ("lat_min", "lon_min", "lat_max", "lon_max"):
            if key not in cached_bbox:
                return False, f"missing metadata.bbox.{key}"
            if abs(float(cached_bbox[key]) - float(target_bbox[key])) > 1e-6:
                return False, f"bbox mismatch on {key} ({cached_bbox[key]} != {target_bbox[key]})"

        if meta.get("drivable_highways") != sorted(cls.DRIVABLE_HIGHWAYS):
            return False, "drivable_highways filter changed"

        if os.path.exists(pbf_path):
            pbf_size = os.path.getsize(pbf_path)
            if meta.get("source_pbf_size") != pbf_size:
                return False, f"source PBF size changed ({meta.get('source_pbf_size')} != {pbf_size})"

        return True, "ok"

    @classmethod
    def load_corridor(
        cls,
        pbf_path: str = "data/vietnam-261108.osm.pbf",
        cache_json_path: str = "data/hanoi_pbf_corridor.json",
        bbox: Optional[dict] = None,
        force_rebuild: bool = False
    ) -> Tuple[EdgeExpandedRouter, List[POI], Destination]:
        """
        Loads corridor from bbox-validated cached JSON if current, or extracts atomically from OSM PBF.
        Fails loudly if cache is stale/corrupt and source PBF is unavailable.
        """
        target_bbox = {k: round(float(v), 6) for k, v in (bbox or cls.get_default_bbox()).items()}

        if not force_rebuild and os.path.exists(cache_json_path):
            with open(cache_json_path, "r", encoding="utf-8") as f:
                cached_data = json.load(f)
            valid, reason = cls._is_cache_valid(cached_data, target_bbox, pbf_path)
            if valid:
                logger.info(f"Loading validated real OSM corridor from {cache_json_path}")
                from services.osm_importer import OSMImporter
                return OSMImporter.parse_osm_data(cached_data)

            logger.warning(f"Cached OSM JSON {cache_json_path} invalidated ({reason}); rebuilding from PBF.")

        if not os.path.exists(pbf_path):
            raise FileNotFoundError(
                f"OSM PBF file not found at '{pbf_path}' and no valid cache matched bbox {target_bbox}."
            )

        logger.info(f"Extracting real geographic corridor from {pbf_path} for bbox: {target_bbox}")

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

        handler = _ExtractHandler(target_bbox)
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
            "metadata": {
                "schema_version": CACHE_SCHEMA_VERSION,
                "bbox": target_bbox,
                "drivable_highways": sorted(cls.DRIVABLE_HIGHWAYS),
                "source_pbf_size": os.path.getsize(pbf_path),
            },
            "elements": elements
        }

        # Crash-safe atomic write to cache JSON
        abs_cache = os.path.abspath(cache_json_path)
        os.makedirs(os.path.dirname(abs_cache), exist_ok=True)
        tmp_cache_path = f"{abs_cache}.{os.getpid()}.tmp"
        try:
            with open(tmp_cache_path, "w", encoding="utf-8") as f:
                json.dump(osm_export, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_cache_path, abs_cache)
        finally:
            if os.path.exists(tmp_cache_path):
                os.remove(tmp_cache_path)
        logger.info(f"Saved {len(elements)} elements to {cache_json_path}")

        from services.osm_importer import OSMImporter
        return OSMImporter.parse_osm_data(osm_export)
