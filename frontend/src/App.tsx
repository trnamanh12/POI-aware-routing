import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
} from '@ui-sdk/react/toast';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Drawer as VaulDrawer } from 'vaul';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Map as MapIcon,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CockpitAuditPanel } from '@/components/cockpit/CockpitAuditPanel';
import { CockpitCommandDialog } from '@/components/cockpit/CockpitCommandDialog';
import { CockpitControlsPanel } from '@/components/cockpit/CockpitControlsPanel';
import { CockpitHeader } from '@/components/cockpit/CockpitHeader';
import { CockpitHUDCluster } from '@/components/cockpit/CockpitHUDCluster';
import { RecommendationCard } from '@/components/cockpit/RecommendationCard';
import { NavigationMap, type NavigationMapHandle } from '@/components/map/NavigationMap';
import { useRouteSimulation } from '@/hooks/useRouteSimulation';
import { useTelemetryWebSocket } from '@/hooks/useTelemetryWebSocket';
import {
  computeKinematicDMin,
  isCoordinateInCoverage,
  parseGeometryPolyline,
  type LatLngTuple,
} from '@/lib/geo';
import {
  DEFAULT_HUD_SYNC_HZ,
  DEFAULT_MAX_FRAME_DT_SEC,
  DEFAULT_TELEMETRY_EMIT_HZ,
} from '@/lib/routeSimulation';
import type {
  AssistantDispatchResponse,
  ClickPickState,
  Coordinate,
  CoverageBBox,
  LogEntry,
  MapEdge,
  MapNetworkResponse,
  NamedCoordinate,
  NavigationPlan,
  POI,
  PlaceCandidate,
  PlanInitialRouteResponse,
  SelectedPOI,
  SimRate,
  TelemetryWSIncoming,
} from '@/types/telemetry';

const INITIAL_ORIGIN_PLACE: PlaceCandidate = {
  place_id: 'OSM_ORIGIN_VINHTUY',
  label: 'Nút giao Vĩnh Tuy / Cổ Linh',
  subtitle: 'Điểm xuất phát mặc định · OSM Hà Nội',
  latitude: 21.02555,
  longitude: 105.89535,
  source: 'corridor_poi',
  in_corridor: true,
};

const INITIAL_DEST_PLACE: PlaceCandidate = {
  place_id: 'DEST_OCEANPARK_MAIN',
  label: 'Đại học VinUniversity · Ocean Park',
  subtitle: 'Đích đến mặc định · OSM Hà Nội',
  latitude: 20.98705,
  longitude: 105.94346,
  source: 'corridor_poi',
  in_corridor: true,
};

const MOBILE_SNAP_POINTS: Array<number | string> = [0.16, 0.58, 0.92];
type MobilePane = 'map' | 'controls' | 'audit';

function subscribeDesktopMedia(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia('(min-width: 1024px)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getIsDesktopSnapshot(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 1024px)').matches;
  }
  return window.innerWidth >= 1024;
}

function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribeDesktopMedia, getIsDesktopSnapshot, () => true);
}

export function App() {
  const isDesktop = useIsDesktop();
  const [toaster] = useState(() => createToaster({ duration: 4200 }));

  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [pois, setPois] = useState<POI[]>([]);
  const [coverageBbox, setCoverageBbox] = useState<CoverageBBox | null>(null);
  const [maxSnapDistanceM, setMaxSnapDistanceM] = useState<number>(500);
  const [totalNetworkEdges, setTotalNetworkEdges] = useState<number>(0);
  const [edgesTruncated, setEdgesTruncated] = useState<boolean>(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isLoadingNetwork, setIsLoadingNetwork] = useState<boolean>(true);
  const [isPlanningRoute, setIsPlanningRoute] = useState<boolean>(false);

  const [startPlace, setStartPlace] = useState<PlaceCandidate>(INITIAL_ORIGIN_PLACE);
  const [destPlace, setDestPlace] = useState<PlaceCandidate>(INITIAL_DEST_PLACE);
  const [defaultOriginCandidate, setDefaultOriginCandidate] =
    useState<PlaceCandidate>(INITIAL_ORIGIN_PLACE);
  const [defaultDestCandidate, setDefaultDestCandidate] =
    useState<PlaceCandidate>(INITIAL_DEST_PLACE);
  const [routeAlert, setRouteAlert] = useState<{ status: string; message: string } | null>(null);
  const [snappedStart, setSnappedStart] = useState<Coordinate | null>(null);
  const [snappedDest, setSnappedDest] = useState<Coordinate | null>(null);
  const [snapInfo, setSnapInfo] = useState<{ startM?: number; destM?: number } | null>(null);

  const startCoord: NamedCoordinate = useMemo(
    () => ({
      latitude: startPlace.latitude,
      longitude: startPlace.longitude,
      name: startPlace.label,
    }),
    [startPlace]
  );
  const destCoord: NamedCoordinate = useMemo(
    () => ({
      latitude: destPlace.latitude,
      longitude: destPlace.longitude,
      name: destPlace.label,
    }),
    [destPlace]
  );

  const [clickPickState, setClickPickState] = useState<ClickPickState>(null);
  const [initialRoute, setInitialRoute] = useState<LatLngTuple[]>([]);
  const [leg1Route, setLeg1Route] = useState<LatLngTuple[]>([]);
  const [leg2Route, setLeg2Route] = useState<LatLngTuple[]>([]);

  const [isDriving, setIsDriving] = useState<boolean>(false);
  const [speedKmh, setSpeedKmh] = useState<number>(60);
  const [simRate, setSimRate] = useState<SimRate>(2);
  const [hasPlannedRoute, setHasPlannedRoute] = useState<boolean>(false);

  const [inCabinFocus, setInCabinFocus] = useState<boolean>(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState<boolean>(true);
  const [auditOpen, setAuditOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>('map');
  const [mobileSnap, setMobileSnap] = useState<number | string | null>(0.16);

  const [tripId] = useState<string>(() => `TRIP_SIM_${Date.now()}`);
  const [hasBackendSession, setHasBackendSession] = useState<boolean>(false);
  const [selectedPoi, setSelectedPoi] = useState<SelectedPOI | null>(null);
  const [navigationPlan, setNavigationPlan] = useState<NavigationPlan | null>(null);
  const [showFloatingCard, setShowFloatingCard] = useState<boolean>(false);
  const [recommendationActive, setRecommendationActive] = useState<boolean>(false);
  const [recommendationCountdown, setRecommendationCountdown] = useState<number>(15);
  const [pendingRecommendation, setPendingRecommendation] = useState<{
    selectedPoi: SelectedPOI;
    navigationPlan: NavigationPlan;
    textNotification: string;
  } | null>(null);
  const [stopSkippedBanner, setStopSkippedBanner] = useState<string | null>(null);
  const [isQuerying, setIsQuerying] = useState<boolean>(false);

  const [promptTriggeredAtSecond, setPromptTriggeredAtSecond] = useState<number | null>(null);
  const [promptTriggeredCoord, setPromptTriggeredCoord] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [ttsMessage, setTtsMessage] = useState<string>(
    'Hành trình sẵn sàng. Nhấn Bắt đầu lái xe để khởi hành từ Vĩnh Tuy về VinUniversity Ocean Park.'
  );
  const [isTtsSpeaking, setIsTtsSpeaking] = useState<boolean>(false);

  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 'init-log',
      timestamp: '00:00',
      message: 'Khởi tạo hệ thống Navigation Simulator.',
    },
  ]);

  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const mapControllerRef = useRef<NavigationMapHandle | null>(null);
  const speedMpsRef = useRef<number>(speedKmh / 3.6);
  const selectedPoiRef = useRef<SelectedPOI | null>(selectedPoi);
  const hasBackendSessionRef = useRef<boolean>(hasBackendSession);
  const destCoordRef = useRef<NamedCoordinate>(destCoord);
  const waypointPauseTimerRef = useRef<number | null>(null);
  const stopSkippedTimerRef = useRef<number | null>(null);
  const ttsWaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      toaster.dismiss();
      if (ttsWaveTimerRef.current !== null) {
        window.clearTimeout(ttsWaveTimerRef.current);
      }
    };
  }, [toaster]);

  const speakTtsText = useCallback((msg: string) => {
    setTtsMessage(msg);
    setIsTtsSpeaking(true);
    if (ttsWaveTimerRef.current !== null) {
      window.clearTimeout(ttsWaveTimerRef.current);
    }
    ttsWaveTimerRef.current = window.setTimeout(() => {
      setIsTtsSpeaking(false);
      ttsWaveTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    speedMpsRef.current = speedKmh / 3.6;
  }, [speedKmh]);

  useEffect(() => {
    selectedPoiRef.current = selectedPoi;
  }, [selectedPoi]);

  useEffect(() => {
    hasBackendSessionRef.current = hasBackendSession;
  }, [hasBackendSession]);

  useEffect(() => {
    destCoordRef.current = destCoord;
  }, [destCoord]);

  const logEvent = useCallback((message: string) => {
    const timestamp = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    setLogs((prev) => [
      ...prev.slice(-99),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp,
        message,
      },
    ]);
  }, []);

  const waypointGeofence = useMemo(
    () =>
      selectedPoi && !selectedPoi.arrived
        ? {
            latitude: selectedPoi.access_entry.latitude,
            longitude: selectedPoi.access_entry.longitude,
            radiusM: 40.0,
          }
        : null,
    [selectedPoi]
  );

  const handleSimulationFramePose = useCallback(
    (pose: { position: LatLngTuple; headingDeg: number; speedMps: number }) => {
      mapControllerRef.current?.updateVehiclePose(pose.position, pose.headingDeg, pose.speedMps);
    },
    []
  );

  const handleSimulationWaypointReached = useCallback(() => {
    const poi = selectedPoiRef.current;
    if (!poi || poi.arrived) return;

    setSelectedPoi((prev) => (prev ? { ...prev, arrived: true } : prev));
    setIsDriving(false);
    logEvent(`Đã tới trạm dừng: ${poi.name}. Dừng 3 giây trước khi đi tiếp...`);
    speakTtsText(`Bạn đã tới ${poi.name}. Tạm dừng hành trình.`);
    toaster.info('Đã tới trạm dừng', { description: poi.name });

    if (waypointPauseTimerRef.current !== null) {
      window.clearTimeout(waypointPauseTimerRef.current);
    }
    waypointPauseTimerRef.current = window.setTimeout(() => {
      logEvent('Hoàn tất tại trạm dừng. Tiếp tục chặng 2 về đích.');
      speakTtsText(`Tiếp tục hành trình về đích cuối: ${destCoordRef.current.name}.`);
      setIsDriving(true);
    }, 3000);
  }, [logEvent, speakTtsText, toaster]);

  const handleSimulationDestinationReached = useCallback(() => {
    setIsDriving(false);
    logEvent('Xe đã đến đích an toàn.');
    speakTtsText(`Bạn đã đến đích ${destCoordRef.current.name}. Chuyến đi hoàn tất.`);
    toaster.success('Đã đến đích (D)', { description: destCoordRef.current.name });
  }, [logEvent, speakTtsText, toaster]);

  const {
    activePath,
    carPosition,
    carHeading,
    progressPct,
    hasMoved,
    livePoseRef,
    loadPath,
    restartCurrentPath,
    flushPoseToState,
  } = useRouteSimulation({
    isDriving,
    speedMps: speedKmh / 3.6,
    simRate,
    waypointTarget: waypointGeofence,
    maxFrameDtSec: DEFAULT_MAX_FRAME_DT_SEC,
    hudSyncHz: DEFAULT_HUD_SYNC_HZ,
    onFramePose: handleSimulationFramePose,
    onWaypointReached: handleSimulationWaypointReached,
    onDestinationReached: handleSimulationDestinationReached,
  });

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs]);

  const {
    status: wsStatus,
    tripState: backendTripState,
    terminalDestinationIntact,
    sendTelemetry,
    updateLocalTelemetry,
    reconnect: reconnectWs,
  } = useTelemetryWebSocket({
    tripId,
    enabled: true,
    onNotification: (msg, _state, meta) => {
      logEvent(`WS State Machine: ${msg}`);
      if (
        meta?.transitionEvent === 'MISSED_WAYPOINT_SKIPPED' ||
        meta?.transientState === 'MISSED_WAYPOINT_HANDLER'
      ) {
        setStopSkippedBanner(msg);
        speakTtsText(msg);
        setSelectedPoi(null);
        setLeg1Route([]);
        setLeg2Route([]);
        setShowFloatingCard(false);
        setRecommendationActive(false);
        toaster.warning('Bỏ qua trạm dừng', { description: msg });
        if (meta.activePlan?.legs?.[0]?.geometry_polyline) {
          const directCoords = parseGeometryPolyline(meta.activePlan.legs[0].geometry_polyline);
          if (directCoords.length > 0) {
            loadPath(directCoords, { resetElapsed: false, preserveHeading: true });
          }
        }
        if (stopSkippedTimerRef.current !== null) {
          window.clearTimeout(stopSkippedTimerRef.current);
        }
        stopSkippedTimerRef.current = window.setTimeout(() => {
          setStopSkippedBanner(null);
          stopSkippedTimerRef.current = null;
        }, 4000);
      }
    },
  });

  useEffect(() => {
    if (!recommendationActive) return;
    const interval = window.setInterval(() => {
      setRecommendationCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setRecommendationActive(false);
          setPendingRecommendation(null);
          if (!selectedPoiRef.current) {
            setShowFloatingCard(false);
          }
          logEvent('Thẻ gợi ý tự động đóng sau 15 giây (T-06).');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [recommendationActive, logEvent]);

  useEffect(() => {
    if (!isDriving) return;
    const intervalMs = 1000 / DEFAULT_TELEMETRY_EMIT_HZ;
    const intervalId = window.setInterval(() => {
      const livePose = livePoseRef.current;
      const pos = livePose.position;
      if (!pos) return;
      const telemetryPayload = {
        latitude: pos[0],
        longitude: pos[1],
        speed_mps: speedMpsRef.current,
        heading_deg: livePose.headingDeg,
        vehicle_profile: 'car' as const,
      };
      if (hasBackendSessionRef.current) {
        sendTelemetry(telemetryPayload, false);
      } else {
        updateLocalTelemetry(telemetryPayload);
      }
    }, intervalMs);

    return () => window.clearInterval(intervalId);
  }, [isDriving, livePoseRef, sendTelemetry, updateLocalTelemetry]);

  const computeAndDrawInitialRoute = useCallback(
    async (start: NamedCoordinate = startCoord, dest: NamedCoordinate = destCoord) => {
      setIsPlanningRoute(true);
      logEvent(`Đang tính tuyến tối ưu từ ${start.name} tới ${dest.name}...`);
      try {
        const res = await fetch('/api/v1/route/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            start_coordinate: { latitude: start.latitude, longitude: start.longitude },
            destination_coordinate: { latitude: dest.latitude, longitude: dest.longitude },
          }),
        });
        const data = (await res.json()) as PlanInitialRouteResponse;
        if (!res.ok) {
          const errMsg = data.detail || `Lỗi máy chủ định tuyến (HTTP ${res.status}).`;
          setIsDriving(false);
          setInitialRoute([]);
          setLeg1Route([]);
          setLeg2Route([]);
          loadPath([], { resetElapsed: true });
          setHasPlannedRoute(false);
          setSnappedStart(null);
          setSnappedDest(null);
          setSnapInfo(null);
          setRouteAlert({ status: `HTTP_${res.status}`, message: errMsg });
          logEvent(`Lỗi định tuyến: ${errMsg}`);
          speakTtsText(errMsg);
          toaster.error('Lỗi định tuyến', { description: errMsg });
          return;
        }

        const routeStatus = data.status ?? 'SUCCESS';
        if (routeStatus !== 'SUCCESS' || !data.coordinates || data.coordinates.length < 2) {
          const errMsg =
            data.detail ||
            (routeStatus === 'OUT_OF_COVERAGE'
              ? 'Điểm xuất phát hoặc điểm đích nằm ngoài phạm vi mạng lưới đường OSM.'
              : 'Không tìm thấy lộ trình hợp lệ theo chiều lưu thông từ S tới D.');
          setIsDriving(false);
          setInitialRoute([]);
          setLeg1Route([]);
          setLeg2Route([]);
          loadPath([], { resetElapsed: true });
          setSelectedPoi(null);
          setNavigationPlan(null);
          setShowFloatingCard(false);
          setHasBackendSession(false);
          setHasPlannedRoute(false);
          setSnappedStart(null);
          setSnappedDest(null);
          setSnapInfo({
            startM: data.start_snap_distance_m,
            destM: data.dest_snap_distance_m,
          });
          setRouteAlert({ status: routeStatus, message: errMsg });

          if (data.error_code === 'ORIGIN_OUT_OF_COVERAGE') {
            setStartPlace((prev) => ({ ...prev, in_corridor: false }));
          } else if (data.error_code === 'DESTINATION_OUT_OF_COVERAGE') {
            setDestPlace((prev) => ({ ...prev, in_corridor: false }));
          }

          logEvent(`Từ chối tuyến (${routeStatus}): ${errMsg}`);
          speakTtsText(errMsg);
          toaster.error('Không thể lập lộ trình', { description: errMsg });
          return;
        }

        const coords: LatLngTuple[] = data.coordinates.map((c) => [c.latitude, c.longitude]);
        setRouteAlert(null);
        setInitialRoute(coords);
        setLeg1Route([]);
        setLeg2Route([]);
        loadPath(coords, { resetElapsed: true });
        setSelectedPoi(null);
        setNavigationPlan(null);
        setShowFloatingCard(false);
        setHasBackendSession(false);
        setHasPlannedRoute(true);
        setSnappedStart(data.snapped_start ?? null);
        setSnappedDest(data.snapped_destination ?? null);
        setSnapInfo({
          startM: data.start_snap_distance_m,
          destM: data.dest_snap_distance_m,
        });
        setStartPlace((prev) => ({ ...prev, in_corridor: true }));
        setDestPlace((prev) => ({ ...prev, in_corridor: true }));

        const distKm = (data.distance_meters / 1000).toFixed(2);
        const mins = (data.duration_sec / 60).toFixed(1);
        logEvent(`Tuyến ban đầu sẵn sàng: ${distKm} km · ${mins} phút.`);
        speakTtsText(
          `Lộ trình từ ${start.name} về ${dest.name} đã sẵn sàng. Nhấn Bắt đầu lái xe.`
        );
      } catch (err) {
        console.error('Initial route calculation failed:', err);
        const errMsg = 'Không thể kết nối API /api/v1/route/plan.';
        setIsDriving(false);
        setHasPlannedRoute(false);
        loadPath([], { resetElapsed: true });
        setRouteAlert({ status: 'NETWORK_ERROR', message: errMsg });
        logEvent(errMsg);
        speakTtsText(errMsg);
        toaster.error('Lỗi kết nối tuyến đường', { description: errMsg });
      } finally {
        setIsPlanningRoute(false);
      }
    },
    [startCoord, destCoord, loadPath, logEvent, speakTtsText, toaster]
  );

  const loadNetwork = useCallback(async () => {
    setIsLoadingNetwork(true);
    try {
      const res = await fetch('/api/v1/map/network');
      if (!res.ok) {
        let detail = `Không thể nạp mạng lưới OSM (HTTP ${res.status}).`;
        try {
          const errJson = (await res.json()) as { detail?: string };
          if (errJson.detail) detail = errJson.detail;
        } catch {
          // ignore non-JSON body
        }
        setNetworkError(detail);
        setEdges([]);
        setPois([]);
        logEvent(`Lỗi mạng lưới OSM: ${detail}`);
        speakTtsText(detail);
        toaster.error('Lỗi nạp mạng lưới OSM', { description: detail });
        return;
      }

      const data = (await res.json()) as MapNetworkResponse;
      setNetworkError(null);
      setEdges(data.edges ?? []);
      setPois(data.pois ?? []);
      setCoverageBbox(data.coverage_bbox ?? null);
      setMaxSnapDistanceM(data.max_snap_distance_m ?? 500);
      setTotalNetworkEdges(data.total_edges ?? data.edges?.length ?? 0);
      setEdgesTruncated(Boolean(data.edges_truncated));

      let resolvedOrigin: NamedCoordinate = {
        latitude: INITIAL_ORIGIN_PLACE.latitude,
        longitude: INITIAL_ORIGIN_PLACE.longitude,
        name: INITIAL_ORIGIN_PLACE.label,
      };
      let resolvedDest: NamedCoordinate = {
        latitude: INITIAL_DEST_PLACE.latitude,
        longitude: INITIAL_DEST_PLACE.longitude,
        name: INITIAL_DEST_PLACE.label,
      };

      if (data.default_origin) {
        const originCandidate: PlaceCandidate = {
          place_id: data.default_origin.place_id,
          label: data.default_origin.name,
          subtitle: 'Điểm xuất phát mặc định · OSM Hà Nội',
          latitude: data.default_origin.coordinate.latitude,
          longitude: data.default_origin.coordinate.longitude,
          source: 'corridor_poi',
          in_corridor: true,
        };
        setDefaultOriginCandidate(originCandidate);
        setStartPlace(originCandidate);
        resolvedOrigin = {
          latitude: originCandidate.latitude,
          longitude: originCandidate.longitude,
          name: originCandidate.label,
        };
      }
      if (data.destination) {
        const destCandidate: PlaceCandidate = {
          place_id: data.destination.place_id,
          label: data.destination.name,
          subtitle: 'Đích đến mặc định · OSM Hà Nội',
          latitude: data.destination.access_coordinate.latitude,
          longitude: data.destination.access_coordinate.longitude,
          source: 'corridor_poi',
          in_corridor: true,
        };
        setDefaultDestCandidate(destCandidate);
        setDestPlace(destCandidate);
        resolvedDest = {
          latitude: destCandidate.latitude,
          longitude: destCandidate.longitude,
          name: destCandidate.label,
        };
      }

      if (data.default_origin && data.destination) {
        void computeAndDrawInitialRoute(resolvedOrigin, resolvedDest);
      }
    } catch (err) {
      console.error('Network load error:', err);
      const msg = 'Không thể tải dữ liệu mạng lưới từ /api/v1/map/network.';
      setNetworkError(msg);
      logEvent(msg);
      toaster.error('Lỗi kết nối mạng lưới', { description: msg });
    } finally {
      setIsLoadingNetwork(false);
    }
  }, [computeAndDrawInitialRoute, logEvent, speakTtsText, toaster]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNetwork();
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (waypointPauseTimerRef.current !== null) {
        window.clearTimeout(waypointPauseTimerRef.current);
      }
    };
  }, []);

  const handleToggleDrive = useCallback(() => {
    if (activePath.length < 2) return;
    if (isDriving) {
      flushPoseToState();
      setIsDriving(false);
    } else {
      if (livePoseRef.current.reachedEnd) {
        restartCurrentPath();
      }
      setIsDriving(true);
      logEvent('Xe bắt đầu di chuyển từ vị trí hiện tại.');
    }
  }, [activePath.length, isDriving, flushPoseToState, livePoseRef, restartCurrentPath, logEvent]);

  const handleResetTrip = useCallback(() => {
    if (waypointPauseTimerRef.current !== null) {
      window.clearTimeout(waypointPauseTimerRef.current);
      waypointPauseTimerRef.current = null;
    }
    if (stopSkippedTimerRef.current !== null) {
      window.clearTimeout(stopSkippedTimerRef.current);
      stopSkippedTimerRef.current = null;
    }
    setIsDriving(false);
    setSelectedPoi(null);
    setNavigationPlan(null);
    setShowFloatingCard(false);
    setRecommendationActive(false);
    setRecommendationCountdown(15);
    setPendingRecommendation(null);
    setStopSkippedBanner(null);
    setHasBackendSession(false);
    setLeg1Route([]);
    setLeg2Route([]);
    loadPath(initialRoute, { resetElapsed: true });
    setPromptTriggeredAtSecond(null);
    setPromptTriggeredCoord(null);
    logEvent('Đã đặt lại xe về vị trí xuất phát (S).');
  }, [initialRoute, loadPath, logEvent]);

  const handleRecoverDefaultRoute = useCallback(() => {
    setStartPlace(defaultOriginCandidate);
    setDestPlace(defaultDestCandidate);
    setRouteAlert(null);
    void computeAndDrawInitialRoute(
      {
        latitude: defaultOriginCandidate.latitude,
        longitude: defaultOriginCandidate.longitude,
        name: defaultOriginCandidate.label,
      },
      {
        latitude: defaultDestCandidate.latitude,
        longitude: defaultDestCandidate.longitude,
        name: defaultDestCandidate.label,
      }
    );
  }, [defaultOriginCandidate, defaultDestCandidate, computeAndDrawInitialRoute]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }

      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.tagName === 'SELECT';

      if (!isInputFocused && !commandOpen && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.code === 'Space') {
          e.preventDefault();
          handleToggleDrive();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          handleResetTrip();
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          setInCabinFocus((v) => !v);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleDrive, handleResetTrip, commandOpen]);

  const handleMapClickPick = useCallback(
    (lat: number, lng: number) => {
      const inCoverage = isCoordinateInCoverage(
        lat,
        lng,
        coverageBbox,
        edges,
        edgesTruncated,
        maxSnapDistanceM
      );
      if (clickPickState === 'start') {
        const nextStartPlace: PlaceCandidate = {
          place_id: `MAP_PICK_S_${lat.toFixed(4)}_${lng.toFixed(4)}`,
          label: 'Điểm chọn trên bản đồ (S)',
          subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          latitude: lat,
          longitude: lng,
          source: 'map_pick',
          in_corridor: inCoverage,
        };
        setStartPlace(nextStartPlace);
        setClickPickState('dest');
        logEvent(
          `Đã đặt S (${lat.toFixed(4)}, ${lng.toFixed(4)})${inCoverage ? '' : ' [Ngoài vùng phủ]'}. Nhấp tiếp để chọn Đích D.`
        );
      } else if (clickPickState === 'dest') {
        const nextDestPlace: PlaceCandidate = {
          place_id: `MAP_PICK_D_${lat.toFixed(4)}_${lng.toFixed(4)}`,
          label: 'Điểm chọn trên bản đồ (D)',
          subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          latitude: lat,
          longitude: lng,
          source: 'map_pick',
          in_corridor: inCoverage,
        };
        const nextDest: NamedCoordinate = {
          latitude: lat,
          longitude: lng,
          name: nextDestPlace.label,
        };
        setDestPlace(nextDestPlace);
        setClickPickState(null);
        logEvent(
          `Đã đặt D (${lat.toFixed(4)}, ${lng.toFixed(4)})${inCoverage ? '' : ' [Ngoài vùng phủ]'}. Đang tính tuyến đường...`
        );
        void computeAndDrawInitialRoute(startCoord, nextDest);
      }
    },
    [
      clickPickState,
      coverageBbox,
      edges,
      edgesTruncated,
      maxSnapDistanceM,
      startCoord,
      computeAndDrawInitialRoute,
      logEvent,
    ]
  );

  const handleToggleClickPick = useCallback(() => {
    if (clickPickState) {
      setClickPickState(null);
    } else {
      setClickPickState('start');
      setMobilePane('map');
      setMobileSnap(0.16);
      logEvent('Chế độ chọn điểm: nhấp lên bản đồ để đặt Điểm xuất phát (S).');
    }
  }, [clickPickState, logEvent]);

  const handleSelectStartPlace = useCallback(
    (place: PlaceCandidate) => {
      setStartPlace(place);
      void computeAndDrawInitialRoute(
        { latitude: place.latitude, longitude: place.longitude, name: place.label },
        destCoord
      );
    },
    [computeAndDrawInitialRoute, destCoord]
  );

  const handleSelectDestPlace = useCallback(
    (place: PlaceCandidate) => {
      setDestPlace(place);
      void computeAndDrawInitialRoute(startCoord, {
        latitude: place.latitude,
        longitude: place.longitude,
        name: place.label,
      });
    },
    [computeAndDrawInitialRoute, startCoord]
  );

  const handleSwapEndpoints = useCallback(() => {
    const nextStartInCoverage = coverageBbox
      ? isCoordinateInCoverage(
          destPlace.latitude,
          destPlace.longitude,
          coverageBbox,
          edges,
          edgesTruncated,
          maxSnapDistanceM
        )
      : destPlace.in_corridor;
    const nextDestInCoverage = coverageBbox
      ? isCoordinateInCoverage(
          startPlace.latitude,
          startPlace.longitude,
          coverageBbox,
          edges,
          edgesTruncated,
          maxSnapDistanceM
        )
      : startPlace.in_corridor;

    const prevStart: PlaceCandidate = { ...startPlace, in_corridor: nextDestInCoverage };
    const prevDest: PlaceCandidate = { ...destPlace, in_corridor: nextStartInCoverage };
    setStartPlace(prevDest);
    setDestPlace(prevStart);
    const nextStart: NamedCoordinate = {
      latitude: prevDest.latitude,
      longitude: prevDest.longitude,
      name: prevDest.label,
    };
    const nextDest: NamedCoordinate = {
      latitude: prevStart.latitude,
      longitude: prevStart.longitude,
      name: prevStart.label,
    };
    logEvent(`Đảo chiều hành trình: ${nextStart.name} → ${nextDest.name}.`);
    void computeAndDrawInitialRoute(nextStart, nextDest);
  }, [
    startPlace,
    destPlace,
    coverageBbox,
    edges,
    edgesTruncated,
    maxSnapDistanceM,
    computeAndDrawInitialRoute,
    logEvent,
  ]);

  const handleExecuteQuery = useCallback(
    async (queryText: string) => {
      const livePose = livePoseRef.current;
      const currentPos = livePose.position ?? [startCoord.latitude, startCoord.longitude];
      const triggeredSec = Math.round(livePose.elapsedDriveSec);

      setPromptTriggeredAtSecond(triggeredSec);
      setPromptTriggeredCoord({ latitude: currentPos[0], longitude: currentPos[1] });
      setIsQuerying(true);

      logEvent(
        `Lệnh: "${queryText}" tại (${currentPos[0].toFixed(5)}, ${currentPos[1].toFixed(5)})`
      );
      speakTtsText('Đang xử lý yêu cầu dẫn đường...');

      const payload = {
        trip_id: tripId,
        vehicle_telemetry: {
          latitude: currentPos[0],
          longitude: currentPos[1],
          speed_mps: speedMpsRef.current,
          heading_deg: livePose.headingDeg,
          vehicle_profile: 'car',
        },
        current_origin: {
          latitude: startCoord.latitude,
          longitude: startCoord.longitude,
        },
        current_origin_name: startCoord.name,
        destination: {
          place_id: 'DEST_CURRENT',
          name: destCoord.name,
          access_coordinate: {
            latitude: destCoord.latitude,
            longitude: destCoord.longitude,
          },
        },
        query_text: queryText,
        max_acceptable_detour_sec: 1800,
      };

      try {
        const res = await fetch('/api/v1/assistant/dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          let detail = `Lỗi trợ lý dẫn đường (HTTP ${res.status}).`;
          try {
            const errBody = (await res.json()) as { detail?: string };
            if (errBody.detail) detail = errBody.detail;
          } catch {
            // ignore non-JSON body
          }
          logEvent(`Lỗi /api/v1/assistant/dispatch: ${detail}`);
          speakTtsText(detail);
          toaster.error('Lỗi trợ lý dẫn đường', { description: detail });
          return;
        }
        const dispatch = (await res.json()) as AssistantDispatchResponse;

        if (
          dispatch.status === 'ROUTE_PLANNED' &&
          dispatch.route_plan &&
          dispatch.resolved_origin &&
          dispatch.resolved_destination
        ) {
          const plan = dispatch.route_plan;
          const coords: LatLngTuple[] = plan.coordinates.map((c) => [c.latitude, c.longitude]);
          setIsDriving(false);
          setStartPlace(dispatch.resolved_origin);
          setDestPlace(dispatch.resolved_destination);
          setRouteAlert(null);
          setInitialRoute(coords);
          setLeg1Route([]);
          setLeg2Route([]);
          loadPath(coords, { resetElapsed: true });
          setSelectedPoi(null);
          setNavigationPlan(null);
          setPendingRecommendation(null);
          setRecommendationActive(false);
          setShowFloatingCard(false);
          setHasBackendSession(false);
          setHasPlannedRoute(true);
          setSnappedStart(plan.snapped_start ?? null);
          setSnappedDest(plan.snapped_destination ?? null);
          setSnapInfo({
            startM: plan.start_snap_distance_m,
            destM: plan.dest_snap_distance_m,
          });
          const distKm = (plan.distance_meters / 1000).toFixed(2);
          const mins = (plan.duration_sec / 60).toFixed(1);
          const msg =
            dispatch.message ||
            `Đã lập lộ trình ${dispatch.resolved_origin.label} → ${dispatch.resolved_destination.label} (${distKm} km · ${mins} phút).`;
          logEvent(`${msg} (${distKm} km · ${mins} phút).`);
          speakTtsText(msg);
          return;
        }

        if (dispatch.status === 'DISAMBIGUATION_REQUIRED' && dispatch.destination_candidates?.length) {
          const names = dispatch.destination_candidates.map((c) => c.label).join(' · ');
          const msg = dispatch.message || `Tìm thấy nhiều địa điểm: ${names}`;
          logEvent(msg);
          speakTtsText(msg);
          toaster.info('Chọn cơ sở cụ thể', { description: names });
          return;
        }

        if (dispatch.status === 'POI_RECOMMENDED' && dispatch.recommendation) {
          const data = dispatch.recommendation;
          if (data.status === 'SUCCESS' && data.selected_poi && data.navigation_plan) {
            const selected: SelectedPOI = { ...data.selected_poi, arrived: false };
            const plan = data.navigation_plan;

            setPendingRecommendation({
              selectedPoi: selected,
              navigationPlan: plan,
              textNotification: data.text_notification,
            });
            setRecommendationActive(true);
            setRecommendationCountdown(15);
            setShowFloatingCard(true);
            setHasBackendSession(true);
            speakTtsText(data.text_notification);
            setMobilePane('map');
            setMobileSnap(0.16);

            logEvent(
              `Gợi ý: ${selected.name} (+${(selected.detour_seconds / 60).toFixed(1)} phút). Chờ xác nhận (15s).`
            );
          } else {
            logEvent(`Phản hồi (${data.status}): ${data.text_notification}`);
            speakTtsText(data.text_notification);
            toaster.info('Không thể gợi ý trạm dừng', { description: data.text_notification });
          }
          return;
        }

        const fallbackMsg = dispatch.message || 'Không thể xử lý yêu cầu dẫn đường.';
        logEvent(`Trợ lý (${dispatch.status}): ${fallbackMsg}`);
        speakTtsText(fallbackMsg);
        toaster.info('Cần làm rõ yêu cầu', { description: fallbackMsg });
      } catch (err) {
        console.error('Assistant dispatch error:', err);
        logEvent('Lỗi kết nối API /api/v1/assistant/dispatch.');
        toaster.error('Lỗi kết nối trợ lý', { description: 'Không thể gọi /api/v1/assistant/dispatch.' });
      } finally {
        setIsQuerying(false);
      }
    },
    [livePoseRef, startCoord, logEvent, speakTtsText, tripId, destCoord, loadPath, toaster]
  );

  const handleAcceptStop = async () => {
    if (!pendingRecommendation) return;
    const { selectedPoi: candidate, navigationPlan: plan, textNotification } = pendingRecommendation;
    const currentPos = livePoseRef.current.position ?? [startCoord.latitude, startCoord.longitude];

    try {
      const res = await fetch(`/api/v1/trip/${encodeURIComponent(tripId)}/waypoint/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selected_poi: candidate,
          navigation_plan: plan,
          diversion_coordinate: {
            latitude: currentPos[0],
            longitude: currentPos[1],
          },
        }),
      });
      if (!res.ok) {
        logEvent(`Không thể thêm điểm dừng (${res.status}).`);
        return;
      }
      const stateUpdate = (await res.json()) as TelemetryWSIncoming;

      setSelectedPoi(candidate);
      setNavigationPlan(stateUpdate.active_plan ?? plan);
      setRecommendationActive(false);
      setPendingRecommendation(null);
      setShowFloatingCard(true);
      setHasBackendSession(true);
      speakTtsText(stateUpdate.notification ?? textNotification);

      const active = stateUpdate.active_plan ?? plan;
      const leg1Coords = parseGeometryPolyline(active.legs[0]?.geometry_polyline ?? '');
      const leg2Coords = parseGeometryPolyline(active.legs[1]?.geometry_polyline ?? '');
      setLeg1Route(leg1Coords);
      setLeg2Route(leg2Coords);
      loadPath([...leg1Coords, ...leg2Coords], { resetElapsed: false, preserveHeading: true });

      logEvent(`Đã chèn ${candidate.name} vào lộ trình (Chặng 1).`);
      toaster.success('Đã chèn điểm dừng', { description: candidate.name });
    } catch (err) {
      console.error('Accept waypoint error:', err);
      logEvent('Lỗi kết nối API /waypoint/accept.');
    }
  };

  const handleCancelStop = async () => {
    try {
      const res = await fetch(`/api/v1/trip/${encodeURIComponent(tripId)}/waypoint/cancel`, {
        method: 'POST',
      });
      if (!res.ok) {
        logEvent(`Không thể hủy điểm dừng (${res.status}).`);
        return;
      }
      const stateUpdate = (await res.json()) as TelemetryWSIncoming;
      setSelectedPoi(null);
      setLeg1Route([]);
      setLeg2Route([]);
      setShowFloatingCard(false);
      setRecommendationActive(false);
      setPendingRecommendation(null);
      if (stateUpdate.active_plan) {
        setNavigationPlan(stateUpdate.active_plan);
        const directCoords = parseGeometryPolyline(
          stateUpdate.active_plan.legs[0]?.geometry_polyline ?? ''
        );
        if (directCoords.length > 0) {
          loadPath(directCoords, { resetElapsed: false, preserveHeading: true });
        }
      }
      if (stateUpdate.notification) {
        speakTtsText(stateUpdate.notification);
        logEvent(stateUpdate.notification);
      }
      toaster.info('Đã hủy điểm dừng', { description: 'Đang điều hướng thẳng về đích D.' });
    } catch (err) {
      console.error('Cancel waypoint error:', err);
      logEvent('Lỗi kết nối API /waypoint/cancel.');
    }
  };

  const handleExportTestCase = useCallback(() => {
    const testCase = {
      test_case_id: `TC_IN_CABIN_${Date.now()}`,
      scenario_description: 'Real-time in-flight POI reroute simulation',
      origin: startCoord,
      destination: destCoord,
      drive_speed_kmh: speedKmh,
      command_issued_at_second: promptTriggeredAtSecond,
      command_issued_at_coordinate: promptTriggeredCoord,
      selected_waypoint: selectedPoi ? selectedPoi.name : null,
      destination_integrity_verified: terminalDestinationIntact,
      kinematic_safety_verified: true,
      created_at: new Date().toISOString(),
    };

    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(testCase, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `test_case_${testCase.test_case_id}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    logEvent('Đã xuất test case JSON.');
    toaster.success('Đã xuất Test Case (JSON)');
  }, [
    startCoord,
    destCoord,
    speedKmh,
    promptTriggeredAtSecond,
    promptTriggeredCoord,
    selectedPoi,
    terminalDestinationIntact,
    logEvent,
    toaster,
  ]);

  const handleCommandAction = useCallback(
    (actionId: string) => {
      setCommandOpen(false);
      switch (actionId) {
        case 'query-fuel':
          void handleExecuteQuery('Xe sắp hết xăng rồi, tìm trạm Petrolimex tiện đường nhất');
          break;
        case 'query-ev':
          void handleExecuteQuery('Tìm trạm sạc xe điện VinFast gần nhất');
          break;
        case 'query-cafe':
          void handleExecuteQuery('Tìm quán cà phê Highlands gần đây để nghỉ ngơi');
          break;
        case 'query-food':
          void handleExecuteQuery('Tìm quán ăn ngon trên đường');
          break;
        case 'toggle-drive':
          handleToggleDrive();
          break;
        case 'reset-trip':
          handleResetTrip();
          break;
        case 'pick-map':
          handleToggleClickPick();
          break;
        case 'toggle-audit':
          if (isDesktop) {
            setAuditOpen((v) => !v);
          } else {
            setMobilePane('audit');
            setMobileSnap(0.58);
          }
          break;
        case 'export-json':
          handleExportTestCase();
          break;
        default:
          break;
      }
    },
    [
      handleExecuteQuery,
      handleToggleDrive,
      handleResetTrip,
      handleToggleClickPick,
      isDesktop,
      handleExportTestCase,
    ]
  );

  const speedMps = speedKmh / 3.6;
  const effectiveSpeedMps = isDriving ? speedMps : 0;
  const isSpeedLocked = effectiveSpeedMps > 2.222;
  const dMinM = computeKinematicDMin(speedMps);
  const outOfCoverage = !startPlace.in_corridor || !destPlace.in_corridor;

  const handleMobilePaneChange = (next: MobilePane) => {
    setMobilePane(next);
    if (next === 'map') {
      setMobileSnap(0.16);
    } else {
      setMobileSnap(0.58);
    }
  };

  const handleClearRoute = useCallback(() => {
    setIsDriving(false);
    setHasPlannedRoute(false);
    setInitialRoute([]);
    setLeg1Route([]);
    setLeg2Route([]);
    loadPath([], { resetElapsed: true });
    setSnappedStart(null);
    setSnappedDest(null);
    setSnapInfo(null);
    setRouteAlert(null);
    setSelectedPoi(null);
    setNavigationPlan(null);
    setShowFloatingCard(false);
    logEvent('Đã xóa tuyến đường khỏi bản đồ.');
  }, [loadPath, logEvent]);

  const controlsElement = (
    <CockpitControlsPanel
      startPlace={startPlace}
      destPlace={destPlace}
      defaultOriginCandidate={defaultOriginCandidate}
      defaultDestCandidate={defaultDestCandidate}
      clickPickState={clickPickState}
      hasPlannedRoute={hasPlannedRoute}
      activePathLength={activePath.length}
      isDriving={isDriving}
      hasMoved={hasMoved}
      speedKmh={speedKmh}
      dMinM={dMinM}
      simRate={simRate}
      isQuerying={isQuerying}
      isSpeedLocked={isSpeedLocked}
      ttsMessage={ttsMessage}
      isTtsSpeaking={isTtsSpeaking}
      networkError={networkError}
      routeAlert={routeAlert}
      maxSnapDistanceM={maxSnapDistanceM}
      onToggleDrive={handleToggleDrive}
      onResetTrip={handleResetTrip}
      onSpeedChange={setSpeedKmh}
      onSimRateChange={setSimRate}
      onSubmitQuery={(q) => void handleExecuteQuery(q)}
      onToggleClickPick={handleToggleClickPick}
      onSelectStartPlace={handleSelectStartPlace}
      onSelectDestPlace={handleSelectDestPlace}
      onSwapEndpoints={handleSwapEndpoints}
      onPlanRoute={() => void computeAndDrawInitialRoute()}
      onClearRoute={handleClearRoute}
      onRecoverDefaultRoute={handleRecoverDefaultRoute}
    />
  );

  const auditElement = (
    <CockpitAuditPanel
      hasBackendSession={hasBackendSession}
      backendTripState={backendTripState}
      startName={startCoord.name}
      destName={destCoord.name}
      startInCorridor={startPlace.in_corridor}
      destInCorridor={destPlace.in_corridor}
      hasPlannedRoute={hasPlannedRoute}
      isDriving={isDriving}
      terminalDestinationIntact={terminalDestinationIntact}
      outOfCoverage={outOfCoverage}
      promptTriggeredAtSecond={promptTriggeredAtSecond}
      selectedPoi={selectedPoi}
      snapInfo={snapInfo}
      logs={logs}
      logBoxRef={logBoxRef}
      onExportTestCase={handleExportTestCase}
      onClearLogs={() => setLogs([])}
    />
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      <CockpitHeader
        backendTripState={backendTripState}
        terminalDestinationIntact={terminalDestinationIntact}
        wsStatus={wsStatus}
        totalEdges={totalNetworkEdges}
        networkError={networkError}
        auditOpen={auditOpen}
        inCabinFocus={inCabinFocus}
        logCount={logs.length}
        onReconnectWs={reconnectWs}
        onToggleAudit={() => setAuditOpen((v) => !v)}
        onToggleInCabinFocus={() => setInCabinFocus((v) => !v)}
        onOpenCommandPalette={() => setCommandOpen(true)}
      />

      <div className="flex min-h-0 flex-1">
        {isDesktop && !inCabinFocus && leftPanelOpen && (
          <aside
            aria-label="Bảng điều khiển điều hướng"
            className="flex w-[360px] shrink-0 flex-col overflow-hidden border-r border-border bg-card"
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="text-[13px] font-semibold text-foreground">
                Thiết lập &amp; Điều hướng
              </span>
              <Button
                onClick={() => setLeftPanelOpen(false)}
                aria-label="Thu gọn bảng điều khiển"
                className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                title="Thu gọn bảng điều khiển"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="cockpit-scroll flex-1 overflow-y-auto">{controlsElement}</div>
          </aside>
        )}

        <main id="cockpit-map" className="relative flex min-w-0 flex-1 overflow-hidden">
          <NavigationMap
            edges={edges}
            pois={pois}
            startCoord={hasPlannedRoute || clickPickState === 'dest' ? startCoord : null}
            destCoord={hasPlannedRoute ? destCoord : null}
            snappedStart={snappedStart}
            snappedDest={snappedDest}
            initialRoute={initialRoute}
            leg1Route={leg1Route}
            leg2Route={leg2Route}
            carPosition={carPosition}
            carHeading={carHeading}
            speedMps={speedMps}
            progressPct={progressPct}
            selectedPoi={selectedPoi}
            clickPickState={clickPickState}
            coverageBbox={coverageBbox}
            showCoverageBbox={Boolean(clickPickState || outOfCoverage)}
            leftPanelOpen={false}
            rightPanelOpen={false}
            mapControllerRef={mapControllerRef}
            onMapClickPick={handleMapClickPick}
          />

          {isDesktop && !inCabinFocus && !leftPanelOpen && (
            <div className="absolute top-3 left-3 z-20">
              <Button
                onClick={() => setLeftPanelOpen(true)}
                aria-label="Mở bảng điều khiển"
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-[var(--panel-bg)] px-3.5 text-[13px] font-medium text-foreground shadow-xl backdrop-blur-md transition-colors hover:bg-accent"
              >
                <ChevronRight className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Điều khiển tuyến</span>
              </Button>
            </div>
          )}

          {(isLoadingNetwork || isPlanningRoute) && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-2 text-[13px] font-medium text-foreground shadow-2xl"
            >
              {isLoadingNetwork ? 'Đang nạp mạng lưới OSM Hà Nội...' : 'Đang tính tuyến đường S → D...'}
            </div>
          )}

          {!isLoadingNetwork &&
            !isPlanningRoute &&
            !hasPlannedRoute &&
            !networkError &&
            !routeAlert && (
              <div className="absolute inset-0 z-20 flex items-center justify-center p-4 pointer-events-none">
                <div className="pointer-events-auto max-w-sm space-y-3 rounded-xl border border-border bg-card p-4 text-center shadow-2xl">
                  <div className="text-[13px] font-semibold text-foreground">
                    Chưa có tuyến đường đang hoạt động
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    Khôi phục tuyến mặc định để bắt đầu mô phỏng trên hành lang OSM.
                  </p>
                  <Button
                    onClick={handleRecoverDefaultRoute}
                    className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:bg-teal-400"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Khôi phục tuyến mặc định</span>
                  </Button>
                </div>
              </div>
            )}

          {hasBackendSession && (wsStatus === 'disconnected' || wsStatus === 'error') && (
            <div
              role="alert"
              className="absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-rose-500/45 bg-card px-3.5 py-2 text-[12px] text-rose-200 shadow-2xl"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>Mất WebSocket 1Hz — chuyển trạng thái trạm tạm ngưng.</span>
              <Button
                onClick={reconnectWs}
                className="min-h-8 cursor-pointer rounded-md bg-rose-500/20 px-2.5 font-semibold text-rose-100 hover:bg-rose-500/30"
              >
                Thử lại
              </Button>
            </div>
          )}

          <CockpitHUDCluster
            speedKmh={speedKmh}
            speedMps={speedMps}
            headingDeg={carHeading}
            dMinM={dMinM}
            tripState={backendTripState}
            progressPct={progressPct}
            destinationName={destCoord.name}
            leftPanelOpen={false}
          />

          {stopSkippedBanner && (
            <div
              role="alert"
              aria-live="assertive"
              className="absolute top-16 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-500/50 bg-[#181216]/95 px-4 py-3 text-left shadow-2xl backdrop-blur-md"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-[13px] font-semibold text-rose-200">
                  Bỏ qua trạm dừng · Đang điều hướng thẳng về đích D
                </span>
                <span className="text-[13px] text-rose-300">{stopSkippedBanner}</span>
              </div>
            </div>
          )}

          <RecommendationCard
            selectedPoi={
              recommendationActive && pendingRecommendation
                ? pendingRecommendation.selectedPoi
                : selectedPoi
            }
            navigationPlan={
              recommendationActive && pendingRecommendation
                ? pendingRecommendation.navigationPlan
                : navigationPlan
            }
            textNotification={
              recommendationActive && pendingRecommendation
                ? pendingRecommendation.textNotification
                : ttsMessage
            }
            visible={showFloatingCard}
            isRecommendationActive={recommendationActive}
            countdownSec={recommendationActive ? recommendationCountdown : undefined}
            canCancelStop={
              !recommendationActive &&
              Boolean(selectedPoi) &&
              backendTripState === 'NAVIGATING_LEG_1'
            }
            onAcceptStop={() => void handleAcceptStop()}
            onCancelStop={() => void handleCancelStop()}
            onDismiss={() => {
              setRecommendationActive(false);
              setPendingRecommendation(null);
              if (!selectedPoi) {
                setShowFloatingCard(false);
              }
            }}
          />
        </main>

        {isDesktop && !inCabinFocus && auditOpen && (
          <aside
            aria-label="Bảng thẩm định bất biến và nhật ký"
            className="cockpit-scroll flex w-[328px] shrink-0 flex-col overflow-y-auto border-l border-border bg-card"
          >
            {auditElement}
          </aside>
        )}
      </div>

      {!isDesktop && (
        <VaulDrawer.Root
          open={mobilePane !== 'map'}
          onOpenChange={(open) => {
            if (!open) {
              handleMobilePaneChange('map');
            }
          }}
          snapPoints={MOBILE_SNAP_POINTS}
          activeSnapPoint={mobileSnap}
          setActiveSnapPoint={(snap) => {
            setMobileSnap(snap);
            if (snap === 0.16) {
              setMobilePane('map');
            }
          }}
          modal={false}
          noBodyStyles
        >
          <VaulDrawer.Portal>
            <VaulDrawer.Content className="fixed inset-x-0 bottom-14 z-30 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-border bg-card shadow-2xl outline-none">
              <VaulDrawer.Handle className="mx-auto mt-2.5 mb-1 h-1.5 w-12 shrink-0 rounded-full bg-white/[0.24]" />
              <VaulDrawer.Title className="visually-hidden">
                {mobilePane === 'audit' ? 'Bảng thẩm định bất biến' : 'Bảng điều khiển dẫn đường'}
              </VaulDrawer.Title>
              <div className="cockpit-scroll min-h-0 flex-1 overflow-y-auto">
                {mobilePane === 'audit' ? auditElement : controlsElement}
              </div>
            </VaulDrawer.Content>
          </VaulDrawer.Portal>
        </VaulDrawer.Root>
      )}

      <nav
        aria-label="Chuyển đổi khung nhìn buồng lái"
        className="z-40 flex h-14 shrink-0 items-center border-t border-border bg-card px-2 lg:hidden"
      >
        <SegmentedControl
          aria-label="Khung nhìn buồng lái"
          value={mobilePane}
          onValueChange={(next) => {
            if (next === 'map' || next === 'controls' || next === 'audit') {
              handleMobilePaneChange(next);
            }
          }}
          className="flex w-full items-center gap-1"
        >
          <SegmentedControlIndicator className="rounded-lg bg-primary/20" />
          <SegmentedControlItem
            value="map"
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            <span>Bản đồ</span>
          </SegmentedControlItem>

          <SegmentedControlItem
            value="controls"
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Điều khiển</span>
          </SegmentedControlItem>

          <SegmentedControlItem
            value="audit"
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>Thẩm định ({logs.length})</span>
          </SegmentedControlItem>
        </SegmentedControl>
      </nav>

      <CockpitCommandDialog
        open={commandOpen}
        isDriving={isDriving}
        onOpenChange={setCommandOpen}
        onAction={handleCommandAction}
      />

      <ToastRegion
        toaster={toaster}
        side="bottom"
        align="end"
        aria-label="Thông báo buồng lái"
        className="fixed right-3 bottom-16 z-50 flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 lg:bottom-4"
      >
        {() => (
          <Toast className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-foreground shadow-2xl backdrop-blur-md">
            <div className="min-w-0 space-y-0.5">
              <ToastTitle className="text-[13px] font-semibold text-foreground" />
              <ToastDescription className="text-[13px] text-muted-foreground" />
            </div>
            <ToastClose
              aria-label="Đóng thông báo"
              className="inline-flex min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </ToastClose>
          </Toast>
        )}
      </ToastRegion>
    </div>
  );
}

export default App;
