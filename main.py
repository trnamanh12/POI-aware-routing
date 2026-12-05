from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    from dotenv import load_dotenv, find_dotenv
    _repo_root_env = Path(__file__).resolve().parent / ".env"
    if _repo_root_env.exists():
        load_dotenv(dotenv_path=_repo_root_env)
    else:
        load_dotenv(find_dotenv())
except ImportError:
    pass

import networkx as nx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from models.destination import Destination
from models.poi import POI, POICategory
from models.query import RecommendPOIRequest
from models.route import NavigationPlan, RecommendPOIResponse, SelectedPOI
from models.session import TransitionResult, TripSession
from models.telemetry import Coordinate, VehicleTelemetry
from services.assistant_dispatcher import AssistantDispatcher, AssistantDispatchRequest
from services.osm_pbf_loader import OSMPBFLoader
from services.place_search import PlaceSearchService
from services.recommendation_service import RecommendationService
from services.routing_engine import EdgeExpandedRouter, SnapOutOfBoundsError
from services.state_machine import TripStateMachine

logger = logging.getLogger(__name__)

DEFAULT_MAX_SNAP_DISTANCE_M = 500.0
DEFAULT_ORIGIN_CANDIDATE = Coordinate(latitude=21.02555, longitude=105.89535)
DEFAULT_DEST_CANDIDATE = Coordinate(latitude=20.98560, longitude=105.94500)


class PlanInitialRoutePayload(BaseModel):
    start_coordinate: Coordinate
    destination_coordinate: Coordinate
    start_heading_deg: Optional[float] = None


class TelemetryUpdatePayload(BaseModel):
    telemetry: VehicleTelemetry
    resume_signal: bool = False


class AcceptWaypointPayload(BaseModel):
    selected_poi: Optional[SelectedPOI] = None
    waypoint: Optional[POI] = None
    navigation_plan: NavigationPlan
    diversion_coordinate: Optional[Coordinate] = None
    diversion_node_id: Optional[str] = None


def _parse_bbox_param(raw_bbox: str) -> Dict[str, float]:
    parts = [p.strip() for p in raw_bbox.split(",")]
    if len(parts) != 4:
        raise HTTPException(
            status_code=422,
            detail="Invalid bbox format. Expected 'south,west,north,east'.",
        )
    try:
        south, west, north, east = (float(p) for p in parts)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail="Invalid bbox numeric coordinates.",
        ) from exc
    if south >= north or west >= east:
        raise HTTPException(
            status_code=422,
            detail="Invalid bbox bounds: south < north and west < east required.",
        )
    return {
        "lat_min": south,
        "lon_min": west,
        "lat_max": north,
        "lon_max": east,
    }


def _serialize_state_update(
    trip_id: str,
    session: TripSession,
    result: TransitionResult,
) -> Dict[str, Any]:
    return {
        "type": "STATE_UPDATE",
        "trip_id": trip_id,
        "state": result.state.value,
        "transient_state": result.transient_state.value if result.transient_state else None,
        "transition_event": result.transition_event.value if result.transition_event else None,
        "notification": result.notification,
        "terminal_destination_intact": session.verify_destination_integrity(),
        "active_plan": session.active_plan.model_dump() if session.active_plan else None,
    }


def create_app(
    router: Optional[EdgeExpandedRouter] = None,
    poi_database: Optional[List[POI]] = None,
    default_destination: Optional[Destination] = None,
    max_snap_distance_m: float = DEFAULT_MAX_SNAP_DISTANCE_M,
) -> FastAPI:
    """
    Application factory wired strictly to a single road network:
    - Production mode (no injected router): loads real Greater Hanoi OSM PBF/cache and fails loud (HTTP 503) if unavailable.
    - Test mode: accepts an injected EdgeExpandedRouter / POI list / Destination fixture.
    """
    application = FastAPI(
        title="Dynamic In-Route POI Recommendation & Multi-Leg Navigation System",
        description="Single Real OSM Flow with Fail-Loud Routing & Destination Integrity Verification",
        version="2.0.0",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    active_router: Optional[EdgeExpandedRouter] = router
    active_pois: List[POI] = list(poi_database) if poi_database is not None else []
    active_landmarks: List[Dict[str, Any]] = []
    active_dest: Optional[Destination] = default_destination
    startup_error: Optional[str] = None

    if active_router is None or poi_database is None or active_dest is None:
        try:
            loaded_router, loaded_pois, loaded_dest = OSMPBFLoader.load_corridor()
            loaded_router.build_expanded_graph()
            active_router = loaded_router
            active_pois = loaded_pois
            active_landmarks = OSMPBFLoader.load_landmarks()
            active_dest = loaded_dest
        except Exception as exc:
            startup_error = f"Không thể nạp mạng lưới đường bộ OSM: {exc}"
            logger.exception("Failed to initialize OSM road network: %s", exc)
            active_router = None
            active_pois = []
            active_dest = None
    else:
        if not active_router._is_built:
            active_router.build_expanded_graph()

    recommendation_service: Optional[RecommendationService] = (
        RecommendationService(
            router=active_router,
            poi_database=active_pois,
            h3_resolution=8,
            k_rings=3,
            max_snap_distance_m=max_snap_distance_m,
        )
        if active_router is not None
        else None
    )
    state_machine: Optional[TripStateMachine] = (
        TripStateMachine(router=active_router, max_snap_distance_m=max_snap_distance_m)
        if active_router is not None
        else None
    )
    place_search_service = PlaceSearchService()

    def _require_ready() -> tuple[EdgeExpandedRouter, List[POI], Destination, RecommendationService, TripStateMachine]:
        if (
            startup_error is not None
            or active_router is None
            or active_dest is None
            or recommendation_service is None
            or state_machine is None
        ):
            raise HTTPException(
                status_code=503,
                detail=startup_error or "Mạng lưới đường bộ OSM chưa sẵn sàng.",
            )
        return active_router, active_pois, active_dest, recommendation_service, state_machine

    def _resolve_default_endpoints(
        net_router: EdgeExpandedRouter,
        net_dest: Destination,
    ) -> tuple[Dict[str, Any], Dict[str, Any]]:
        if net_router.is_within_coverage(DEFAULT_ORIGIN_CANDIDATE, max_snap_distance_m):
            origin_coord = DEFAULT_ORIGIN_CANDIDATE
            origin_name = "Nút giao Vĩnh Tuy / Cổ Linh"
            origin_id = "OSM_ORIGIN_VINHTUY"
        else:
            first_node = next(iter(net_router.nodes.values()))
            origin_coord = first_node.coordinate
            origin_name = f"Điểm xuất phát ({first_node.node_id})"
            origin_id = first_node.node_id

        if (
            net_dest.place_id == "DEST_VINUNI_OSM"
            and net_router.is_within_coverage(DEFAULT_DEST_CANDIDATE, max_snap_distance_m)
        ):
            dest_snap = net_router.snap_to_nearest_node(DEFAULT_DEST_CANDIDATE)
            dest_payload = {
                "place_id": "DEST_OCEANPARK_MAIN",
                "name": "Đại học VinUniversity · Ocean Park",
                "access_coordinate": {
                    "latitude": DEFAULT_DEST_CANDIDATE.latitude,
                    "longitude": DEFAULT_DEST_CANDIDATE.longitude,
                },
                "access_node_id": dest_snap.entity_id,
            }
        else:
            dest_payload = {
                "place_id": net_dest.place_id,
                "name": net_dest.name,
                "access_coordinate": {
                    "latitude": net_dest.access_coordinate.latitude,
                    "longitude": net_dest.access_coordinate.longitude,
                },
                "access_node_id": net_dest.access_node_id,
            }

        origin_payload = {
            "place_id": origin_id,
            "name": origin_name,
            "coordinate": {
                "latitude": origin_coord.latitude,
                "longitude": origin_coord.longitude,
            },
        }
        return origin_payload, dest_payload

    @application.get("/")
    def read_root():
        return {
            "system": "Dynamic In-Route POI Recommendation & Multi-Leg Navigation",
            "status": "OPERATIONAL" if startup_error is None and active_router is not None else "DEGRADED",
            "network_mode": "osm",
            "destination_integrity_enforced": True,
            "visualizer_url": "/map",
            "error": startup_error,
        }

    @application.get("/map", response_class=HTMLResponse)
    def get_map_visualizer():
        """Renders the interactive Leaflet-based Web Map Visualizer for in-cabin testing."""
        html_file = os.path.join(os.path.dirname(__file__), "web", "index.html")
        if os.path.exists(html_file):
            with open(html_file, "r", encoding="utf-8") as f:
                return HTMLResponse(content=f.read())
        return HTMLResponse("<h3>Visualizer template not found.</h3>", status_code=404)

    @application.get("/api/v1/places/search")
    async def search_places(q: str = "", limit: int = 8):
        """
        Searches real OSM POIs first, then queries rate-limited Photon/Nominatim geocoders.
        Evaluates in_corridor directly against the active road network geometry.
        """
        net_router, net_pois, _, _, _ = _require_ready()
        clamped_limit = max(1, min(limit, 15))

        def coverage_checker(lat: float, lon: float) -> bool:
            return net_router.is_within_coverage(
                Coordinate(latitude=lat, longitude=lon),
                max_snap_distance_m,
            )

        search_res = await place_search_service.search_with_meta(
            q,
            local_pois=net_pois,
            local_landmarks=active_landmarks,
            coverage_checker=coverage_checker,
            limit=clamped_limit,
        )
        return {
            "query": q,
            "results": [item.to_dict() for item in search_res.results],
            "geocoder_status": search_res.geocoder_status,
            "geocoder_provider": search_res.provider,
            "error_detail": search_res.error_detail,
        }

    @application.get("/api/v1/map/network")
    def get_map_network(max_edges: int = 4000, bbox: Optional[str] = None):
        """
        Returns deduplicated road edges, real POIs, coverage bounds, and canonical default endpoints.
        """
        net_router, net_pois, net_dest, _, _ = _require_ready()
        clamped_max_edges = max(1, min(max_edges, 10000))
        filter_bbox = _parse_bbox_param(bbox) if bbox else None

        deduped: List[tuple[str, Any]] = []
        seen_pairs: set[tuple[str, str]] = set()
        for e_id, e in net_router.edges.items():
            pair_key = (min(e.from_node, e.to_node), max(e.from_node, e.to_node))
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)

            if filter_bbox is not None:
                u = net_router.nodes[e.from_node].coordinate
                v = net_router.nodes[e.to_node].coordinate
                u_in = (
                    filter_bbox["lat_min"] <= u.latitude <= filter_bbox["lat_max"]
                    and filter_bbox["lon_min"] <= u.longitude <= filter_bbox["lon_max"]
                )
                v_in = (
                    filter_bbox["lat_min"] <= v.latitude <= filter_bbox["lat_max"]
                    and filter_bbox["lon_min"] <= v.longitude <= filter_bbox["lon_max"]
                )
                if not (u_in or v_in):
                    continue

            deduped.append((e_id, e))

        total_edges = len(deduped)
        edges_truncated = total_edges > clamped_max_edges
        if edges_truncated:
            deduped.sort(key=lambda item: (-item[1].speed_limit_mps, -item[1].distance_m, item[0]))
            selected_edges = deduped[:clamped_max_edges]
        else:
            selected_edges = deduped

        edges_payload = []
        for e_id, e in selected_edges:
            u = net_router.nodes[e.from_node].coordinate
            v = net_router.nodes[e.to_node].coordinate
            edges_payload.append({
                "edge_id": e_id,
                "from_node": e.from_node,
                "to_node": e.to_node,
                "distance_m": round(e.distance_m, 1),
                "bearing_deg": round(e.bearing_deg, 1),
                "is_median_divided": e.is_median_divided,
                "polyline": [
                    {"latitude": u.latitude, "longitude": u.longitude},
                    {"latitude": v.latitude, "longitude": v.longitude},
                ],
            })

        pois_payload = [
            {
                "place_id": p.place_id,
                "name": p.name,
                "category": p.category.value,
                "brand": p.brand,
                "rating": p.rating,
                "access_entry": {
                    "latitude": p.access_entry.latitude,
                    "longitude": p.access_entry.longitude,
                },
            }
            for p in net_pois
        ]

        origin_payload, dest_payload = _resolve_default_endpoints(net_router, net_dest)
        return {
            "edges": edges_payload,
            "pois": pois_payload,
            "default_origin": origin_payload,
            "destination": dest_payload,
            "default_telemetry": {
                "latitude": origin_payload["coordinate"]["latitude"],
                "longitude": origin_payload["coordinate"]["longitude"],
                "speed_mps": 16.67,
                "heading_deg": 80.0,
            },
            "coverage_bbox": net_router.get_bounds(),
            "max_snap_distance_m": max_snap_distance_m,
            "total_edges": total_edges,
            "returned_edges": len(edges_payload),
            "edges_truncated": edges_truncated,
        }

    @application.post("/api/v1/route/plan")
    def plan_initial_route(payload: PlanInitialRoutePayload):
        """
        Computes optimal turn-penalty-aware route between arbitrary S -> D on the active road network.
        Fail-loud: returns OUT_OF_COVERAGE or NO_PATH without fabricating straight-line fallback geometry.
        """
        net_router, _, _, _, _ = _require_ready()

        try:
            result = net_router.plan_route_detailed(
                start_coord=payload.start_coordinate,
                dest_coord=payload.destination_coordinate,
                start_heading=payload.start_heading_deg,
                max_snap_distance_m=max_snap_distance_m,
            )
            return {
                "status": "SUCCESS",
                "edge_ids": result.edge_ids,
                "duration_sec": result.duration_sec,
                "distance_meters": result.distance_meters,
                "coordinates": [
                    {"latitude": c.latitude, "longitude": c.longitude}
                    for c in result.coordinates
                ],
                "start_snap_distance_m": result.start_snap.snap_distance_m,
                "dest_snap_distance_m": result.dest_snap.snap_distance_m,
                "snapped_start": {
                    "latitude": result.start_snap.snapped_coordinate.latitude,
                    "longitude": result.start_snap.snapped_coordinate.longitude,
                },
                "snapped_destination": {
                    "latitude": result.dest_snap.snapped_coordinate.latitude,
                    "longitude": result.dest_snap.snapped_coordinate.longitude,
                },
                "max_snap_distance_m": max_snap_distance_m,
            }
        except SnapOutOfBoundsError as exc:
            start_snap_dist = (
                exc.snap_distance_m
                if exc.role == "origin"
                else net_router.snap_to_nearest_edge(
                    payload.start_coordinate,
                    payload.start_heading_deg,
                ).snap_distance_m
            )
            dest_snap_dist = (
                exc.snap_distance_m
                if exc.role == "destination"
                else net_router.snap_to_nearest_node(payload.destination_coordinate).snap_distance_m
            )
            role_label = "Điểm xuất phát (S)" if exc.role == "origin" else "Điểm đích (D)"
            error_code = (
                "ORIGIN_OUT_OF_COVERAGE" if exc.role == "origin" else "DESTINATION_OUT_OF_COVERAGE"
            )
            logger.warning("Route plan rejected (%s): %s", error_code, exc)
            return {
                "status": "OUT_OF_COVERAGE",
                "error_code": error_code,
                "detail": (
                    f"{role_label} cách mạng lưới đường khả dụng "
                    f"{exc.snap_distance_m:.0f}m (giới hạn {max_snap_distance_m:.0f}m)."
                ),
                "edge_ids": [],
                "duration_sec": 0.0,
                "distance_meters": 0.0,
                "coordinates": [],
                "start_snap_distance_m": round(start_snap_dist, 1),
                "dest_snap_distance_m": round(dest_snap_dist, 1),
                "max_snap_distance_m": max_snap_distance_m,
            }
        except (nx.NetworkXNoPath, nx.NodeNotFound, ValueError) as exc:
            start_snap_dist = net_router.snap_to_nearest_edge(
                payload.start_coordinate,
                payload.start_heading_deg,
            ).snap_distance_m
            dest_snap_dist = net_router.snap_to_nearest_node(
                payload.destination_coordinate
            ).snap_distance_m
            logger.warning("Route plan failed (NO_PATH): %s", exc)
            return {
                "status": "NO_PATH",
                "error_code": "DISCONNECTED_ROAD_GRAPH",
                "detail": "Không tìm thấy lộ trình hợp lệ theo chiều lưu thông từ S tới D.",
                "edge_ids": [],
                "duration_sec": 0.0,
                "distance_meters": 0.0,
                "coordinates": [],
                "start_snap_distance_m": round(start_snap_dist, 1),
                "dest_snap_distance_m": round(dest_snap_dist, 1),
                "max_snap_distance_m": max_snap_distance_m,
            }

    @application.post("/api/v1/recommend", response_model=RecommendPOIResponse)
    def recommend_poi(request: RecommendPOIRequest):
        """
        Evaluates candidate POIs using kinematic constraints, corridor filtering,
        two-leg detour costing with turn penalties, and multi-criteria utility ranking.
        """
        _, net_pois, _, active_rec, active_sm = _require_ready()
        response = active_rec.recommend(request)

        if (
            request.trip_id not in active_sm.sessions
            and response.status == "SUCCESS"
            and response.selected_poi
            and response.navigation_plan
        ):
            active_poi = next(
                (p for p in net_pois if p.place_id == response.selected_poi.place_id),
                None,
            )
            active_sm.get_or_create_session(
                trip_id=request.trip_id,
                destination=request.destination,
                active_plan=response.navigation_plan,
                waypoint=active_poi,
                diversion_coord=request.vehicle_telemetry.coordinate,
            )

        return response

    @application.post("/api/v1/assistant/dispatch")
    async def dispatch_assistant_command(payload: AssistantDispatchRequest):
        """
        Intent-aware assistant command router: handles A->B route requests,
        mid-route POI recommendations, disambiguation, and explicit clarification.
        """
        net_router, net_pois, _, active_rec, active_sm = _require_ready()
        dispatcher = AssistantDispatcher(
            router=net_router,
            pois=net_pois,
            landmarks=active_landmarks,
            place_search=place_search_service,
            recommendation_service=active_rec,
            state_machine=active_sm,
            max_snap_distance_m=max_snap_distance_m,
        )
        return await dispatcher.dispatch(payload)

    def _resolve_poi_for_accept(
        net_pois: List[POI],
        payload: AcceptWaypointPayload,
    ) -> Optional[POI]:
        if payload.waypoint is not None:
            return payload.waypoint
        if payload.selected_poi is None:
            return None
        matched = next(
            (p for p in net_pois if p.place_id == payload.selected_poi.place_id),
            None,
        )
        if matched is not None:
            return matched
        return POI(
            place_id=payload.selected_poi.place_id,
            name=payload.selected_poi.name,
            category=POICategory.CONVENIENCE,
            rating=payload.selected_poi.rating,
            polygon_centroid=payload.selected_poi.access_entry,
            access_entry=payload.selected_poi.access_entry,
            access_exit=payload.selected_poi.access_exit,
        )

    @application.post("/api/v1/trip/{trip_id}/waypoint/accept")
    def accept_waypoint(trip_id: str, payload: AcceptWaypointPayload):
        """Accepts or replaces a waypoint on an active trip session (T-04, T-14, T-20)."""
        _, net_pois, _, _, active_sm = _require_ready()
        poi = _resolve_poi_for_accept(net_pois, payload)
        if poi is None:
            raise HTTPException(
                status_code=422,
                detail="Either selected_poi or waypoint must be provided.",
            )
        try:
            result = active_sm.accept_waypoint(
                trip_id=trip_id,
                waypoint=poi,
                active_plan=payload.navigation_plan,
                diversion_coord=payload.diversion_coordinate,
                diversion_node_id=payload.diversion_node_id,
            )
            session = active_sm.sessions[trip_id]
            return _serialize_state_update(trip_id, session, result)
        except KeyError:
            raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")
        except AssertionError as exc:
            raise HTTPException(status_code=500, detail=str(exc))

    @application.post("/api/v1/trip/{trip_id}/waypoint/cancel")
    def cancel_waypoint(trip_id: str):
        """Cancels the active waypoint from NAVIGATING_LEG_1 and reroutes directly to D (T-13)."""
        _, _, _, _, active_sm = _require_ready()
        try:
            result = active_sm.cancel_waypoint(trip_id)
            session = active_sm.sessions[trip_id]
            return _serialize_state_update(trip_id, session, result)
        except KeyError:
            raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")

    @application.post("/api/v1/trip/{trip_id}/telemetry")
    def update_telemetry(trip_id: str, payload: TelemetryUpdatePayload):
        """1Hz Telemetry stream endpoint."""
        _, _, _, _, active_sm = _require_ready()
        try:
            result = active_sm.process_telemetry(
                trip_id=trip_id,
                telemetry=payload.telemetry,
                resume_signal=payload.resume_signal,
            )
            session = active_sm.sessions[trip_id]
            return _serialize_state_update(trip_id, session, result)
        except KeyError:
            raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")

    @application.post("/api/v1/trip/{trip_id}/resume")
    def resume_waypoint(trip_id: str):
        """Explicit resume signal when paused at AT_WAYPOINT."""
        _, _, _, _, active_sm = _require_ready()
        try:
            new_state, msg = active_sm.resume_waypoint(trip_id)
            return {"trip_id": trip_id, "state": new_state, "message": msg}
        except KeyError:
            raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")

    @application.get("/api/v1/trip/{trip_id}/session")
    def get_session(trip_id: str):
        """Retrieves trip session state and validates terminal destination integrity."""
        _, _, _, _, active_sm = _require_ready()
        if trip_id not in active_sm.sessions:
            raise HTTPException(status_code=404, detail=f"Trip session {trip_id} not found.")
        session = active_sm.sessions[trip_id]
        return {
            "trip_id": session.trip_id,
            "state": session.state,
            "terminal_destination": session.terminal_destination,
            "terminal_destination_intact": session.verify_destination_integrity(),
            "active_waypoint": session.active_waypoint.name if session.active_waypoint else None,
            "notifications_log": session.notifications_log,
        }

    async def _handle_websocket_telemetry(websocket: WebSocket, trip_id: str) -> None:
        await websocket.accept()
        if startup_error is not None or state_machine is None:
            await websocket.send_json({
                "type": "ERROR",
                "trip_id": trip_id,
                "detail": startup_error or "Mạng lưới đường bộ OSM chưa sẵn sàng.",
            })
            await websocket.close(code=1013)
            return

        try:
            while True:
                data = await websocket.receive_json()
                if isinstance(data, dict) and "payload" in data and isinstance(data["payload"], dict):
                    frame_payload = data["payload"]
                else:
                    frame_payload = data if isinstance(data, dict) else {}

                telemetry_data = frame_payload.get("telemetry")
                resume = bool(frame_payload.get("resume_signal", False))

                if telemetry_data:
                    telemetry = VehicleTelemetry(**telemetry_data)
                    try:
                        result = state_machine.process_telemetry(
                            trip_id=trip_id,
                            telemetry=telemetry,
                            resume_signal=resume,
                        )
                        session = state_machine.sessions[trip_id]
                        await websocket.send_json(_serialize_state_update(trip_id, session, result))
                    except KeyError:
                        await websocket.send_json({
                            "type": "ERROR",
                            "trip_id": trip_id,
                            "detail": f"Trip session {trip_id} not found.",
                        })
        except WebSocketDisconnect:
            pass

    @application.websocket("/api/v1/trip/{trip_id}/ws")
    async def websocket_telemetry_canonical(websocket: WebSocket, trip_id: str):
        await _handle_websocket_telemetry(websocket, trip_id)

    @application.websocket("/ws/trip/{trip_id}")
    async def websocket_telemetry(websocket: WebSocket, trip_id: str):
        await _handle_websocket_telemetry(websocket, trip_id)

    return application


app = create_app()
