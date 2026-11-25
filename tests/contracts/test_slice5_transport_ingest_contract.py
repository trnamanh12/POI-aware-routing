"""
Slice 5 Behavioral Contract Suite: Query Parsing, Gemini Fallback & REST/WS Ingest.
Covers REQ-INGEST-001 through REQ-INGEST-005 bound to public seams.
"""
from fastapi.testclient import TestClient
import pytest

from models.poi import POICategory
from models.query import TextQuery, TripContext
from main import app
from services.query_parser import TextQueryParser
from services.gemini_parser import GeminiQueryParser


class TestDeterministicQueryParserContract:
    """REQ-INGEST-001: Bilingual NLU category, brand, context, and detour minute parsing."""

    def test_req_ingest_001_vietnamese_and_english_extraction(self):
        q_vn = TextQueryParser.parse(
            TextQuery(text="Tìm cây xăng Petrolimex đang vội dưới 5 phút")
        )
        assert q_vn.category == POICategory.FUEL
        assert "Petrolimex" in q_vn.preferred_brands
        assert q_vn.trip_context == TripContext.COMMUTE_RUSH_HOUR
        assert q_vn.max_acceptable_detour_sec == 300.0

        q_en = TextQueryParser.parse(
            TextQuery(text="Find a nice Starbucks coffee shop for leisure under 10 min")
        )
        assert q_en.category == POICategory.CAFE
        assert "Starbucks" in q_en.preferred_brands
        assert q_en.trip_context == TripContext.LEISURE_TRIP
        assert q_en.max_acceptable_detour_sec == 600.0


class TestGeminiParserResilienceContract:
    """REQ-INGEST-002: Offline fallback and API exception safety."""

    def test_req_ingest_002_missing_api_key_falls_back_to_deterministic_parser(self, monkeypatch):
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)
        monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
        parser = GeminiQueryParser(api_key="")
        assert parser.is_ai_enabled is False

        parsed = parser.parse(TextQuery(text="Tìm trạm sạc VinFast dưới 8 phút"))
        assert parsed.category == POICategory.EV_CHARGING
        assert "VinFast" in parsed.preferred_brands
        assert parsed.max_acceptable_detour_sec == 480.0


class TestAPITransportAndWebSocketContract:
    """REQ-INGEST-003, REQ-INGEST-004, REQ-INGEST-005: HTTP boundary validation & WS telemetry."""

    def test_req_ingest_003_accept_waypoint_rejects_missing_poi_with_422(self):
        client = TestClient(app)
        resp = client.post(
            "/api/v1/trip/NONEXISTENT/waypoint/accept",
            json={
                "navigation_plan": {
                    "total_duration_sec": 60.0,
                    "total_distance_meters": 500.0,
                    "legs": [],
                }
            },
        )
        assert resp.status_code == 422

    def test_req_ingest_004_unknown_session_returns_explicit_404(self):
        client = TestClient(app)
        r_sess = client.get("/api/v1/trip/UNKNOWN_SESSION_XYZ/session")
        assert r_sess.status_code == 404

        r_tel = client.post(
            "/api/v1/trip/UNKNOWN_SESSION_XYZ/telemetry",
            json={
                "telemetry": {
                    "latitude": 21.0,
                    "longitude": 105.8,
                    "speed_mps": 10.0,
                    "heading_deg": 90.0,
                }
            },
        )
        assert r_tel.status_code == 404

    def test_req_ingest_005_websocket_handles_wrapped_payload_and_unknown_trip_error(self):
        client = TestClient(app)

        # 1. Unknown session on WebSocket returns explicit ERROR JSON frame
        with client.websocket_connect("/api/v1/trip/WS_UNKNOWN_TRIP/ws") as ws:
            ws.send_json({
                "payload": {
                    "telemetry": {
                        "latitude": 21.0,
                        "longitude": 105.8,
                        "speed_mps": 10.0,
                        "heading_deg": 90.0,
                    }
                }
            })
            err_frame = ws.receive_json()
            assert err_frame["type"] == "ERROR"
            assert err_frame["trip_id"] == "WS_UNKNOWN_TRIP"

        # 2. Recommend creates session, then wrapped WS telemetry pushes STATE_UPDATE
        trip_id = "SLICE5_WS_CONTRACT_TRIP"
        rec = client.post(
            "/api/v1/recommend",
            json={
                "trip_id": trip_id,
                "vehicle_telemetry": {
                    "latitude": 21.01234,
                    "longitude": 105.82115,
                    "speed_mps": 14.0,
                    "heading_deg": 90.0,
                    "vehicle_profile": "car",
                },
                "destination": {
                    "place_id": "DEST_ECOPARK",
                    "name": "Ecopark",
                    "access_coordinate": {"latitude": 20.9600, "longitude": 105.9300},
                },
                "query": {"text": "cây xăng", "trip_context": "balanced"},
            },
        )
        assert rec.status_code == 200
        assert rec.json()["status"] == "SUCCESS"

        with client.websocket_connect(f"/api/v1/trip/{trip_id}/ws") as ws:
            ws.send_json({
                "payload": {
                    "telemetry": {
                        "latitude": 21.01234,
                        "longitude": 105.82200,
                        "speed_mps": 14.0,
                        "heading_deg": 90.0,
                        "timestamp": 5000.0,
                    },
                    "resume_signal": False,
                }
            })
            update = ws.receive_json()
            assert update["type"] == "STATE_UPDATE"
            assert update["trip_id"] == trip_id
            assert update["terminal_destination_intact"] is True
