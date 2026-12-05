from __future__ import annotations

import asyncio
from collections import OrderedDict
from dataclasses import dataclass, asdict, replace
import logging
import time
import unicodedata
from typing import Any, Callable, Dict, List, Literal, Optional, Sequence, Tuple

import httpx

from models.poi import POI
from services.osm_pbf_loader import DEFAULT_HANOI_BBOX

logger = logging.getLogger(__name__)

PHOTON_URL = "https://photon.komoot.io/api/"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

VIETNAM_BBOX = {
    "lat_min": 8.1,
    "lon_min": 102.1,
    "lat_max": 23.4,
    "lon_max": 109.5,
}

CACHE_TTL_SEC = 60.0
EMPTY_RESULT_TTL_SEC = 10.0
CACHE_MAX_ENTRIES = 128

PlaceSource = Literal["corridor_poi", "photon", "nominatim"]
GeocoderStatus = Literal["ok", "local_only", "rate_limited", "unavailable"]
GeocoderProvider = Literal["photon", "nominatim"]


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


@dataclass(frozen=True)
class PlaceSearchResult:
    results: List[PlaceCandidate]
    geocoder_status: GeocoderStatus
    provider: Optional[GeocoderProvider] = None
    error_detail: Optional[str] = None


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


_LANDMARK_CATEGORY_LABELS: Dict[str, str] = {
    "hospital": "Bệnh viện",
    "clinic": "Phòng khám",
    "university": "Đại học",
    "college": "Cao đẳng",
    "school": "Trường học",
    "bus_station": "Bến xe",
    "train_station": "Nhà ga",
}

_BILINGUAL_PLACE_ALIASES: Tuple[Tuple[str, str], ...] = (
    ("national hospital for tropical diseases", "benh vien benh nhiet doi trung uong"),
    ("national hospital of obstetrics and gynecology", "benh vien phu san trung uong"),
    ("bach mai hospital", "benh vien bach mai"),
    ("viet duc hospital", "benh vien huu nghi viet duc"),
    ("vinuniversity", "vinuniversity"),
    ("vinuni", "vinuniversity"),
    ("vinh tuy", "vinh tuy"),
    ("co linh", "co linh"),
)


def normalize_vi(text: str) -> str:
    replaced = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", replaced)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return " ".join(stripped.lower().split())


def is_in_corridor(lat: float, lon: float) -> bool:
    return (
        DEFAULT_HANOI_BBOX["lat_min"] <= lat <= DEFAULT_HANOI_BBOX["lat_max"]
        and DEFAULT_HANOI_BBOX["lon_min"] <= lon <= DEFAULT_HANOI_BBOX["lon_max"]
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


def _parse_retry_after(header_value: Optional[str], default_sec: float) -> float:
    if not header_value:
        return default_sec
    try:
        parsed = float(header_value.strip())
    except ValueError:
        return default_sec
    return max(5.0, min(120.0, parsed))


class PlaceSearchService:
    """
    Hybrid place search combining real OSM POIs with rate-limited, LRU-cached
    Photon and Nominatim geocoding. Surfaces geocoder outages and rate limits explicitly.
    """

    def __init__(
        self,
        *,
        nominatim_min_interval_sec: float = 1.1,
        nominatim_backoff_sec: float = 30.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._cache: OrderedDict[
            str,
            Tuple[float, float, List[PlaceCandidate], Optional[GeocoderProvider]],
        ] = OrderedDict()
        self._nominatim_min_interval_sec = nominatim_min_interval_sec
        self._nominatim_backoff_sec = nominatim_backoff_sec
        self._clock = clock
        self._nominatim_lock = asyncio.Lock()
        self._last_nominatim_ts: Optional[float] = None
        self._nominatim_blocked_until: float = 0.0
        self._photon_blocked_until: float = 0.0

    def _search_local(
        self,
        norm_query: str,
        local_pois: Sequence[POI],
        limit: int,
        coverage_fn: Callable[[float, float], bool],
    ) -> List[PlaceCandidate]:
        matches: List[PlaceCandidate] = []
        for poi in local_pois:
            cat_value = poi.category.value if hasattr(poi.category, "value") else str(poi.category)
            cat_label = _POI_CATEGORY_LABELS.get(cat_value, cat_value)
            subtitle = _join_unique_parts([cat_label, poi.brand, "OSM Hà Nội"])
            haystack = normalize_vi(f"{poi.name} {poi.brand or ''} {cat_label}")
            if not norm_query or norm_query in haystack:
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
                        in_corridor=coverage_fn(lat, lon),
                    )
                )
            if len(matches) >= limit:
                break

        return matches

    def _expand_query_variants(self, norm_query: str) -> List[str]:
        variants = [norm_query] if norm_query else []
        for en_alias, vi_alias in _BILINGUAL_PLACE_ALIASES:
            if en_alias in norm_query and vi_alias not in variants:
                variants.append(vi_alias)
            elif vi_alias in norm_query and en_alias not in variants:
                variants.append(en_alias)
        return variants

    def _search_landmarks(
        self,
        norm_query: str,
        local_landmarks: Sequence[Dict[str, Any]],
        limit: int,
        coverage_fn: Callable[[float, float], bool],
    ) -> List[PlaceCandidate]:
        if not norm_query or not local_landmarks:
            return []
        variants = self._expand_query_variants(norm_query)
        matches: List[PlaceCandidate] = []
        for lm in local_landmarks:
            name = str(lm.get("name") or "").strip()
            name_en = str(lm.get("name_en") or "").strip()
            if not name:
                continue
            haystack = normalize_vi(f"{name} {name_en}")
            if any(v in haystack for v in variants):
                lat = float(lm["lat"])
                lon = float(lm["lon"])
                cat = str(lm.get("category") or "landmark")
                cat_label = _LANDMARK_CATEGORY_LABELS.get(cat, "Địa điểm")
                matches.append(
                    PlaceCandidate(
                        place_id=str(lm.get("id") or f"OSM_LM_{len(matches)}"),
                        label=name,
                        subtitle=f"{cat_label} · OSM Hà Nội",
                        latitude=lat,
                        longitude=lon,
                        source="corridor_poi",
                        in_corridor=coverage_fn(lat, lon),
                    )
                )
            if len(matches) >= limit:
                break
        return matches

    async def _acquire_nominatim_slot(self) -> bool:
        async with self._nominatim_lock:
            now = self._clock()
            if now < self._nominatim_blocked_until:
                return False
            if self._last_nominatim_ts is not None:
                elapsed = now - self._last_nominatim_ts
                wait_sec = self._nominatim_min_interval_sec - elapsed
                if wait_sec > 0:
                    await asyncio.sleep(wait_sec)
            self._last_nominatim_ts = self._clock()
            return True

    async def _fetch_remote_geocoder(
        self,
        query: str,
        limit: int,
        http_client: Optional[httpx.AsyncClient],
    ) -> Tuple[List[PlaceCandidate], GeocoderStatus, Optional[GeocoderProvider], Optional[str]]:
        own_client = http_client is None
        client = http_client or httpx.AsyncClient(timeout=3.5)
        photon_error: Optional[str] = None
        try:
            if self._clock() >= self._photon_blocked_until:
                try:
                    resp = await client.get(
                        PHOTON_URL,
                        params={
                            "q": query,
                            "lat": 21.02,
                            "lon": 105.87,
                            "limit": limit,
                            "bbox": (
                                f"{VIETNAM_BBOX['lon_min']},{VIETNAM_BBOX['lat_min']},"
                                f"{VIETNAM_BBOX['lon_max']},{VIETNAM_BBOX['lat_max']}"
                            ),
                        },
                        headers={"User-Agent": "DirectionEvalCockpit/1.0 (+local-eval)"},
                    )
                    if resp.status_code == 200:
                        parsed = _parse_photon_features(resp.json())
                        if parsed:
                            return parsed, "ok", "photon", None
                        photon_error = None
                    else:
                        if resp.status_code in (403, 429):
                            self._photon_blocked_until = self._clock() + 120.0
                        photon_error = f"Photon HTTP {resp.status_code}"
                        logger.warning("Photon returned status %s for %r", resp.status_code, query)
                except (httpx.HTTPError, ValueError) as exc:
                    photon_error = f"Photon error: {exc}"
                    logger.warning("Photon geocoder lookup failed for %r: %s", query, exc)

            # Fallback to Nominatim under strict 1 req/s rate limit + 429 circuit breaker
            slot_acquired = await self._acquire_nominatim_slot()
            if not slot_acquired:
                return (
                    [],
                    "rate_limited",
                    None,
                    "Nominatim đang tạm giãn cách sau HTTP 429.",
                )

            try:
                resp = await client.get(
                    NOMINATIM_URL,
                    params={
                        "q": query,
                        "format": "jsonv2",
                        "countrycodes": "vn",
                        "addressdetails": 1,
                        "limit": limit,
                        "viewbox": (
                            f"{DEFAULT_HANOI_BBOX['lon_min']},{DEFAULT_HANOI_BBOX['lat_max']},"
                            f"{DEFAULT_HANOI_BBOX['lon_max']},{DEFAULT_HANOI_BBOX['lat_min']}"
                        ),
                    },
                    headers={"User-Agent": "DirectionEvalCockpit/1.0 (+local-eval)"},
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    if isinstance(payload, list):
                        return _parse_nominatim_items(payload), "ok", "nominatim", None
                    return [], "unavailable", None, "Nominatim trả về dữ liệu không hợp lệ."
                if resp.status_code == 429:
                    backoff = _parse_retry_after(
                        resp.headers.get("Retry-After"),
                        self._nominatim_backoff_sec,
                    )
                    self._nominatim_blocked_until = self._clock() + backoff
                    logger.warning(
                        "Nominatim HTTP 429 for %r; backing off for %.1fs",
                        query,
                        backoff,
                    )
                    return (
                        [],
                        "rate_limited",
                        None,
                        f"Nominatim giới hạn tốc độ (HTTP 429), tạm nghỉ {int(backoff)}s.",
                    )
                nom_err = f"Nominatim HTTP {resp.status_code}"
                logger.warning("Nominatim returned status %s for %r", resp.status_code, query)
                return [], "unavailable", None, photon_error or nom_err
            except (httpx.HTTPError, ValueError) as exc:
                logger.warning("Nominatim geocoder lookup failed for %r: %s", query, exc)
                return [], "unavailable", None, photon_error or f"Nominatim error: {exc}"
        finally:
            if own_client:
                await client.aclose()

    def _apply_coverage(
        self,
        candidates: Sequence[PlaceCandidate],
        coverage_fn: Callable[[float, float], bool],
    ) -> List[PlaceCandidate]:
        return [
            replace(c, in_corridor=coverage_fn(c.latitude, c.longitude))
            for c in candidates
        ]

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

    def _prune_and_insert_cache(
        self,
        key: str,
        now: float,
        ttl_sec: float,
        results: List[PlaceCandidate],
        provider: Optional[GeocoderProvider],
    ) -> None:
        expired_keys = [
            k for k, (ts, entry_ttl, _, _) in self._cache.items()
            if (now - ts) >= entry_ttl
        ]
        for k in expired_keys:
            del self._cache[k]

        while len(self._cache) >= CACHE_MAX_ENTRIES:
            self._cache.popitem(last=False)

        self._cache[key] = (now, ttl_sec, results, provider)
        self._cache.move_to_end(key)

    async def search_with_meta(
        self,
        query: str,
        *,
        local_pois: Sequence[POI] = (),
        local_landmarks: Sequence[Dict[str, Any]] = (),
        coverage_checker: Optional[Callable[[float, float], bool]] = None,
        limit: int = 8,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> PlaceSearchResult:
        coverage_fn = coverage_checker or is_in_corridor
        trimmed = query.strip()
        norm_query = normalize_vi(trimmed)
        local_poi_matches = self._search_local(norm_query, local_pois, limit, coverage_fn)
        local_landmark_matches = self._search_landmarks(norm_query, local_landmarks, limit, coverage_fn)
        local_matches = self._merge_and_dedupe(local_landmark_matches, local_poi_matches, limit)

        if len(trimmed) < 2 or len(local_matches) >= limit or (local_landmark_matches and len(local_matches) > 0):
            return PlaceSearchResult(
                results=local_matches[:limit],
                geocoder_status="local_only",
            )

        now = self._clock()
        cached = self._cache.get(norm_query)
        if cached and (now - cached[0]) < cached[1]:
            self._cache.move_to_end(norm_query)
            remote_raw = cached[2]
            provider = cached[3]
            geocoder_status: GeocoderStatus = "ok"
            error_detail = None
        else:
            if cached:
                del self._cache[norm_query]
            remote_raw, geocoder_status, provider, error_detail = (
                await self._fetch_remote_geocoder(trimmed, limit, http_client)
            )
            if geocoder_status == "ok":
                ttl = CACHE_TTL_SEC if remote_raw else EMPTY_RESULT_TTL_SEC
                self._prune_and_insert_cache(norm_query, now, ttl, remote_raw, provider)

        tagged_remote = self._apply_coverage(remote_raw, coverage_fn)
        merged = self._merge_and_dedupe(local_matches, tagged_remote, limit)
        return PlaceSearchResult(
            results=merged,
            geocoder_status=geocoder_status,
            provider=provider,
            error_detail=error_detail,
        )

    async def search(
        self,
        query: str,
        *,
        local_pois: Sequence[POI] = (),
        local_landmarks: Sequence[Dict[str, Any]] = (),
        coverage_checker: Optional[Callable[[float, float], bool]] = None,
        limit: int = 8,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> List[PlaceCandidate]:
        response = await self.search_with_meta(
            query,
            local_pois=local_pois,
            local_landmarks=local_landmarks,
            coverage_checker=coverage_checker,
            limit=limit,
            http_client=http_client,
        )
        return response.results
