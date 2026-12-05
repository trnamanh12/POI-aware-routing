import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Map as MapIcon, Maximize2 } from 'lucide-react';
import { computeKinematicDMin, getHaversineDist, type LatLngTuple } from '@/lib/geo';
import type {
  ClickPickState,
  Coordinate,
  CoverageBBox,
  MapEdge,
  NamedCoordinate,
  POI,
  SelectedPOI,
} from '@/types/telemetry';

type MapStyle = 'dark' | 'light' | 'satellite';

const MAP_MAX_ZOOM = 20;
const SHOW_NETWORK_OVERLAY_DEFAULT = false;
const POI_MIN_ZOOM = 13;
const MAX_VISIBLE_BACKGROUND_POIS = 500;
const POI_PROGRAMMATIC_SYNC_INTERVAL_MS = 250;
const CUSTOM_DARK_TILE_URL = import.meta.env.VITE_DARK_TILE_URL?.trim() || '';

export interface NavigationMapHandle {
  updateVehiclePose: (position: LatLngTuple, headingDeg: number, speedMps: number) => void;
}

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
  coverageBbox?: CoverageBBox | null;
  showCoverageBbox?: boolean;
  leftPanelOpen?: boolean;
  rightPanelOpen?: boolean;
  mapControllerRef?: RefObject<NavigationMapHandle | null>;
  onMapClickPick: (lat: number, lng: number) => void;
}

interface PoiStyle {
  label: string;
  color: string;
  border: string;
  svg: string;
}

const POI_STYLE_MAP: Record<string, PoiStyle> = {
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
  atm: {
    label: 'ATM / Ngân hàng',
    color: '#0369a1',
    border: '#7dd3fc',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>',
  },
  convenience: {
    label: 'Cửa hàng tiện lợi',
    color: '#7c3aed',
    border: '#c4b5fd',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
  },
  parking: {
    label: 'Bãi đỗ xe',
    color: '#475569',
    border: '#cbd5e1',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>',
  },
  rest_area: {
    label: 'Trạm dừng nghỉ',
    color: '#0f766e',
    border: '#99f6e4',
    svg: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22v-7"/><path d="M5 12h14"/><path d="M7 12V7a5 5 0 0 1 10 0v5"/></svg>',
  },
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildPoiPopupHtml(
  name: string,
  categoryLabel: string,
  rating: number,
  brand: string | null | undefined,
  accessEntry: Coordinate
): string {
  return `<div class="p-1">
    <div class="text-slate-100 text-xs font-semibold">${escapeHtml(name)}</div>
    <div class="text-[11px] text-slate-300 mt-1">${escapeHtml(categoryLabel)} · ${rating.toFixed(1)}/5.0 · ${escapeHtml(brand || 'Dịch vụ')}</div>
    <div class="text-[10px] font-mono text-slate-400 mt-0.5">Access Gate: ${accessEntry.latitude.toFixed(4)}, ${accessEntry.longitude.toFixed(4)}</div>
  </div>`;
}

const NETWORK_EDGE_STYLES: Record<MapStyle, { color: string; opacity: number }> = {
  dark: { color: '#334155', opacity: 0.55 },
  light: { color: '#64748b', opacity: 0.45 },
  satellite: { color: '#e2e8f0', opacity: 0.45 },
};

const carSvgCache = new WeakMap<L.Marker, HTMLElement>();

function applyCarMarkerRotation(marker: L.Marker, headingDeg: number): void {
  let el: HTMLElement | null | undefined = carSvgCache.get(marker);
  if (!el || !el.isConnected) {
    el =
      (typeof marker.getElement === 'function'
        ? marker.getElement()?.querySelector<HTMLElement>('.car-marker')
        : null) ?? document.getElementById('car-svg');
    if (el) {
      carSvgCache.set(marker, el);
    }
  }
  if (el) {
    el.style.transform = `rotate(${headingDeg}deg)`;
  }
}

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
  coverageBbox = null,
  showCoverageBbox = false,
  leftPanelOpen = false,
  rightPanelOpen = false,
  mapControllerRef,
  onMapClickPick,
}: NavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const [mapStyle, setMapStyle] = useState<MapStyle>('dark');
  const [followCar, setFollowCar] = useState<boolean>(true);
  const [showNetworkOverlay, setShowNetworkOverlay] = useState<boolean>(
    SHOW_NETWORK_OVERLAY_DEFAULT
  );
  const [legendOpen, setLegendOpen] = useState<boolean>(false);

  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const networkLayerRef = useRef<L.LayerGroup | null>(null);
  const vectorRendererRef = useRef<L.Canvas | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const poiPopupRef = useRef<L.Popup | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const snapConnectorLayerRef = useRef<L.LayerGroup | null>(null);
  const initialRouteRef = useRef<L.Polyline | null>(null);
  const leg1RouteRef = useRef<L.Polyline | null>(null);
  const leg2RouteRef = useRef<L.Polyline | null>(null);
  const carMarkerRef = useRef<L.Marker | null>(null);
  const kinematicCircleRef = useRef<L.Circle | null>(null);
  const selectedPoiMarkerRef = useRef<L.Marker | null>(null);
  const geofenceCircleRef = useRef<L.Circle | null>(null);
  const coverageBboxLayerRef = useRef<L.LayerGroup | null>(null);

  const clickPickStateRef = useRef<ClickPickState>(clickPickState);
  const onMapClickPickRef = useRef(onMapClickPick);
  const poisRef = useRef<POI[]>(pois);
  const selectedPoiRef = useRef<SelectedPOI | null>(selectedPoi);
  const followCarRef = useRef<boolean>(followCar);
  const carHeadingRef = useRef<number>(carHeading);
  const speedMpsRef = useRef<number>(speedMps);
  const latestCarPositionRef = useRef<LatLngTuple | null>(carPosition);
  const lastPoiRenderKeyRef = useRef<string>('');
  const lastProgrammaticPoiSyncMsRef = useRef<number>(0);
  const isProgrammaticMoveRef = useRef<boolean>(false);

  const runProgrammaticCamera = useCallback((action: () => void) => {
    isProgrammaticMoveRef.current = true;
    try {
      action();
    } finally {
      isProgrammaticMoveRef.current = false;
    }
  }, []);

  const syncVisiblePois = useCallback(() => {
    const map = mapRef.current;
    const layer = poiLayerRef.current;
    if (!map || !layer) return;

    const zoom = typeof map.getZoom === 'function' ? map.getZoom() : POI_MIN_ZOOM;
    const activePois = poisRef.current;
    if (zoom < POI_MIN_ZOOM || activePois.length === 0) {
      if (lastPoiRenderKeyRef.current !== 'empty') {
        layer.clearLayers();
        lastPoiRenderKeyRef.current = 'empty';
      }
      return;
    }

    const rawBounds = typeof map.getBounds === 'function' ? map.getBounds() : null;
    const paddedBounds =
      rawBounds && typeof rawBounds.pad === 'function' ? rawBounds.pad(0.15) : rawBounds;
    const selectedId = selectedPoiRef.current?.place_id ?? '';
    const bboxKey =
      paddedBounds && typeof paddedBounds.toBBoxString === 'function'
        ? paddedBounds.toBBoxString()
        : null;
    const renderKey = bboxKey ? `${zoom}|${selectedId}|${activePois.length}|${bboxKey}` : null;

    if (renderKey !== null && lastPoiRenderKeyRef.current === renderKey) return;
    lastPoiRenderKeyRef.current = renderKey ?? '';
    layer.clearLayers();

    const canvasRenderer = vectorRendererRef.current;
    const radius = zoom >= 16 ? 6 : 5;
    let renderedCount = 0;

    for (const poi of activePois) {
      if (poi.place_id === selectedId) continue;
      const lat = poi.access_entry.latitude;
      const lng = poi.access_entry.longitude;
      if (
        paddedBounds &&
        typeof paddedBounds.contains === 'function' &&
        !paddedBounds.contains([lat, lng])
      ) {
        continue;
      }

      const style = POI_STYLE_MAP[poi.category] ?? POI_STYLE_MAP.fuel;
      const marker = L.circleMarker([lat, lng], {
        radius,
        fillColor: style.color,
        color: style.border,
        weight: 1.5,
        opacity: 0.95,
        fillOpacity: 0.9,
        ...(canvasRenderer ? { renderer: canvasRenderer } : {}),
      }).addTo(layer);

      marker.on('click', (e: L.LeafletMouseEvent) => {
        if (clickPickStateRef.current) return;
        if (L.DomEvent && typeof L.DomEvent.stopPropagation === 'function') {
          L.DomEvent.stopPropagation(e);
        }
        if (!poiPopupRef.current) {
          poiPopupRef.current = L.popup();
        }
        poiPopupRef.current
          .setLatLng([lat, lng])
          .setContent(
            buildPoiPopupHtml(poi.name, style.label, poi.rating, poi.brand, poi.access_entry)
          )
          .openOn(map);
      });

      renderedCount += 1;
      if (renderedCount >= MAX_VISIBLE_BACKGROUND_POIS) break;
    }
  }, []);

  const syncVisiblePoisRef = useRef(syncVisiblePois);
  useEffect(() => {
    syncVisiblePoisRef.current = syncVisiblePois;
  }, [syncVisiblePois]);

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
    coverageBboxLayerRef.current = L.layerGroup().addTo(map);
    snapConnectorLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup().addTo(map);

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (!clickPickStateRef.current) return;
      onMapClickPickRef.current(e.latlng.lat, e.latlng.lng);
    };
    const handleUserCameraGesture = () => {
      if (!isProgrammaticMoveRef.current) {
        setFollowCar(false);
      }
    };
    const handleMoveEnd = () => {
      if (isProgrammaticMoveRef.current) {
        const now = performance.now();
        if (now - lastProgrammaticPoiSyncMsRef.current < POI_PROGRAMMATIC_SYNC_INTERVAL_MS) {
          return;
        }
        lastProgrammaticPoiSyncMsRef.current = now;
      }
      syncVisiblePoisRef.current();
    };
    const handleZoomEnd = () => {
      syncVisiblePoisRef.current();
    };

    map.on('click', handleMapClick);
    map.on('dragstart', handleUserCameraGesture);
    map.on('zoomstart', handleUserCameraGesture);
    map.on('moveend', handleMoveEnd);
    map.on('zoomend', handleZoomEnd);

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      if (typeof map.off === 'function') {
        map.off('click', handleMapClick);
        map.off('dragstart', handleUserCameraGesture);
        map.off('zoomstart', handleUserCameraGesture);
        map.off('moveend', handleMoveEnd);
        map.off('zoomend', handleZoomEnd);
      }
      poiPopupRef.current = null;
      vectorRendererRef.current = null;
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
    poisRef.current = pois;
    selectedPoiRef.current = selectedPoi;
    lastPoiRenderKeyRef.current = '';
    syncVisiblePois();
  }, [pois, selectedPoi, syncVisiblePois]);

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
        ) > 15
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
        ) > 15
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

      runProgrammaticCamera(() => {
        if (initialRouteRef.current) {
          map.fitBounds(initialRouteRef.current.getBounds().pad(0.15));
        }
      });
    }
  }, [initialRoute, leg1Route, leg2Route, runProgrammaticCamera]);

  useEffect(() => {
    followCarRef.current = followCar;
  }, [followCar]);

  const applyVehiclePose = useCallback(
    (position: LatLngTuple, headingDeg: number, nextSpeedMps: number) => {
      const map = mapRef.current;
      if (!map) return;

      latestCarPositionRef.current = position;
      const dMinM = computeKinematicDMin(nextSpeedMps);

      if (!carMarkerRef.current) {
        const carIcon = L.divIcon({
          className: '',
          html: `
          <div class="relative flex items-center justify-center w-10 h-10">
            <div class="absolute inset-0 rounded-full bg-teal-400/25 animate-radar-beacon"></div>
            <div id="car-svg" class="car-marker relative z-10 w-8 h-8 rounded-full bg-teal-500 border-2 border-white shadow-xl flex items-center justify-center text-slate-950" style="transform: rotate(${headingDeg}deg);">
              <svg viewBox="0 0 24 24" class="w-4 h-4 fill-current transform -rotate-45" aria-hidden="true">
                <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
              </svg>
            </div>
          </div>
        `,
          iconSize: [40, 40],
          iconAnchor: [20, 20],
        });
        carMarkerRef.current = L.marker(position, {
          icon: carIcon,
          zIndexOffset: 2000,
        }).addTo(map);
      } else {
        carMarkerRef.current.setLatLng(position);
        applyCarMarkerRotation(carMarkerRef.current, headingDeg);
      }

      if (followCarRef.current) {
        runProgrammaticCamera(() => {
          const zoom = typeof map.getZoom === 'function' ? map.getZoom() : 14;
          map.setView(position, zoom, { animate: false });
        });
      }

      if (!kinematicCircleRef.current) {
        kinematicCircleRef.current = L.circle(position, {
          radius: dMinM,
          color: '#f43f5e',
          fillColor: '#f43f5e',
          fillOpacity: 0.14,
          weight: 1.5,
          dashArray: '4, 4',
        }).addTo(map);
      } else {
        kinematicCircleRef.current.setLatLng(position);
        kinematicCircleRef.current.setRadius(dMinM);
      }
    },
    [runProgrammaticCamera]
  );

  useEffect(() => {
    if (!mapControllerRef) return;
    mapControllerRef.current = {
      updateVehiclePose: applyVehiclePose,
    };
    return () => {
      mapControllerRef.current = null;
    };
  }, [mapControllerRef, applyVehiclePose]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!carPosition) {
      latestCarPositionRef.current = null;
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

    applyVehiclePose(carPosition, carHeadingRef.current, speedMpsRef.current);
  }, [carPosition, applyVehiclePose]);

  useEffect(() => {
    carHeadingRef.current = carHeading;
    if (carMarkerRef.current) {
      applyCarMarkerRotation(carMarkerRef.current, carHeading);
    }
  }, [carHeading]);

  useEffect(() => {
    speedMpsRef.current = speedMps;
    if (kinematicCircleRef.current) {
      kinematicCircleRef.current.setRadius(computeKinematicDMin(speedMps));
    }
  }, [speedMps]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (selectedPoiMarkerRef.current) {
      map.removeLayer(selectedPoiMarkerRef.current);
      selectedPoiMarkerRef.current = null;
    }
    if (geofenceCircleRef.current) {
      map.removeLayer(geofenceCircleRef.current);
      geofenceCircleRef.current = null;
    }

    if (selectedPoi) {
      const lat = selectedPoi.access_entry.latitude;
      const lng = selectedPoi.access_entry.longitude;
      geofenceCircleRef.current = L.circle([lat, lng], {
        radius: 40,
        color: '#10b981',
        fillColor: '#10b981',
        fillOpacity: 0.22,
        weight: 2,
        className: 'pulse-geofence',
      }).addTo(map);

      const matchedPoi = poisRef.current.find((p) => p.place_id === selectedPoi.place_id);
      const style =
        (matchedPoi ? POI_STYLE_MAP[matchedPoi.category] : undefined) ?? POI_STYLE_MAP.ev_charging;
      const icon = L.divIcon({
        className: '',
        html: `<div class="relative cursor-pointer">
          <div style="background:${style.color};border-color:${style.border};" class="w-8 h-8 rounded-full border-2 shadow-xl flex items-center justify-center text-white ring-2 ring-emerald-400/70">
            ${style.svg}
          </div>
        </div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset: 1500,
      }).addTo(map);

      marker.on('click', (e: L.LeafletMouseEvent) => {
        if (clickPickStateRef.current) return;
        if (L.DomEvent && typeof L.DomEvent.stopPropagation === 'function') {
          L.DomEvent.stopPropagation(e);
        }
        if (!poiPopupRef.current) {
          poiPopupRef.current = L.popup();
        }
        poiPopupRef.current
          .setLatLng([lat, lng])
          .setContent(
            buildPoiPopupHtml(
              selectedPoi.name,
              matchedPoi ? style.label : 'Trạm dừng đã chọn',
              selectedPoi.rating,
              matchedPoi?.brand,
              selectedPoi.access_entry
            )
          )
          .openOn(map);
      });

    selectedPoiMarkerRef.current = marker;
    }
  }, [selectedPoi]);

  useEffect(() => {
    const layer = coverageBboxLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showCoverageBbox || !coverageBbox || typeof L.rectangle !== 'function') return;
    L.rectangle(
      [
        [coverageBbox.lat_min, coverageBbox.lon_min],
        [coverageBbox.lat_max, coverageBbox.lon_max],
      ],
      {
        color: '#f59e0b',
        weight: 1.5,
        dashArray: '6, 6',
        fillColor: '#f59e0b',
        fillOpacity: 0.04,
        interactive: false,
      }
    ).addTo(layer);
  }, [coverageBbox, showCoverageBbox]);

  const handleFollowCarChange = (nextPressed: boolean) => {
    followCarRef.current = nextPressed;
    setFollowCar(nextPressed);
    const targetPos = latestCarPositionRef.current ?? carPosition;
    if (nextPressed && mapRef.current && targetPos) {
      runProgrammaticCamera(() => {
        mapRef.current?.setView(targetPos, 14, { animate: true });
      });
    }
  };

  const handleFitRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    if (initialRouteRef.current) {
      runProgrammaticCamera(() => {
        if (initialRouteRef.current) {
          map.fitBounds(initialRouteRef.current.getBounds().pad(0.15));
        }
      });
      setFollowCar(false);
    } else if (leg1RouteRef.current && leg2RouteRef.current) {
      const combined = leg1RouteRef.current.getBounds().extend(leg2RouteRef.current.getBounds());
      runProgrammaticCamera(() => {
        map.fitBounds(combined.pad(0.15));
      });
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
