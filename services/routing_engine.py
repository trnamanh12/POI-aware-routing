from __future__ import annotations
from dataclasses import dataclass
import heapq
import math
from typing import Dict, List, Literal, Optional, Tuple, Set, Any
import networkx as nx
from models.telemetry import Coordinate, VehicleTelemetry
from models.poi import POI
from models.destination import Destination
from models.graph import GraphNode, DirectedEdge, TurnPenalty, TurnRestriction
from models.route import RouteLeg, NavigationPlan, LegType, RouteTarget


@dataclass(frozen=True)
class SnapResult:
    """Geometric result of snapping a coordinate to a graph node or directed edge."""
    entity_id: str
    snapped_coordinate: Coordinate
    snap_distance_m: float


@dataclass(frozen=True)
class RoutePlanResult:
    """Detailed point-to-point route result including snap offsets for origin and destination."""
    edge_ids: List[str]
    duration_sec: float
    distance_meters: float
    coordinates: List[Coordinate]
    start_snap: SnapResult
    dest_snap: SnapResult


class SnapOutOfBoundsError(ValueError):
    """Raised when a coordinate exceeds the maximum allowed snap distance from the road graph."""

    def __init__(
        self,
        role: Literal["origin", "destination", "point"],
        requested: Coordinate,
        nearest_id: str,
        snap_distance_m: float,
        max_snap_distance_m: float,
    ) -> None:
        self.role = role
        self.requested = requested
        self.nearest_id = nearest_id
        self.snap_distance_m = snap_distance_m
        self.max_snap_distance_m = max_snap_distance_m
        super().__init__(
            f"{role} coordinate ({requested.latitude:.5f}, {requested.longitude:.5f}) "
            f"is {snap_distance_m:.1f}m from nearest road '{nearest_id}' "
            f"(limit {max_snap_distance_m:.1f}m)."
        )


class EdgeExpandedRouter:
    """
    High-fidelity graph routing engine operating on an edge-expanded graph G_E = (V_E, E_E).
    Every vertex in V_E represents a directed road segment e = (u -> v).
    A directed transition between e_in = (u -> v) and e_out = (v -> w) models the turn maneuver at intersection v,
    enforcing turn restrictions and adding realistic turn delay penalties (signals, gap acceptance, safety impedance).
    """

    def __init__(self):
        self.nodes: Dict[str, GraphNode] = {}
        self.edges: Dict[str, DirectedEdge] = {}
        self.outgoing_edges: Dict[str, List[str]] = {}  # node_id -> list of edge_ids
        self.incoming_edges: Dict[str, List[str]] = {}  # node_id -> list of edge_ids
        self.turn_restrictions: Set[Tuple[str, str]] = set()  # (from_edge_id, to_edge_id) forbidden
        self.expanded_graph: nx.DiGraph = nx.DiGraph()
        self._is_built = False
        self._bounds: Optional[Dict[str, float]] = None
        self._spatial_index_built = False
        self._grid_cell_deg = 0.002  # ~220m latitude cell for fast exact spatial lookup
        self._edge_grid: Dict[Tuple[int, int], List[str]] = {}
        self._node_grid: Dict[Tuple[int, int], List[str]] = {}

    def _cell_for(self, lat: float, lon: float) -> Tuple[int, int]:
        return (
            int(math.floor(lat / self._grid_cell_deg)),
            int(math.floor(lon / self._grid_cell_deg)),
        )

    def _ensure_spatial_index(self) -> None:
        if self._spatial_index_built:
            return
        self._edge_grid.clear()
        self._node_grid.clear()
        for node_id, node in self.nodes.items():
            cell = self._cell_for(node.coordinate.latitude, node.coordinate.longitude)
            self._node_grid.setdefault(cell, []).append(node_id)
        for edge_id, edge in self.edges.items():
            u = self.nodes[edge.from_node].coordinate
            v = self.nodes[edge.to_node].coordinate
            r1, c1 = self._cell_for(u.latitude, u.longitude)
            r2, c2 = self._cell_for(v.latitude, v.longitude)
            for r in range(min(r1, r2), max(r1, r2) + 1):
                for c in range(min(c1, c2), max(c1, c2) + 1):
                    self._edge_grid.setdefault((r, c), []).append(edge_id)
        self._spatial_index_built = True

    def _candidate_ids_in_radius(
        self,
        coord: Coordinate,
        grid: Dict[Tuple[int, int], List[str]],
        ring: int,
    ) -> List[str]:
        r0, c0 = self._cell_for(coord.latitude, coord.longitude)
        seen: Set[str] = set()
        out: List[str] = []
        for r in range(r0 - ring, r0 + ring + 1):
            for c in range(c0 - ring, c0 + ring + 1):
                for eid in grid.get((r, c), ()):
                    if eid not in seen:
                        seen.add(eid)
                        out.append(eid)
        return out

    def add_node(self, node: GraphNode) -> None:
        self.nodes[node.node_id] = node
        if node.node_id not in self.outgoing_edges:
            self.outgoing_edges[node.node_id] = []
        if node.node_id not in self.incoming_edges:
            self.incoming_edges[node.node_id] = []
        self._is_built = False
        self._bounds = None
        self._spatial_index_built = False

    def get_bounds(self) -> Optional[Dict[str, float]]:
        """Returns cached geographic bounding box of all nodes in the road network."""
        if not self.nodes:
            return None
        if self._bounds is None:
            lats = [n.coordinate.latitude for n in self.nodes.values()]
            lons = [n.coordinate.longitude for n in self.nodes.values()]
            self._bounds = {
                "lat_min": min(lats),
                "lon_min": min(lons),
                "lat_max": max(lats),
                "lon_max": max(lons),
            }
        return dict(self._bounds)

    def add_edge(self, edge: DirectedEdge) -> None:
        self.edges[edge.edge_id] = edge
        if edge.from_node not in self.outgoing_edges:
            self.outgoing_edges[edge.from_node] = []
        self.outgoing_edges[edge.from_node].append(edge.edge_id)

        if edge.to_node not in self.incoming_edges:
            self.incoming_edges[edge.to_node] = []
        self.incoming_edges[edge.to_node].append(edge.edge_id)
        self._is_built = False
        self._spatial_index_built = False

    def add_turn_restriction(self, restriction: TurnRestriction) -> None:
        if restriction.is_forbidden:
            self.turn_restrictions.add((restriction.from_edge, restriction.to_edge))
        self._is_built = False

    def build_expanded_graph(self) -> None:
        """
        Builds the directed edge-expanded graph.
        Vertices: edge_ids
        Edges: transitions between edge_in and edge_out with travel_time + turn_penalty
        """
        self.expanded_graph.clear()

        # Add all edges as vertices in expanded graph
        for edge_id, edge in self.edges.items():
            self.expanded_graph.add_node(edge_id, edge_data=edge)

        # Connect consecutive edges (e_in.to_node == e_out.from_node)
        for e_in_id, e_in in self.edges.items():
            intersection_node = e_in.to_node
            next_edge_ids = self.outgoing_edges.get(intersection_node, [])

            for e_out_id in next_edge_ids:
                e_out = self.edges[e_out_id]

                # Check explicit turn restrictions
                if (e_in_id, e_out_id) in self.turn_restrictions:
                    continue

                # Calculate turn penalty
                penalty = TurnPenalty.calculate(
                    in_bearing=e_in.bearing_deg,
                    out_bearing=e_out.bearing_deg,
                    is_median_divided=e_in.is_median_divided or e_out.is_median_divided,
                    has_physical_divider=e_in.has_physical_divider and e_out.has_physical_divider,
                    opposing_lanes=max(e_in.lanes, e_out.lanes)
                )

                # If turn penalty is infinite (e.g. crossing physical divider), omit transition
                if penalty.total_penalty_sec >= 90000.0:
                    continue

                total_weight_sec = e_out.travel_time_sec + penalty.total_penalty_sec
                self.expanded_graph.add_edge(
                    e_in_id,
                    e_out_id,
                    weight=total_weight_sec,
                    distance=e_out.distance_m,
                    turn_penalty=penalty.total_penalty_sec
                )

        self._is_built = True

    def snap_to_nearest_node(
        self,
        coord: Coordinate,
        max_snap_distance_m: Optional[float] = None,
        role: Literal["origin", "destination", "point"] = "point",
    ) -> SnapResult:
        """Snaps coordinate to the closest road node and enforces optional max_snap_distance_m."""
        if not self.nodes:
            raise ValueError("Road network has no nodes.")

        candidate_ids: List[str]
        if len(self.nodes) > 500:
            self._ensure_spatial_index()
            ring = max(1, int(math.ceil(max_snap_distance_m / 180.0)) + 1) if max_snap_distance_m else 1
            candidate_ids = self._candidate_ids_in_radius(coord, self._node_grid, ring)
            while not candidate_ids and ring < 32 and max_snap_distance_m is None:
                ring *= 2
                candidate_ids = self._candidate_ids_in_radius(coord, self._node_grid, ring)
            if not candidate_ids:
                candidate_ids = list(self.nodes.keys())
        else:
            candidate_ids = list(self.nodes.keys())

        best_node_id = None
        best_coord = None
        min_dist = float("inf")
        for node_id in candidate_ids:
            node = self.nodes[node_id]
            d = coord.haversine_distance_m(node.coordinate)
            if d < min_dist:
                min_dist = d
                best_node_id = node_id
                best_coord = node.coordinate
        if best_node_id is None or best_coord is None:
            raise ValueError("Road network has no nodes.")
        if max_snap_distance_m is not None and min_dist > max_snap_distance_m:
            raise SnapOutOfBoundsError(
                role=role,
                requested=coord,
                nearest_id=best_node_id,
                snap_distance_m=min_dist,
                max_snap_distance_m=max_snap_distance_m,
            )
        return SnapResult(
            entity_id=best_node_id,
            snapped_coordinate=best_coord,
            snap_distance_m=round(min_dist, 1),
        )

    def find_nearest_node(self, coord: Coordinate) -> str:
        """Finds closest node in the road network to the given coordinate."""
        return self.snap_to_nearest_node(coord).entity_id

    @staticmethod
    def _haversine_raw(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        r = 6371000.0
        p1 = math.radians(lat1)
        p2 = math.radians(lat2)
        dp = math.radians(lat2 - lat1)
        dl = math.radians(lon2 - lon1)
        a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
        return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))

    def _project_onto_edge_raw(
        self,
        lat: float,
        lon: float,
        edge: DirectedEdge,
        heading_deg: Optional[float] = None,
    ) -> Tuple[float, float, float, float]:
        """Returns (cost_with_heading_penalty, proj_lat, proj_lon, true_geometric_dist_m)."""
        u = self.nodes[edge.from_node].coordinate
        v = self.nodes[edge.to_node].coordinate

        avg_lat = math.radians((u.latitude + v.latitude) / 2.0)
        cos_avg = math.cos(avg_lat)
        vx = (v.longitude - u.longitude) * cos_avg
        vy = v.latitude - u.latitude
        seg_len_sq = vx * vx + vy * vy

        if seg_len_sq == 0.0:
            proj_lat, proj_lon = u.latitude, u.longitude
        else:
            px = (lon - u.longitude) * cos_avg
            py = lat - u.latitude
            t = max(0.0, min(1.0, (px * vx + py * vy) / seg_len_sq))
            proj_lat = u.latitude + t * (v.latitude - u.latitude)
            proj_lon = u.longitude + t * (v.longitude - u.longitude)

        dist = self._haversine_raw(lat, lon, proj_lat, proj_lon)

        heading_penalty = 0.0
        if heading_deg is not None:
            diff = abs(heading_deg - edge.bearing_deg) % 360.0
            angular_diff = 360.0 - diff if diff > 180.0 else diff
            if angular_diff > 90.0:
                heading_penalty = 5000.0
            else:
                heading_penalty = angular_diff * 5.0

        return dist + heading_penalty, proj_lat, proj_lon, dist

    def _project_onto_edge(
        self,
        coord: Coordinate,
        edge: DirectedEdge,
        heading_deg: Optional[float] = None,
    ) -> Tuple[float, Coordinate, float]:
        """Returns (cost_with_heading_penalty, projected_coordinate, true_geometric_dist_m)."""
        total_cost, proj_lat, proj_lon, dist = self._project_onto_edge_raw(
            coord.latitude, coord.longitude, edge, heading_deg
        )
        return total_cost, Coordinate(latitude=proj_lat, longitude=proj_lon), dist

    def _select_edge_candidates(
        self,
        coord: Coordinate,
        heading_deg: Optional[float],
        max_snap_distance_m: Optional[float],
    ) -> List[str]:
        if len(self.edges) <= 500:
            return list(self.edges.keys())
        self._ensure_spatial_index()
        if max_snap_distance_m is not None:
            ring = max(1, int(math.ceil(max_snap_distance_m / 180.0)) + 1)
            ids = self._candidate_ids_in_radius(coord, self._edge_grid, ring)
            return ids if ids else list(self.edges.keys())

        ring = 1 if heading_deg is None else 6
        ids = self._candidate_ids_in_radius(coord, self._edge_grid, ring)
        while not ids and ring < 32:
            ring *= 2
            ids = self._candidate_ids_in_radius(coord, self._edge_grid, ring)
        return ids if ids else list(self.edges.keys())

    def snap_to_nearest_edge(
        self,
        coord: Coordinate,
        heading_deg: Optional[float] = None,
        max_snap_distance_m: Optional[float] = None,
        role: Literal["origin", "destination", "point"] = "point",
    ) -> SnapResult:
        """
        Snaps coordinate onto the closest directed road edge, validating true geometric distance
        (never inflated by heading penalty) against max_snap_distance_m.
        """
        if not self.edges:
            raise ValueError("Road network has no edges.")

        best_edge_id: Optional[str] = None
        best_proj_lat = 0.0
        best_proj_lon = 0.0
        best_geom_dist = float("inf")
        min_cost = float("inf")
        clat, clon = coord.latitude, coord.longitude

        for edge_id in self._select_edge_candidates(coord, heading_deg, max_snap_distance_m):
            edge = self.edges[edge_id]
            total_cost, proj_lat, proj_lon, dist = self._project_onto_edge_raw(
                clat, clon, edge, heading_deg
            )
            if total_cost < min_cost:
                min_cost = total_cost
                best_edge_id = edge_id
                best_proj_lat = proj_lat
                best_proj_lon = proj_lon
                best_geom_dist = dist

        if best_edge_id is None:
            raise ValueError("Road network has no edges.")
        if max_snap_distance_m is not None and best_geom_dist > max_snap_distance_m:
            raise SnapOutOfBoundsError(
                role=role,
                requested=coord,
                nearest_id=best_edge_id,
                snap_distance_m=best_geom_dist,
                max_snap_distance_m=max_snap_distance_m,
            )
        return SnapResult(
            entity_id=best_edge_id,
            snapped_coordinate=Coordinate(latitude=best_proj_lat, longitude=best_proj_lon),
            snap_distance_m=round(best_geom_dist, 1),
        )

    def find_candidate_edges(
        self,
        coord: Coordinate,
        heading_deg: Optional[float] = None,
        max_snap_distance_m: Optional[float] = None,
        top_k: int = 4,
        role: Literal["origin", "destination", "point"] = "origin",
    ) -> List[SnapResult]:
        """
        Returns up to top_k candidate road edges sorted by alignment cost, filtered by true
        geometric distance when max_snap_distance_m is provided.
        """
        if not self.edges:
            raise ValueError("Road network has no edges.")

        scored: List[Tuple[float, SnapResult]] = []
        closest_any: Optional[SnapResult] = None
        closest_dist = float("inf")

        for edge_id in self._select_edge_candidates(coord, heading_deg, max_snap_distance_m):
            edge = self.edges[edge_id]
            total_cost, proj_coord, dist = self._project_onto_edge(coord, edge, heading_deg)
            snap = SnapResult(
                entity_id=edge_id,
                snapped_coordinate=proj_coord,
                snap_distance_m=round(dist, 1),
            )
            if dist < closest_dist:
                closest_dist = dist
                closest_any = snap
            if max_snap_distance_m is None or dist <= max_snap_distance_m:
                scored.append((total_cost, snap))

        if not scored:
            assert closest_any is not None and max_snap_distance_m is not None
            raise SnapOutOfBoundsError(
                role=role,
                requested=coord,
                nearest_id=closest_any.entity_id,
                snap_distance_m=closest_dist,
                max_snap_distance_m=max_snap_distance_m,
            )

        scored.sort(key=lambda item: item[0])
        return [item[1] for item in scored[: max(1, top_k)]]

    def is_within_coverage(self, coord: Coordinate, max_distance_m: float) -> bool:
        """Checks whether coord lies within max_distance_m of any road edge (O(1) bbox + grid)."""
        bounds = self.get_bounds()
        if not bounds or not self.edges:
            return False

        lat_margin = max_distance_m / 111000.0 + 0.005
        cos_lat = max(0.2, math.cos(math.radians(coord.latitude)))
        lon_margin = max_distance_m / (111000.0 * cos_lat) + 0.005
        if (
            coord.latitude < bounds["lat_min"] - lat_margin
            or coord.latitude > bounds["lat_max"] + lat_margin
            or coord.longitude < bounds["lon_min"] - lon_margin
            or coord.longitude > bounds["lon_max"] + lon_margin
        ):
            return False

        if len(self.edges) > 500:
            self._ensure_spatial_index()
            ring = max(1, int(math.ceil(max_distance_m / 180.0)) + 1)
            candidate_ids = self._candidate_ids_in_radius(coord, self._edge_grid, ring)
        else:
            candidate_ids = list(self.edges.keys())

        for edge_id in candidate_ids:
            _, _, dist = self._project_onto_edge(coord, self.edges[edge_id], heading_deg=None)
            if dist <= max_distance_m:
                return True
        return False

    def find_nearest_edge(self, coord: Coordinate, heading_deg: Optional[float] = None) -> str:
        """
        Finds the closest directed edge to coordinate via perpendicular projection onto road segments,
        penalizing opposing or misaligned directions when heading is provided.
        """
        return self.snap_to_nearest_edge(coord, heading_deg=heading_deg).entity_id

    def shortest_path_expanded(
        self,
        start_edge_id: str,
        target_node_id: str
    ) -> Tuple[List[str], float, float]:
        """
        Computes shortest path on edge-expanded graph from start_edge_id to any incoming edge of target_node_id.
        Returns: (edge_path, duration_sec, distance_meters)
        """
        if not self._is_built:
            self.build_expanded_graph()

        target_incoming_edges = self.incoming_edges.get(target_node_id, [])
        if not target_incoming_edges:
            raise nx.NetworkXNoPath(f"Target node {target_node_id} has no incoming edges.")

        # If start edge directly enters target node
        if self.edges[start_edge_id].to_node == target_node_id:
            edge = self.edges[start_edge_id]
            return [start_edge_id], edge.travel_time_sec, edge.distance_m

        # Multi-target Dijkstra on expanded graph
        best_path: Optional[List[str]] = None
        best_time = float("inf")
        best_dist = float("inf")

        for dest_edge_id in target_incoming_edges:
            try:
                path = nx.shortest_path(
                    self.expanded_graph,
                    source=start_edge_id,
                    target=dest_edge_id,
                    weight="weight"
                )
                # Compute total duration and distance
                # First edge travel time:
                t = self.edges[start_edge_id].travel_time_sec
                d = self.edges[start_edge_id].distance_m

                for i in range(len(path) - 1):
                    e_from = path[i]
                    e_to = path[i + 1]
                    edge_attrs = self.expanded_graph[e_from][e_to]
                    t += edge_attrs["weight"]
                    d += edge_attrs["distance"]

                if t < best_time:
                    best_time = t
                    best_dist = d
                    best_path = path
            except nx.NetworkXNoPath:
                continue

        if best_path is None:
            raise nx.NetworkXNoPath(f"No path found from {start_edge_id} to node {target_node_id}")

        return best_path, best_time, best_dist

    def route_between_nodes(
        self,
        start_node_id: str,
        end_node_id: str
    ) -> Tuple[List[str], float, float]:
        """
        Routes from any outgoing edge of start_node_id to end_node_id.
        """
        if start_node_id == end_node_id:
            return [], 0.0, 0.0

        outgoing = self.outgoing_edges.get(start_node_id, [])
        if not outgoing:
            raise nx.NetworkXNoPath(f"No outgoing edges from start node {start_node_id}")

        best_path = None
        best_time = float("inf")
        best_dist = float("inf")

        for start_edge_id in outgoing:
            try:
                path, t, d = self.shortest_path_expanded(start_edge_id, end_node_id)
                if t < best_time:
                    best_time = t
                    best_dist = d
                    best_path = path
            except nx.NetworkXNoPath:
                continue

        if best_path is None:
            raise nx.NetworkXNoPath(f"No route between node {start_node_id} and {end_node_id}")

        return best_path, best_time, best_dist

    def compute_two_leg_detour(
        self,
        telemetry: VehicleTelemetry,
        poi: POI,
        destination: Destination,
        baseline_time_sec: float,
        baseline_dist_m: float
    ) -> Tuple[Optional[RouteLeg], Optional[RouteLeg], float, float]:
        """
        Computes:
        Leg 1: C_t -> poi.access_entry
        Leg 2: poi.access_exit -> destination.access_coordinate
        Detour time Delta t = (T_leg1 + T_leg2) - baseline_time_sec
        """
        # Snap origins and destinations strictly to physical access points
        current_edge = self.find_nearest_edge(telemetry.coordinate, telemetry.heading_deg)
        poi_entry_node = self.find_nearest_node(poi.access_entry)
        poi_exit_node = self.find_nearest_node(poi.access_exit)
        dest_node = destination.access_node_id or self.find_nearest_node(destination.access_coordinate)

        try:
            # Leg 1: C_t -> POI entry
            leg1_edges, leg1_time, leg1_dist = self.shortest_path_expanded(current_edge, poi_entry_node)
            leg1 = RouteLeg(
                leg_index=0,
                type=LegType.LEG_TO_WAYPOINT,
                origin=telemetry.coordinate,
                target=RouteTarget(
                    name=poi.name,
                    latitude=poi.access_entry.latitude,
                    longitude=poi.access_entry.longitude
                ),
                duration_sec=round(leg1_time, 1),
                distance_meters=round(leg1_dist, 1),
                geometry_polyline=self._encode_edge_polyline(leg1_edges),
                edge_ids=leg1_edges
            )

            # Leg 2: POI exit -> Final Destination
            leg2_edges, leg2_time, leg2_dist = self.route_between_nodes(poi_exit_node, dest_node)
            leg2 = RouteLeg(
                leg_index=1,
                type=LegType.LEG_TO_FINAL_DESTINATION,
                origin=poi.access_exit,
                target=RouteTarget(
                    name=destination.name,
                    latitude=destination.access_coordinate.latitude,
                    longitude=destination.access_coordinate.longitude
                ),
                duration_sec=round(leg2_time, 1),
                distance_meters=round(leg2_dist, 1),
                geometry_polyline=self._encode_edge_polyline(leg2_edges),
                edge_ids=leg2_edges
            )

            total_two_leg_time = leg1_time + leg2_time
            total_two_leg_dist = leg1_dist + leg2_dist
            detour_time_sec = max(0.0, total_two_leg_time - baseline_time_sec)
            detour_dist_m = max(0.0, total_two_leg_dist - baseline_dist_m)

            return leg1, leg2, round(detour_time_sec, 1), round(detour_dist_m, 1)

        except (nx.NetworkXNoPath, nx.NodeNotFound):
            return None, None, float("inf"), float("inf")

    def plan_route_detailed(
        self,
        start_coord: Coordinate,
        dest_coord: Coordinate,
        start_heading: Optional[float] = None,
        max_snap_distance_m: Optional[float] = None,
    ) -> RoutePlanResult:
        """
        Plans a route between arbitrary coordinates (S -> D) with optional bounded edge-projected snapping.
        Tests top nearby candidate edges for both origin and destination so divided one-way
        carriageways and off-road building pins do not cause false NO_PATH or corner-node overshoots.
        """
        if not self._is_built:
            self.build_expanded_graph()

        candidate_dests = self.find_candidate_edges(
            dest_coord,
            heading_deg=None,
            max_snap_distance_m=max_snap_distance_m,
            top_k=4,
            role="destination",
        )
        candidate_starts = self.find_candidate_edges(
            start_coord,
            heading_deg=start_heading,
            max_snap_distance_m=max_snap_distance_m,
            top_k=4 if start_heading is None else 1,
            role="origin",
        )

        last_no_path: Optional[nx.NetworkXNoPath] = None
        chosen_start: Optional[SnapResult] = None
        chosen_dest: Optional[SnapResult] = None
        edge_ids: List[str] = []
        duration_sec = float("inf")
        distance_m = float("inf")

        for dest_snap in candidate_dests:
            for start_snap in candidate_starts:
                try:
                    if start_snap.entity_id == dest_snap.entity_id:
                        e = self.edges[start_snap.entity_id]
                        path = [start_snap.entity_id]
                        d = max(1.0, start_snap.snapped_coordinate.haversine_distance_m(dest_snap.snapped_coordinate))
                        t = d / max(0.1, e.speed_limit_mps)
                    else:
                        path = nx.shortest_path(
                            self.expanded_graph,
                            source=start_snap.entity_id,
                            target=dest_snap.entity_id,
                            weight="weight",
                        )
                        first_e = self.edges[start_snap.entity_id]
                        t = first_e.travel_time_sec
                        d = first_e.distance_m
                        for i in range(len(path) - 1):
                            edge_attrs = self.expanded_graph[path[i]][path[i + 1]]
                            t += edge_attrs["weight"]
                            d += edge_attrs["distance"]

                    if t < duration_sec:
                        duration_sec = t
                        distance_m = d
                        edge_ids = path
                        chosen_start = start_snap
                        chosen_dest = dest_snap
                except nx.NetworkXNoPath as exc:
                    last_no_path = exc
            if chosen_start is not None:
                break

        if chosen_start is None or chosen_dest is None:
            if last_no_path is not None:
                raise last_no_path
            raise nx.NetworkXNoPath("No path found between origin and destination candidate edges.")

        coords: List[Coordinate] = []
        for e_id in edge_ids:
            edge = self.edges.get(e_id)
            if edge:
                if edge.polyline_coords:
                    coords.extend(edge.polyline_coords)
                else:
                    u = self.nodes[edge.from_node].coordinate
                    v = self.nodes[edge.to_node].coordinate
                    coords.append(u)
                    coords.append(v)

        if not coords:
            coords = [chosen_start.snapped_coordinate, chosen_dest.snapped_coordinate]
        else:
            coords[0] = chosen_start.snapped_coordinate
            coords[-1] = chosen_dest.snapped_coordinate

        return RoutePlanResult(
            edge_ids=edge_ids,
            duration_sec=round(duration_sec, 1),
            distance_meters=round(distance_m, 1),
            coordinates=coords,
            start_snap=chosen_start,
            dest_snap=chosen_dest,
        )

    def plan_route_coords(
        self,
        start_coord: Coordinate,
        dest_coord: Coordinate,
        start_heading: Optional[float] = None,
        max_snap_distance_m: Optional[float] = None,
    ) -> Tuple[List[str], float, float, List[Coordinate]]:
        """
        Plans a route between any two arbitrary coordinates (S -> D).
        Returns: (edge_ids, duration_sec, distance_meters, high_density_coords)
        """
        result = self.plan_route_detailed(
            start_coord=start_coord,
            dest_coord=dest_coord,
            start_heading=start_heading,
            max_snap_distance_m=max_snap_distance_m,
        )
        return result.edge_ids, result.duration_sec, result.distance_meters, result.coordinates

    def _encode_edge_polyline(self, edge_ids: List[str]) -> str:
        """Returns coordinate string sequence representation of edge polyline."""
        coords = []
        for e_id in edge_ids:
            edge = self.edges.get(e_id)
            if edge:
                if edge.polyline_coords:
                    coords.extend([f"{c.latitude:.5f},{c.longitude:.5f}" for c in edge.polyline_coords])
                else:
                    u = self.nodes[edge.from_node].coordinate
                    v = self.nodes[edge.to_node].coordinate
                    coords.append(f"{u.latitude:.5f},{u.longitude:.5f}")
                    coords.append(f"{v.latitude:.5f},{v.longitude:.5f}")
        return ";".join(coords)
