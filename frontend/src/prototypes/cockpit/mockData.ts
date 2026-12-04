import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LatLngTuple } from '@/lib/geo';
import type {
  ClickPickState,
  Coordinate,
  MapEdge,
  NamedCoordinate,
  NavigationPlan,
  POI,
  PlaceCandidate,
  SelectedPOI,
  TripState,
} from '@/types/telemetry';

export type ProtoSimMode = 'ready' | 'loading' | 'empty' | 'out_of_coverage' | 'ws_offline';
export type InvariantStatus = 'pending' | 'pass' | 'fail';

export interface ProtoLogEntry {
  id: string;
  ts: string;
  msg: string;
}

export const HANOI_PLACES: PlaceCandidate[] = [
  {
    place_id: 'OSM_ORIGIN_VINHTUY',
    label: 'Nút giao Vĩnh Tuy / Cổ Linh',
    subtitle: 'Long Biên · OSM Hà Nội',
    latitude: 21.01234,
    longitude: 105.82115,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'DEST_OCEANPARK_MAIN',
    label: 'Đại học VinUniversity · Ocean Park',
    subtitle: 'Gia Lâm · OSM Hà Nội',
    latitude: 20.9856,
    longitude: 105.945,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'PLACE_AEON_LONGBIEN',
    label: 'Aeon Mall Long Biên',
    subtitle: '27 Cổ Linh · Long Biên',
    latitude: 21.0268,
    longitude: 105.8995,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'PLACE_TIMES_CITY',
    label: 'Khu đô thị Times City',
    subtitle: '458 Minh Khai · Hai Bà Trưng',
    latitude: 20.9954,
    longitude: 105.8682,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'PLACE_SAVICO_LONGBIEN',
    label: 'Savico Megamall Long Biên',
    subtitle: '7-9 Nguyễn Văn Linh · Long Biên',
    latitude: 21.0504,
    longitude: 105.8951,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'PLACE_NOIBAI_OOC',
    label: 'Sân bay Nội Bài (Ngoài vùng phủ)',
    subtitle: 'Sóc Sơn · Ngoài hành lang OSM',
    latitude: 21.2187,
    longitude: 105.8042,
    source: 'nominatim',
    in_corridor: false,
  },
];

export const PROTO_POIS: POI[] = [
  {
    place_id: 'POI_PETROLIMEX_COLINH',
    name: 'Petrolimex Số 18 · Cổ Linh',
    category: 'fuel',
    brand: 'Petrolimex',
    rating: 4.7,
    access_entry: { latitude: 21.0185, longitude: 105.8872 },
  },
  {
    place_id: 'POI_VINFAST_AEON',
    name: 'Trạm sạc VinFast · Aeon Long Biên',
    category: 'ev_charging',
    brand: 'VinFast',
    rating: 4.9,
    access_entry: { latitude: 21.0242, longitude: 105.9012 },
  },
  {
    place_id: 'POI_HIGHLANDS_COLINH',
    name: 'Highlands Coffee · Cổ Linh',
    category: 'cafe',
    brand: 'Highlands Coffee',
    rating: 4.6,
    access_entry: { latitude: 21.0072, longitude: 105.8758 },
  },
  {
    place_id: 'POI_COM_NIU_GIALAM',
    name: 'Cơm Niêu Phố Biển · Gia Lâm',
    category: 'restaurant',
    brand: 'Ẩm thực',
    rating: 4.5,
    access_entry: { latitude: 20.9964, longitude: 105.9214 },
  },
];

export const PROTO_EDGES: MapEdge[] = [
  {
    edge_id: 'E1',
    from_node: '1001',
    to_node: '1002',
    distance_m: 8400,
    bearing_deg: 82,
    is_median_divided: true,
    polyline: [
      { latitude: 21.01234, longitude: 105.82115 },
      { latitude: 21.0142, longitude: 105.855 },
      { latitude: 21.0185, longitude: 105.8872 },
      { latitude: 21.0242, longitude: 105.9012 },
    ],
  },
  {
    edge_id: 'E2',
    from_node: '1002',
    to_node: '1003',
    distance_m: 5200,
    bearing_deg: 124,
    is_median_divided: true,
    polyline: [
      { latitude: 21.0185, longitude: 105.8872 },
      { latitude: 20.9964, longitude: 105.9214 },
      { latitude: 20.9856, longitude: 105.945 },
    ],
  },
];

export const QUICK_PROMPTS = [
  { key: '1', category: 'fuel' as const, title: 'Trạm xăng', subtitle: 'Petrolimex tiện tuyến' },
  { key: '2', category: 'ev_charging' as const, title: 'Trạm sạc EV', subtitle: 'VinFast gần nhất' },
  { key: '3', category: 'cafe' as const, title: 'Cà phê', subtitle: 'Highlands nghỉ 15p' },
  { key: '4', category: 'restaurant' as const, title: 'Quán ăn', subtitle: 'Ăn trưa trên tuyến' },
] as const;

function buildRoutePoints(start: PlaceCandidate, dest: PlaceCandidate): LatLngTuple[] {
  const mid1: LatLngTuple = [
    start.latitude + (dest.latitude - start.latitude) * 0.34 + 0.004,
    start.longitude + (dest.longitude - start.longitude) * 0.34,
  ];
  const mid2: LatLngTuple = [
    start.latitude + (dest.latitude - start.latitude) * 0.68 + 0.003,
    start.longitude + (dest.longitude - start.longitude) * 0.68,
  ];
  return [
    [start.latitude, start.longitude],
    mid1,
    mid2,
    [dest.latitude, dest.longitude],
  ];
}

function interpolateRoute(pts: LatLngTuple[], t: number): { pos: LatLngTuple; heading: number } {
  if (pts.length < 2) return { pos: [21.01234, 105.82115], heading: 90 };
  const clamped = Math.max(0, Math.min(1, t));
  const segCount = pts.length - 1;
  const scaled = clamped * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  const lat = a[0] + (b[0] - a[0]) * localT;
  const lng = a[1] + (b[1] - a[1]) * localT;
  const dy = b[0] - a[0];
  const dx = (b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180);
  const heading = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  return { pos: [lat, lng], heading };
}

export function computeDMinMeters(speedKmh: number): number {
  const v = speedKmh / 3.6;
  return 1.5 * v + (v * v) / (2 * 3.5);
}

export function usePrototypeWorkbenchState() {
  const [simMode, setSimMode] = useState<ProtoSimMode>('ready');
  const [inCabinFocus, setInCabinFocus] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const [startPlace, setStartPlace] = useState<PlaceCandidate>(HANOI_PLACES[0]);
  const [destPlace, setDestPlace] = useState<PlaceCandidate>(HANOI_PLACES[1]);
  const [clickPickState, setClickPickState] = useState<ClickPickState>(null);

  const [isDriving, setIsDriving] = useState(false);
  const [speedKmh, setSpeedKmh] = useState(60);
  const [simRate, setSimRate] = useState<1 | 2 | 5 | 10>(2);
  const [progress, setProgress] = useState(0);

  const [pendingPoi, setPendingPoi] = useState<SelectedPOI | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<SelectedPOI | null>(null);
  const [countdownSec, setCountdownSec] = useState(15);
  const [queryText, setQueryText] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakingTts, setIsSpeakingTts] = useState(false);
  const [ttsMessage, setTtsMessage] = useState(
    'Tuyến mặc định Vĩnh Tuy → VinUniversity sẵn sàng. Nhấn Bắt đầu lái [Space].'
  );
  const [logs, setLogs] = useState<ProtoLogEntry[]>([
    { id: 'l1', ts: '07:20:01', msg: 'Khởi tạo hệ thống & nạp mạng lưới OSM Hà Nội.' },
    { id: 'l2', ts: '07:20:02', msg: 'Tự động lập tuyến S → D (13.2 km · 19.0 phút).' },
  ]);

  const ttsTimerRef = useRef<number | null>(null);

  const pushLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    setLogs((prev) => [...prev.slice(-30), { id: `${Date.now()}-${Math.random()}`, ts, msg }]);
  }, []);

  const announceTts = useCallback(
    (msg: string) => {
      setTtsMessage(msg);
      if (isMuted) return;
      setIsSpeakingTts(true);
      if (ttsTimerRef.current) window.clearTimeout(ttsTimerRef.current);
      ttsTimerRef.current = window.setTimeout(() => setIsSpeakingTts(false), 2200);
    },
    [isMuted]
  );

  useEffect(() => {
    return () => {
      if (ttsTimerRef.current) window.clearTimeout(ttsTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isDriving || simMode === 'empty' || simMode === 'loading') return;
    const id = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + 0.004 * simRate * (speedKmh / 60);
        if (next >= 1) {
          setIsDriving(false);
          pushLog('Xe đã đến đích an toàn (INV-1 bảo toàn).');
          announceTts(`Bạn đã tới ${destPlace.label}. Chuyến đi hoàn tất.`);
          return 1;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [isDriving, simMode, simRate, speedKmh, destPlace.label, pushLog, announceTts]);

  useEffect(() => {
    if (!pendingPoi) return;
    const id = window.setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          setPendingPoi(null);
          pushLog('Thẻ gợi ý tự động đóng sau 15 giây (T-06).');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pendingPoi, pushLog]);

  const initialRoute = useMemo(() => {
    if (simMode === 'empty') return [];
    return buildRoutePoints(startPlace, destPlace);
  }, [simMode, startPlace, destPlace]);

  const pose = useMemo(() => {
    if (initialRoute.length < 2) return { pos: null, heading: 90 };
    return interpolateRoute(initialRoute, progress);
  }, [initialRoute, progress]);

  const leg1Route: LatLngTuple[] = useMemo(() => {
    if (!selectedPoi || !pose.pos) return [];
    return [pose.pos, [selectedPoi.access_entry.latitude, selectedPoi.access_entry.longitude]];
  }, [selectedPoi, pose.pos]);

  const leg2Route: LatLngTuple[] = useMemo(() => {
    if (!selectedPoi) return [];
    return [
      [selectedPoi.access_entry.latitude, selectedPoi.access_entry.longitude],
      [destPlace.latitude, destPlace.longitude],
    ];
  }, [selectedPoi, destPlace]);

  const startCoord: NamedCoordinate | null =
    simMode === 'empty'
      ? null
      : { latitude: startPlace.latitude, longitude: startPlace.longitude, name: startPlace.label };
  const destCoord: NamedCoordinate | null =
    simMode === 'empty'
      ? null
      : { latitude: destPlace.latitude, longitude: destPlace.longitude, name: destPlace.label };

  const dMinM = computeDMinMeters(speedKmh);
  const isSpeedLocked = isDriving && speedKmh > 8;
  const outOfCoverage = !startPlace.in_corridor || !destPlace.in_corridor || simMode === 'out_of_coverage';

  const tripState: TripState =
    simMode === 'empty'
      ? 'INIT'
      : progress >= 1
        ? 'TRIP_COMPLETED'
        : selectedPoi
          ? progress < 0.65
            ? 'NAVIGATING_LEG_1'
            : 'NAVIGATING_LEG_2'
          : 'NAVIGATING_DIRECT';

  const invariants: Record<'INV1' | 'INV2' | 'INV3' | 'INV5', InvariantStatus> = {
    INV1: simMode === 'empty' ? 'pending' : outOfCoverage ? 'fail' : 'pass',
    INV2: selectedPoi || pendingPoi ? 'pass' : 'pending',
    INV3: outOfCoverage ? 'fail' : selectedPoi || isDriving ? 'pass' : 'pending',
    INV5: selectedPoi ? 'pass' : 'pending',
  };

  const selectStartPlace = useCallback(
    (place: PlaceCandidate) => {
      setStartPlace(place);
      setSelectedPoi(null);
      setPendingPoi(null);
      setProgress(0);
      setIsDriving(false);
      if (!place.in_corridor) {
        setSimMode('out_of_coverage');
        pushLog(`Điểm xuất phát (S) "${place.label}" nằm ngoài vùng phủ OSM.`);
      } else {
        setSimMode('ready');
        pushLog(`Cập nhật Điểm xuất phát (S): ${place.label}.`);
      }
    },
    [pushLog]
  );

  const selectDestPlace = useCallback(
    (place: PlaceCandidate) => {
      setDestPlace(place);
      setSelectedPoi(null);
      setPendingPoi(null);
      setProgress(0);
      setIsDriving(false);
      if (!place.in_corridor) {
        setSimMode('out_of_coverage');
        pushLog(`Điểm đích (D) "${place.label}" nằm ngoài vùng phủ OSM.`);
      } else {
        setSimMode('ready');
        pushLog(`Cập nhật Điểm đích (D): ${place.label}.`);
      }
    },
    [pushLog]
  );

  const swapEndpoints = useCallback(() => {
    setStartPlace(destPlace);
    setDestPlace(startPlace);
    setSelectedPoi(null);
    setPendingPoi(null);
    setProgress(0);
    setIsDriving(false);
    pushLog(`Đảo chiều hành trình: ${destPlace.label} → ${startPlace.label}.`);
  }, [startPlace, destPlace, pushLog]);

  const handleMapClickPick = useCallback(
    (lat: number, lng: number) => {
      if (clickPickState === 'start') {
        const picked: PlaceCandidate = {
          place_id: `MAP_S_${lat.toFixed(4)}`,
          label: `Điểm bản đồ S (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
          subtitle: 'Chọn trực tiếp trên bản đồ',
          latitude: lat,
          longitude: lng,
          source: 'map_pick',
          in_corridor: true,
        };
        setStartPlace(picked);
        setClickPickState('dest');
        pushLog(`Đã đặt S tại (${lat.toFixed(4)}, ${lng.toFixed(4)}). Nhấp tiếp để chọn D.`);
      } else if (clickPickState === 'dest') {
        const picked: PlaceCandidate = {
          place_id: `MAP_D_${lat.toFixed(4)}`,
          label: `Điểm bản đồ D (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
          subtitle: 'Chọn trực tiếp trên bản đồ',
          latitude: lat,
          longitude: lng,
          source: 'map_pick',
          in_corridor: true,
        };
        setDestPlace(picked);
        setClickPickState(null);
        setSimMode('ready');
        setProgress(0);
        pushLog(`Đã đặt D tại (${lat.toFixed(4)}, ${lng.toFixed(4)}). Đã tính lại tuyến S → D.`);
      }
    },
    [clickPickState, pushLog]
  );

  const triggerQuery = useCallback(
    (categoryOrText: string) => {
      if (simMode === 'empty' || simMode === 'loading') return;
      const matched =
        PROTO_POIS.find((p) => p.category === categoryOrText) ??
        PROTO_POIS.find((p) =>
          categoryOrText.toLowerCase().includes('xăng')
            ? p.category === 'fuel'
            : categoryOrText.toLowerCase().includes('sạc') || categoryOrText.toLowerCase().includes('ev')
              ? p.category === 'ev_charging'
              : categoryOrText.toLowerCase().includes('cà phê')
                ? p.category === 'cafe'
                : p.category === 'restaurant'
        ) ??
        PROTO_POIS[0];

      const detourMap: Record<string, number> = {
        POI_PETROLIMEX_COLINH: 95,
        POI_VINFAST_AEON: 120,
        POI_HIGHLANDS_COLINH: 165,
        POI_COM_NIU_GIALAM: 190,
      };
      const scoreMap: Record<string, number> = {
        POI_PETROLIMEX_COLINH: 92.4,
        POI_VINFAST_AEON: 95.1,
        POI_HIGHLANDS_COLINH: 88.2,
        POI_COM_NIU_GIALAM: 84.7,
      };

      const candidate: SelectedPOI = {
        place_id: matched.place_id,
        name: matched.name,
        access_entry: matched.access_entry,
        access_exit: matched.access_entry,
        rating: matched.rating,
        detour_seconds: detourMap[matched.place_id] ?? 120,
        utility_score: scoreMap[matched.place_id] ?? 90.0,
        arrived: false,
      };
      setPendingPoi(candidate);
      setCountdownSec(15);
      announceTts(`Gợi ý ${candidate.name}, lệch tuyến +${(candidate.detour_seconds / 60).toFixed(1)} phút.`);
      pushLog(`Gợi ý POI: ${candidate.name} (+${(candidate.detour_seconds / 60).toFixed(1)} phút).`);
    },
    [simMode, announceTts, pushLog]
  );

  const acceptPendingPoi = useCallback(() => {
    if (!pendingPoi) return;
    setSelectedPoi(pendingPoi);
    setPendingPoi(null);
    pushLog(`Đã chèn ${pendingPoi.name} vào lộ trình (Chặng 1 + Chặng 2).`);
    announceTts(`Đã chèn ${pendingPoi.name}. Đích cuối ${destPlace.label} bảo toàn.`);
  }, [pendingPoi, destPlace.label, pushLog, announceTts]);

  const cancelSelectedPoi = useCallback(() => {
    if (!selectedPoi) return;
    pushLog(`Hủy trạm ${selectedPoi.name} · Điều hướng thẳng về D.`);
    setSelectedPoi(null);
    announceTts(`Đã hủy điểm dừng. Tiếp tục về ${destPlace.label}.`);
  }, [selectedPoi, destPlace.label, pushLog, announceTts]);

  const resetTrip = useCallback(() => {
    setIsDriving(false);
    setProgress(0);
    setPendingPoi(null);
    setSelectedPoi(null);
    setStartPlace(HANOI_PLACES[0]);
    setDestPlace(HANOI_PLACES[1]);
    setSimMode('ready');
    pushLog('Đặt lại xe về điểm xuất phát mặc định (S).');
    announceTts('Hành trình sẵn sàng. Nhấn Bắt đầu lái.');
  }, [pushLog, announceTts]);

  const clearRoute = useCallback(() => {
    setIsDriving(false);
    setProgress(0);
    setPendingPoi(null);
    setSelectedPoi(null);
    setSimMode('empty');
    pushLog('Đã xóa tuyến đường khỏi bản đồ.');
  }, [pushLog]);

  const exportTestCase = useCallback(() => {
    const payload = {
      test_case_id: `TC_PROTO_${Date.now()}`,
      origin: startPlace.label,
      destination: destPlace.label,
      speed_kmh: speedKmh,
      selected_waypoint: selectedPoi?.name ?? null,
      invariants,
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
    const a = document.createElement('a');
    a.href = dataStr;
    a.download = `${payload.test_case_id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    pushLog('Đã xuất Test Case JSON.');
  }, [startPlace.label, destPlace.label, speedKmh, selectedPoi, invariants, pushLog]);

  const activePlan: NavigationPlan | null = selectedPoi
    ? {
        total_distance_meters: 14100,
        total_duration_sec: 1260,
        terminal_destination_intact: true,
        legs: [],
      }
    : null;

  const snappedStart: Coordinate | null = startCoord;
  const snappedDest: Coordinate | null = destCoord;

  return {
    simMode,
    setSimMode,
    inCabinFocus,
    setInCabinFocus,
    commandOpen,
    setCommandOpen,
    startPlace,
    destPlace,
    selectStartPlace,
    selectDestPlace,
    swapEndpoints,
    clickPickState,
    setClickPickState,
    handleMapClickPick,
    isDriving,
    setIsDriving,
    speedKmh,
    setSpeedKmh,
    simRate,
    setSimRate,
    progressPct: Math.round(progress * 100),
    pendingPoi,
    setPendingPoi,
    selectedPoi,
    countdownSec,
    activePlan,
    queryText,
    setQueryText,
    isMuted,
    setIsMuted,
    isSpeakingTts,
    ttsMessage,
    announceTts,
    logs,
    clearLogs: () => setLogs([]),
    initialRoute,
    leg1Route,
    leg2Route,
    carPosition: pose.pos,
    carHeading: pose.heading,
    startCoord,
    destCoord,
    snappedStart,
    snappedDest,
    dMinM,
    isSpeedLocked,
    outOfCoverage,
    tripState,
    invariants,
    triggerQuery,
    acceptPendingPoi,
    cancelSelectedPoi,
    resetTrip,
    clearRoute,
    exportTestCase,
  };
}
