from __future__ import annotations
import time
from typing import Dict, Any, Optional
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from models.query import RecommendPOIRequest, TextQuery
from models.route import RecommendPOIResponse
from models.telemetry import VehicleTelemetry
from models.session import TripState, TripSession
from data.sample_hanoi_network import create_hanoi_network
from services.recommendation_service import RecommendationService
from services.state_machine import TripStateMachine


app = FastAPI(
    title="Dynamic In-Route POI Recommendation & Multi-Leg Navigation System",
    description="Text-First Architecture with Destination Integrity Verification",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize core services with Hanoi sample network
router, poi_database, default_destination = create_hanoi_network()
recommendation_service = RecommendationService(router=router, poi_database=poi_database)
state_machine = TripStateMachine(router=router)


@app.get("/")
def read_root():
    return {
        "system": "Dynamic In-Route POI Recommendation & Multi-Leg Navigation",
        "status": "OPERATIONAL",
        "destination_integrity_enforced": True
    }


@app.post("/api/v1/recommend", response_model=RecommendPOIResponse)
def recommend_poi(request: RecommendPOIRequest):
    """
    Evaluates candidate POIs using kinematic constraints, corridor filtering,
    two-leg detour costing with turn penalties, and multi-criteria utility ranking.
    Maintains destination integrity.
    """
    response = recommendation_service.recommend(request)

    # Initialize trip session in state machine
    if response.status == "SUCCESS" and response.selected_poi and response.navigation_plan:
        active_poi = next((p for p in poi_database if p.place_id == response.selected_poi.place_id), None)
        state_machine.get_or_create_session(
            trip_id=request.trip_id,
            destination=request.destination,
            active_plan=response.navigation_plan,
            waypoint=active_poi,
            diversion_coord=request.vehicle_telemetry.coordinate
        )

    return response


class TelemetryUpdatePayload(BaseModel):
    telemetry: VehicleTelemetry
    resume_signal: bool = False


@app.post("/api/v1/trip/{trip_id}/telemetry")
def update_telemetry(trip_id: str, payload: TelemetryUpdatePayload):
    """
    1Hz Telemetry stream endpoint. Checks waypoint geofence, missed waypoint detection,
    and destination arrival.
    """
    try:
        new_state, notification = state_machine.update_telemetry(
            trip_id=trip_id,
            telemetry=payload.telemetry,
            resume_signal=payload.resume_signal
        )
        session = state_machine.sessions[trip_id]
        return {
            "trip_id": trip_id,
            "state": new_state,
            "notification": notification,
            "terminal_destination_intact": session.verify_destination_integrity(),
            "active_plan": session.active_plan
        }
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")


@app.post("/api/v1/trip/{trip_id}/resume")
def resume_waypoint(trip_id: str):
    """
    Explicit resume signal when paused at AT_WAYPOINT.
    """
    try:
        new_state, msg = state_machine.resume_waypoint(trip_id)
        return {"trip_id": trip_id, "state": new_state, "message": msg}
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")


@app.get("/api/v1/trip/{trip_id}/session")
def get_session(trip_id: str):
    """
    Retrieves trip session state and validates terminal destination integrity.
    """
    if trip_id not in state_machine.sessions:
        raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")
    session = state_machine.sessions[trip_id]
    return {
        "trip_id": session.trip_id,
        "state": session.state,
        "terminal_destination": session.terminal_destination,
        "terminal_destination_intact": session.verify_destination_integrity(),
        "active_waypoint": session.active_waypoint.name if session.active_waypoint else None,
        "notifications_log": session.notifications_log
    }


@app.websocket("/ws/trip/{trip_id}")
async def websocket_telemetry(websocket: WebSocket, trip_id: str):
    """
    WebSocket endpoint for real-time 1Hz GPS telemetry streaming and instant UI notification push.
    """
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()
            telemetry_data = data.get("telemetry")
            resume = data.get("resume_signal", False)

            if telemetry_data:
                telemetry = VehicleTelemetry(**telemetry_data)
                new_state, notification = state_machine.update_telemetry(
                    trip_id=trip_id,
                    telemetry=telemetry,
                    resume_signal=resume
                )
                session = state_machine.sessions.get(trip_id)
                await websocket.send_json({
                    "trip_id": trip_id,
                    "state": new_state,
                    "notification": notification,
                    "terminal_destination_intact": session.verify_destination_integrity() if session else True
                })
    except WebSocketDisconnect:
        pass
