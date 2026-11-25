from __future__ import annotations

import logging
import time
import unicodedata
from dataclasses import dataclass, asdict
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple

import httpx

from models.poi import POI

logger = logging.getLogger(__name__)

PHOTON_URL = "https://photon.komoot.io/api/"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

CORRIDOR_BBOX = {
    "lat_min": 20.95,
    "lon_min": 105.80,
    "lat_max": 21.08,
    "lon_max": 105.98,
}

VIETNAM_BBOX = {
    "lat_min": 8.1,
    "lon_min": 102.1,
    "lat_max": 23.4,
    "lon_max": 109.5,
}

CACHE_TTL_SEC = 60.0
CACHE_MAX_ENTRIES = 128

PlaceSource = Literal["preset", "corridor_poi", "photon", "nominatim"]


@dataclass(frozen=True)
class PlaceCandidate:
    place_id: str
    label: str
    subtitle: str
    latitude: float
    longitude: float
    source: PlaceSource
    in_corridor: bool

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


PRESET_PLACES: Tuple[PlaceCandidate, ...] = (
    PlaceCandidate(
        place_id="S_VINHTUY",
        label="Nút giao Vĩnh Tuy / Cổ Linh",
        subtitle="Điểm mẫu · Quận Long Biên, Hà Nội",
        latitude=21.01234,
        longitude=105.82115,
        source="preset",
        in_corridor=True,
    ),
    PlaceCandidate(
        place_id="S_AEON",
        label="Khu vực Aeon Mall Long Biên",
        subtitle="Điểm mẫu · Cổ Linh, Long Biên, Hà Nội",
        latitude=21.0205,
        longitude=105.89,
        source="preset",
        in_corridor=True,
    ),
    PlaceCandidate(
        place_id="S_COLINH_MID",
        label="Đường Cổ Linh (Trạm Petrolimex)",
        subtitle="Điểm mẫu · Long Biên, Hà Nội",
        latitude=21.0214,
        longitude=105.901,
        source="preset",
        in_corridor=True,
    ),
    PlaceCandidate(
        place_id="D_VINUNI",
        label="Đại học VinUniversity Ocean Park",
        subtitle="Đích mẫu · Gia Lâm, Hà Nội",
        latitude=20.9856,
        longitude=105.945,
        source="preset",
        in_corridor=True,
    ),
    PlaceCandidate(
        place_id="D_OCEANPARK_GATE",
        label="Cổng chào Vinhomes Ocean Park 1",
        subtitle="Đích mẫu · Gia Lâm, Hà Nội",
        latitude=20.995,
        longitude=105.938,
        source="preset",
        in_corridor=True,
    ),
)

_POI_CATEGORY_LABELS: Dict[str, str] = {
    "fuel": "Trạm xăng",
    "ev_charging": "Trạm sạc EV",
    "cafe": "Cà phê",
    "restaurant": "Nhà hàng",
    "atm": "ATM / Ngân hàng",
    "convenience": "Cửa hàng tiện lợi",
    "parking": "Bãi đỗ xe",
    "rest_area": "Điểm dừng nghỉ",
}


def normalize_vi(text: str) -> str:
    replaced = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", replaced)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return " ".join(stripped.lower().split())


def is_in_corridor(lat: float, lon: float) -> bool:
    return (
        CORRIDOR_BBOX["lat_min"] <= lat <= CORRIDOR_BBOX["lat_max"]
        and CORRIDOR_BBOX["lon_min"] <= lon <= CORRIDOR_BBOX["lon_max"]
    )


def _is_in_vietnam(lat: float, lon: float) -> bool:
    return (
        VIETNAM_BBOX["lat_min"] <= lat <= VIETNAM_BBOX["lat_max"]
        and VIETNAM_BBOX["lon_min"] <= lon <= VIETNAM_BBOX["lon_max"]
    )


def _join_unique_parts(parts: Sequence[Optional[str]]) -> str:
    seen: set[str] = set()
    cleaned: List[str] = []
    for raw in parts:
        if not raw:
            continue
        val = raw.strip()
        if not val:
            continue
        norm = normalize_vi(val)
        if norm not in seen:
            seen.add(norm)
            cleaned.append(val)
    return ", ".join(cleaned)


def _parse_photon_features(payload: Dict[str, Any]) -> List[PlaceCandidate]:
    results: List[PlaceCandidate] = []
    for idx, feature in enumerate(payload.get("features", [])):
        geometry = feature.get("geometry") or {}
        coords = geometry.get("coordinates") or []
        if len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        props = feature.get("properties") or {}
        countrycode = (props.get("countrycode") or "").upper()
        if countrycode and countrycode != "VN" and not _is_in_vietnam(lat, lon):
            continue

        street_line = " ".join(
            p for p in [props.get("housenumber"), props.get("street")] if p
        ).strip()
        label = (
            props.get("name")
            or street_line
            or props.get("district")
            or props.get("city")
            or props.get("county")
        )
        if not label:
            continue

        subtitle = _join_unique_parts([
            street_line if street_line != label else None,
            props.get("district") or props.get("locality"),
            props.get("city") or props.get("county") or props.get("state"),
            props.get("country"),
        ])
        osm_id = props.get("osm_id") or idx
        osm_type = props.get("osm_type") or "P"
        results.append(
            PlaceCandidate(
                place_id=f"PHOTON_{osm_type}_{osm_id}",
                label=label,
                subtitle=subtitle or f"{lat:.4f}, {lon:.4f}",
                latitude=lat,
                longitude=lon,
                source="photon",
                in_corridor=is_in_corridor(lat, lon),
            )
        )
    return results


def _parse_nominatim_items(items: List[Dict[str, Any]]) -> List[PlaceCandidate]:
    results: List[PlaceCandidate] = []
    for idx, item in enumerate(items):
        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
        except (KeyError, TypeError, ValueError):
            continue

        addr = item.get("address") or {}
        display_name = item.get("display_name") or ""
        first_segment = display_name.split(",")[0].strip() if display_name else ""
        label = (
            item.get("name")
            or addr.get("amenity")
            or addr.get("road")
            or first_segment
        )
        if not label:
            continue

        subtitle = _join_unique_parts([
            addr.get("road") if addr.get("road") != label else None,
            addr.get("suburb") or addr.get("quarter") or addr.get("city_district"),
            addr.get("city") or addr.get("town") or addr.get("state"),
            addr.get("country"),
        ])
        place_id = item.get("place_id") or idx
        results.append(
            PlaceCandidate(
                place_id=f"NOM_{place_id}",
                label=label,
                subtitle=subtitle or display_name or f"{lat:.4f}, {lon:.4f}",
                latitude=lat,
                longitude=lon,
                source="nominatim",
                in_corridor=is_in_corridor(lat, lon),
            )
        )
    return results


class PlaceSearchService:
    """
    Hybrid place search combining local corridor presets/POIs with live
    Photon and Nominatim geocoding fallback.
    """

    def __init__(self) -> None:
        self._cache: Dict[Tuple[str, str], Tuple[float, List[PlaceCandidate]]] = {}

    def _search_local(
        self,
        norm_query: str,
        local_pois: Sequence[POI],
        limit: int,
    ) -> List[PlaceCandidate]:
        matches: List[PlaceCandidate] = []
        for preset in PRESET_PLACES:
            haystack = normalize_vi(f"{preset.label} {preset.subtitle}")
            if not norm_query or norm_query in haystack:
                matches.append(preset)

        for poi in local_pois:
            cat_value = poi.category.value if hasattr(poi.category, "value") else str(poi.category)
            cat_label = _POI_CATEGORY_LABELS.get(cat_value, cat_value)
            subtitle = _join_unique_parts([cat_label, poi.brand, "Corridor Hà Nội"])
            haystack = normalize_vi(f"{poi.name} {poi.brand or ''} {cat_label}")
            if norm_query and norm_query in haystack:
                lat = poi.access_entry.latitude
                lon = poi.access_entry.longitude
                matches.append(
                    PlaceCandidate(
                        place_id=poi.place_id,
                        label=poi.name,
                        subtitle=subtitle,
                        latitude=lat,
                        longitude=lon,
                        source="corridor_poi",
                        in_corridor=is_in_corridor(lat, lon),
                    )
                )

        return matches[:limit]

    async def _fetch_remote_geocoder(
        self,
        query: str,
        limit: int,
        http_client: Optional[httpx.AsyncClient],
    ) -> List[PlaceCandidate]:
        own_client = http_client is None
        client = http_client or httpx.AsyncClient(timeout=3.5)
        try:
            try:
                resp = await client.get(
                    PHOTON_URL,
                    params={
                        "q": query,
                        "lat": 21.008,
                        "lon": 105.885,
                        "limit": limit,
                        "bbox": f"{VIETNAM_BBOX['lon_min']},{VIETNAM_BBOX['lat_min']},{VIETNAM_BBOX['lon_max']},{VIETNAM_BBOX['lat_max']}",
                    },
                )
                if resp.status_code == 200:
                    parsed = _parse_photon_features(resp.json())
                    if parsed:
                        return parsed
            except (httpx.HTTPError, ValueError) as exc:
                logger.warning("Photon geocoder lookup failed for %r: %s", query, exc)

            try:
                resp = await client.get(
                    NOMINATIM_URL,
                    params={
                        "q": query,
                        "format": "jsonv2",
                        "countrycodes": "vn",
                        "addressdetails": 1,
                        "limit": limit,
                        "viewbox": "105.75,21.12,106.02,20.92",
                    },
                    headers={"User-Agent": "DirectionEvalCockpit/1.0"},
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    if isinstance(payload, list):
                        return _parse_nominatim_items(payload)
            except (httpx.HTTPError, ValueError) as exc:
                logger.warning("Nominatim geocoder lookup failed for %r: %s", query, exc)

            return []
        finally:
            if own_client:
                await client.aclose()

    def _merge_and_dedupe(
        self,
        local_results: Sequence[PlaceCandidate],
        remote_results: Sequence[PlaceCandidate],
        limit: int,
    ) -> List[PlaceCandidate]:
        seen_coords: set[Tuple[float, float]] = set()
        seen_labels: set[str] = set()
        merged: List[PlaceCandidate] = []

        ordered_remote = sorted(
            remote_results,
            key=lambda item: (not item.in_corridor, 0),
        )

        for candidate in [*local_results, *ordered_remote]:
            coord_key = (round(candidate.latitude, 4), round(candidate.longitude, 4))
            label_key = normalize_vi(candidate.label)
            if coord_key in seen_coords or label_key in seen_labels:
                continue
            seen_coords.add(coord_key)
            seen_labels.add(label_key)
            merged.append(candidate)
            if len(merged) >= limit:
                break

        return merged

    async def search(
        self,
        query: str,
        *,
        network_type: str = "sample",
        local_pois: Sequence[POI] = (),
        limit: int = 8,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> List[PlaceCandidate]:
        trimmed = query.strip()
        norm_query = normalize_vi(trimmed)
        local_matches = self._search_local(norm_query, local_pois, limit)

        if len(trimmed) < 2 or len(local_matches) >= limit:
            return local_matches[:limit]

        cache_key = (network_type, norm_query)
        now = time.monotonic()
        cached = self._cache.get(cache_key)
        if cached and (now - cached[0]) < CACHE_TTL_SEC:
            remote_matches = cached[1]
        else:
            remote_matches = await self._fetch_remote_geocoder(trimmed, limit, http_client)
            if len(self._cache) >= CACHE_MAX_ENTRIES:
                self._cache.clear()
            self._cache[cache_key] = (now, remote_matches)

        return self._merge_and_dedupe(local_matches, remote_matches, limit)
