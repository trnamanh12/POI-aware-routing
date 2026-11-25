import httpx
import pytest
from fastapi.testclient import TestClient

from main import app
from services.place_search import PlaceSearchService


@pytest.mark.anyio
async def test_local_presets_match_without_diacritics():
    service = PlaceSearchService()
    results = await service.search("vinh tuy", limit=5)
    assert any(item.place_id == "S_VINHTUY" and item.source == "preset" for item in results)


@pytest.mark.anyio
async def test_photon_primary_and_nominatim_fallback():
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
        results = await service.search("Hoan Kiem", http_client=client, limit=6)

    assert calls == ["photon.komoot.io"]
    assert results[0].label == "Quận Hoàn Kiếm"
    assert results[0].source == "photon"
    assert results[0].in_corridor is True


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

    service = PlaceSearchService()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        results = await service.search("54 Nguyen Chi Thanh", http_client=client, limit=6)

    assert calls == ["photon.komoot.io", "nominatim.openstreetmap.org"]
    assert results[0].label == "Số 54 Nguyễn Chí Thanh"
    assert results[0].source == "nominatim"
    assert results[0].in_corridor is True


def test_api_places_search_returns_local_presets_on_empty_query():
    client = TestClient(app)
    res = client.get("/api/v1/places/search?q=&network_type=sample")
    assert res.status_code == 200
    data = res.json()
    assert len(data["results"]) >= 5
    assert any(r["place_id"] == "S_VINHTUY" for r in data["results"])
