import httpx
import pytest
from fastapi.testclient import TestClient

from main import app
from models.poi import DwellTimeProfile, OpeningHours, POI, POICategory
from models.telemetry import Coordinate
from services.place_search import CACHE_MAX_ENTRIES, PlaceSearchService


def _make_sample_poi(place_id: str, name: str, lat: float, lon: float) -> POI:
    coord = Coordinate(latitude=lat, longitude=lon)
    return POI(
        place_id=place_id,
        name=name,
        category=POICategory.FUEL,
        brand="Petrolimex",
        rating=4.5,
        polygon_centroid=coord,
        access_entry=coord,
        access_exit=coord,
        opening_hours=OpeningHours(is_24_7=True),
        dwell_time_profile=DwellTimeProfile.QUICK_STOP,
    )


@pytest.mark.anyio
async def test_local_osm_pois_match_without_diacritics():
    service = PlaceSearchService()
    pois = [
        _make_sample_poi("OSM_POI_1", "Cửa hàng xăng dầu Vĩnh Tuy", 21.01234, 105.82115),
        _make_sample_poi("OSM_POI_2", "Trạm xăng Cổ Linh", 21.0214, 105.901),
    ]

    def empty_remote(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"features": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(empty_remote)) as client:
        results = await service.search("vinh tuy", local_pois=pois, limit=5, http_client=client)
    assert len(results) == 1
    assert results[0].place_id == "OSM_POI_1"
    assert results[0].source == "corridor_poi"


@pytest.mark.anyio
async def test_photon_primary_and_dynamic_coverage_checker():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if "photon.komoot.io" in request.url.host:
            return httpx.Response(
                200,
                json={
                    "features": [
                        {
                            "geometry": {"coordinates": [105.8540, 21.0307]},
                            "properties": {
                                "osm_type": "R",
                                "osm_id": 9421131,
                                "name": "Quận Hoàn Kiếm",
                                "city": "Hà Nội",
                                "country": "Việt Nam",
                                "countrycode": "VN",
                            },
                        }
                    ]
                },
            )
        return httpx.Response(500)

    service = PlaceSearchService()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        # Strict coverage checker excludes Hoan Kiem
        tight_res = await service.search_with_meta(
            "Hoan Kiem",
            coverage_checker=lambda lat, lon: lon > 105.90,
            http_client=client,
            limit=6,
        )
        assert calls == ["photon.komoot.io"]
        assert tight_res.geocoder_status == "ok"
        assert tight_res.provider == "photon"
        assert tight_res.results[0].label == "Quận Hoàn Kiếm"
        assert tight_res.results[0].in_corridor is False

        # Cache hit re-evaluates coverage dynamically without repeating network request
        wide_res = await service.search_with_meta(
            "Hoan Kiem",
            coverage_checker=lambda lat, lon: 20.92 <= lat <= 21.12 and 105.72 <= lon <= 106.02,
            http_client=client,
            limit=6,
        )
        assert calls == ["photon.komoot.io"]
        assert wide_res.results[0].in_corridor is True


@pytest.mark.anyio
async def test_nominatim_fallback_when_photon_fails():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        if "photon.komoot.io" in request.url.host:
            return httpx.Response(503)
        return httpx.Response(
            200,
            json=[
                {
                    "place_id": 1001,
                    "lat": "21.0285",
                    "lon": "105.8048",
                    "name": "Số 54 Nguyễn Chí Thanh",
                    "display_name": "Số 54 Nguyễn Chí Thanh, Đống Đa, Hà Nội, Việt Nam",
                    "address": {
                        "road": "Nguyễn Chí Thanh",
                        "city_district": "Đống Đa",
                        "city": "Hà Nội",
                        "country": "Việt Nam",
                    },
                }
            ],
        )

    service = PlaceSearchService(nominatim_min_interval_sec=0.0)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        res = await service.search_with_meta("54 Nguyen Chi Thanh", http_client=client, limit=6)

    assert calls == ["photon.komoot.io", "nominatim.openstreetmap.org"]
    assert res.geocoder_status == "ok"
    assert res.provider == "nominatim"
    assert res.results[0].label == "Số 54 Nguyễn Chí Thanh"
    assert res.results[0].source == "nominatim"
    assert res.results[0].in_corridor is True


@pytest.mark.anyio
async def test_transient_geocoder_error_is_not_cached_and_reports_unavailable():
    attempt = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        attempt["count"] += 1
        if attempt["count"] <= 2:
            return httpx.Response(503)
        return httpx.Response(
            200,
            json={
                "features": [
                    {
                        "geometry": {"coordinates": [105.8540, 21.0307]},
                        "properties": {
                            "osm_type": "N",
                            "osm_id": 55,
                            "name": "Hồ Hoàn Kiếm",
                            "countrycode": "VN",
                        },
                    }
                ]
            },
        )

    service = PlaceSearchService(nominatim_min_interval_sec=0.0)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        first = await service.search_with_meta("Ho Hoan Kiem", http_client=client)
        assert first.geocoder_status == "unavailable"
        assert first.results == []

        # Must retry remotely (not negatively cached)
        second = await service.search_with_meta("Ho Hoan Kiem", http_client=client)
        assert second.geocoder_status == "ok"
        assert len(second.results) == 1
        assert second.results[0].label == "Hồ Hoàn Kiếm"


@pytest.mark.anyio
async def test_nominatim_429_triggers_circuit_breaker():
    nom_calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if "photon.komoot.io" in request.url.host:
            return httpx.Response(503)
        nom_calls["count"] += 1
        return httpx.Response(429, headers={"Retry-After": "15"})

    fake_now = {"t": 100.0}
    service = PlaceSearchService(
        nominatim_min_interval_sec=0.0,
        nominatim_backoff_sec=30.0,
        clock=lambda: fake_now["t"],
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        r1 = await service.search_with_meta("Cau Giay", http_client=client)
        assert r1.geocoder_status == "rate_limited"
        assert nom_calls["count"] == 1

        # Within 15s Retry-After window, Nominatim must NOT be called again
        fake_now["t"] = 105.0
        r2 = await service.search_with_meta("Ba Dinh", http_client=client)
        assert r2.geocoder_status == "rate_limited"
        assert nom_calls["count"] == 1


@pytest.mark.anyio
async def test_lru_cache_evicts_least_recently_used_entry():
    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params.get("q", "x")
        return httpx.Response(
            200,
            json={
                "features": [
                    {
                        "geometry": {"coordinates": [105.85, 21.03]},
                        "properties": {"osm_type": "N", "osm_id": hash(q) & 0xFFFF, "name": q, "countrycode": "VN"},
                    }
                ]
            },
        )

    fake_now = {"t": 1000.0}
    service = PlaceSearchService(clock=lambda: fake_now["t"])
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        for i in range(CACHE_MAX_ENTRIES):
            await service.search_with_meta(f"query_{i:03d}", http_client=client)
        # Touch query_000 so it becomes MRU; query_001 is now LRU
        await service.search_with_meta("query_000", http_client=client)
        # Inserting 129th query evicts query_001, NOT query_000
        await service.search_with_meta("query_extra", http_client=client)

    assert "query_000" in service._cache
    assert "query_001" not in service._cache
    assert "query_extra" in service._cache


def test_api_places_search_returns_osm_pois_on_empty_query():
    client = TestClient(app)
    res = client.get("/api/v1/places/search?q=")
    assert res.status_code == 200
    data = res.json()
    assert len(data["results"]) > 0
    assert data["geocoder_status"] == "local_only"
    assert all(r["source"] == "corridor_poi" for r in data["results"])
