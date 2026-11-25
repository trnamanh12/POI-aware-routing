import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, Map as MapIcon, Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { computeKinematicDMin, type LatLngTuple } from '@/lib/geo';
import type {
  ClickPickState,
  MapEdge,
  NamedCoordinate,
  POI,
  SelectedPOI,
} from '@/types/telemetry';

interface NavigationMapProps {
  edges: MapEdge[];
  pois: POI[];
  startCoord: NamedCoordinate;
  destCoord: NamedCoordinate;
  initialRoute: LatLngTuple[];
  leg1Route: LatLngTuple[];
  leg2Route: LatLngTuple[];
  carPosition: LatLngTuple | null;
  carHeading: number;
  speedMps: number;
  progressPct: number;
  selectedPoi: SelectedPOI | null;
  clickPickState: ClickPickState;
  onMapClickPick: (lat: number, lng: number) => void;
}

const POI_STYLE_MAP: Record<
  string,
  { label: string; color: string; border: string; svg: string }
> = {
  ev_charging: {
    label: 'Trạm sạc EV',
    color: '#0d9488',
    border: '#5eead4',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>',
  },
  cafe: {
    label: 'Cà phê',
    color: '#b45309',
    border: '#fcd34d',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>',
  },
  restaurant: {
    label: 'Nhà hàng',
    color: '#be123c',
    border: '#fda4af',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
  },
  fuel: {
    label: 'Trạm xăng',
    color: '#047857',
    border: '#6ee7b7',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="3" x2="15" y1="22" y2="22"/><line x1="4" x2="14" y1="9" y2="9"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2 2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>',
  },
};

function attachBaseTiles(map: L.Map, theme: 'dark' | 'light'): L.LayerGroup {
  const group = L.layerGroup().addTo(map);
  if (theme === 'dark') {
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    ).addTo(group);
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.85 }
    ).addTo(group);
  } else {
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19 }
    ).addTo(group);
  }
  return group;
}

export function NavigationMap({
  edges,
  pois,
  startCoord,
  destCoord,
  initialRoute,
  leg1Route,
  leg2Route,
  carPosition,
  carHeading,
  speedMps,
  selectedPoi,
  clickPickState,
  onMapClickPick,
}: NavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const [mapTheme, setMapTheme] = useState<'dark' | 'light'>('dark');
  const [followCar, setFollowCar] = useState<boolean>(true);
  const [legendOpen, setLegendOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const networkLayerRef = useRef<L.LayerGroup | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const initialRouteRef = useRef<L.Polyline | null>(null);
  const leg1RouteRef = useRef<L.Polyline | null>(null);
  const leg2RouteRef = useRef<L.Polyline | null>(null);
  const carMarkerRef = useRef<L.Marker | null>(null);
  const kinematicCircleRef = useRef<L.Circle | null>(null);
  const geofenceCircleRef = useRef<L.Circle | null>(null);

  const clickPickStateRef = useRef<ClickPickState>(clickPickState);
  const onMapClickPickRef = useRef(onMapClickPick);

  useEffect(() => {
    clickPickStateRef.current = clickPickState;
  }, [clickPickState]);

  useEffect(() => {
    onMapClickPickRef.current = onMapClickPick;
  }, [onMapClickPick]);

  // Initialize Leaflet map with ArcGIS Dark Gray / Street basemap (no API key watermark)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
    }).setView([21.008, 105.885], 13);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    tileLayerGroupRef.current = attachBaseTiles(map, mapTheme);
    networkLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!clickPickStateRef.current) return;
      onMapClickPickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update tile layer theme when mapTheme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerGroupRef.current) {
      map.removeLayer(tileLayerGroupRef.current);
    }

    tileLayerGroupRef.current = attachBaseTiles(map, mapTheme);
  }, [mapTheme]);

  // Render edge network
  useEffect(() => {
    const layer = networkLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (edges.length === 0) return;

    edges.forEach((edge) => {
      if (edge.polyline && edge.polyline.length >= 2) {
        const latlngs: LatLngTuple[] = edge.polyline.map((c) => [c.latitude, c.longitude]);
        L.polyline(latlngs, {
          color: mapTheme === 'dark' ? '#334155' : '#94a3b8',
          weight: 2,
          opacity: 0.55,
        }).addTo(layer);
      }
    });
  }, [edges, mapTheme]);

  // Render POIs with crisp vector markers
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    pois.forEach((poi) => {
      const style = POI_STYLE_MAP[poi.category] ?? POI_STYLE_MAP.fuel;
      const icon = L.divIcon({
        className: '',
        html: `<div class="relative cursor-pointer">
          <div style="background:${style.color};border-color:${style.border};" class="w-7 h-7 rounded-full border-2 shadow-lg flex items-center justify-center text-white transition-transform hover:scale-110">
            ${style.svg}
          </div>
        </div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([poi.access_entry.latitude, poi.access_entry.longitude], {
        icon,
      }).addTo(layer);

      marker.bindPopup(
        `<div class="p-1">
          <div class="text-slate-100 text-xs font-semibold">${poi.name}</div>
          <div class="text-[11px] text-slate-300 mt-1">${style.label} · ${poi.rating.toFixed(1)}/5.0 · ${poi.brand || 'Dịch vụ'}</div>
          <div class="text-[10px] font-mono text-slate-400 mt-0.5">Access Gate: ${poi.access_entry.latitude.toFixed(4)}, ${poi.access_entry.longitude.toFixed(4)}</div>
        </div>`
      );
    });
  }, [pois]);

  // Render Start (S) and Destination (D) markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (startMarkerRef.current) {
      map.removeLayer(startMarkerRef.current);
    }
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
    }

    const sIcon = L.divIcon({
      className: '',
      html: `<div class="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[11px] font-bold">S</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    startMarkerRef.current = L.marker([startCoord.latitude, startCoord.longitude], {
      icon: sIcon,
    }).addTo(map);

    const dIcon = L.divIcon({
      className: '',
      html: `<div class="w-7 h-7 rounded-full bg-rose-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[11px] font-bold">D</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    destMarkerRef.current = L.marker([destCoord.latitude, destCoord.longitude], {
      icon: dIcon,
    }).addTo(map);
  }, [startCoord, destCoord]);

  // Render route polylines (Initial S->D vs Leg 1 + Leg 2)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (initialRouteRef.current) {
      map.removeLayer(initialRouteRef.current);
      initialRouteRef.current = null;
    }
    if (leg1RouteRef.current) {
      map.removeLayer(leg1RouteRef.current);
      leg1RouteRef.current = null;
    }
    if (leg2RouteRef.current) {
      map.removeLayer(leg2RouteRef.current);
      leg2RouteRef.current = null;
    }

    const hasRerouteLegs = leg1Route.length > 0 && leg2Route.length > 0;

    if (hasRerouteLegs) {
      leg1RouteRef.current = L.polyline(leg1Route, {
        color: '#14b8a6',
        weight: 6,
        opacity: 0.95,
      }).addTo(map);

      leg2RouteRef.current = L.polyline(leg2Route, {
        color: '#10b981',
        weight: 6,
        opacity: 0.95,
      }).addTo(map);
    } else if (initialRoute.length > 0) {
      initialRouteRef.current = L.polyline(initialRoute, {
        color: '#38bdf8',
        weight: 5,
        opacity: 0.9,
      }).addTo(map);

      map.fitBounds(initialRouteRef.current.getBounds().pad(0.15));
    }
  }, [initialRoute, leg1Route, leg2Route]);

  // Render & smoothly rotate Car Marker + Kinematic safety circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !carPosition) return;

    const dMinM = computeKinematicDMin(speedMps);

    if (!carMarkerRef.current) {
      const carIcon = L.divIcon({
        className: '',
        html: `
          <div class="relative flex items-center justify-center w-10 h-10">
            <div class="absolute inset-0 rounded-full bg-teal-400/25 animate-radar-beacon"></div>
            <div id="car-svg" class="car-marker relative z-10 w-8 h-8 rounded-full bg-teal-500 border-2 border-white shadow-xl flex items-center justify-center text-slate-950" style="transform: rotate(${carHeading}deg);">
              <svg viewBox="0 0 24 24" class="w-4 h-4 fill-current transform -rotate-45" aria-hidden="true">
                <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
              </svg>
            </div>
          </div>
        `,
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });
      carMarkerRef.current = L.marker(carPosition, {
        icon: carIcon,
        zIndexOffset: 2000,
      }).addTo(map);
    } else {
      carMarkerRef.current.setLatLng(carPosition);
      const el = document.getElementById('car-svg');
      if (el) {
        el.style.transform = `rotate(${carHeading}deg)`;
      }
    }

    if (followCar) {
      map.panTo(carPosition, { animate: true, duration: 0.5 });
    }

    if (!kinematicCircleRef.current) {
      kinematicCircleRef.current = L.circle(carPosition, {
        radius: dMinM,
        color: '#f43f5e',
        fillColor: '#f43f5e',
        fillOpacity: 0.14,
        weight: 1.5,
        dashArray: '4, 4',
      }).addTo(map);
    } else {
      kinematicCircleRef.current.setLatLng(carPosition);
      kinematicCircleRef.current.setRadius(dMinM);
    }
  }, [carPosition, carHeading, speedMps, followCar]);

  // Render pulsing Geofence circle around selected POI
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geofenceCircleRef.current) {
      map.removeLayer(geofenceCircleRef.current);
      geofenceCircleRef.current = null;
    }

    if (selectedPoi) {
      geofenceCircleRef.current = L.circle(
        [selectedPoi.access_entry.latitude, selectedPoi.access_entry.longitude],
        {
          radius: 40,
          color: '#10b981',
          fillColor: '#10b981',
          fillOpacity: 0.22,
          weight: 2,
          className: 'pulse-geofence',
        }
      ).addTo(map);
    }
  }, [selectedPoi]);

  const handleRecenter = () => {
    if (!mapRef.current) return;
    if (carPosition) {
      mapRef.current.setView(carPosition, 14, { animate: true });
      setFollowCar(true);
    }
  };

  const handleFitRoute = () => {
    if (!mapRef.current) return;
    if (initialRouteRef.current) {
      mapRef.current.fitBounds(initialRouteRef.current.getBounds().pad(0.15));
      setFollowCar(false);
    }
  };

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className={`z-10 h-full w-full bg-[#0b0e13] ${clickPickState ? 'cursor-crosshair' : ''}`}
      />

      {/* TOP-LEFT MAP TOOLBAR */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#11151c]/95 p-1 shadow-xl backdrop-blur-md">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={handleRecenter}
          className={`h-8 gap-1.5 px-2.5 text-xs font-medium ${
            followCar
              ? 'bg-teal-600 text-white hover:bg-teal-500 hover:text-white'
              : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
          }`}
          title="Tự động bám theo xe"
          aria-label="Khóa góc nhìn theo vị trí xe"
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Theo dõi xe</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={handleFitRoute}
          className="h-8 gap-1.5 px-2.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white"
          title="Xem toàn bộ lộ trình S → D"
          aria-label="Căn chỉnh toàn bộ lộ trình"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Toàn lộ trình</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setMapTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          className="h-8 gap-1.5 px-2.5 text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white"
          title="Chuyển nền bản đồ tối / sáng"
          aria-label="Đổi giao diện bản đồ ngày và đêm"
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{mapTheme === 'dark' ? 'Tối' : 'Sáng'}</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setLegendOpen((v) => !v)}
          aria-expanded={legendOpen}
          className={`h-8 gap-1.5 px-2.5 text-xs font-medium ${
            legendOpen
              ? 'bg-white/[0.08] text-slate-100'
              : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
          }`}
          title="Ẩn/hiện chú giải bản đồ"
          aria-label="Ẩn hoặc hiện chú giải bản đồ"
        >
          <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Chú giải</span>
        </Button>
      </div>

      {/* CLICK-PICK INSTRUCTION BANNER */}
      {clickPickState && (
        <div
          role="status"
          aria-live="polite"
          className="absolute top-14 left-3 z-20 rounded-lg border border-amber-500/40 bg-[#11151c]/95 px-3 py-2 text-xs font-medium text-amber-200 shadow-xl"
        >
          {clickPickState === 'start'
            ? 'Nhấp lên bản đồ để đặt điểm xuất phát (S).'
            : 'Nhấp lên bản đồ để đặt điểm đích (D).'}
        </div>
      )}

      {/* TOP-RIGHT COMPACT MAP LEGEND */}
      {legendOpen && (
        <div className="absolute top-14 left-3 z-20 w-56 rounded-lg border border-white/[0.1] bg-[#11151c]/95 p-3 text-xs shadow-xl backdrop-blur-md sm:top-3 sm:left-auto sm:right-3">
          <div className="mb-2 border-b border-white/[0.08] pb-1.5 text-[11px] font-medium text-slate-300">
            Lớp điều hướng
          </div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="inline-block h-1 w-4 rounded bg-sky-400" />
              <span className="text-slate-300">Tuyến gốc (S → D)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-1.5 w-4 rounded bg-teal-400" />
              <span className="text-teal-300">Chặng 1 (C_t → POI)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-1.5 w-4 rounded bg-emerald-400" />
              <span className="text-emerald-300">Chặng 2 (POI → D)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-rose-400 bg-rose-500/20" />
              <span className="text-rose-300">Vùng cấm phanh (d_min)</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
