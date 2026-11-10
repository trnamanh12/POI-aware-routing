from __future__ import annotations
import time
from typing import Dict, Any, Optional
import os
import logging
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from models.query import RecommendPOIRequest, TextQuery
from models.route import RecommendPOIResponse
from models.telemetry import VehicleTelemetry, Coordinate
from models.session import TripState, TripSession
from data.sample_hanoi_network import create_hanoi_network
from services.recommendation_service import RecommendationService
from services.state_machine import TripStateMachine

logger = logging.getLogger(__name__)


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

_osm_data = None
_osm_recommender = None


def get_osm_resources():
    global _osm_data, _osm_recommender
    if _osm_data is None:
        from services.osm_pbf_loader import OSMPBFLoader
        osm_router, osm_pois, bbox = OSMPBFLoader.load_corridor()
        osm_router.build_expanded_graph()
        _osm_data = (osm_router, osm_pois, bbox)
        _osm_recommender = RecommendationService(
            router=osm_router,
            poi_database=osm_pois,
            h3_resolution=8,
            k_rings=3
        )
    return _osm_data[0], _osm_data[1], _osm_recommender


@app.get("/")
def read_root():
    return {
        "system": "Dynamic In-Route POI Recommendation & Multi-Leg Navigation",
        "status": "OPERATIONAL",
        "destination_integrity_enforced": True,
        "visualizer_url": "/map"
    }


@app.get("/map", response_class=HTMLResponse)
def get_map_visualizer():
    """
    Renders the interactive Leaflet-based Web Map Visualizer for in-cabin testing.
    """
    html_file = os.path.join(os.path.dirname(__file__), "web", "index.html")
    if os.path.exists(html_file):
        with open(html_file, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read())
    return HTMLResponse("<h3>Visualizer template not found.</h3>", status_code=404)


@app.get("/api/v1/map/network")
def get_map_network(network_type: str = "sample"):
    """
    Returns graph edges, candidate POIs, destination, and vehicle starting telemetry.
    Supports 'sample' (Hanoi Co Linh test corridor) and 'osm' (Real OSM PBF).
    """
    if network_type == "osm":
        try:
            osm_router, osm_pois, _ = get_osm_resources()
            edges_payload = []
            for e_id, e in list(osm_router.edges.items())[:600]:
                u = osm_router.nodes[e.from_node].coordinate
                v = osm_router.nodes[e.to_node].coordinate
                edges_payload.append({
                    "edge_id": e_id,
                    "from_node": e.from_node,
                    "to_node": e.to_node,
                    "distance_m": round(e.distance_m, 1),
                    "bearing_deg": round(e.bearing_deg, 1),
                    "is_median_divided": e.is_median_divided,
                    "polyline": [
                        {"latitude": u.latitude, "longitude": u.longitude},
                        {"latitude": v.latitude, "longitude": v.longitude}
                    ]
                })

            pois_payload = [
                {
                    "place_id": p.place_id,
                    "name": p.name,
                    "category": p.category.value,
                    "brand": p.brand,
                    "rating": p.rating,
                    "access_entry": {"latitude": p.access_entry.latitude, "longitude": p.access_entry.longitude}
                }
                for p in osm_pois
            ]

            return {
                "network_type": "osm",
                "edges": edges_payload,
                "pois": pois_payload,
                "destination": {
                    "place_id": "DEST_OCEANPARK_MAIN",
                    "name": "Đại đô thị Vinhomes Ocean Park 1",
                    "access_coordinate": {"latitude": 20.98560, "longitude": 105.94500}
                },
                "default_telemetry": {
                    "latitude": 21.01800,
                    "longitude": 105.86000,
                    "speed_mps": 16.67,
                    "heading_deg": 85.0
                }
            }
        except Exception as e:
            logger.warning(f"Failed to load OSM network, falling back to sample: {e}")

    # Default: Sample Hanoi corridor
    edges_payload = []
    for e_id, e in router.edges.items():
        u = router.nodes[e.from_node].coordinate
        v = router.nodes[e.to_node].coordinate
        edges_payload.append({
            "edge_id": e_id,
            "from_node": e.from_node,
            "to_node": e.to_node,
            "distance_m": round(e.distance_m, 1),
            "bearing_deg": round(e.bearing_deg, 1),
            "is_median_divided": e.is_median_divided,
            "polyline": [
                {"latitude": u.latitude, "longitude": u.longitude},
                {"latitude": v.latitude, "longitude": v.longitude}
            ]
        })

    pois_payload = [
        {
            "place_id": p.place_id,
            "name": p.name,
            "category": p.category.value,
            "brand": p.brand,
            "rating": p.rating,
            "access_entry": {"latitude": p.access_entry.latitude, "longitude": p.access_entry.longitude}
        }
        for p in poi_database
    ]

    return {
        "network_type": "sample",
        "edges": edges_payload,
        "pois": pois_payload,
        "destination": {
            "place_id": default_destination.place_id,
            "name": default_destination.name,
            "access_coordinate": {
                "latitude": default_destination.access_coordinate.latitude,
                "longitude": default_destination.access_coordinate.longitude
            }
        },
        "default_telemetry": {
            "latitude": 21.01234,
            "longitude": 105.82115,
            "speed_mps": 16.67,
            "heading_deg": 80.0
        }
    }


class PlanInitialRoutePayload(BaseModel):
    start_coordinate: Coordinate
    destination_coordinate: Coordinate
    start_heading_deg: Optional[float] = None
    network_type: str = "sample"


@app.post("/api/v1/route/plan")
def plan_initial_route(payload: PlanInitialRoutePayload):
    """
    Computes optimal turn-penalty-aware route directly between any arbitrary S -> D.
    Returns high-density coordinates along physical drivable edges for real-time animation.
    """
    if payload.network_type == "osm":
        active_router, _, _ = get_osm_resources()
    else:
        active_router = router

    try:
        edge_ids, duration_sec, distance_m, coords = active_router.plan_route_coords(
            start_coord=payload.start_coordinate,
            dest_coord=payload.destination_coordinate,
            start_heading=payload.start_heading_deg
        )
        return {
            "status": "SUCCESS",
            "edge_ids": edge_ids,
            "duration_sec": duration_sec,
            "distance_meters": distance_m,
            "coordinates": [{"latitude": c.latitude, "longitude": c.longitude} for c in coords]
        }
    except Exception as e:
        logger.error(f"Routing failed from S to D: {e}")
        # Fallback straight interpolation
        return {
            "status": "FALLBACK",
            "edge_ids": [],
            "duration_sec": payload.start_coordinate.haversine_distance_m(payload.destination_coordinate) / 15.0,
            "distance_meters": payload.start_coordinate.haversine_distance_m(payload.destination_coordinate),
            "coordinates": [
                {"latitude": payload.start_coordinate.latitude, "longitude": payload.start_coordinate.longitude},
                {"latitude": payload.destination_coordinate.latitude, "longitude": payload.destination_coordinate.longitude}
            ]
        }


@app.post("/api/v1/recommend", response_model=RecommendPOIResponse)
def recommend_poi(request: RecommendPOIRequest):
    """
    Evaluates candidate POIs using kinematic constraints, corridor filtering,
    two-leg detour costing with turn penalties, and multi-criteria utility ranking.
    Maintains destination integrity.
    """
    if "OSM" in request.trip_id.upper():
        _, current_pois, active_rec = get_osm_resources()
    else:
        current_pois = poi_database
        active_rec = recommendation_service

    response = active_rec.recommend(request)

    # Initialize trip session in state machine
    if response.status == "SUCCESS" and response.selected_poi and response.navigation_plan:
        active_poi = next((p for p in current_pois if p.place_id == response.selected_poi.place_id), None)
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
