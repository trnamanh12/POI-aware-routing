import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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

const POI_STYLE_MAP: Record<string, { emoji: string; bg: string; border: string }> = {
  ev_charging: { emoji: '⚡', bg: 'bg-cyan-600', border: 'border-cyan-400' },
  cafe: { emoji: '☕', bg: 'bg-amber-700', border: 'border-amber-400' },
  restaurant: { emoji: '🍜', bg: 'bg-rose-600', border: 'border-rose-400' },
  fuel: { emoji: '⛽', bg: 'bg-emerald-600', border: 'border-emerald-400' },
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
  progressPct: _progressPct,
  selectedPoi,
  clickPickState,
  onMapClickPick,
}: NavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const [mapTheme, setMapTheme] = useState<'dark' | 'light'>('dark');
  const [followCar, setFollowCar] = useState<boolean>(true);

  const tileLayerRef = useRef<L.TileLayer | null>(null);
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

  // Initialize Leaflet map with CartoDB Dark Matter tile layer
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
    }).setView([21.008, 105.885], 13);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const tileUrl =
      mapTheme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

    tileLayerRef.current = L.tileLayer(tileUrl, {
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
    };
  }, []);

  // Update tile layer theme when mapTheme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const tileUrl =
      mapTheme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

    tileLayerRef.current = L.tileLayer(tileUrl, {
      maxZoom: 19,
    }).addTo(map);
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
          color: mapTheme === 'dark' ? '#27272a' : '#cbd5e1',
          weight: 2,
          opacity: 0.6,
        }).addTo(layer);
      }
    });
  }, [edges, mapTheme]);

  // Render POIs with categorized badge icons
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    pois.forEach((poi) => {
      const style = POI_STYLE_MAP[poi.category] ?? POI_STYLE_MAP.fuel;
      const icon = L.divIcon({
        className: '',
        html: `<div class="relative group cursor-pointer">
          <div class="w-7 h-7 rounded-xl ${style.bg} border-2 ${style.border} shadow-lg shadow-black/60 flex items-center justify-center text-xs text-white transform hover:scale-110 transition-transform">
            ${style.emoji}
          </div>
          <div class="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 bg-white rotate-45"></div>
        </div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 28],
      });

      const marker = L.marker([poi.access_entry.latitude, poi.access_entry.longitude], {
        icon,
      }).addTo(layer);

      marker.bindPopup(
        `<div class="p-1">
          <b class="text-zinc-100 text-xs font-bold">${style.emoji} ${poi.name}</b>
          <div class="text-[11px] text-zinc-300 mt-1">⭐ ${poi.rating.toFixed(1)} | ${poi.brand || 'Dịch vụ tiện ích'}</div>
          <div class="text-[10px] text-zinc-400 mt-0.5">Cổng vào vật lý: [${poi.access_entry.latitude.toFixed(4)}, ${poi.access_entry.longitude.toFixed(4)}]</div>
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
      html: `<div class="w-8 h-8 rounded-full bg-emerald-600 border-2 border-white shadow-xl flex items-center justify-center text-white text-xs font-black shadow-emerald-500/50">S</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    startMarkerRef.current = L.marker([startCoord.latitude, startCoord.longitude], {
      icon: sIcon,
    }).addTo(map);

    const dIcon = L.divIcon({
      className: '',
      html: `<div class="w-8 h-8 rounded-full bg-rose-600 border-2 border-white shadow-xl flex items-center justify-center text-white text-xs font-black shadow-rose-500/50">D</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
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
        color: '#06b6d4',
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

  // Render & smoothly rotate Car Marker with dynamic radar beacon ping + Kinematic safety circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !carPosition) return;

    const dMinM = computeKinematicDMin(speedMps);

    if (!carMarkerRef.current) {
      const carIcon = L.divIcon({
        className: '',
        html: `
          <div class="relative flex items-center justify-center w-10 h-10">
            <div class="absolute inset-0 rounded-full bg-cyan-500/30 animate-radar-beacon"></div>
            <div id="car-svg" class="car-marker relative z-10 w-9 h-9 rounded-full bg-gradient-to-tr from-cyan-600 to-blue-600 border-2 border-white shadow-2xl flex items-center justify-center text-white" style="transform: rotate(${carHeading}deg);">
              <svg viewBox="0 0 24 24" class="w-5 h-5 fill-current transform -rotate-45" aria-hidden="true">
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

    // Follow vehicle if followCar is enabled
    if (followCar) {
      map.panTo(carPosition, { animate: true, duration: 0.5 });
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
          fillOpacity: 0.25,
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
      <div ref={containerRef} className="z-10 h-full w-full bg-zinc-950" />

      {/* QUICK MAP HUD CONTROLS */}
      <div className="absolute top-4 left-4 z-20 flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-1 shadow-2xl backdrop-blur-md">
        <Button
          type="button"
          size="xs"
          variant={followCar ? 'default' : 'ghost'}
          onClick={handleRecenter}
          className={`h-8 gap-1.5 px-2.5 text-xs font-semibold ${
            followCar
              ? 'bg-cyan-600 text-white hover:bg-cyan-500'
              : 'text-zinc-400 hover:text-zinc-100'
          }`}
          title="Tự động bám theo xe (Follow Mode)"
          aria-label="Khóa góc nhìn theo vị trí xe"
        >
          <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Theo Dõi Xe</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={handleFitRoute}
          className="h-8 gap-1.5 px-2.5 text-xs text-zinc-400 hover:text-zinc-100"
          title="Xem toàn bộ lộ trình S ➔ D"
          aria-label="Căn chỉnh toàn bộ lộ trình"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Toàn Lộ Trình</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setMapTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          className="h-8 gap-1.5 px-2 text-xs text-zinc-400 hover:text-zinc-100"
          title="Chuyển chế độ ngày / đêm"
          aria-label="Đổi giao diện bản đồ ngày và đêm"
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="uppercase text-[10px]">{mapTheme}</span>
        </Button>
      </div>

      {/* MAP FLOATING LEGEND */}
      <Card
        size="sm"
        className="absolute top-4 right-4 z-20 gap-2 border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs shadow-2xl backdrop-blur-md ring-zinc-800"
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800 pb-1 font-semibold text-zinc-200">
          <span className="text-[11px] font-bold">LỚP ĐIỀU HƯỚNG TRỰC QUAN</span>
          <span className="text-[9px] font-mono text-cyan-400">HUD Mode</span>
        </div>
        <div className="space-y-1 text-[10px]">
          <div className="flex items-center gap-2">
            <span className="inline-block h-1 w-3.5 rounded bg-sky-400" />
            <span className="text-zinc-300">Lộ trình gốc ban đầu (S ➔ D)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-3.5 rounded bg-emerald-500" />
            <span className="font-semibold text-emerald-400">Chặng 1 rẽ vào trạm (C_t ➔ POI)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-1.5 w-3.5 rounded bg-cyan-400" />
            <span className="font-semibold text-cyan-300">Chặng 2 từ trạm về đích (POI ➔ D)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-rose-500 bg-rose-500/20" />
            <span className="text-rose-400">Vùng cấm phanh gấp (d_min)</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
