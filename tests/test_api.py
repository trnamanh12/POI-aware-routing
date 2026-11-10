import pytest
from fastapi.testclient import TestClient
from main import app


@pytest.fixture
def client():
    return TestClient(app)


def test_api_root(client):
    res = client.get("/")
    assert res.status_code == 200
    data = res.json()
    assert data["destination_integrity_enforced"] is True


def test_api_recommend_endpoint(client):
    payload = {
        "trip_id": "trip_hn_8941",
        "vehicle_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car"
        },
        "destination": {
            "place_id": "DEST_VINUNI_GIALAM",
            "name": "VinUniversity",
            "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500}
        },
        "query": {
            "text": "tìm cây xăng Petrolimex tiện đường nhất",
            "category": "fuel",
            "preferred_brands": ["Petrolimex"],
            "max_acceptable_detour_sec": 600,
            "trip_context": "commute_rush_hour"
        }
    }

    res = client.post("/api/v1/recommend", json=payload)
    assert res.status_code == 200
    data = res.json()

    assert data["trip_id"] == "trip_hn_8941"
    assert data["status"] == "SUCCESS"
    assert data["selected_poi"] is not None
    assert "Petrolimex" in data["selected_poi"]["name"]
    assert data["navigation_plan"]["terminal_destination_intact"] is True
    assert len(data["navigation_plan"]["legs"]) == 2
    assert "VinUniversity" in data["text_notification"]


def test_api_telemetry_and_session(client):
    trip_id = "trip_api_test_01"
    init_payload = {
        "trip_id": trip_id,
        "vehicle_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car"
        },
        "destination": {
            "place_id": "DEST_VINUNI_GIALAM",
            "name": "VinUniversity",
            "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500}
        },
        "query": {
            "text": "tìm trạm xăng",
            "category": "fuel"
        }
    }
    res = client.post("/api/v1/recommend", json=init_payload)
    assert res.status_code == 200

    # Check session
    res_session = client.get(f"/api/v1/trip/{trip_id}/session")
    assert res_session.status_code == 200
    session_data = res_session.json()
    assert session_data["terminal_destination_intact"] is True

    # Send telemetry
    tel_payload = {
        "telemetry": {
            "latitude": 21.01800,
            "longitude": 105.86000,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car"
        },
        "resume_signal": False
    }
    res_tel = client.post(f"/api/v1/trip/{trip_id}/telemetry", json=tel_payload)
    assert res_tel.status_code == 200
    data = res_tel.json()
    assert data["terminal_destination_intact"] is True


def test_api_websocket_stream(client):
    trip_id = "trip_ws_test_01"
    init_payload = {
        "trip_id": trip_id,
        "vehicle_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car"
        },
        "destination": {
            "place_id": "DEST_VINUNI_GIALAM",
            "name": "VinUniversity",
            "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500}
        },
        "query": {
            "text": "cây xăng Petrolimex",
            "category": "fuel"
        }
    }
    client.post("/api/v1/recommend", json=init_payload)

    with client.websocket_connect(f"/ws/trip/{trip_id}") as websocket:
        websocket.send_json({
            "telemetry": {
                "latitude": 21.01800,
                "longitude": 105.86000,
                "speed_mps": 16.67,
                "heading_deg": 80.0,
                "vehicle_profile": "car"
            },
            "resume_signal": False
        })
        msg = websocket.receive_json()
        assert msg["trip_id"] == trip_id
        assert msg["terminal_destination_intact"] is True


def test_map_visualizer_endpoint(client):
    res = client.get("/map")
    assert res.status_code == 200
    assert "leaflet" in res.text.lower()
    assert "HỆ THỐNG ĐIỀU HƯỚNG & GỢI Ý ĐIỂM DỪNG THỜI GIAN THỰC" in res.text


def test_map_network_endpoint(client):
    res = client.get("/api/v1/map/network?network_type=sample")
    assert res.status_code == 200
    data = res.json()
    assert data["network_type"] == "sample"
    assert len(data["edges"]) > 0
    assert len(data["pois"]) > 0
    assert data["destination"]["name"] == "VinUniversity"

