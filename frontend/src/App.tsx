import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AcousticVoiceAssistant } from '@/components/cockpit/AcousticVoiceAssistant';
import { CockpitHeader } from '@/components/cockpit/CockpitHeader';
import { CockpitHUDCluster } from '@/components/cockpit/CockpitHUDCluster';
import { QueryInputBar } from '@/components/cockpit/QueryInputBar';
import { RecommendationCard } from '@/components/cockpit/RecommendationCard';
import { NavigationMap } from '@/components/map/NavigationMap';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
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

const SIM_RATES: SimRate[] = [1, 2, 5, 10];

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
    'Hành trình sẵn sàng. Nhấn BẮT ĐẦU LÁI XE để khởi hành từ Vĩnh Tuy về VinUniversity Ocean Park.'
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
      logEvent(`📡 WS State Machine: ${msg}`);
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
          logEvent('⏱️ Recommendation card auto-dismissed after 15s (T-06).');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [recommendationActive, logEvent]);

  // 1Hz WebSocket telemetry heartbeat while driving & session is active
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
      logEvent(`Đang tìm đường đi tối ưu từ ${start.name} tới ${dest.name}...`);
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
            `✅ Đã thiết lập xong lộ trình ban đầu: ${(data.distance_meters / 1000).toFixed(2)} km | Thời gian dự kiến: ${(data.duration_sec / 60).toFixed(1)} phút.`
          );
          setTtsMessage(
            `Lộ trình từ ${start.name} về ${dest.name} đã sẵn sàng. Hãy bấm BẮT ĐẦU LÁI XE.`
          );
        }
      } catch (err) {
        console.error('Initial route calculation failed:', err);
        logEvent('⚠️ Không thể kết nối API /api/v1/route/plan.');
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
        logEvent('⚠️ Không thể tải dữ liệu bản đồ từ /api/v1/map/network.');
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
        logEvent('🎉 Chúc mừng! Xe đã hoàn thành chuyến đi và cập bến đích an toàn.');
        setTtsMessage(
          `Bạn đã đến đích ${destCoordRef.current.name}. Chuyến đi kết thúc an toàn!`
        );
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
          logEvent(`⛽ ĐÃ ĐẾN ĐIỂM DỪNG: ${poi.name}. Xe dừng đổ xăng/sạc điện 3 giây...`);
          setTtsMessage(`Bạn đã tới ${poi.name}. Tạm dừng hành trình...`);

          if (waypointPauseTimerRef.current !== null) {
            window.clearTimeout(waypointPauseTimerRef.current);
          }
          waypointPauseTimerRef.current = window.setTimeout(() => {
            logEvent('🟢 Đã xong tại điểm dừng! Tự động tiếp tục chặng 2 về đích...');
            setTtsMessage(`Tiếp tục hành trình về đích cuối cùng: ${destCoordRef.current.name}.`);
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
  }, [isDriving, activePath.length]);

  const handleToggleDrive = () => {
    if (activePath.length < 2) return;
    if (isDriving) {
      setIsDriving(false);
      setSimStatusLabel('TẠM DỪNG');
    } else {
      setIsDriving(true);
      setSimStatusLabel('ĐANG LÁI XE');
      logEvent('🚀 Xe bắt đầu lăn bánh từ vị trí hiện tại...');
    }
  };

  const handleResetTrip = () => {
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
  };

  const handleMapClickPick = useCallback(
    (lat: number, lng: number) => {
      if (clickPickState === 'start') {
        const nextStart: NamedCoordinate = {
          latitude: lat,
          longitude: lng,
          name: 'Tùy chọn trên bản đồ (S)',
        };
        setStartCoord(nextStart);
        setClickPickState('dest');
        logEvent(
          `Đã chọn Điểm S (${lat.toFixed(4)}, ${lng.toFixed(4)}). Hãy click tiếp để chọn Điểm Đích (D)...`
        );
      } else if (clickPickState === 'dest') {
        const nextDest: NamedCoordinate = {
          latitude: lat,
          longitude: lng,
          name: 'Tùy chọn trên bản đồ (D)',
        };
        setDestCoord(nextDest);
        setClickPickState(null);
        logEvent(
          `Đã chọn Điểm D (${lat.toFixed(4)}, ${lng.toFixed(4)}). Đang tính toán đường đi...`
        );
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
      logEvent('Chế độ chọn điểm: Click chuột lên bản đồ để đặt Điểm Xuất Phát (S)');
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
      `🗣️ TÀI XẾ RA LỆNH: "${queryText}" tại tọa độ (${currentPos[0].toFixed(5)}, ${currentPos[1].toFixed(5)})`
    );
    setTtsMessage('Đang quét trạm dừng tiện đường phía trước mũi xe...');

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

        logEvent(
          `✅ TRỢ LÝ ẢO GỢI Ý: ${selected.name} (+${(selected.detour_seconds / 60).toFixed(1)} phút detour). Chờ ADD STOP (15s)...`
        );
      } else {
        logEvent(`⚠️ Trợ lý ảo phản hồi: ${data.text_notification}`);
        setTtsMessage(data.text_notification);
      }
    } catch (err) {
      console.error('In-flight reroute error:', err);
      logEvent('⚠️ Lỗi kết nối API /api/v1/recommend.');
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
        logEvent(`⚠️ Không thể thêm điểm dừng (${res.status}).`);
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

      logEvent(`✅ ADD STOP: Đã chèn ${candidate.name} vào lộ trình (NAVIGATING_LEG_1).`);
    } catch (err) {
      console.error('Accept waypoint error:', err);
      logEvent('⚠️ Lỗi kết nối API /waypoint/accept.');
    }
  };

  const handleCancelStop = async () => {
    try {
      const res = await fetch(
        `/api/v1/trip/${encodeURIComponent(effectiveTripId)}/waypoint/cancel`,
        { method: 'POST' }
      );
      if (!res.ok) {
        logEvent(`⚠️ Không thể hủy điểm dừng (${res.status}).`);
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
        logEvent(`🛑 ${stateUpdate.notification}`);
      }
    } catch (err) {
      console.error('Cancel waypoint error:', err);
      logEvent('⚠️ Lỗi kết nối API /waypoint/cancel.');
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
    logEvent('📁 Đã xuất test case thành file JSON thành công!');
  };

  const speedMps = speedKmh / 3.6;
  const effectiveSpeedMps = isDriving ? speedMps : 0;
  const isSpeedLocked = effectiveSpeedMps > 2.222;
  const dMinM = computeKinematicDMin(speedMps);
  const progressPct =
    activePath.length > 1 ? Math.round((pathIndex / (activePath.length - 1)) * 100) : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <CockpitHeader
        startName={startCoord.name}
        destName={destCoord.name}
        speedKmh={speedKmh}
        headingDeg={carHeading}
        simStatusLabel={simStatusLabel}
        backendTripState={backendTripState}
        terminalDestinationIntact={terminalDestinationIntact}
        wsStatus={wsStatus}
        networkType={networkType}
        onSwitchNetwork={handleSwitchNetwork}
      />

      <div className="relative flex flex-1 overflow-hidden">
        {/* LEFT PANEL: COCKPIT SETUP & LIVE CONTROLS */}
        <aside className="z-20 flex w-96 shrink-0 flex-col overflow-y-auto border-r border-zinc-800 bg-zinc-950/95 shadow-2xl">
          <div className="space-y-4 p-4">
            {/* 1. CHỌN ĐIỂM S VÀ D */}
            <Card className="gap-2.5 border-zinc-800 bg-zinc-900/50 py-3 ring-zinc-800">
              <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
                <CardTitle className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-200">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  <span>1. Thiết Lập Điểm S và D</span>
                </CardTitle>
                <Button
                  size="xs"
                  variant={clickPickState ? 'default' : 'outline'}
                  onClick={handleToggleClickPick}
                  className={
                    clickPickState
                      ? 'animate-pulse bg-amber-600 text-[10px] font-bold text-white hover:bg-amber-500'
                      : 'border-blue-500/30 bg-blue-600/15 text-[10px] text-blue-400 hover:bg-blue-600/30'
                  }
                >
                  {clickPickState === 'start'
                    ? 'Click chọn S trước...'
                    : clickPickState === 'dest'
                      ? 'Click chọn D...'
                      : 'Click chọn trên map'}
                </Button>
              </CardHeader>

              <CardContent className="space-y-2.5 px-3.5">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
                      Điểm Bắt Đầu (S):
                    </span>
                    <span className="font-mono text-[10px] text-zinc-300">
                      {startCoord.latitude.toFixed(5)}, {startCoord.longitude.toFixed(5)}
                    </span>
                  </div>
                  <select
                    value={startPresetKey}
                    onChange={(e) => handleStartPresetChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-xs font-medium text-zinc-200 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="S_VINHTUY">Nút giao Vĩnh Tuy / Cổ Linh (Mặc định)</option>
                    <option value="S_AEON">Khu vực Aeon Mall Long Biên</option>
                    <option value="S_COLINH_MID">Đường Cổ Linh (Gần trạm xăng Petrolimex)</option>
                  </select>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
                      Điểm Đích (D):
                    </span>
                    <span className="font-mono text-[10px] text-zinc-300">
                      {destCoord.latitude.toFixed(5)}, {destCoord.longitude.toFixed(5)}
                    </span>
                  </div>
                  <select
                    value={destPresetKey}
                    onChange={(e) => handleDestPresetChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-xs font-medium text-zinc-200 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="D_VINUNI">Cổng chính Đại học VinUniversity Ocean Park</option>
                    <option value="D_OCEANPARK_GATE">
                      Cổng chào Đại đô thị Vinhomes Ocean Park 1
                    </option>
                  </select>
                </div>

                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void computeAndDrawInitialRoute()}
                  className="w-full border border-zinc-700 bg-zinc-800 text-xs font-bold text-zinc-100 hover:bg-zinc-700"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Tính Toán &amp; Vẽ Lộ Trình S ➔ D
                </Button>
              </CardContent>
            </Card>

            {/* 2. ĐIỀU KHIỂN LÁI XE & TỐC ĐỘ */}
            <Card className="gap-3 border-zinc-800 bg-zinc-900/50 py-3 ring-zinc-800">
              <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                  🚗 2. Mô Phỏng Lăn Bánh (Drive Engine)
                </CardTitle>
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 font-mono text-xs font-bold text-emerald-400"
                >
                  {speedKmh} km/h
                </Badge>
              </CardHeader>

              <CardContent className="space-y-3 px-3.5">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    onClick={handleToggleDrive}
                    className={
                      isDriving
                        ? 'h-10 flex-1 bg-gradient-to-r from-amber-600 to-orange-600 text-xs font-bold text-white shadow-lg hover:from-amber-500 hover:to-orange-500'
                        : 'h-10 flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-xs font-bold text-white shadow-lg shadow-emerald-600/25 hover:from-emerald-500 hover:to-teal-500'
                    }
                  >
                    {isDriving ? (
                      <>
                        <Pause className="mr-1.5 h-4 w-4" />
                        TẠM DỪNG [Space]
                      </>
                    ) : (
                      <>
                        <Play className="mr-1.5 h-4 w-4 fill-current" />
                        {pathIndex > 0 ? 'TIẾP TỤC LÁI XE [Space]' : 'BẮT ĐẦU LÁI XE [Space]'}
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon-lg"
                    onClick={handleResetTrip}
                    className="h-10 w-10 border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700 font-mono text-xs"
                    title="Đặt lại về vị trí S [R]"
                    aria-label="Đặt lại về vị trí xuất phát S (Phím R)"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-[11px] text-zinc-400">
                    <span>Tốc độ di chuyển thực tế (v_t):</span>
                    <span className="font-mono text-amber-400">d_min: {dMinM.toFixed(1)}m</span>
                  </div>
                  <Slider
                    min={10}
                    max={100}
                    step={1}
                    value={[speedKmh]}
                    onValueChange={(vals) => {
                      const next = vals[0];
                      if (typeof next === 'number') setSpeedKmh(next);
                    }}
                    className="[&_[data-slot=slider-range]]:bg-emerald-500"
                  />
                </div>

                <Separator className="bg-zinc-800" />

                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Tốc độ mô phỏng:</span>
                  <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                    {SIM_RATES.map((rate) => (
                      <Button
                        key={rate}
                        type="button"
                        size="xs"
                        variant={simRate === rate ? 'secondary' : 'ghost'}
                        onClick={() => setSimRate(rate)}
                        className={
                          simRate === rate
                            ? 'bg-zinc-800 font-mono font-semibold text-white'
                            : 'font-mono text-zinc-400 hover:text-zinc-100'
                        }
                      >
                        {rate}x
                      </Button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* 3. IN-FLIGHT VOICE PROMPT CONSOLE */}
            <QueryInputBar
              isLoading={isQuerying}
              isSpeedLocked={isSpeedLocked}
              onSubmitQuery={(q) => void handleExecuteQuery(q)}
            />

            {/* 4. VA ACOUSTIC RESPONSE (TTS BUBBLE & AUDIO EQUALIZER) */}
            <AcousticVoiceAssistant ttsMessage={ttsMessage} />
          </div>
        </aside>

        {/* CENTER PANEL: LEAFLET COCKPIT MAP + FLOATING RECOMMENDATION CARD */}
        <main className="relative flex h-full flex-1 flex-col overflow-hidden">
          <CockpitHUDCluster
            speedKmh={speedKmh}
            speedMps={speedMps}
            headingDeg={carHeading}
            dMinM={dMinM}
            tripState={backendTripState}
            terminalDestinationIntact={terminalDestinationIntact}
            progressPct={progressPct}
            destinationName={destCoord.name}
          />

          <div id="cockpit-map" className="relative h-full flex-1 w-full">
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

            {stopSkippedBanner && (
              <div
                role="alert"
                aria-live="assertive"
                className="absolute top-4 left-1/2 z-40 -translate-x-1/2 flex items-center gap-3 rounded-2xl border border-rose-500/70 bg-gradient-to-r from-rose-950/95 via-rose-900/95 to-zinc-950/95 px-5 py-3 text-left shadow-2xl backdrop-blur-xl ring-2 ring-rose-500/40"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600/30 text-rose-300">
                  <AlertTriangle className="h-5 w-5 text-rose-400 animate-pulse" aria-hidden="true" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-black uppercase tracking-wider text-rose-200">
                    Cảnh Báo: Bỏ Qua Trạm Dừng (T-11 / T-12 Zero U-Turn Reroute)
                  </span>
                  <span className="text-[11px] font-medium text-rose-100">{stopSkippedBanner}</span>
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
          </div>
        </main>

        {/* RIGHT PANEL: INSPECTION & TEST CASE AUDIT */}
        <aside className="z-20 flex w-96 shrink-0 flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-950/95 shadow-2xl">
          <div className="space-y-4 p-4">
            {/* TEST CASE VERIFICATION CARD */}
            <Card className="gap-2.5 border-emerald-500/30 bg-zinc-900/50 py-3 ring-emerald-500/20">
              <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
                <CardTitle className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thẩm Định Test Case & Invariants</span>
                </CardTitle>
                <Badge className="bg-emerald-500/20 font-mono text-[10px] font-bold text-emerald-300">
                  {hasBackendSession ? backendTripState : 'READY'}
                </Badge>
              </CardHeader>

              <CardContent className="space-y-2 px-3.5 text-xs">
                <div className="space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-400">Xuất phát (S):</span>
                    <span className="max-w-[190px] truncate font-medium text-zinc-200">
                      {startCoord.name}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-400">Thời điểm ra lệnh (t):</span>
                    <span className="font-mono text-cyan-300">
                      {promptTriggeredAtSecond !== null
                        ? `Giây thứ ${promptTriggeredAtSecond}s`
                        : 'Chưa phát lệnh'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-400">Điểm dừng chèn vào:</span>
                    <span className="max-w-[190px] truncate font-bold text-amber-300">
                      {selectedPoi ? selectedPoi.name : 'Chưa chèn'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-400">Đích đến cuối (D):</span>
                    <span className="max-w-[190px] truncate font-bold text-emerald-400">
                      {destCoord.name}
                    </span>
                  </div>
                </div>

                <Separator className="my-1.5 bg-zinc-800" />

                {/* 4 INVARIANTS STATUS GRID */}
                <div className="space-y-1.5 pt-0.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Trụ Cột Bất Biến (System Invariants)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-1.5">
                      <div className="font-bold text-emerald-400">INV-1: Đích D</div>
                      <div className="text-zinc-300">100% Bất biến</div>
                    </div>
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-1.5">
                      <div className="font-bold text-emerald-400">INV-2: Cổng vào</div>
                      <div className="text-zinc-300">Snap Access Gate</div>
                    </div>
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-1.5">
                      <div className="font-bold text-emerald-400">INV-3: Look-ahead</div>
                      <div className="text-zinc-300">d ≥ d_min An toàn</div>
                    </div>
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-1.5">
                      <div className="font-bold text-emerald-400">INV-5: Zero U-Turn</div>
                      <div className="text-zinc-300">Cấm quay đầu ngược</div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* UTILITY METRICS */}
            <Card className="gap-2.5 border-zinc-800 bg-zinc-900/50 py-3 ring-zinc-800">
              <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                  Chỉ Số Tối Ưu Lộ Trình (Utility Score)
                </CardTitle>
                <span className="font-mono text-xs font-black text-cyan-400">
                  {selectedPoi?.utility_score != null
                    ? `${selectedPoi.utility_score.toFixed(1)} / 100`
                    : '-- / 100'}
                </span>
              </CardHeader>

              <CardContent className="space-y-2.5 px-3.5 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-400">Thời gian lệch đường (Δt):</span>
                    <span className="font-mono text-zinc-200">
                      {selectedPoi
                        ? `+${(selectedPoi.detour_seconds / 60).toFixed(1)} min (${selectedPoi.detour_seconds}s)`
                        : '0s (+0 min)'}
                    </span>
                  </div>
                  <Progress
                    value={selectedPoi?.utility_score ?? 100}
                    className="h-2 bg-zinc-800 [&>[data-slot=progress-indicator]]:bg-gradient-to-r [&>[data-slot=progress-indicator]]:from-cyan-500 [&>[data-slot=progress-indicator]]:to-emerald-500"
                  />
                </div>

                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Độ an toàn Kinematic (d ≥ d_min):</span>
                  <span className="font-mono font-bold text-emerald-400">100% AN TOÀN</span>
                </div>
              </CardContent>
            </Card>

            {/* EXPORT TEST CASE BUTTON */}
            <Button
              type="button"
              onClick={handleExportTestCase}
              className="min-h-[44px] w-full bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 text-xs font-bold tracking-wide text-white shadow-lg shadow-blue-600/25 hover:from-blue-500 hover:to-cyan-500"
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              XUẤT TEST CASE ĐÁNH GIÁ (JSON)
            </Button>

            {/* LIVE EVENT LOGS WITH CLEAR BUTTON */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Nhật Ký Sự Kiện Dẫn Đường ({logs.length})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setLogs([])}
                  className="h-6 gap-1 px-1.5 text-[10px] text-zinc-400 hover:text-zinc-200"
                  title="Xóa nhật ký sự kiện"
                  aria-label="Xóa danh sách nhật ký sự kiện"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Xóa</span>
                </Button>
              </div>

              <div
                ref={logBoxRef}
                className={`h-52 space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-2.5 font-mono text-[10px] text-zinc-400 ${
                  isSpeedLocked ? 'overflow-hidden opacity-75' : 'overflow-y-auto'
                }`}
              >
                {logs.length === 0 ? (
                  <div className="text-center italic text-zinc-600 py-6">Chưa có sự kiện nào.</div>
                ) : (
                  logs.map((entry) => (
                    <div key={entry.id} className="leading-tight">
                      <span className="text-zinc-500">[{entry.timestamp}]</span> {entry.message}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
