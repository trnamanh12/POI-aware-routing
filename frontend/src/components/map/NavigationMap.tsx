import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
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

const POI_STYLE_MAP: Record<string, { emoji: string; bg: string }> = {
  ev_charging: { emoji: '⚡', bg: 'bg-cyan-600' },
  cafe: { emoji: '☕', bg: 'bg-amber-800' },
  restaurant: { emoji: '🍜', bg: 'bg-rose-600' },
  fuel: { emoji: '⛽', bg: 'bg-amber-600' },
};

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
  progressPct,
  selectedPoi,
  clickPickState,
  onMapClickPick,
}: NavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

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

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
    }).setView([21.008, 105.885], 13);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
    }).addTo(map);

    networkLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!clickPickStateRef.current) return;
      onMapClickPickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      networkLayerRef.current = null;
      poiLayerRef.current = null;
      startMarkerRef.current = null;
      destMarkerRef.current = null;
      initialRouteRef.current = null;
      leg1RouteRef.current = null;
      leg2RouteRef.current = null;
      carMarkerRef.current = null;
      kinematicCircleRef.current = null;
      geofenceCircleRef.current = null;
    };
  }, []);

  // Update cursor when click-pick mode is active
  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.style.cursor = clickPickState ? 'crosshair' : '';
  }, [clickPickState]);

  // Render road network edges
  useEffect(() => {
    const layer = networkLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    edges.forEach((edge) => {
      if (edge.polyline && edge.polyline.length >= 2) {
        const latlngs: LatLngTuple[] = edge.polyline.map((c) => [c.latitude, c.longitude]);
        L.polyline(latlngs, {
          color: edge.is_median_divided ? '#ea580c' : '#475569',
          weight: edge.is_median_divided ? 3.5 : 2.5,
          opacity: 0.4,
          dashArray: edge.is_median_divided ? '4, 4' : undefined,
        }).addTo(layer);
      }
    });
  }, [edges]);

  // Render candidate POI markers
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    pois.forEach((poi) => {
      const style = POI_STYLE_MAP[poi.category] ?? POI_STYLE_MAP.fuel;
      const icon = L.divIcon({
        className: '',
        html: `<div class="w-6 h-6 rounded-lg ${style.bg} border border-white/80 shadow-md flex items-center justify-center text-xs text-white">${style.emoji}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const marker = L.marker([poi.access_entry.latitude, poi.access_entry.longitude], {
        icon,
      }).addTo(layer);

      marker.bindPopup(
        `<b class="text-zinc-100 text-xs">${style.emoji} ${poi.name}</b><br><span class="text-[11px] text-zinc-300">⭐ ${poi.rating} | ${poi.brand || ''}</span>`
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
      html: `<div class="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-xl flex items-center justify-center text-white text-xs font-bold">S</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    startMarkerRef.current = L.marker([startCoord.latitude, startCoord.longitude], {
      icon: sIcon,
    }).addTo(map);

    const dIcon = L.divIcon({
      className: '',
      html: `<div class="w-7 h-7 rounded-full bg-rose-600 border-2 border-white shadow-xl flex items-center justify-center text-white text-xs font-bold">D</div>`,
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
        color: '#10b981',
        weight: 6,
        opacity: 0.95,
      }).addTo(map);

      leg2RouteRef.current = L.polyline(leg2Route, {
        color: '#3b82f6',
        weight: 6,
        opacity: 0.95,
      }).addTo(map);
    } else if (initialRoute.length > 0) {
      initialRouteRef.current = L.polyline(initialRoute, {
        color: '#38bdf8',
        weight: 5,
        opacity: 0.85,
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
        html: `<div id="car-svg" class="car-marker w-8 h-8 rounded-full bg-blue-600 border-2 border-white shadow-2xl flex items-center justify-center text-white text-sm" style="transform: rotate(${carHeading}deg);">🚗</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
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

    if (!kinematicCircleRef.current) {
      kinematicCircleRef.current = L.circle(carPosition, {
        radius: dMinM,
        color: '#f43f5e',
        fillColor: '#f43f5e',
        fillOpacity: 0.15,
        weight: 1.5,
        dashArray: '3, 3',
      }).addTo(map);
    } else {
      kinematicCircleRef.current.setLatLng(carPosition);
      kinematicCircleRef.current.setRadius(dMinM);
    }
  }, [carPosition, carHeading, speedMps]);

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
          fillOpacity: 0.25,
          weight: 2,
          className: 'pulse-geofence',
        }
      ).addTo(map);
    }
  }, [selectedPoi]);

  const speedKmh = (speedMps * 3.6).toFixed(1);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="z-10 h-full w-full bg-zinc-950" />

      {/* MAP FLOATING LEGEND */}
      <Card
        size="sm"
        className="absolute top-4 right-4 z-20 gap-2 border-zinc-800 bg-zinc-950/90 px-3 py-2.5 text-xs shadow-2xl backdrop-blur-md ring-zinc-800"
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800 pb-1.5 font-semibold text-zinc-200">
          <span>LỚP ĐIỀU HƯỚNG TRỰC QUAN</span>
          <span className="text-[10px] font-normal text-zinc-400">Cockpit View</span>
        </div>
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="inline-block h-1 w-4 rounded bg-sky-400" />
            <span className="text-zinc-300">Lộ trình gốc ban đầu (S ➔ D)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-4 rounded bg-emerald-500" />
            <span className="font-semibold text-emerald-400">Chặng 1 rẽ vào trạm (C_t ➔ POI)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-4 rounded bg-blue-500" />
            <span className="font-semibold text-blue-400">Chặng 2 từ trạm về đích (POI ➔ D)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full border border-rose-500 bg-rose-500/20" />
            <span className="text-rose-400">Vùng cấm phanh gấp (d_min)</span>
          </div>
        </div>
      </Card>

      {/* REAL-TIME TELEMETRY HUD */}
      <Card
        size="sm"
        className="absolute bottom-4 left-4 z-20 flex-row items-center gap-4 border-zinc-800 bg-zinc-950/95 px-4 py-2.5 text-xs shadow-2xl backdrop-blur-md ring-zinc-800"
      >
        <div>
          <span className="block text-[10px] font-medium uppercase text-zinc-400">
            Tọa Độ GPS Tức Thời
          </span>
          <span className="font-mono text-xs font-bold text-zinc-100">
            {carPosition
              ? `${carPosition[0].toFixed(5)}, ${carPosition[1].toFixed(5)}`
              : `${startCoord.latitude.toFixed(5)}, ${startCoord.longitude.toFixed(5)}`}
          </span>
        </div>
        <Separator orientation="vertical" className="h-6 bg-zinc-800" />
        <div>
          <span className="block text-[10px] font-medium uppercase text-zinc-400">Vận Tốc Xe</span>
          <span className="font-mono text-xs font-bold text-emerald-400">{speedKmh} km/h</span>
        </div>
        <Separator orientation="vertical" className="h-6 bg-zinc-800" />
        <div>
          <span className="block text-[10px] font-medium uppercase text-zinc-400">Góc Hướng Đi</span>
          <span className="font-mono text-xs font-bold text-zinc-200">
            {carHeading.toFixed(1)}°
          </span>
        </div>
        <Separator orientation="vertical" className="h-6 bg-zinc-800" />
        <div>
          <span className="block text-[10px] font-medium uppercase text-zinc-400">
            Tiến Độ Hành Trình
          </span>
          <span className="font-mono text-xs font-bold text-cyan-400">{progressPct}%</span>
        </div>
      </Card>
    </div>
  );
}
