from __future__ import annotations
import heapq
import math
from typing import Dict, List, Optional, Tuple, Set, Any
import networkx as nx
from models.telemetry import Coordinate, VehicleTelemetry
from models.poi import POI
from models.destination import Destination
from models.graph import GraphNode, DirectedEdge, TurnPenalty, TurnRestriction
from models.route import RouteLeg, NavigationPlan, LegType, RouteTarget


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

    def add_node(self, node: GraphNode) -> None:
        self.nodes[node.node_id] = node
        if node.node_id not in self.outgoing_edges:
            self.outgoing_edges[node.node_id] = []
        if node.node_id not in self.incoming_edges:
            self.incoming_edges[node.node_id] = []
        self._is_built = False

    def add_edge(self, edge: DirectedEdge) -> None:
        self.edges[edge.edge_id] = edge
        if edge.from_node not in self.outgoing_edges:
            self.outgoing_edges[edge.from_node] = []
        self.outgoing_edges[edge.from_node].append(edge.edge_id)

        if edge.to_node not in self.incoming_edges:
            self.incoming_edges[edge.to_node] = []
        self.incoming_edges[edge.to_node].append(edge.edge_id)
        self._is_built = False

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

    def find_nearest_node(self, coord: Coordinate) -> str:
        """Finds closest node in the road network to the given coordinate."""
        best_node_id = None
        min_dist = float("inf")
        for node_id, node in self.nodes.items():
            d = coord.haversine_distance_m(node.coordinate)
            if d < min_dist:
                min_dist = d
                best_node_id = node_id
        if best_node_id is None:
            raise ValueError("Road network has no nodes.")
        return best_node_id

    def find_nearest_edge(self, coord: Coordinate, heading_deg: Optional[float] = None) -> str:
        """
        Finds the closest directed edge to coordinate via perpendicular projection onto road segments,
        penalizing opposing or misaligned directions when heading is provided.
        """
        best_edge_id = None
        min_cost = float("inf")

        for edge_id, edge in self.edges.items():
            u = self.nodes[edge.from_node].coordinate
            v = self.nodes[edge.to_node].coordinate

            # Local projected distance from coord to segment u -> v
            avg_lat = math.radians((u.latitude + v.latitude) / 2.0)
            vx = (v.longitude - u.longitude) * math.cos(avg_lat)
            vy = v.latitude - u.latitude
            seg_len_sq = vx * vx + vy * vy

            if seg_len_sq == 0.0:
                dist = coord.haversine_distance_m(u)
            else:
                px = (coord.longitude - u.longitude) * math.cos(avg_lat)
                py = coord.latitude - u.latitude
                t = max(0.0, min(1.0, (px * vx + py * vy) / seg_len_sq))
                proj_lat = u.latitude + t * (v.latitude - u.latitude)
                proj_lon = u.longitude + t * (v.longitude - u.longitude)
                dist = coord.haversine_distance_m(Coordinate(latitude=proj_lat, longitude=proj_lon))

            heading_penalty = 0.0
            if heading_deg is not None:
                diff = abs(heading_deg - edge.bearing_deg) % 360.0
                angular_diff = 360.0 - diff if diff > 180.0 else diff
                if angular_diff > 90.0:
                    heading_penalty = 5000.0
                else:
                    heading_penalty = angular_diff * 5.0

            total_cost = dist + heading_penalty
            if total_cost < min_cost:
                min_cost = total_cost
                best_edge_id = edge_id

        if best_edge_id is None:
            raise ValueError("Road network has no edges.")
        return best_edge_id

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

    def plan_route_coords(
        self,
        start_coord: Coordinate,
        dest_coord: Coordinate,
        start_heading: Optional[float] = None
    ) -> Tuple[List[str], float, float, List[Coordinate]]:
        """
        Plans a route between any two arbitrary coordinates (S -> D).
        Snaps start_coord to nearest drivable edge (respecting heading if provided)
        and dest_coord to nearest target node.
        Returns: (edge_ids, duration_sec, distance_meters, high_density_coords)
        """
        start_edge_id = self.find_nearest_edge(start_coord, start_heading)
        dest_node_id = self.find_nearest_node(dest_coord)

        edge_ids, duration_sec, distance_m = self.shortest_path_expanded(start_edge_id, dest_node_id)

        # Build high-density polyline coordinates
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
            coords = [start_coord, dest_coord]

        return edge_ids, round(duration_sec, 1), round(distance_m, 1), coords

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
