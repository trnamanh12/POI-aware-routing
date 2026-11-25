import pytest
from fastapi.testclient import TestClient

from data.sample_hanoi_network import create_hanoi_network
from main import app, create_app
from services.osm_pbf_loader import OSMPBFLoader


@pytest.fixture
def client():
    router, pois, dest = create_hanoi_network()
    test_app = create_app(
        router=router,
        poi_database=pois,
        default_destination=dest,
        max_snap_distance_m=1500.0,
    )
    return TestClient(test_app)


def test_api_root(client):
    res = client.get("/")
    assert res.status_code == 200
    data = res.json()
    assert data["destination_integrity_enforced"] is True
    assert data["network_mode"] == "osm"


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
    res = client.get("/api/v1/map/network")
    assert res.status_code == 200
    data = res.json()
    assert len(data["edges"]) > 0
    assert len(data["pois"]) > 0
    assert data["destination"]["name"] == "VinUniversity"
    assert data["default_origin"]["coordinate"] is not None
    assert data["coverage_bbox"] is not None
    assert data["max_snap_distance_m"] == 1500.0

    bad_bbox = client.get("/api/v1/map/network?bbox=bad")
    assert bad_bbox.status_code == 422


def test_route_plan_fail_loud_out_of_coverage(client):
    res = client.post(
        "/api/v1/route/plan",
        json={
            "start_coordinate": {"latitude": 16.0544, "longitude": 108.2022},  # Da Nang
            "destination_coordinate": {"latitude": 20.98560, "longitude": 105.94500},
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "OUT_OF_COVERAGE"
    assert data["error_code"] == "ORIGIN_OUT_OF_COVERAGE"
    assert data["coordinates"] == []
    assert data["edge_ids"] == []


def test_real_osm_app_endpoints_and_fail_loud_503(monkeypatch):
    osm_client = TestClient(app)

    net_res = osm_client.get("/api/v1/map/network")
    assert net_res.status_code == 200
    net_data = net_res.json()
    assert net_data["total_edges"] > 600
    assert net_data["returned_edges"] > 600

    # In-coverage route across Greater Hanoi (Hoan Kiem -> VinUni)
    ok_route = osm_client.post(
        "/api/v1/route/plan",
        json={
            "start_coordinate": {"latitude": 21.0307, "longitude": 105.8540},
            "destination_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
        },
    )
    assert ok_route.status_code == 200
    ok_data = ok_route.json()
    assert ok_data["status"] == "SUCCESS"
    assert len(ok_data["coordinates"]) > 2

    # Out-of-coverage Da Nang fails loudly without straight-line fallback
    bad_route = osm_client.post(
        "/api/v1/route/plan",
        json={
            "start_coordinate": {"latitude": 16.0544, "longitude": 108.2022},
            "destination_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
        },
    )
    assert bad_route.status_code == 200
    assert bad_route.json()["status"] == "OUT_OF_COVERAGE"
    assert bad_route.json()["coordinates"] == []

    # Startup OSM load failure exposes HTTP 503 instead of falling back to sample
    def fail_load(*args, **kwargs):
        raise FileNotFoundError("Missing test OSM PBF")

    monkeypatch.setattr(OSMPBFLoader, "load_corridor", classmethod(fail_load))
    degraded_app = create_app()
    degraded_client = TestClient(degraded_app)
    assert degraded_client.get("/").json()["status"] == "DEGRADED"
    assert degraded_client.get("/api/v1/map/network").status_code == 503
    assert degraded_client.get("/api/v1/places/search?q=hanoi").status_code == 503
    assert degraded_client.post(
        "/api/v1/route/plan",
        json={
            "start_coordinate": {"latitude": 21.0307, "longitude": 105.8540},
            "destination_coordinate": {"latitude": 20.9856, "longitude": 105.9450},
        },
    ).status_code == 503


def test_api_canonical_ws_missed_waypoint_wire_contract(client):
    """T-11 / T-12: Canonical WS emits transient_state=MISSED_WAYPOINT_HANDLER & transition_event=MISSED_WAYPOINT_SKIPPED."""
    trip_id = "trip_ws_missed_wire_01"
    init_payload = {
        "trip_id": trip_id,
        "vehicle_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car",
        },
        "destination": {
            "place_id": "DEST_VINUNI_GIALAM",
            "name": "VinUniversity",
            "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500},
        },
        "query": {"text": "cây xăng Petrolimex", "category": "fuel"},
    }
    rec_res = client.post("/api/v1/recommend", json=init_payload)
    assert rec_res.status_code == 200
    assert rec_res.json()["status"] == "SUCCESS"

    with client.websocket_connect(f"/api/v1/trip/{trip_id}/ws") as websocket:
        ticks = [
            (21.01100, 105.82100, 100.0),
            (21.00850, 105.82100, 101.0),
            (21.00500, 105.82100, 102.0),
        ]
        last_msg = None
        for lat, lon, ts in ticks:
            websocket.send_json({
                "action": "TELEMETRY_UPDATE",
                "payload": {
                    "telemetry": {
                        "latitude": lat,
                        "longitude": lon,
                        "speed_mps": 16.67,
                        "heading_deg": 180.0,
                        "vehicle_profile": "car",
                        "timestamp": ts,
                    },
                    "resume_signal": False,
                },
            })
            last_msg = websocket.receive_json()

        assert last_msg is not None
        assert last_msg["type"] == "STATE_UPDATE"
        assert last_msg["trip_id"] == trip_id
        assert last_msg["state"] == "NAVIGATING_DIRECT"
        assert last_msg["transient_state"] == "MISSED_WAYPOINT_HANDLER"
        assert last_msg["transition_event"] == "MISSED_WAYPOINT_SKIPPED"
        assert last_msg["terminal_destination_intact"] is True
        assert last_msg["active_plan"] is not None
        assert "Skipped" in last_msg["notification"]


def test_api_waypoint_accept_and_cancel(client):
    """T-04 & T-13: REST /waypoint/cancel and /waypoint/accept endpoints."""
    trip_id = "trip_rest_ctrl_01"
    init_payload = {
        "trip_id": trip_id,
        "vehicle_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0,
            "vehicle_profile": "car",
        },
        "destination": {
            "place_id": "DEST_VINUNI_GIALAM",
            "name": "VinUniversity",
            "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500},
        },
        "query": {"text": "cây xăng Petrolimex", "category": "fuel"},
    }
    rec_res = client.post("/api/v1/recommend", json=init_payload)
    assert rec_res.status_code == 200
    rec_data = rec_res.json()
    assert rec_data["status"] == "SUCCESS"

    # Cancel active waypoint -> NAVIGATING_DIRECT
    cancel_res = client.post(f"/api/v1/trip/{trip_id}/waypoint/cancel")
    assert cancel_res.status_code == 200
    cancel_data = cancel_res.json()
    assert cancel_data["type"] == "STATE_UPDATE"
    assert cancel_data["state"] == "NAVIGATING_DIRECT"
    assert cancel_data["transition_event"] == "WAYPOINT_CANCELLED"
    assert cancel_data["terminal_destination_intact"] is True

    # Re-accept waypoint -> NAVIGATING_LEG_1
    accept_res = client.post(
        f"/api/v1/trip/{trip_id}/waypoint/accept",
        json={
            "selected_poi": rec_data["selected_poi"],
            "navigation_plan": rec_data["navigation_plan"],
            "diversion_coordinate": {"latitude": 21.01234, "longitude": 105.82115},
        },
    )
    assert accept_res.status_code == 200
    accept_data = accept_res.json()
    assert accept_data["type"] == "STATE_UPDATE"
    assert accept_data["state"] == "NAVIGATING_LEG_1"
    assert accept_data["transition_event"] == "WAYPOINT_ACCEPTED"
    assert accept_data["terminal_destination_intact"] is True
