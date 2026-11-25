import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle';
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Map as MapIcon, Maximize2 } from 'lucide-react';
import { computeKinematicDMin, getHaversineDist, type LatLngTuple } from '@/lib/geo';
import type {
  ClickPickState,
  Coordinate,
  MapEdge,
  NamedCoordinate,
  POI,
  SelectedPOI,
} from '@/types/telemetry';

type MapStyle = 'dark' | 'light' | 'satellite';

const MAP_MAX_ZOOM = 20;
const SHOW_NETWORK_OVERLAY_DEFAULT = false;
const CUSTOM_DARK_TILE_URL = import.meta.env.VITE_DARK_TILE_URL?.trim() || '';

interface TileLayerSpec {
  url: string;
  options: L.TileLayerOptions;
}

// OpenStreetMap provides native tiles up to z19 without an API key watermark; dark mode styles individual tiles via .map-tile-dark unless VITE_DARK_TILE_URL is set.
const MAP_TILE_LAYERS: Record<MapStyle, TileLayerSpec> = {
  dark: CUSTOM_DARK_TILE_URL
    ? {
        url: CUSTOM_DARK_TILE_URL,
        options: {
          maxNativeZoom: 19,
          maxZoom: MAP_MAX_ZOOM,
          attribution: '&copy; OpenStreetMap contributors',
        },
      }
    : {
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        options: {
          maxNativeZoom: 19,
          maxZoom: MAP_MAX_ZOOM,
          className: 'map-tile-dark',
          attribution: '&copy; OpenStreetMap contributors',
        },
      },
  light: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxNativeZoom: 19,
      maxZoom: MAP_MAX_ZOOM,
      attribution: '&copy; OpenStreetMap contributors',
    },
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxNativeZoom: 17,
      maxZoom: MAP_MAX_ZOOM,
      attribution: 'Tiles &copy; Esri',
    },
  },
};

const MAP_STYLE_OPTIONS: ReadonlyArray<{ value: MapStyle; label: string }> = [
  { value: 'dark', label: 'Tối' },
  { value: 'light', label: 'Sáng' },
  { value: 'satellite', label: 'Vệ tinh' },
];

interface NavigationMapProps {
  edges: MapEdge[];
  pois: POI[];
  startCoord: NamedCoordinate | null;
  destCoord: NamedCoordinate | null;
  snappedStart?: Coordinate | null;
  snappedDest?: Coordinate | null;
  initialRoute: LatLngTuple[];
  leg1Route: LatLngTuple[];
  leg2Route: LatLngTuple[];
  carPosition: LatLngTuple | null;
  carHeading: number;
  speedMps: number;
  progressPct: number;
  selectedPoi: SelectedPOI | null;
  clickPickState: ClickPickState;
  leftPanelOpen?: boolean;
  rightPanelOpen?: boolean;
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

const NETWORK_EDGE_STYLES: Record<MapStyle, { color: string; opacity: number }> = {
  dark: { color: '#334155', opacity: 0.55 },
  light: { color: '#64748b', opacity: 0.45 },
  satellite: { color: '#e2e8f0', opacity: 0.45 },
};

function attachBaseTiles(map: L.Map, style: MapStyle): L.LayerGroup {
  const group = L.layerGroup().addTo(map);
  const spec = MAP_TILE_LAYERS[style];
  L.tileLayer(spec.url, spec.options).addTo(group);
  return group;
}

export function NavigationMap({
  edges,
  pois,
  startCoord,
  destCoord,
  snappedStart = null,
  snappedDest = null,
  initialRoute,
  leg1Route,
  leg2Route,
  carPosition,
  carHeading,
  speedMps,
  selectedPoi,
  clickPickState,
  leftPanelOpen = false,
  rightPanelOpen = false,
  onMapClickPick,
}: NavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const [mapStyle, setMapStyle] = useState<MapStyle>('dark');
  const [followCar, setFollowCar] = useState<boolean>(true);
  const [showNetworkOverlay, setShowNetworkOverlay] = useState<boolean>(
    SHOW_NETWORK_OVERLAY_DEFAULT
  );
  const [legendOpen, setLegendOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const networkLayerRef = useRef<L.LayerGroup | null>(null);
  const vectorRendererRef = useRef<L.Canvas | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const snapConnectorLayerRef = useRef<L.LayerGroup | null>(null);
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

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
      maxZoom: MAP_MAX_ZOOM,
    }).setView([21.008, 105.885], 13);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    tileLayerGroupRef.current = attachBaseTiles(map, mapStyle);
    vectorRendererRef.current = typeof L.canvas === 'function' ? L.canvas({ padding: 0.5 }) : null;
    networkLayerRef.current = L.layerGroup().addTo(map);
    snapConnectorLayerRef.current = L.layerGroup().addTo(map);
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerGroupRef.current) {
      map.removeLayer(tileLayerGroupRef.current);
    }

    tileLayerGroupRef.current = attachBaseTiles(map, mapStyle);
  }, [mapStyle]);

  useEffect(() => {
    const layer = networkLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (!showNetworkOverlay || edges.length === 0) return;

    const multiLatLngs: LatLngTuple[][] = [];
    for (const edge of edges) {
      if (edge.polyline && edge.polyline.length >= 2) {
        multiLatLngs.push(edge.polyline.map((c) => [c.latitude, c.longitude]));
      }
    }
    if (multiLatLngs.length === 0) return;

    const edgeStyle = NETWORK_EDGE_STYLES[mapStyle];
    const canvasRenderer = vectorRendererRef.current;
    L.polyline(multiLatLngs, {
      color: edgeStyle.color,
      weight: 2,
      opacity: edgeStyle.opacity,
      ...(canvasRenderer ? { renderer: canvasRenderer } : {}),
      interactive: false,
    }).addTo(layer);
  }, [edges, mapStyle, showNetworkOverlay]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (startMarkerRef.current) {
      map.removeLayer(startMarkerRef.current);
      startMarkerRef.current = null;
    }
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }

    if (startCoord) {
      const sIcon = L.divIcon({
        className: '',
        html: `<div class="w-7 h-7 rounded-full bg-emerald-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[11px] font-bold">S</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      startMarkerRef.current = L.marker([startCoord.latitude, startCoord.longitude], {
        icon: sIcon,
      }).addTo(map);
    }

    if (destCoord) {
      const dIcon = L.divIcon({
        className: '',
        html: `<div class="w-7 h-7 rounded-full bg-rose-600 border-2 border-white shadow-lg flex items-center justify-center text-white text-[11px] font-bold">D</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      destMarkerRef.current = L.marker([destCoord.latitude, destCoord.longitude], {
        icon: dIcon,
      }).addTo(map);
    }

    if (snapConnectorLayerRef.current) {
      snapConnectorLayerRef.current.clearLayers();
      if (
        startCoord &&
        snappedStart &&
        getHaversineDist(
          startCoord.latitude,
          startCoord.longitude,
          snappedStart.latitude,
          snappedStart.longitude
        ) > 80
      ) {
        L.polyline(
          [
            [startCoord.latitude, startCoord.longitude],
            [snappedStart.latitude, snappedStart.longitude],
          ],
          { color: '#fbbf24', weight: 2, dashArray: '4, 6', opacity: 0.85 }
        ).addTo(snapConnectorLayerRef.current);
      }
      if (
        destCoord &&
        snappedDest &&
        getHaversineDist(
          destCoord.latitude,
          destCoord.longitude,
          snappedDest.latitude,
          snappedDest.longitude
        ) > 80
      ) {
        L.polyline(
          [
            [destCoord.latitude, destCoord.longitude],
            [snappedDest.latitude, snappedDest.longitude],
          ],
          { color: '#fbbf24', weight: 2, dashArray: '4, 6', opacity: 0.85 }
        ).addTo(snapConnectorLayerRef.current);
      }
    }
  }, [startCoord, destCoord, snappedStart, snappedDest]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!carPosition) {
      if (carMarkerRef.current) {
        map.removeLayer(carMarkerRef.current);
        carMarkerRef.current = null;
      }
      if (kinematicCircleRef.current) {
        map.removeLayer(kinematicCircleRef.current);
        kinematicCircleRef.current = null;
      }
      return;
    }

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

  const handleFollowCarChange = (nextPressed: boolean) => {
    setFollowCar(nextPressed);
    if (nextPressed && mapRef.current && carPosition) {
      mapRef.current.setView(carPosition, 14, { animate: true });
    }
  };

  const handleFitRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    if (initialRouteRef.current) {
      map.fitBounds(initialRouteRef.current.getBounds().pad(0.15));
      setFollowCar(false);
    } else if (leg1RouteRef.current && leg2RouteRef.current) {
      const combined = leg1RouteRef.current.getBounds().extend(leg2RouteRef.current.getBounds());
      map.fitBounds(combined.pad(0.15));
      setFollowCar(false);
    }
  };

  return (
    <div
      className={`relative h-full w-full ${
        mapStyle === 'light' ? 'bg-[#e5e7eb]' : 'bg-background'
      } ${clickPickState ? 'map-pick-active' : ''}`}
    >
      {/* Keep container className static so React re-renders never overwrite Leaflet's .leaflet-container classes. */}
      <div ref={containerRef} className="z-10 h-full w-full" />

      <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-1.5 rounded-xl border border-border bg-[var(--panel-bg)] p-1 shadow-xl">
        <Toggle
          pressed={followCar}
          onPressedChange={handleFollowCarChange}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground data-pressed:bg-primary data-pressed:font-semibold data-pressed:text-primary-foreground data-pressed:hover:bg-teal-400"
          title="Tự động bám theo xe"
        >
          <ToggleIcon>
            <Crosshair className="h-4 w-4" aria-hidden="true" />
          </ToggleIcon>
          <span>Theo dõi xe</span>
        </Toggle>

        <Button
          onClick={handleFitRoute}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground"
          title="Xem toàn bộ lộ trình S → D"
        >
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Toàn lộ trình</span>
        </Button>

        <span className="h-6 w-px bg-border" aria-hidden="true" />

        <SegmentedControl
          aria-label="Nền bản đồ"
          value={mapStyle}
          onValueChange={(next) => {
            if (next === 'dark' || next === 'light' || next === 'satellite') {
              setMapStyle(next);
            }
          }}
          className="items-center gap-0.5 rounded-lg border border-input bg-background p-0.5"
        >
          <SegmentedControlIndicator className="rounded-md bg-secondary" />
          {MAP_STYLE_OPTIONS.map((option) => (
            <SegmentedControlItem
              key={option.value}
              value={option.value}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
            >
              {option.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>

        <Toggle
          pressed={legendOpen}
          onPressedChange={setLegendOpen}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-pressed:bg-accent data-pressed:text-foreground"
          title="Ẩn/hiện chú giải bản đồ"
        >
          <ToggleIcon>
            <MapIcon className="h-4 w-4" aria-hidden="true" />
          </ToggleIcon>
          <span className="sr-only md:not-sr-only">Chú giải</span>
        </Toggle>
      </div>

      {clickPickState && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute top-16 left-3 z-20 rounded-xl border border-amber-500/45 bg-[var(--panel-bg)] px-3.5 py-2 text-[13px] font-medium text-amber-200 shadow-xl lg:top-3 ${
            leftPanelOpen ? 'lg:left-[388px]' : 'lg:left-48'
          }`}
        >
          {clickPickState === 'start'
            ? 'Nhấp lên bản đồ để đặt điểm xuất phát (S).'
            : 'Nhấp lên bản đồ để đặt điểm đích (D).'}
        </div>
      )}

      {legendOpen && (
        <div
          className={`absolute top-16 z-20 w-60 rounded-xl border border-border bg-[var(--panel-bg)] p-3.5 text-[13px] shadow-xl transition-[right] duration-200 ${
            rightPanelOpen ? 'right-3 lg:right-[360px]' : 'right-3'
          }`}
        >
          <div className="mb-2 border-b border-border pb-1.5 text-[13px] font-semibold text-foreground">
            Lớp điều hướng
          </div>
          <div className="space-y-2 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="inline-block h-1 w-4 rounded bg-sky-400" />
              <span className="text-secondary-foreground">Tuyến gốc (S → D)</span>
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
          <div className="mt-3 border-t border-border pt-2.5">
            <Toggle
              pressed={showNetworkOverlay}
              onPressedChange={setShowNetworkOverlay}
              aria-label="Lưới đường OSM"
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-secondary/70 px-3 text-[13px] font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground data-pressed:border-primary/50 data-pressed:bg-primary/15 data-pressed:text-teal-300"
              title="Bật/tắt lớp mạng lưới đường bộ OSM"
            >
              <span>Lưới đường OSM</span>
              <span aria-hidden="true" className="font-mono text-[11px] uppercase opacity-80">
                {showNetworkOverlay ? 'Bật' : 'Tắt'}
              </span>
            </Toggle>
          </div>
        </div>
      )}
    </div>
  );
}
