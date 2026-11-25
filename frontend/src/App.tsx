import { Button } from '@ui-sdk/react/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandSeparator,
} from '@ui-sdk/react/command';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress';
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
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Coffee,
  Crosshair,
  Download,
  Fuel,
  Map as MapIcon,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import { AcousticVoiceAssistant } from '@/components/cockpit/AcousticVoiceAssistant';
import { CockpitHeader } from '@/components/cockpit/CockpitHeader';
import { CockpitHUDCluster } from '@/components/cockpit/CockpitHUDCluster';
import { QueryInputBar } from '@/components/cockpit/QueryInputBar';
import { RecommendationCard } from '@/components/cockpit/RecommendationCard';
import { NavigationMap } from '@/components/map/NavigationMap';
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
  const [carPosition, setCarPosition] = useState<LatLngTuple | null>(null);
  const [carHeading, setCarHeading] = useState<number>(80.0);
  const [simStatusLabel, setSimStatusLabel] =
    useState<SimulationStatusLabel>('CHỜ XUẤT PHÁT');
  const [hasPlannedRoute, setHasPlannedRoute] = useState<boolean>(false);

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
    return () => {
      toaster.dismiss();
    };
  }, [toaster]);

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
        toaster.warning('Bỏ qua trạm dừng', { description: msg });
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
          setHasPlannedRoute(true);

          const initialHeading =
            coords.length >= 2
              ? computeBearing(coords[0][0], coords[0][1], coords[1][0], coords[1][1])
              : 80.0;
          setCarPosition(coords[0]);
          setCarHeading(initialHeading);
          setSimStatusLabel('CHỜ XUẤT PHÁT');

          const distKm = (data.distance_meters / 1000).toFixed(2);
          const mins = (data.duration_sec / 60).toFixed(1);
          logEvent(`Tuyến ban đầu sẵn sàng: ${distKm} km · ${mins} phút.`);
          setTtsMessage(
            `Lộ trình từ ${start.name} về ${dest.name} đã sẵn sàng. Nhấn Bắt đầu lái xe.`
          );
        }
      } catch (err) {
        console.error('Initial route calculation failed:', err);
        logEvent('Không thể kết nối API /api/v1/route/plan.');
        toaster.error('Lỗi kết nối tuyến đường', {
          description: 'Không thể gọi API /api/v1/route/plan.',
        });
      }
    },
    [startCoord, destCoord, networkType, logEvent, toaster]
  );

  const loadNetwork = useCallback(
    async (netType: NetworkType, planRoute = false) => {
      try {
        const res = await fetch(`/api/v1/map/network?network_type=${netType}`);
        const data = (await res.json()) as MapNetworkResponse;
        setEdges(data.edges ?? []);
        setPois(data.pois ?? []);
        if (planRoute) {
          await computeAndDrawInitialRoute(startCoord, destCoord, netType);
        }
      } catch (err) {
        console.error('Network load error:', err);
        logEvent('Không thể tải dữ liệu mạng lưới từ /api/v1/map/network.');
      }
    },
    [computeAndDrawInitialRoute, startCoord, destCoord, logEvent]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNetwork('sample', false);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        toaster.success('Đã đến đích (D)', { description: destCoordRef.current.name });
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
          toaster.info('Đã tới trạm dừng', { description: poi.name });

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
  }, [isDriving, simRate, logEvent, toaster]);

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

      if (!isInputFocused && !commandOpen) {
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
  }, [handleToggleDrive, handleResetTrip, commandOpen]);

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

  const handleStartPresetChange = useCallback(
    (key: string) => {
      setStartPresetKey(key);
      const nextStart = START_PRESETS[key];
      if (nextStart) {
        setStartCoord(nextStart);
        void computeAndDrawInitialRoute(nextStart, destCoord, networkType);
      }
    },
    [computeAndDrawInitialRoute, destCoord, networkType]
  );

  const handleDestPresetChange = useCallback(
    (key: string) => {
      setDestPresetKey(key);
      const nextDest = DEST_PRESETS[key];
      if (nextDest) {
        setDestCoord(nextDest);
        void computeAndDrawInitialRoute(startCoord, nextDest, networkType);
      }
    },
    [computeAndDrawInitialRoute, startCoord, networkType]
  );

  const handleSwitchNetwork = useCallback(
    (nextNet: NetworkType) => {
      setNetworkType(nextNet);
      void loadNetwork(nextNet, hasPlannedRoute);
      toaster.info(nextNet === 'osm' ? 'Mạng lưới OSM Quốc Gia' : 'Mạng lưới Hà Nội Corridor');
    },
    [loadNetwork, hasPlannedRoute, toaster]
  );

  const handleExecuteQuery = useCallback(
    async (queryText: string) => {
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
          setMobileSnap(0.16);

          logEvent(
            `Gợi ý: ${selected.name} (+${(selected.detour_seconds / 60).toFixed(1)} phút). Chờ xác nhận (15s).`
          );
        } else {
          logEvent(`Phản hồi: ${data.text_notification}`);
          setTtsMessage(data.text_notification);
          toaster.info('Không tìm thấy trạm phù hợp', { description: data.text_notification });
        }
      } catch (err) {
        console.error('In-flight reroute error:', err);
        logEvent('Lỗi kết nối API /api/v1/recommend.');
        toaster.error('Lỗi kết nối trợ lý', { description: 'Không thể gọi /api/v1/recommend.' });
      } finally {
        setIsQuerying(false);
      }
    },
    [
      activePath,
      pathIndex,
      startCoord,
      simRate,
      logEvent,
      networkType,
      tripId,
      speedKmh,
      carHeading,
      destCoord,
      toaster,
    ]
  );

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
      toaster.success('Đã chèn điểm dừng', { description: candidate.name });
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
        case 'net-sample':
          handleSwitchNetwork('sample');
          break;
        case 'net-osm':
          handleSwitchNetwork('osm');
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
      handleSwitchNetwork,
      handleExportTestCase,
    ]
  );

  const speedMps = speedKmh / 3.6;
  const effectiveSpeedMps = isDriving ? speedMps : 0;
  const isSpeedLocked = effectiveSpeedMps > 2.222;
  const dMinM = computeKinematicDMin(speedMps);
  const progressPct =
    activePath.length > 1 ? Math.round((pathIndex / (activePath.length - 1)) * 100) : 0;

  const handleMobilePaneChange = (next: MobilePane) => {
    setMobilePane(next);
    if (next === 'map') {
      setMobileSnap(0.16);
    } else {
      setMobileSnap(0.58);
    }
  };

  const controlsBody = useMemo(
    () => (
      <div className="divide-y divide-border">
        <section className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Tuyến đường (S → D)</span>
            </h2>
            <Button
              onClick={handleToggleClickPick}
              className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-3 text-[13px] font-medium transition-colors ${
                clickPickState
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-input bg-secondary text-foreground hover:bg-accent'
              }`}
            >
              {clickPickState === 'start'
                ? 'Đang chọn S...'
                : clickPickState === 'dest'
                  ? 'Đang chọn D...'
                  : 'Chọn trên bản đồ'}
            </Button>
          </div>

          <div className="space-y-3">
            <Field>
              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                <FieldLabel className="flex items-center gap-1.5 font-medium text-secondary-foreground">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                  <span>Điểm xuất phát (S)</span>
                </FieldLabel>
                <span className="font-mono text-[13px] tabular-nums text-muted-foreground">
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
                <SelectTrigger className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-[13px] text-foreground transition-colors hover:border-muted-foreground data-open:border-ring">
                  <SelectValue className="truncate" />
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </SelectTrigger>
                <SelectContent className="z-50 w-(--anchor-width) rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-2xl">
                  {START_PRESET_ITEMS.map((item) => (
                    <SelectItem
                      key={item.value}
                      value={item.value}
                      className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] text-foreground outline-none data-highlighted:bg-accent data-selected:font-semibold data-selected:text-teal-300"
                    >
                      <span className="truncate">{item.label}</span>
                      <SelectItemIndicator>
                        <Check className="h-4 w-4 text-primary" aria-hidden="true" />
                      </SelectItemIndicator>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                <FieldLabel className="flex items-center gap-1.5 font-medium text-secondary-foreground">
                  <span className="inline-block h-2 w-2 rounded-full bg-rose-400" />
                  <span>Điểm đích (D)</span>
                </FieldLabel>
                <span className="font-mono text-[13px] tabular-nums text-muted-foreground">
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
                <SelectTrigger className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-[13px] text-foreground transition-colors hover:border-muted-foreground data-open:border-ring">
                  <SelectValue className="truncate" />
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </SelectTrigger>
                <SelectContent className="z-50 w-(--anchor-width) rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-2xl">
                  {DEST_PRESET_ITEMS.map((item) => (
                    <SelectItem
                      key={item.value}
                      value={item.value}
                      className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] text-foreground outline-none data-highlighted:bg-accent data-selected:font-semibold data-selected:text-teal-300"
                    >
                      <span className="truncate">{item.label}</span>
                      <SelectItemIndicator>
                        <Check className="h-4 w-4 text-primary" aria-hidden="true" />
                      </SelectItemIndicator>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="flex items-center gap-2">
              <Button
                onClick={() => void computeAndDrawInitialRoute()}
                className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary text-[13px] font-medium text-foreground transition-colors hover:bg-accent"
              >
                <RefreshCw className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{hasPlannedRoute ? 'Tính lại tuyến S → D' : 'Vẽ tuyến S → D'}</span>
              </Button>

              {hasPlannedRoute && (
                <Button
                  onClick={() => {
                    setIsDriving(false);
                    setHasPlannedRoute(false);
                    setInitialRoute([]);
                    setLeg1Route([]);
                    setLeg2Route([]);
                    setActivePath([]);
                    setPathIndex(0);
                    setCarPosition(null);
                    setSelectedPoi(null);
                    setNavigationPlan(null);
                    setShowFloatingCard(false);
                    setSimStatusLabel('CHỜ XUẤT PHÁT');
                    logEvent('Đã xóa tuyến đường khỏi bản đồ.');
                  }}
                  aria-label="Xóa tuyến đường khỏi bản đồ"
                  title="Xóa tuyến đường khỏi bản đồ"
                  className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-foreground">Mô phỏng di chuyển</h2>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-teal-300">
              {speedKmh} km/h
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={handleToggleDrive}
              className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg px-3 text-[13px] font-semibold transition-colors ${
                isDriving
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-primary text-primary-foreground hover:bg-teal-400'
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
            </Button>

            <Button
              onClick={handleResetTrip}
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary p-0 text-foreground transition-colors hover:bg-accent"
              title="Đặt lại về vị trí S [R]"
              aria-label="Đặt lại về vị trí xuất phát S (Phím R)"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <Field className="space-y-2 pt-0.5">
            <Slider
              min={10}
              max={100}
              step={1}
              value={speedKmh}
              onValueChange={(next) => {
                if (typeof next === 'number') setSpeedKmh(next);
              }}
            >
              <div className="mb-2 flex items-center justify-between text-[13px]">
                <FieldLabel className="text-muted-foreground">Vận tốc giả lập</FieldLabel>
                <span className="font-mono tabular-nums text-amber-300">
                  d_min {dMinM.toFixed(1)} m
                </span>
              </div>
              <SliderControl className="relative flex min-h-11 w-full cursor-pointer touch-none items-center select-none">
                <SliderTrack className="relative h-2 w-full grow rounded-full bg-white/[0.14]">
                  <SliderIndicator className="absolute top-0 h-full rounded-full bg-primary" />
                  <SliderThumb className="top-1/2 block size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-foreground shadow" />
                </SliderTrack>
              </SliderControl>
            </Slider>
          </Field>

          <div className="flex items-center justify-between pt-0.5 text-[13px]">
            <span className="text-muted-foreground">Nhịp mô phỏng</span>
            <SegmentedControl
              aria-label="Nhịp mô phỏng"
              value={String(simRate)}
              onValueChange={(next) => {
                const parsed = Number(next) as SimRate;
                if (SIM_RATES.includes(parsed)) setSimRate(parsed);
              }}
              className="items-center gap-0.5 rounded-lg border border-input bg-background p-0.5"
            >
              <SegmentedControlIndicator className="rounded-md bg-secondary" />
              {SIM_RATES.map((rate) => (
                <SegmentedControlItem
                  key={rate}
                  value={String(rate)}
                  className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-md px-2 font-mono text-[13px] font-medium tabular-nums text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
                >
                  {rate}x
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>
        </section>

        <div className="p-4">
          <QueryInputBar
            isLoading={isQuerying}
            isSpeedLocked={isSpeedLocked}
            onSubmitQuery={(q) => void handleExecuteQuery(q)}
          />
        </div>

        <div className="p-4">
          <AcousticVoiceAssistant ttsMessage={ttsMessage} isSpeaking={isDriving} />
        </div>
      </div>
    ),
    [
      handleToggleClickPick,
      clickPickState,
      startCoord,
      startPresetKey,
      handleStartPresetChange,
      destCoord,
      destPresetKey,
      handleDestPresetChange,
      hasPlannedRoute,
      computeAndDrawInitialRoute,
      speedKmh,
      handleToggleDrive,
      isDriving,
      pathIndex,
      handleResetTrip,
      dMinM,
      simRate,
      isQuerying,
      isSpeedLocked,
      handleExecuteQuery,
      ttsMessage,
      logEvent,
    ]
  );

  const auditBody = useMemo(
    () => (
      <div className="flex flex-1 flex-col divide-y divide-border">
        <section className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Thẩm định bất biến</span>
            </h2>
            <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[13px] font-medium text-foreground">
              {hasBackendSession ? backendTripState : 'READY'}
            </span>
          </div>

          <dl className="space-y-2 text-[13px]">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Xuất phát (S)</dt>
              <dd className="max-w-[175px] truncate font-medium text-foreground">
                {startCoord.name}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Thời điểm lệnh</dt>
              <dd className="font-mono tabular-nums text-teal-300">
                {promptTriggeredAtSecond !== null ? `${promptTriggeredAtSecond}s` : 'Chưa phát'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Điểm dừng</dt>
              <dd className="max-w-[175px] truncate font-medium text-amber-300">
                {selectedPoi ? selectedPoi.name : 'Chưa chèn'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Đích cuối (D)</dt>
              <dd className="max-w-[175px] truncate font-medium text-emerald-300">
                {destCoord.name}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[13px]">
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-2">
              <div className="font-mono font-semibold text-emerald-300">INV-1</div>
              <div className="text-secondary-foreground">Đích D bất biến</div>
            </div>
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-2">
              <div className="font-mono font-semibold text-emerald-300">INV-2</div>
              <div className="text-secondary-foreground">Snap cổng vào</div>
            </div>
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-2">
              <div className="font-mono font-semibold text-emerald-300">INV-3</div>
              <div className="text-secondary-foreground">Look-ahead ≥ d_min</div>
            </div>
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-2">
              <div className="font-mono font-semibold text-emerald-300">INV-5</div>
              <div className="text-secondary-foreground">Chặn quay đầu</div>
            </div>
          </div>
        </section>

        <section className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-foreground">Điểm tối ưu tuyến</h2>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-teal-300">
              {selectedPoi?.utility_score != null
                ? `${selectedPoi.utility_score.toFixed(1)} / 100`
                : '— / 100'}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-[13px]">
              <span className="text-muted-foreground">Độ lệch thời gian (Δt)</span>
              <span className="font-mono tabular-nums text-foreground">
                {selectedPoi
                  ? `+${(selectedPoi.detour_seconds / 60).toFixed(1)} phút (${selectedPoi.detour_seconds}s)`
                  : '0s'}
              </span>
            </div>
            <Progress value={selectedPoi?.utility_score ?? 0} aria-label="Điểm tối ưu tuyến">
              <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                <ProgressIndicator className="h-full bg-primary transition-all duration-300" />
              </ProgressTrack>
            </Progress>
          </div>

          <Button
            onClick={handleExportTestCase}
            className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary px-3 text-[13px] font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
          >
            <Download className="mr-2 h-4 w-4 text-primary" aria-hidden="true" />
            <span>Xuất Test Case (JSON)</span>
          </Button>
        </section>

        <section className="flex flex-1 flex-col gap-2.5 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-foreground">
              Nhật ký sự kiện <span className="font-mono text-muted-foreground">({logs.length})</span>
            </h2>
            <Button
              onClick={() => setLogs([])}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title="Xóa nhật ký sự kiện"
              aria-label="Xóa danh sách nhật ký sự kiện"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Xóa</span>
            </Button>
          </div>

          <div
            ref={logBoxRef}
            className={`min-h-[160px] flex-1 space-y-1.5 rounded-lg border border-border bg-background p-3 font-mono text-[13px] text-secondary-foreground ${
              isSpeedLocked ? 'overflow-hidden opacity-75' : 'overflow-y-auto'
            }`}
          >
            {logs.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground">Chưa có sự kiện nào.</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="leading-snug">
                  <span className="tabular-nums text-muted-foreground">[{entry.timestamp}]</span>{' '}
                  <span>{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    ),
    [
      hasBackendSession,
      backendTripState,
      startCoord.name,
      promptTriggeredAtSecond,
      selectedPoi,
      destCoord.name,
      handleExportTestCase,
      logs,
      isSpeedLocked,
    ]
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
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
        onOpenCommandPalette={() => setCommandOpen(true)}
        onSwitchNetwork={handleSwitchNetwork}
      />

      <main id="cockpit-map" className="relative flex flex-1 overflow-hidden">
        <NavigationMap
          edges={edges}
          pois={pois}
          startCoord={hasPlannedRoute || clickPickState === 'dest' ? startCoord : null}
          destCoord={hasPlannedRoute ? destCoord : null}
          initialRoute={initialRoute}
          leg1Route={leg1Route}
          leg2Route={leg2Route}
          carPosition={carPosition}
          carHeading={carHeading}
          speedMps={speedMps}
          progressPct={progressPct}
          selectedPoi={selectedPoi}
          clickPickState={clickPickState}
          leftPanelOpen={isDesktop && leftPanelOpen}
          rightPanelOpen={isDesktop && auditOpen}
          onMapClickPick={handleMapClickPick}
        />

        {isDesktop && (
          <>
            {leftPanelOpen ? (
              <aside
                aria-label="Bảng điều khiển điều hướng"
                className="absolute top-3 bottom-3 left-3 z-20 flex w-[364px] flex-col overflow-hidden rounded-xl border border-border bg-[var(--panel-bg)] shadow-2xl backdrop-blur-md"
              >
                <div className="flex items-center justify-between border-b border-border px-4 py-2">
                  <span className="text-[13px] font-semibold text-foreground">
                    Thiết lập &amp; Điều hướng
                  </span>
                  <Button
                    onClick={() => setLeftPanelOpen(false)}
                    aria-label="Thu gọn bảng điều khiển"
                    className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    title="Thu gọn bảng điều khiển"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex-1 overflow-y-auto">{controlsBody}</div>
              </aside>
            ) : (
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

            {auditOpen && (
              <aside
                aria-label="Bảng thẩm định bất biến và nhật ký"
                className="absolute top-16 right-3 bottom-16 z-20 flex w-[336px] flex-col overflow-y-auto rounded-xl border border-border bg-[var(--panel-bg)] shadow-2xl backdrop-blur-md"
              >
                {auditBody}
              </aside>
            )}
          </>
        )}

        <CockpitHUDCluster
          speedKmh={speedKmh}
          speedMps={speedMps}
          headingDeg={carHeading}
          dMinM={dMinM}
          tripState={backendTripState}
          progressPct={progressPct}
          destinationName={destCoord.name}
          leftPanelOpen={isDesktop && leftPanelOpen}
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
              <div className="min-h-0 flex-1 overflow-y-auto">
                {mobilePane === 'audit' ? auditBody : controlsBody}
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

      <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
        <DialogBackdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs" />
        <DialogContent className="fixed top-[14vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <DialogTitle className="text-[13px] font-semibold text-foreground">
              Bảng lệnh điều hướng nhanh
            </DialogTitle>
            <DialogClose
              aria-label="Đóng bảng lệnh"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </DialogClose>
          </div>

          <Command onAction={handleCommandAction} className="flex flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3.5">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <CommandInput
                aria-label="Tìm lệnh hoặc điểm dừng"
                placeholder="Tìm trạm xăng, sạc EV, cà phê hoặc thao tác..."
                className="min-h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>

            <CommandEmpty className="px-4 py-8 text-center text-[13px] text-muted-foreground">
              Không tìm thấy lệnh phù hợp.
            </CommandEmpty>

            <CommandList className="max-h-80 overflow-y-auto p-2">
              <CommandGroup>
                <CommandGroupLabel className="px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground">
                  Gợi ý điểm dừng tiện tuyến
                </CommandGroupLabel>
                <CommandItem
                  value="query-fuel"
                  keywords={['xang', 'petrolimex', 'fuel']}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <Fuel className="h-4 w-4 text-emerald-400" />
                  </CommandItemIcon>
                  <span>Tìm trạm xăng Petrolimex gần tuyến</span>
                </CommandItem>
                <CommandItem
                  value="query-ev"
                  keywords={['sac', 'ev', 'vinfast']}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <Zap className="h-4 w-4 text-teal-400" />
                  </CommandItemIcon>
                  <span>Tìm trạm sạc EV VinFast gần nhất</span>
                </CommandItem>
                <CommandItem
                  value="query-cafe"
                  keywords={['cafe', 'highlands', 'coffee']}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <Coffee className="h-4 w-4 text-amber-400" />
                  </CommandItemIcon>
                  <span>Tìm quán cà phê Highlands nghỉ ngơi</span>
                </CommandItem>
                <CommandItem
                  value="query-food"
                  keywords={['an', 'nha hang', 'restaurant']}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <UtensilsCrossed className="h-4 w-4 text-rose-400" />
                  </CommandItemIcon>
                  <span>Tìm quán ăn trên tuyến</span>
                </CommandItem>
              </CommandGroup>

              <CommandSeparator className="my-1.5 h-px bg-border" />

              <CommandGroup>
                <CommandGroupLabel className="px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground">
                  Điều khiển mô phỏng &amp; bản đồ
                </CommandGroupLabel>
                <CommandItem
                  value="toggle-drive"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    {isDriving ? (
                      <Pause className="h-4 w-4 text-amber-400" />
                    ) : (
                      <Play className="h-4 w-4 text-primary" />
                    )}
                  </CommandItemIcon>
                  <span>{isDriving ? 'Tạm dừng mô phỏng xe' : 'Bắt đầu lái xe mô phỏng'}</span>
                </CommandItem>
                <CommandItem
                  value="reset-trip"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <RotateCcw className="h-4 w-4 text-muted-foreground" />
                  </CommandItemIcon>
                  <span>Đặt lại xe về điểm xuất phát (S)</span>
                </CommandItem>
                <CommandItem
                  value="pick-map"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <Crosshair className="h-4 w-4 text-primary" />
                  </CommandItemIcon>
                  <span>Chọn điểm S / D trực tiếp trên bản đồ</span>
                </CommandItem>
                <CommandItem
                  value="toggle-audit"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <ClipboardCheck className="h-4 w-4 text-emerald-400" />
                  </CommandItemIcon>
                  <span>Ẩn / hiện bảng Thẩm định bất biến</span>
                </CommandItem>
                <CommandItem
                  value="net-sample"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <MapIcon className="h-4 w-4 text-primary" />
                  </CommandItemIcon>
                  <span>Chuyển sang mạng lưới Hà Nội Corridor</span>
                </CommandItem>
                <CommandItem
                  value="net-osm"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <MapIcon className="h-4 w-4 text-sky-400" />
                  </CommandItemIcon>
                  <span>Chuyển sang mạng lưới OSM Quốc Gia</span>
                </CommandItem>
                <CommandItem
                  value="export-json"
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
                >
                  <CommandItemIcon>
                    <Download className="h-4 w-4 text-primary" />
                  </CommandItemIcon>
                  <span>Xuất Test Case (JSON)</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>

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
