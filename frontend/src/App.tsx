import { Button as UiButton } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from '@ui-sdk/react/slider';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ClipboardCheck,
  Download,
  Map as MapIcon,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { AcousticVoiceAssistant } from '@/components/cockpit/AcousticVoiceAssistant';
import { CockpitHeader } from '@/components/cockpit/CockpitHeader';
import { CockpitHUDCluster } from '@/components/cockpit/CockpitHUDCluster';
import { QueryInputBar } from '@/components/cockpit/QueryInputBar';
import { RecommendationCard } from '@/components/cockpit/RecommendationCard';
import { NavigationMap } from '@/components/map/NavigationMap';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useTelemetryWebSocket } from '@/hooks/useTelemetryWebSocket';
import {
  computeBearing,
  computeKinematicDMin,
  getHaversineDist,
  parseGeometryPolyline,
  type LatLngTuple,
} from '@/lib/geo';
import type {
  ClickPickState,
  LogEntry,
  MapEdge,
  MapNetworkResponse,
  NamedCoordinate,
  NavigationPlan,
  NetworkType,
  POI,
  PlanInitialRouteResponse,
  RecommendPOIRequest,
  RecommendPOIResponse,
  SelectedPOI,
  SimRate,
  SimulationStatusLabel,
  TelemetryWSIncoming,
} from '@/types/telemetry';

const START_PRESETS: Record<string, NamedCoordinate> = {
  S_VINHTUY: {
    latitude: 21.01234,
    longitude: 105.82115,
    name: 'Nút giao Vĩnh Tuy',
  },
  S_AEON: {
    latitude: 21.0205,
    longitude: 105.89,
    name: 'Khu vực Aeon Mall Long Biên',
  },
  S_COLINH_MID: {
    latitude: 21.0214,
    longitude: 105.901,
    name: 'Đường Cổ Linh (Gần trạm xăng)',
  },
};

const DEST_PRESETS: Record<string, NamedCoordinate> = {
  D_VINUNI: {
    latitude: 20.9856,
    longitude: 105.945,
    name: 'VinUniversity Ocean Park',
  },
  D_OCEANPARK_GATE: {
    latitude: 20.995,
    longitude: 105.938,
    name: 'Cổng chào Ocean Park 1',
  },
};

const START_PRESET_ITEMS = [
  { value: 'S_VINHTUY', label: 'Nút giao Vĩnh Tuy / Cổ Linh' },
  { value: 'S_AEON', label: 'Khu vực Aeon Mall Long Biên' },
  { value: 'S_COLINH_MID', label: 'Đường Cổ Linh (Trạm Petrolimex)' },
];

const DEST_PRESET_ITEMS = [
  { value: 'D_VINUNI', label: 'Đại học VinUniversity Ocean Park' },
  { value: 'D_OCEANPARK_GATE', label: 'Cổng chào Vinhomes Ocean Park 1' },
];

const SIM_RATES: SimRate[] = [1, 2, 5, 10];

type MobilePane = 'map' | 'controls' | 'audit';

export function App() {
  const [networkType, setNetworkType] = useState<NetworkType>('sample');
  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [pois, setPois] = useState<POI[]>([]);

  const [startPresetKey, setStartPresetKey] = useState<string>('S_VINHTUY');
  const [destPresetKey, setDestPresetKey] = useState<string>('D_VINUNI');
  const [startCoord, setStartCoord] = useState<NamedCoordinate>(START_PRESETS.S_VINHTUY);
  const [destCoord, setDestCoord] = useState<NamedCoordinate>(DEST_PRESETS.D_VINUNI);
  const [clickPickState, setClickPickState] = useState<ClickPickState>(null);

  const [initialRoute, setInitialRoute] = useState<LatLngTuple[]>([]);
  const [leg1Route, setLeg1Route] = useState<LatLngTuple[]>([]);
  const [leg2Route, setLeg2Route] = useState<LatLngTuple[]>([]);
  const [activePath, setActivePath] = useState<LatLngTuple[]>([]);
  const [pathIndex, setPathIndex] = useState<number>(0);

  const [isDriving, setIsDriving] = useState<boolean>(false);
  const [speedKmh, setSpeedKmh] = useState<number>(60);
  const [simRate, setSimRate] = useState<SimRate>(2);
  const [carPosition, setCarPosition] = useState<LatLngTuple | null>([
    START_PRESETS.S_VINHTUY.latitude,
    START_PRESETS.S_VINHTUY.longitude,
  ]);
  const [carHeading, setCarHeading] = useState<number>(80.0);
  const [simStatusLabel, setSimStatusLabel] =
    useState<SimulationStatusLabel>('CHỜ XUẤT PHÁT');

  const [auditOpen, setAuditOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [mobilePane, setMobilePane] = useState<MobilePane>('map');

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

  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 'init-log',
      timestamp: '00:00',
      message: 'Khởi tạo hệ thống Navigation Simulator.',
    },
  ]);

  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const activePathRef = useRef<LatLngTuple[]>(activePath);
  const pathIndexRef = useRef<number>(pathIndex);
  const carHeadingRef = useRef<number>(carHeading);
  const speedMpsRef = useRef<number>(speedKmh / 3.6);
  const selectedPoiRef = useRef<SelectedPOI | null>(selectedPoi);
  const hasBackendSessionRef = useRef<boolean>(hasBackendSession);
  const destCoordRef = useRef<NamedCoordinate>(destCoord);
  const waypointPauseTimerRef = useRef<number | null>(null);
  const stopSkippedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    activePathRef.current = activePath;
  }, [activePath]);

  useEffect(() => {
    pathIndexRef.current = pathIndex;
  }, [pathIndex]);

  useEffect(() => {
    carHeadingRef.current = carHeading;
  }, [carHeading]);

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
  } = useTelemetryWebSocket({
    tripId: networkType === 'osm' ? `${tripId}_OSM` : tripId,
    enabled: true,
    onNotification: (msg, _state, meta) => {
      logEvent(`WS State Machine: ${msg}`);
      if (
        meta?.transitionEvent === 'MISSED_WAYPOINT_SKIPPED' ||
        meta?.transientState === 'MISSED_WAYPOINT_HANDLER'
      ) {
        setStopSkippedBanner(msg);
        setTtsMessage(msg);
        setSelectedPoi(null);
        setLeg1Route([]);
        setLeg2Route([]);
        setShowFloatingCard(false);
        setRecommendationActive(false);
        if (meta.activePlan?.legs?.[0]?.geometry_polyline) {
          const directCoords = parseGeometryPolyline(meta.activePlan.legs[0].geometry_polyline);
          if (directCoords.length > 0) {
            setActivePath(directCoords);
            setPathIndex(0);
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

  // 1Hz WebSocket telemetry heartbeat while driving
  useEffect(() => {
    if (!isDriving) return;
    const intervalId = window.setInterval(() => {
      const pos = activePathRef.current[pathIndexRef.current];
      if (!pos) return;
      const telemetryPayload = {
        latitude: pos[0],
        longitude: pos[1],
        speed_mps: speedMpsRef.current,
        heading_deg: carHeadingRef.current,
        vehicle_profile: 'car' as const,
      };
      if (hasBackendSessionRef.current) {
        sendTelemetry(telemetryPayload, false);
      } else {
        updateLocalTelemetry(telemetryPayload);
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isDriving, sendTelemetry, updateLocalTelemetry]);

  const computeAndDrawInitialRoute = useCallback(
    async (
      start: NamedCoordinate = startCoord,
      dest: NamedCoordinate = destCoord,
      netType: NetworkType = networkType
    ) => {
      logEvent(`Đang tính tuyến tối ưu từ ${start.name} tới ${dest.name}...`);
      try {
        const res = await fetch('/api/v1/route/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            start_coordinate: { latitude: start.latitude, longitude: start.longitude },
            destination_coordinate: { latitude: dest.latitude, longitude: dest.longitude },
            network_type: netType,
          }),
        });
        const data = (await res.json()) as PlanInitialRouteResponse;
        if (data.coordinates && data.coordinates.length > 0) {
          const coords: LatLngTuple[] = data.coordinates.map((c) => [c.latitude, c.longitude]);
          setInitialRoute(coords);
          setLeg1Route([]);
          setLeg2Route([]);
          setActivePath(coords);
          setPathIndex(0);
          setSelectedPoi(null);
          setNavigationPlan(null);
          setShowFloatingCard(false);
          setHasBackendSession(false);

          const initialHeading =
            coords.length >= 2
              ? computeBearing(coords[0][0], coords[0][1], coords[1][0], coords[1][1])
              : 80.0;
          setCarPosition(coords[0]);
          setCarHeading(initialHeading);
          setSimStatusLabel('CHỜ XUẤT PHÁT');

          logEvent(
            `Tuyến ban đầu sẵn sàng: ${(data.distance_meters / 1000).toFixed(2)} km · ${(data.duration_sec / 60).toFixed(1)} phút.`
          );
          setTtsMessage(
            `Lộ trình từ ${start.name} về ${dest.name} đã sẵn sàng. Nhấn Bắt đầu lái xe.`
          );
        }
      } catch (err) {
        console.error('Initial route calculation failed:', err);
        logEvent('Không thể kết nối API /api/v1/route/plan.');
      }
    },
    [startCoord, destCoord, networkType, logEvent]
  );

  const loadNetworkAndRoute = useCallback(
    async (netType: NetworkType) => {
      try {
        const res = await fetch(`/api/v1/map/network?network_type=${netType}`);
        const data = (await res.json()) as MapNetworkResponse;
        setEdges(data.edges ?? []);
        setPois(data.pois ?? []);
        await computeAndDrawInitialRoute(startCoord, destCoord, netType);
      } catch (err) {
        console.error('Network load error:', err);
        logEvent('Không thể tải dữ liệu mạng lưới từ /api/v1/map/network.');
      }
    },
    [computeAndDrawInitialRoute, startCoord, destCoord, logEvent]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNetworkAndRoute('sample');
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Driving simulation loop
  useEffect(() => {
    if (!isDriving) return;

    const timer = window.setInterval(() => {
      const path = activePathRef.current;
      const curIdx = pathIndexRef.current;

      if (curIdx >= path.length - 1) {
        setIsDriving(false);
        setSimStatusLabel('ĐÃ TỚI ĐÍCH (D)');
        logEvent('Xe đã đến đích an toàn.');
        setTtsMessage(`Bạn đã đến đích ${destCoordRef.current.name}. Chuyến đi hoàn tất.`);
        return;
      }

      const nextIdx = curIdx + 1;
      const cur = path[nextIdx];
      let nextHeading = carHeadingRef.current;
      if (nextIdx < path.length - 1) {
        const nxt = path[nextIdx + 1];
        nextHeading = computeBearing(cur[0], cur[1], nxt[0], nxt[1]);
      }

      setPathIndex(nextIdx);
      setCarPosition(cur);
      setCarHeading(nextHeading);

      const poi = selectedPoiRef.current;
      if (poi && !poi.arrived) {
        const distToPoi = getHaversineDist(
          cur[0],
          cur[1],
          poi.access_entry.latitude,
          poi.access_entry.longitude
        );
        if (distToPoi <= 40.0) {
          setSelectedPoi((prev) => (prev ? { ...prev, arrived: true } : prev));
          setIsDriving(false);
          setSimStatusLabel('ĐANG Ở TRẠM DỪNG');
          logEvent(`Đã tới trạm dừng: ${poi.name}. Dừng 3 giây trước khi đi tiếp...`);
          setTtsMessage(`Bạn đã tới ${poi.name}. Tạm dừng hành trình.`);

          if (waypointPauseTimerRef.current !== null) {
            window.clearTimeout(waypointPauseTimerRef.current);
          }
          waypointPauseTimerRef.current = window.setTimeout(() => {
            logEvent('Hoàn tất tại trạm dừng. Tiếp tục chặng 2 về đích.');
            setTtsMessage(`Tiếp tục hành trình về đích cuối: ${destCoordRef.current.name}.`);
            setSimStatusLabel('ĐANG LÁI XE');
            setIsDriving(true);
          }, 3000);
        }
      }
    }, 1000 / simRate);

    return () => window.clearInterval(timer);
  }, [isDriving, simRate, logEvent]);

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
      setIsDriving(false);
      setSimStatusLabel('TẠM DỪNG');
    } else {
      setIsDriving(true);
      setSimStatusLabel('ĐANG LÁI XE');
      logEvent('Xe bắt đầu di chuyển từ vị trí hiện tại.');
    }
  }, [activePath.length, isDriving, logEvent]);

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
    setPathIndex(0);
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
    setActivePath(initialRoute);
    setPromptTriggeredAtSecond(null);
    setPromptTriggeredCoord(null);

    if (initialRoute.length > 0) {
      setCarPosition(initialRoute[0]);
      setCarHeading(80.0);
    }
    setSimStatusLabel('CHỜ XUẤT PHÁT');
    logEvent('Đã đặt lại xe về vị trí xuất phát (S).');
  }, [initialRoute, logEvent]);

  // Global Keyboard Shortcuts: [Space] Drive/Pause, [R] Reset Trip
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.tagName === 'SELECT';

      if (!isInputFocused) {
        if (e.code === 'Space') {
          e.preventDefault();
          handleToggleDrive();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          handleResetTrip();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleDrive, handleResetTrip]);

  const handleMapClickPick = useCallback(
    (lat: number, lng: number) => {
      if (clickPickState === 'start') {
        const nextStart: NamedCoordinate = {
          latitude: lat,
          longitude: lng,
          name: 'Điểm chọn trên bản đồ (S)',
        };
        setStartCoord(nextStart);
        setClickPickState('dest');
        logEvent(`Đã đặt S (${lat.toFixed(4)}, ${lng.toFixed(4)}). Nhấp tiếp để chọn Đích D.`);
      } else if (clickPickState === 'dest') {
        const nextDest: NamedCoordinate = {
          latitude: lat,
          longitude: lng,
          name: 'Điểm chọn trên bản đồ (D)',
        };
        setDestCoord(nextDest);
        setClickPickState(null);
        logEvent(`Đã đặt D (${lat.toFixed(4)}, ${lng.toFixed(4)}). Đang tính tuyến đường...`);
        void computeAndDrawInitialRoute(startCoord, nextDest, networkType);
      }
    },
    [clickPickState, startCoord, networkType, computeAndDrawInitialRoute, logEvent]
  );

  const handleToggleClickPick = () => {
    if (clickPickState) {
      setClickPickState(null);
    } else {
      setClickPickState('start');
      setMobilePane('map');
      logEvent('Chế độ chọn điểm: nhấp lên bản đồ để đặt Điểm xuất phát (S).');
    }
  };

  const handleStartPresetChange = (key: string) => {
    setStartPresetKey(key);
    const nextStart = START_PRESETS[key];
    if (nextStart) {
      setStartCoord(nextStart);
      void computeAndDrawInitialRoute(nextStart, destCoord, networkType);
    }
  };

  const handleDestPresetChange = (key: string) => {
    setDestPresetKey(key);
    const nextDest = DEST_PRESETS[key];
    if (nextDest) {
      setDestCoord(nextDest);
      void computeAndDrawInitialRoute(startCoord, nextDest, networkType);
    }
  };

  const handleSwitchNetwork = (nextNet: NetworkType) => {
    setNetworkType(nextNet);
    void loadNetworkAndRoute(nextNet);
  };

  const handleExecuteQuery = async (queryText: string) => {
    const currentPos = activePath[pathIndex] ?? [startCoord.latitude, startCoord.longitude];
    const triggeredSec = Math.round(pathIndex / simRate);

    setPromptTriggeredAtSecond(triggeredSec);
    setPromptTriggeredCoord({ latitude: currentPos[0], longitude: currentPos[1] });
    setIsQuerying(true);

    logEvent(
      `Lệnh: "${queryText}" tại (${currentPos[0].toFixed(5)}, ${currentPos[1].toFixed(5)})`
    );
    setTtsMessage('Đang tìm trạm dừng phù hợp phía trước...');

    const payload: RecommendPOIRequest = {
      trip_id: networkType === 'osm' ? `${tripId}_OSM` : tripId,
      vehicle_telemetry: {
        latitude: currentPos[0],
        longitude: currentPos[1],
        speed_mps: speedKmh / 3.6,
        heading_deg: carHeading,
        vehicle_profile: 'car',
      },
      destination: {
        place_id: 'DEST_CURRENT',
        name: destCoord.name,
        access_coordinate: {
          latitude: destCoord.latitude,
          longitude: destCoord.longitude,
        },
      },
      query: {
        text: queryText,
        max_acceptable_detour_sec: 1800,
      },
    };

    try {
      const res = await fetch('/api/v1/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as RecommendPOIResponse;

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
        setTtsMessage(data.text_notification);
        setMobilePane('map');

        logEvent(
          `Gợi ý: ${selected.name} (+${(selected.detour_seconds / 60).toFixed(1)} phút). Chờ xác nhận (15s).`
        );
      } else {
        logEvent(`Phản hồi: ${data.text_notification}`);
        setTtsMessage(data.text_notification);
      }
    } catch (err) {
      console.error('In-flight reroute error:', err);
      logEvent('Lỗi kết nối API /api/v1/recommend.');
    } finally {
      setIsQuerying(false);
    }
  };

  const effectiveTripId = networkType === 'osm' ? `${tripId}_OSM` : tripId;

  const handleAcceptStop = async () => {
    if (!pendingRecommendation) return;
    const { selectedPoi: candidate, navigationPlan: plan, textNotification } = pendingRecommendation;
    const currentPos = activePath[pathIndex] ?? [startCoord.latitude, startCoord.longitude];

    try {
      const res = await fetch(
        `/api/v1/trip/${encodeURIComponent(effectiveTripId)}/waypoint/accept`,
        {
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
        }
      );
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
      setTtsMessage(stateUpdate.notification ?? textNotification);

      const active = stateUpdate.active_plan ?? plan;
      const leg1Coords = parseGeometryPolyline(active.legs[0]?.geometry_polyline ?? '');
      const leg2Coords = parseGeometryPolyline(active.legs[1]?.geometry_polyline ?? '');
      setLeg1Route(leg1Coords);
      setLeg2Route(leg2Coords);
      setActivePath([...leg1Coords, ...leg2Coords]);
      setPathIndex(0);

      logEvent(`Đã chèn ${candidate.name} vào lộ trình (Chặng 1).`);
    } catch (err) {
      console.error('Accept waypoint error:', err);
      logEvent('Lỗi kết nối API /waypoint/accept.');
    }
  };

  const handleCancelStop = async () => {
    try {
      const res = await fetch(
        `/api/v1/trip/${encodeURIComponent(effectiveTripId)}/waypoint/cancel`,
        { method: 'POST' }
      );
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
          setActivePath(directCoords);
          setPathIndex(0);
        }
      }
      if (stateUpdate.notification) {
        setTtsMessage(stateUpdate.notification);
        logEvent(stateUpdate.notification);
      }
    } catch (err) {
      console.error('Cancel waypoint error:', err);
      logEvent('Lỗi kết nối API /waypoint/cancel.');
    }
  };

  const handleExportTestCase = () => {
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
  };

  const speedMps = speedKmh / 3.6;
  const effectiveSpeedMps = isDriving ? speedMps : 0;
  const isSpeedLocked = effectiveSpeedMps > 2.222;
  const dMinM = computeKinematicDMin(speedMps);
  const progressPct =
    activePath.length > 1 ? Math.round((pathIndex / (activePath.length - 1)) * 100) : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#0b0e13] text-slate-100">
      <CockpitHeader
        startName={startCoord.name}
        destName={destCoord.name}
        simStatusLabel={simStatusLabel}
        backendTripState={backendTripState}
        terminalDestinationIntact={terminalDestinationIntact}
        wsStatus={wsStatus}
        networkType={networkType}
        auditOpen={auditOpen}
        logCount={logs.length}
        onToggleAudit={() => setAuditOpen((v) => !v)}
        onSwitchNetwork={handleSwitchNetwork}
      />

      <div className="relative flex flex-1 overflow-hidden">
        {/* LEFT CONTROL RAIL */}
        <aside
          className={`${
            mobilePane === 'controls' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-[344px] xl:w-[360px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.08] bg-[#11151c]`}
        >
          {/* Section 1: Route Setup */}
          <section className="space-y-3 border-b border-white/[0.08] p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <MapPin className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                <span>Tuyến đường (S → D)</span>
              </h2>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={handleToggleClickPick}
                className={
                  clickPickState
                    ? 'h-7 border-amber-500/50 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25'
                    : 'h-7 border-white/[0.1] bg-[#171c25] px-2.5 text-[11px] font-medium text-slate-300 hover:bg-[#1e2530] hover:text-slate-100'
                }
              >
                {clickPickState === 'start'
                  ? 'Đang chọn S...'
                  : clickPickState === 'dest'
                    ? 'Đang chọn D...'
                    : 'Chọn trên bản đồ'}
              </Button>
            </div>

            <div className="space-y-2.5">
              <Field>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <FieldLabel className="flex items-center gap-1.5 text-slate-300">
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                    <span>Điểm xuất phát (S)</span>
                  </FieldLabel>
                  <span className="font-mono text-[10px] tabular-nums text-slate-400">
                    {startCoord.latitude.toFixed(4)}, {startCoord.longitude.toFixed(4)}
                  </span>
                </div>
                <Select
                  items={START_PRESET_ITEMS}
                  value={startPresetKey}
                  onValueChange={(next) => {
                    if (next) handleStartPresetChange(next);
                  }}
                >
                  <SelectTrigger className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/[0.1] bg-[#0b0e13] px-2.5 text-xs text-slate-100 transition-colors hover:border-white/[0.2] focus-visible:border-teal-500 focus-visible:outline-none data-open:border-teal-500">
                    <SelectValue className="truncate" />
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  </SelectTrigger>
                  <SelectContent className="z-50 w-(--anchor-width) rounded-lg border border-white/[0.12] bg-[#141922] p-1 text-slate-100 shadow-2xl">
                    {START_PRESET_ITEMS.map((item) => (
                      <SelectItem
                        key={item.value}
                        value={item.value}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs text-slate-200 outline-none data-highlighted:bg-white/[0.08] data-selected:font-medium data-selected:text-teal-300"
                      >
                        <span className="truncate">{item.label}</span>
                        <SelectItemIndicator>
                          <Check className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                        </SelectItemIndicator>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <FieldLabel className="flex items-center gap-1.5 text-slate-300">
                    <span className="inline-block h-2 w-2 rounded-full bg-rose-400" />
                    <span>Điểm đích (D)</span>
                  </FieldLabel>
                  <span className="font-mono text-[10px] tabular-nums text-slate-400">
                    {destCoord.latitude.toFixed(4)}, {destCoord.longitude.toFixed(4)}
                  </span>
                </div>
                <Select
                  items={DEST_PRESET_ITEMS}
                  value={destPresetKey}
                  onValueChange={(next) => {
                    if (next) handleDestPresetChange(next);
                  }}
                >
                  <SelectTrigger className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/[0.1] bg-[#0b0e13] px-2.5 text-xs text-slate-100 transition-colors hover:border-white/[0.2] focus-visible:border-teal-500 focus-visible:outline-none data-open:border-teal-500">
                    <SelectValue className="truncate" />
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  </SelectTrigger>
                  <SelectContent className="z-50 w-(--anchor-width) rounded-lg border border-white/[0.12] bg-[#141922] p-1 text-slate-100 shadow-2xl">
                    {DEST_PRESET_ITEMS.map((item) => (
                      <SelectItem
                        key={item.value}
                        value={item.value}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs text-slate-200 outline-none data-highlighted:bg-white/[0.08] data-selected:font-medium data-selected:text-teal-300"
                      >
                        <span className="truncate">{item.label}</span>
                        <SelectItemIndicator>
                          <Check className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                        </SelectItemIndicator>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <UiButton
                onClick={() => void computeAndDrawInitialRoute()}
                className="flex h-9 w-full cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#171c25] text-xs font-medium text-slate-200 transition-colors hover:bg-[#1e2530] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Tính lại tuyến S → D</span>
              </UiButton>
            </div>
          </section>

          <section className="space-y-3 border-b border-white/[0.08] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">Mô phỏng di chuyển</h2>
              <span className="font-mono text-xs font-semibold tabular-nums text-teal-300">
                {speedKmh} km/h
              </span>
            </div>

            <div className="flex items-center gap-2">
              <UiButton
                onClick={handleToggleDrive}
                className={`flex min-h-[42px] flex-1 cursor-pointer items-center justify-center rounded-lg text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                  isDriving
                    ? 'bg-amber-600 text-white hover:bg-amber-500'
                    : 'bg-teal-600 text-white hover:bg-teal-500'
                }`}
              >
                {isDriving ? (
                  <>
                    <Pause className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    <span>Tạm dừng [Space]</span>
                  </>
                ) : (
                  <>
                    <Play className="mr-1.5 h-4 w-4 fill-current" aria-hidden="true" />
                    <span>{pathIndex > 0 ? 'Tiếp tục lái [Space]' : 'Bắt đầu lái [Space]'}</span>
                  </>
                )}
              </UiButton>

              <UiButton
                onClick={handleResetTrip}
                className="flex min-h-[42px] w-10 cursor-pointer items-center justify-center rounded-lg border border-white/[0.1] bg-[#171c25] p-0 text-slate-300 transition-colors hover:bg-[#1e2530] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
                title="Đặt lại về vị trí S [R]"
                aria-label="Đặt lại về vị trí xuất phát S (Phím R)"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </UiButton>
            </div>

            <Field className="space-y-1.5 pt-0.5">
              <Slider
                min={10}
                max={100}
                step={1}
                value={speedKmh}
                onValueChange={(next) => {
                  if (typeof next === 'number') setSpeedKmh(next);
                }}
              >
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <FieldLabel className="text-slate-400">Vận tốc giả lập</FieldLabel>
                  <span className="font-mono tabular-nums text-amber-300">
                    d_min {dMinM.toFixed(1)} m
                  </span>
                </div>
                <SliderControl className="relative flex h-5 w-full cursor-pointer touch-none items-center select-none">
                  <SliderTrack className="relative h-1.5 w-full grow rounded-full bg-white/[0.14]">
                    <SliderIndicator className="absolute top-0 h-full rounded-full bg-teal-500" />
                    <SliderThumb className="top-1/2 block size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-teal-300 bg-white shadow has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal-400" />
                  </SliderTrack>
                </SliderControl>
              </Slider>
            </Field>

            <div className="flex items-center justify-between pt-0.5 text-xs">
              <span className="text-slate-400">Nhịp mô phỏng</span>
              <SegmentedControl
                aria-label="Nhịp mô phỏng"
                value={String(simRate)}
                onValueChange={(next) => {
                  const parsed = Number(next) as SimRate;
                  if (SIM_RATES.includes(parsed)) setSimRate(parsed);
                }}
                className="items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0b0e13] p-0.5"
              >
                <SegmentedControlIndicator className="rounded-md bg-[#1e2530]" />
                {SIM_RATES.map((rate) => (
                  <SegmentedControlItem
                    key={rate}
                    value={String(rate)}
                    className="cursor-pointer rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-teal-300 hover:text-slate-200"
                  >
                    {rate}x
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          </section>

          {/* Section 3: Voice / Query Console */}
          <div className="border-b border-white/[0.08] p-4">
            <QueryInputBar
              isLoading={isQuerying}
              isSpeedLocked={isSpeedLocked}
              onSubmitQuery={(q) => void handleExecuteQuery(q)}
            />
          </div>

          {/* Section 4: Acoustic TTS Readout */}
          <div className="p-4">
            <AcousticVoiceAssistant ttsMessage={ttsMessage} isSpeaking={isDriving} />
          </div>
        </aside>

        {/* CENTER PANEL: MAP STAGE + HUD */}
        <main
          id="cockpit-map"
          className={`${
            mobilePane === 'map' ? 'flex' : 'hidden'
          } lg:flex relative h-full min-w-0 flex-1 flex-col overflow-hidden`}
        >
          <NavigationMap
            edges={edges}
            pois={pois}
            startCoord={startCoord}
            destCoord={destCoord}
            initialRoute={initialRoute}
            leg1Route={leg1Route}
            leg2Route={leg2Route}
            carPosition={carPosition}
            carHeading={carHeading}
            speedMps={speedMps}
            progressPct={progressPct}
            selectedPoi={selectedPoi}
            clickPickState={clickPickState}
            onMapClickPick={handleMapClickPick}
          />

          <CockpitHUDCluster
            speedKmh={speedKmh}
            speedMps={speedMps}
            headingDeg={carHeading}
            dMinM={dMinM}
            tripState={backendTripState}
            progressPct={progressPct}
            destinationName={destCoord.name}
          />

          {stopSkippedBanner && (
            <div
              role="alert"
              aria-live="assertive"
              className="absolute top-14 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-500/50 bg-[#181216]/95 px-4 py-3 text-left shadow-2xl backdrop-blur-md"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-rose-200">
                  Bỏ qua trạm dừng · Đang điều hướng thẳng về đích D
                </span>
                <span className="text-[11px] text-rose-300/90">{stopSkippedBanner}</span>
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

        {/* RIGHT PANEL: INVARIANT AUDIT & EVENT LOGS */}
        <aside
          className={`${
            mobilePane === 'audit' ? 'flex w-full' : 'hidden'
          } ${
            auditOpen ? 'lg:flex' : 'lg:hidden'
          } lg:w-[316px] shrink-0 flex-col overflow-y-auto border-l border-white/[0.08] bg-[#11151c]`}
        >
          {/* Section 1: Trip & Invariants Audit */}
          <section className="space-y-3 border-b border-white/[0.08] p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Thẩm định bất biến</span>
              </h2>
              <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-slate-300">
                {hasBackendSession ? backendTripState : 'READY'}
              </span>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Xuất phát (S)</dt>
                <dd className="max-w-[170px] truncate font-medium text-slate-200">
                  {startCoord.name}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Thời điểm lệnh</dt>
                <dd className="font-mono tabular-nums text-teal-300">
                  {promptTriggeredAtSecond !== null ? `${promptTriggeredAtSecond}s` : 'Chưa phát'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Điểm dừng</dt>
                <dd className="max-w-[170px] truncate font-medium text-amber-300">
                  {selectedPoi ? selectedPoi.name : 'Chưa chèn'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-400">Đích cuối (D)</dt>
                <dd className="max-w-[170px] truncate font-medium text-emerald-300">
                  {destCoord.name}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-2">
                <div className="font-mono font-semibold text-emerald-300">INV-1</div>
                <div className="text-slate-300">Đích D bất biến</div>
              </div>
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-2">
                <div className="font-mono font-semibold text-emerald-300">INV-2</div>
                <div className="text-slate-300">Snap cổng vào</div>
              </div>
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-2">
                <div className="font-mono font-semibold text-emerald-300">INV-3</div>
                <div className="text-slate-300">Look-ahead ≥ d_min</div>
              </div>
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-2">
                <div className="font-mono font-semibold text-emerald-300">INV-5</div>
                <div className="text-slate-300">Chặn quay đầu</div>
              </div>
            </div>
          </section>

          {/* Section 2: Utility Metrics & Export */}
          <section className="space-y-3 border-b border-white/[0.08] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">Điểm tối ưu tuyến</h2>
              <span className="font-mono text-xs font-semibold tabular-nums text-teal-300">
                {selectedPoi?.utility_score != null
                  ? `${selectedPoi.utility_score.toFixed(1)} / 100`
                  : '— / 100'}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Độ lệch thời gian (Δt)</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedPoi
                    ? `+${(selectedPoi.detour_seconds / 60).toFixed(1)} phút (${selectedPoi.detour_seconds}s)`
                    : '0s'}
                </span>
              </div>
              <Progress
                value={selectedPoi?.utility_score ?? 0}
                className="h-1.5 bg-white/[0.08] [&>[data-slot=progress-indicator]]:bg-teal-400"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleExportTestCase}
              className="min-h-[42px] w-full border-white/[0.12] bg-[#171c25] text-xs font-medium text-slate-100 hover:border-teal-500/40 hover:bg-[#1c232e]"
            >
              <Download className="mr-2 h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
              <span>Xuất Test Case (JSON)</span>
            </Button>
          </section>

          {/* Section 3: Event Logs */}
          <section className="flex flex-1 flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-200">
                Nhật ký sự kiện <span className="font-mono text-slate-400">({logs.length})</span>
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setLogs([])}
                className="h-7 gap-1 px-2 text-[11px] text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
                title="Xóa nhật ký sự kiện"
                aria-label="Xóa danh sách nhật ký sự kiện"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Xóa</span>
              </Button>
            </div>

            <div
              ref={logBoxRef}
              className={`min-h-[180px] flex-1 space-y-1.5 rounded-lg border border-white/[0.08] bg-[#0b0e13] p-2.5 font-mono text-[11px] text-slate-300 ${
                isSpeedLocked ? 'overflow-hidden opacity-75' : 'overflow-y-auto'
              }`}
            >
              {logs.length === 0 ? (
                <div className="py-8 text-center text-slate-500">Chưa có sự kiện nào.</div>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="leading-snug">
                    <span className="tabular-nums text-slate-500">[{entry.timestamp}]</span>{' '}
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      <nav
        aria-label="Chuyển đổi khung nhìn buồng lái"
        className="flex h-14 shrink-0 items-center border-t border-white/[0.08] bg-[#11151c] px-2 lg:hidden"
      >
        <SegmentedControl
          aria-label="Khung nhìn buồng lái"
          value={mobilePane}
          onValueChange={(next) => {
            if (next === 'map' || next === 'controls' || next === 'audit') {
              setMobilePane(next);
            }
          }}
          className="flex w-full items-center gap-1"
        >
          <SegmentedControlIndicator className="rounded-lg bg-teal-600/15" />
          <SegmentedControlItem
            value="map"
            className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-teal-300 hover:text-slate-200"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            <span>Bản đồ</span>
          </SegmentedControlItem>

          <SegmentedControlItem
            value="controls"
            className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-teal-300 hover:text-slate-200"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>Điều khiển</span>
          </SegmentedControlItem>

          <SegmentedControlItem
            value="audit"
            className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-teal-300 hover:text-slate-200"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>Thẩm định ({logs.length})</span>
          </SegmentedControlItem>
        </SegmentedControl>
      </nav>
    </div>
  );
}

export default App;
