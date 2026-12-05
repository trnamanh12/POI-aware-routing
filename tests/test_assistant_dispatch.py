import pytest
from fastapi.testclient import TestClient

from data.sample_hanoi_network import create_hanoi_network
from main import app, create_app
from services.assistant_dispatcher import AssistantCommandClassifier, AssistantIntent


def test_classifier_route_plan_en_and_vi():
    cmd_en = AssistantCommandClassifier.classify(
        "directions from National Hospital of Obstetrics and Gynecology to VinUniversity (Ocean Park)"
    )
    assert cmd_en.intent == AssistantIntent.ROUTE_PLAN
    assert cmd_en.origin_query == "National Hospital of Obstetrics and Gynecology"
    assert cmd_en.destination_query == "VinUniversity (Ocean Park)"

    cmd_vi = AssistantCommandClassifier.classify(
        "Chỉ đường từ Nút giao Vĩnh Tuy / Cổ Linh đến Bệnh viện Bệnh Nhiệt đới Trung ương"
    )
    assert cmd_vi.intent == AssistantIntent.ROUTE_PLAN
    assert cmd_vi.origin_query == "Nút giao Vĩnh Tuy / Cổ Linh"
    assert cmd_vi.destination_query == "Bệnh viện Bệnh Nhiệt đới Trung ương"

    cmd_to = AssistantCommandClassifier.classify("directions to VinUniversity")
    assert cmd_to.intent == AssistantIntent.ROUTE_PLAN
    assert cmd_to.origin_query is None
    assert cmd_to.destination_query == "VinUniversity"


def test_classifier_poi_and_no_silent_fuel_fallback():
    cmd_fuel = AssistantCommandClassifier.classify("tìm cây xăng Petrolimex tiện đường nhất")
    assert cmd_fuel.intent == AssistantIntent.POI_RECOMMEND
    assert cmd_fuel.poi_query is not None
    assert cmd_fuel.poi_query.category.value == "fuel"

    cmd_unknown = AssistantCommandClassifier.classify("gibberish xyz 123")
    assert cmd_unknown.intent == AssistantIntent.CLARIFICATION_REQUIRED


def test_assistant_dispatch_real_osm_route_and_poi():
    client = TestClient(app)

    # 1. Natural-language A->B route: Obstetrics Hospital -> VinUniversity
    res_route = client.post(
        "/api/v1/assistant/dispatch",
        json={
            "trip_id": "trip_dispatch_ab_01",
            "vehicle_telemetry": {
                "latitude": 21.02555,
                "longitude": 105.89535,
                "speed_mps": 0.0,
                "heading_deg": 80.0,
                "vehicle_profile": "car",
            },
            "current_origin": {"latitude": 21.02555, "longitude": 105.89535},
            "current_origin_name": "Nút giao Vĩnh Tuy / Cổ Linh",
            "destination": {
                "place_id": "DEST_OCEANPARK_MAIN",
                "name": "Đại học VinUniversity · Ocean Park",
                "access_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
            },
            "query_text": "directions from National Hospital of Obstetrics and Gynecology to VinUniversity",
        },
    )
    assert res_route.status_code == 200
    data_route = res_route.json()
    assert data_route["status"] == "ROUTE_PLANNED"
    assert data_route["intent"] == "ROUTE_PLAN"
    assert "Phụ sản" in data_route["resolved_origin"]["label"]
    assert "VinUni" in data_route["resolved_destination"]["label"]
    assert data_route["route_plan"]["distance_meters"] > 10000.0
    assert len(data_route["route_plan"]["coordinates"]) > 5

    # 2. Ambiguous multi-campus query -> DISAMBIGUATION_REQUIRED
    res_ambig = client.post(
        "/api/v1/assistant/dispatch",
        json={
            "trip_id": "trip_dispatch_ambig_01",
            "vehicle_telemetry": {
                "latitude": 21.02555,
                "longitude": 105.89535,
                "speed_mps": 0.0,
                "heading_deg": 80.0,
                "vehicle_profile": "car",
            },
            "current_origin": {"latitude": 21.02555, "longitude": 105.89535},
            "current_origin_name": "Nút giao Vĩnh Tuy / Cổ Linh",
            "destination": {
                "place_id": "DEST_OCEANPARK_MAIN",
                "name": "Đại học VinUniversity · Ocean Park",
                "access_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
            },
            "query_text": "directions to National Hospital for Tropical Diseases",
        },
    )
    assert res_ambig.status_code == 200
    data_ambig = res_ambig.json()
    assert data_ambig["status"] == "DISAMBIGUATION_REQUIRED"
    assert len(data_ambig["destination_candidates"]) >= 2

    # 3. Unrecognized gibberish -> CLARIFICATION_REQUIRED (no FUEL hijack)
    res_clarify = client.post(
        "/api/v1/assistant/dispatch",
        json={
            "trip_id": "trip_dispatch_clarify_01",
            "vehicle_telemetry": {
                "latitude": 21.02555,
                "longitude": 105.89535,
                "speed_mps": 0.0,
                "heading_deg": 80.0,
                "vehicle_profile": "car",
            },
            "destination": {
                "place_id": "DEST_OCEANPARK_MAIN",
                "name": "Đại học VinUniversity · Ocean Park",
                "access_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
            },
            "query_text": "gibberish xyz 123",
        },
    )
    assert res_clarify.status_code == 200
    assert res_clarify.json()["status"] == "CLARIFICATION_REQUIRED"


def test_assistant_dispatch_poi_recommend_sample_network():
    router, pois, dest = create_hanoi_network()
    test_app = create_app(
        router=router,
        poi_database=pois,
        default_destination=dest,
        max_snap_distance_m=1500.0,
    )
    client = TestClient(test_app)
    res = client.post(
        "/api/v1/assistant/dispatch",
        json={
            "trip_id": "trip_dispatch_poi_01",
            "vehicle_telemetry": {
                "latitude": 21.01234,
                "longitude": 105.82115,
                "speed_mps": 16.67,
                "heading_deg": 80.0,
                "vehicle_profile": "car",
            },
            "destination": {
                "place_id": dest.place_id,
                "name": dest.name,
                "access_coordinate": {
                    "latitude": dest.access_coordinate.latitude,
                    "longitude": dest.access_coordinate.longitude,
                },
            },
            "query_text": "tìm cây xăng Petrolimex tiện đường nhất",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "POI_RECOMMENDED"
    assert data["recommendation"]["status"] == "SUCCESS"
    assert "Petrolimex" in data["recommendation"]["selected_poi"]["name"]
