export type VehicleProfile = 'car' | 'motorcycle' | 'ev' | 'truck';

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface NamedCoordinate extends Coordinate {
  name: string;
}

export interface VehicleTelemetry {
  latitude: number;
  longitude: number;
  speed_mps: number;
  heading_deg: number;
  vehicle_profile?: VehicleProfile;
  timestamp?: number;
}

export type POICategory =
  | 'fuel'
  | 'ev_charging'
  | 'restaurant'
  | 'cafe'
  | 'atm'
  | 'convenience'
  | 'parking'
  | 'rest_area';

export type DwellTimeProfile = 'quick_stop' | 'short_stay' | 'sit_down';

export interface OpeningHours {
  open_hour: number;
  close_hour: number;
  is_24_7: boolean;
}

export interface POI {
  place_id: string;
  name: string;
  category: POICategory | string;
  brand?: string | null;
  rating: number;
  polygon_centroid?: Coordinate;
  access_entry: Coordinate;
  access_exit?: Coordinate;
  opening_hours?: OpeningHours | null;
  dwell_time_profile?: DwellTimeProfile;
  h3_res8?: string | null;
  h3_res9?: string | null;
  extra_attributes?: Record<string, unknown>;
}

export type LegType =
  | 'LEG_DIRECT_TO_DESTINATION'
  | 'LEG_TO_WAYPOINT'
  | 'LEG_TO_FINAL_DESTINATION';

export interface RouteTarget {
  name: string;
  latitude: number;
  longitude: number;
}

export interface RouteLeg {
  leg_index: number;
  type: LegType;
  origin: Coordinate;
  target: RouteTarget;
  duration_sec: number;
  distance_meters: number;
  geometry_polyline: string;
  edge_ids: string[];
}

export interface NavigationPlan {
  total_duration_sec: number;
  total_distance_meters: number;
  terminal_destination_intact: boolean;
  legs: RouteLeg[];
  baseline_polyline?: string | null;
}

export interface SelectedPOI {
  place_id: string;
  name: string;
  rating: number;
  detour_seconds: number;
  access_entry: Coordinate;
  access_exit: Coordinate;
  utility_score?: number | null;
  arrived?: boolean;
}

export interface CandidateSummary {
  place_id: string;
  name: string;
  category: string;
  brand?: string | null;
  rating: number;
  detour_seconds: number;
  utility_score: number;
  access_entry: Coordinate;
  is_selected: boolean;
  disqualified_reason?: string | null;
}

export interface RecommendPOIResponse {
  trip_id: string;
  status: 'SUCCESS' | 'NO_CANDIDATE_FOUND' | 'ERROR' | string;
  selected_poi?: SelectedPOI | null;
  navigation_plan?: NavigationPlan | null;
  text_notification: string;
  baseline_polyline?: string | null;
  candidate_summaries: CandidateSummary[];
}

export interface Destination {
  place_id: string;
  name: string;
  polygon_centroid?: Coordinate | null;
  access_coordinate: Coordinate;
  access_node_id?: string | null;
}

export type TripContext =
  | 'commute_rush_hour'
  | 'low_fuel'
  | 'leisure_trip'
  | 'tourist'
  | 'balanced';

export interface TextQuery {
  text: string;
  category?: POICategory | null;
  preferred_brands?: string[];
  max_acceptable_detour_sec?: number;
  trip_context?: TripContext;
  min_rating?: number;
}

export interface RecommendPOIRequest {
  trip_id: string;
  vehicle_telemetry: VehicleTelemetry;
  destination: Destination;
  query: TextQuery;
}

export type TripState =
  | 'INIT'
  | 'NAVIGATING_DIRECT'
  | 'NAVIGATING_LEG_1'
  | 'AT_WAYPOINT'
  | 'NAVIGATING_LEG_2'
  | 'MISSED_WAYPOINT_HANDLER'
  | 'TRIP_COMPLETED';

export type TransitionEvent =
  | 'TRIP_STARTED'
  | 'WAYPOINT_ACCEPTED'
  | 'WAYPOINT_REPLACED'
  | 'WAYPOINT_CANCELLED'
  | 'WAYPOINT_ARRIVED'
  | 'WAYPOINT_RESUMED'
  | 'WAYPOINT_AUTO_RESUMED'
  | 'MISSED_WAYPOINT_SKIPPED'
  | 'TRIP_COMPLETED';

export type SimulationStatusLabel =
  | 'CHỜ XUẤT PHÁT'
  | 'ĐANG LÁI XE'
  | 'TẠM DỪNG'
  | 'ĐANG Ở TRẠM DỪNG'
  | 'ĐÃ TỚI ĐÍCH (D)';

export interface TelemetryWSOutgoing {
  action?: 'TELEMETRY_UPDATE';
  payload?: {
    telemetry: VehicleTelemetry;
    resume_signal: boolean;
  };
  telemetry?: VehicleTelemetry;
  resume_signal?: boolean;
}

export interface TelemetryWSIncoming {
  type?: 'STATE_UPDATE';
  trip_id: string;
  state: TripState;
  transient_state?: TripState | null;
  transition_event?: TransitionEvent | null;
  notification?: string | null;
  terminal_destination_intact: boolean;
  active_plan?: NavigationPlan | null;
}

export interface MapEdge {
  edge_id: string;
  from_node: string;
  to_node: string;
  distance_m: number;
  bearing_deg: number;
  is_median_divided: boolean;
  polyline: Coordinate[];
}

export type RoutePlanStatus = 'SUCCESS' | 'OUT_OF_COVERAGE' | 'NO_PATH' | 'FALLBACK';

export interface CoverageBBox {
  lat_min: number;
  lon_min: number;
  lat_max: number;
  lon_max: number;
}

export interface MapNetworkResponse {
  edges: MapEdge[];
  pois: POI[];
  default_origin?: {
    place_id: string;
    name: string;
    coordinate: Coordinate;
  };
  destination?: Destination;
  default_telemetry?: VehicleTelemetry;
  coverage_bbox?: CoverageBBox | null;
  max_snap_distance_m?: number;
  total_edges?: number;
  returned_edges?: number;
  edges_truncated?: boolean;
}

export interface PlanInitialRoutePayload {
  start_coordinate: Coordinate;
  destination_coordinate: Coordinate;
  start_heading_deg?: number | null;
}

export interface PlanInitialRouteResponse {
  status?: RoutePlanStatus | string;
  error_code?: string;
  detail?: string;
  edge_ids: string[];
  duration_sec: number;
  distance_meters: number;
  coordinates: Coordinate[];
  start_snap_distance_m?: number;
  dest_snap_distance_m?: number;
  snapped_start?: Coordinate;
  snapped_destination?: Coordinate;
  max_snap_distance_m?: number;
}

export type ClickPickState = 'start' | 'dest' | null;
export type SimRate = 1 | 2 | 5 | 10;

export interface LogEntry {
  id: string;
  timestamp: string;
  message: string;
}

export type PlaceSource = 'preset' | 'corridor_poi' | 'photon' | 'nominatim' | 'map_pick';

export interface PlaceCandidate {
  place_id: string;
  label: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  source: PlaceSource;
  in_corridor: boolean;
}

export type GeocoderStatus = 'ok' | 'local_only' | 'rate_limited' | 'unavailable';

export interface PlaceSearchResponse {
  query: string;
  results: PlaceCandidate[];
  geocoder_status?: GeocoderStatus;
  geocoder_provider?: 'photon' | 'nominatim' | null;
  error_detail?: string | null;
}

export interface AssistantDispatchResponse {
  status:
    | 'ROUTE_PLANNED'
    | 'POI_RECOMMENDED'
    | 'DISAMBIGUATION_REQUIRED'
    | 'PLACE_NOT_FOUND'
    | 'ROUTE_FAILED'
    | 'CLARIFICATION_REQUIRED';
  intent: string;
  message?: string;
  resolved_origin?: PlaceCandidate;
  resolved_destination?: PlaceCandidate;
  destination_candidates?: PlaceCandidate[];
  route_plan?: PlanInitialRouteResponse;
  recommendation?: RecommendPOIResponse;
}
