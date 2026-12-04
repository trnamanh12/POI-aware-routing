import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAgent } from '@ui-sdk/react/agent';
import { createRef } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { NavigationMap, type NavigationMapHandle } from './NavigationMap';

const leafletMocks = vi.hoisted(() => {
  type MapHandler = (...args: unknown[]) => void;
  const mapHandlers = new Map<string, Set<MapHandler>>();
  const circleMarkerHandlers: Array<Map<string, Set<MapHandler>>> = [];

  let currentZoom = 13;
  let currentBounds = {
    latMin: 20.98,
    lonMin: 105.8,
    latMax: 21.04,
    lonMax: 105.96,
  };

  const bounds = {
    pad: vi.fn(),
    extend: vi.fn(),
    contains: vi.fn(([lat, lng]: [number, number]) => {
      return (
        lat >= currentBounds.latMin &&
        lat <= currentBounds.latMax &&
        lng >= currentBounds.lonMin &&
        lng <= currentBounds.lonMax
      );
    }),
    toBBoxString: vi.fn(
      () =>
        `${currentBounds.lonMin},${currentBounds.latMin},${currentBounds.lonMax},${currentBounds.latMax}`
    ),
  };
  bounds.pad.mockReturnValue(bounds);
  bounds.extend.mockReturnValue(bounds);

  const mapInstance = {
    setView: vi.fn(),
    on: vi.fn((event: string, handler: MapHandler) => {
      let set = mapHandlers.get(event);
      if (!set) {
        set = new Set();
        mapHandlers.set(event, set);
      }
      set.add(handler);
      return mapInstance;
    }),
    off: vi.fn((event: string, handler: MapHandler) => {
      mapHandlers.get(event)?.delete(handler);
      return mapInstance;
    }),
    remove: vi.fn(),
    removeLayer: vi.fn(),
    fitBounds: vi.fn(),
    panTo: vi.fn(),
    invalidateSize: vi.fn(),
    getZoom: vi.fn(() => currentZoom),
    getBounds: vi.fn(() => bounds),
  };
  mapInstance.setView.mockReturnValue(mapInstance);

  const tileLayerCalls: Array<{ url: string; options: Record<string, unknown> }> = [];
  const canvasInstance = { _isMockCanvas: true };

  const map = vi.fn((...args: [el: HTMLElement, opts?: Record<string, unknown>]) => {
    void args;
    return mapInstance;
  });
  const canvas = vi.fn(() => canvasInstance);
  const layerGroup = vi.fn(() => {
    const group = {
      addTo: vi.fn(),
      clearLayers: vi.fn(),
    };
    group.addTo.mockReturnValue(group);
    return group;
  });
  const tileLayer = vi.fn((url: string, options: Record<string, unknown>) => {
    tileLayerCalls.push({ url, options });
    const layer = { addTo: vi.fn() };
    layer.addTo.mockReturnValue(layer);
    return layer;
  });
  const polyline = vi.fn(() => {
    const line = {
      addTo: vi.fn(),
      getBounds: vi.fn(() => bounds),
    };
    line.addTo.mockReturnValue(line);
    return line;
  });
  const marker = vi.fn(() => {
    const m = {
      addTo: vi.fn(),
      bindPopup: vi.fn(),
      on: vi.fn(),
      setLatLng: vi.fn(),
    };
    m.addTo.mockReturnValue(m);
    m.on.mockReturnValue(m);
    return m;
  });
  const circleMarker = vi.fn(() => {
    const handlers = new Map<string, Set<MapHandler>>();
    circleMarkerHandlers.push(handlers);
    const cm = {
      addTo: vi.fn(),
      on: vi.fn((event: string, handler: MapHandler) => {
        let set = handlers.get(event);
        if (!set) {
          set = new Set();
          handlers.set(event, set);
        }
        set.add(handler);
        return cm;
      }),
    };
    cm.addTo.mockReturnValue(cm);
    return cm;
  });
  const circle = vi.fn(() => {
    const c = {
      addTo: vi.fn(),
      setLatLng: vi.fn(),
      setRadius: vi.fn(),
    };
    c.addTo.mockReturnValue(c);
    return c;
  });
  const popupInstance = {
    setLatLng: vi.fn(),
    setContent: vi.fn(),
    openOn: vi.fn(),
  };
  popupInstance.setLatLng.mockReturnValue(popupInstance);
  popupInstance.setContent.mockReturnValue(popupInstance);
  popupInstance.openOn.mockReturnValue(popupInstance);
  const popup = vi.fn(() => popupInstance);
  const divIcon = vi.fn((opts: unknown) => opts);
  const controlZoom = vi.fn(() => ({ addTo: vi.fn() }));
  const stopPropagation = vi.fn();

  return {
    mapInstance,
    bounds,
    tileLayerCalls,
    canvasInstance,
    popupInstance,
    mapHandlers,
    circleMarkerHandlers,
    setZoom: (zoom: number) => {
      currentZoom = zoom;
    },
    setBounds: (next: typeof currentBounds) => {
      currentBounds = next;
    },
    emitMapEvent: (event: string, payload?: unknown) => {
      mapHandlers.get(event)?.forEach((handler) => handler(payload));
    },
    emitCircleMarkerClick: (index: number, payload?: unknown) => {
      circleMarkerHandlers[index]?.get('click')?.forEach((handler) => handler(payload));
    },
    resetMockState: () => {
      currentZoom = 13;
      currentBounds = {
        latMin: 20.98,
        lonMin: 105.8,
        latMax: 21.04,
        lonMax: 105.96,
      };
      mapHandlers.clear();
      circleMarkerHandlers.length = 0;
      tileLayerCalls.length = 0;
    },
    map,
    canvas,
    layerGroup,
    tileLayer,
    polyline,
    marker,
    circleMarker,
    circle,
    popup,
    divIcon,
    controlZoom,
    stopPropagation,
  };
});

vi.mock('leaflet', () => ({
  default: {
    map: leafletMocks.map,
    canvas: leafletMocks.canvas,
    layerGroup: leafletMocks.layerGroup,
    tileLayer: leafletMocks.tileLayer,
    polyline: leafletMocks.polyline,
    marker: leafletMocks.marker,
    circleMarker: leafletMocks.circleMarker,
    circle: leafletMocks.circle,
    popup: leafletMocks.popup,
    divIcon: leafletMocks.divIcon,
    DomEvent: {
      stopPropagation: leafletMocks.stopPropagation,
    },
    control: {
      zoom: leafletMocks.controlZoom,
    },
  },
}));

const agent = createAgent();

const BASE_PROPS = {
  edges: [],
  pois: [],
  startCoord: { latitude: 21.01234, longitude: 105.82115, name: 'Vĩnh Tuy' },
  destCoord: { latitude: 20.9856, longitude: 105.945, name: 'VinUni' },
  initialRoute: [
    [21.01234, 105.82115] as [number, number],
    [20.9856, 105.945] as [number, number],
  ],
  leg1Route: [],
  leg2Route: [],
  carPosition: [21.01234, 105.82115] as [number, number],
  carHeading: 80,
  speedMps: 16.6,
  progressPct: 10,
  selectedPoi: null,
  clickPickState: null,
  onMapClickPick: vi.fn(),
};

describe('NavigationMap tile layers and ui-sdk controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    leafletMocks.resetMockState();
    leafletMocks.mapInstance.setView.mockReturnValue(leafletMocks.mapInstance);
    leafletMocks.bounds.pad.mockReturnValue(leafletMocks.bounds);
    leafletMocks.bounds.extend.mockReturnValue(leafletMocks.bounds);
    leafletMocks.popupInstance.setLatLng.mockReturnValue(leafletMocks.popupInstance);
    leafletMocks.popupInstance.setContent.mockReturnValue(leafletMocks.popupInstance);
    leafletMocks.popupInstance.openOn.mockReturnValue(leafletMocks.popupInstance);
  });

  test('configures OpenStreetMap (dark/light) and Esri World Imagery (satellite) without API-key-gated Carto tiles', async () => {
    const user = userEvent.setup();
    render(<NavigationMap {...BASE_PROPS} />);

    expect(leafletMocks.map).toHaveBeenCalledWith(
      expect.any(HTMLDivElement),
      expect.objectContaining({ maxZoom: 20 })
    );

    const darkCall = leafletMocks.tileLayerCalls.at(-1);
    expect(darkCall).toMatchObject({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: expect.objectContaining({ maxNativeZoom: 19, maxZoom: 20 }),
    });

    await user.click(screen.getByRole('radio', { name: 'Sáng' }));
    const lightCall = leafletMocks.tileLayerCalls.at(-1);
    expect(lightCall).toMatchObject({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: expect.objectContaining({ maxNativeZoom: 19, maxZoom: 20 }),
    });

    await user.click(screen.getByRole('radio', { name: 'Vệ tinh' }));
    const satelliteCall = leafletMocks.tileLayerCalls.at(-1);
    expect(satelliteCall).toMatchObject({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: expect.objectContaining({ maxNativeZoom: 17, maxZoom: 20 }),
    });

    for (const call of leafletMocks.tileLayerCalls) {
      expect(call.url).not.toContain('basemaps.cartocdn.com');
      expect(call.url).not.toContain('World_Dark_Gray');
      expect(call.url).not.toContain('World_Street_Map');
    }
  });

  test('omits S/D and car markers when no route is active', () => {
    render(
      <NavigationMap
        {...BASE_PROPS}
        startCoord={null}
        destCoord={null}
        initialRoute={[]}
        carPosition={null}
      />
    );
    expect(leafletMocks.marker).not.toHaveBeenCalled();
    expect(leafletMocks.polyline).not.toHaveBeenCalled();
  });

  test('preserves Leaflet container classes across clickPickState and mapStyle transitions', async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<NavigationMap {...BASE_PROPS} clickPickState={null} />);

    const mapContainer = leafletMocks.map.mock.calls[0]?.[0];
    expect(mapContainer).toBeInstanceOf(HTMLDivElement);
    mapContainer.classList.add('leaflet-container', 'leaflet-grab');

    rerender(<NavigationMap {...BASE_PROPS} clickPickState="start" />);
    expect(mapContainer.classList.contains('leaflet-container')).toBe(true);
    expect(mapContainer.classList.contains('leaflet-grab')).toBe(true);
    expect((container.firstElementChild as HTMLElement).classList.contains('map-pick-active')).toBe(
      true
    );

    await user.click(screen.getByRole('radio', { name: 'Sáng' }));
    expect(mapContainer.classList.contains('leaflet-container')).toBe(true);
  });

  test('an agent can discover all map controls, switch basemaps, and toggle map state', async () => {
    render(<NavigationMap {...BASE_PROPS} />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== 'more');

    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }

    const labels = components.map((entry) => entry.label);
    for (const expectedLabel of ['Theo dõi xe', 'Toàn lộ trình', 'Nền bản đồ', 'Chú giải']) {
      expect(labels, `${expectedLabel} is missing from the snapshot`).toContain(expectedLabel);
    }

    const result = await agent.act({
      steps: [
        { ref: 'Nền bản đồ', action: 'setValue', args: ['Sáng'] },
        { ref: 'Nền bản đồ', action: 'setValue', args: ['Vệ tinh'] },
        { ref: 'Chú giải', action: 'toggle' },
        { ref: 'Toàn lộ trình', action: 'press' },
      ],
    });

    expect(result.ok, result.error?.message).toBe(true);
    expect(
      leafletMocks.tileLayerCalls.some((c) => c.url === 'https://tile.openstreetmap.org/{z}/{x}/{y}.png')
    ).toBe(true);
    expect(leafletMocks.tileLayerCalls.at(-1)).toMatchObject({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: expect.objectContaining({ maxNativeZoom: 17, maxZoom: 20 }),
    });
    expect(leafletMocks.mapInstance.fitBounds).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Theo dõi xe' }).getAttribute('aria-pressed')).toBe(
      'false'
    );
  });

  test('keyboard navigation switches basemap styles and toggles legend', async () => {
    const user = userEvent.setup();
    render(<NavigationMap {...BASE_PROPS} />);

    const darkRadio = screen.getByRole('radio', { name: 'Tối' });
    darkRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Sáng' }).getAttribute('aria-checked')).toBe('true');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Vệ tinh' }).getAttribute('aria-checked')).toBe(
      'true'
    );

    const legendToggle = screen.getByRole('button', { name: 'Chú giải' });
    const wasOpen = legendToggle.getAttribute('aria-pressed') === 'true';
    legendToggle.focus();
    await user.keyboard(' ');
    expect(legendToggle.getAttribute('aria-pressed')).toBe(String(!wasOpen));
  });

  test('batches opt-in road network edges into a single canvas multi-polyline', async () => {
    const user = userEvent.setup();
    const edges = [
      {
        edge_id: 'E1',
        from_node: 'N1',
        to_node: 'N2',
        distance_m: 120,
        bearing_deg: 90,
        is_median_divided: false,
        polyline: [
          { latitude: 21.01, longitude: 105.82 },
          { latitude: 21.011, longitude: 105.825 },
        ],
      },
      {
        edge_id: 'E2',
        from_node: 'N2',
        to_node: 'N3',
        distance_m: 150,
        bearing_deg: 90,
        is_median_divided: true,
        polyline: [
          { latitude: 21.011, longitude: 105.825 },
          { latitude: 21.012, longitude: 105.83 },
        ],
      },
    ];

    render(
      <NavigationMap
        {...BASE_PROPS}
        edges={edges}
        initialRoute={[]}
        startCoord={null}
        destCoord={null}
        carPosition={null}
      />
    );

    expect(leafletMocks.polyline).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Chú giải/i }));
    const networkToggle = screen.getByRole('button', { name: 'Lưới đường OSM' });
    expect(networkToggle.getAttribute('aria-pressed')).toBe('false');
    await user.click(networkToggle);
    expect(networkToggle.getAttribute('aria-pressed')).toBe('true');

    expect(leafletMocks.polyline).toHaveBeenCalledTimes(1);
    expect(leafletMocks.polyline).toHaveBeenCalledWith(
      [
        [
          [21.01, 105.82],
          [21.011, 105.825],
        ],
        [
          [21.011, 105.825],
          [21.012, 105.83],
        ],
      ],
      expect.objectContaining({
        renderer: leafletMocks.canvasInstance,
        interactive: false,
      })
    );
  });

  test('renders background POIs on canvas only at zoom >= 13 within bounds and opens lazy popup on click', () => {
    const pois = [
      {
        place_id: 'POI_IN_BOUNDS',
        name: 'VinFast & Highlands <Gate>',
        category: 'cafe',
        brand: 'Highlands',
        rating: 4.7,
        access_entry: { latitude: 21.01, longitude: 105.85 },
      },
      {
        place_id: 'POI_OUT_OF_BOUNDS',
        name: 'Xa Ngoài Khung Nhìn',
        category: 'fuel',
        brand: 'Petrolimex',
        rating: 4.2,
        access_entry: { latitude: 21.25, longitude: 106.25 },
      },
    ];

    leafletMocks.setZoom(12);
    render(
      <NavigationMap
        {...BASE_PROPS}
        pois={pois}
        initialRoute={[]}
        startCoord={null}
        destCoord={null}
        carPosition={null}
      />
    );

    expect(leafletMocks.marker).not.toHaveBeenCalled();
    expect(leafletMocks.circleMarker).not.toHaveBeenCalled();

    act(() => {
      leafletMocks.setZoom(14);
      leafletMocks.emitMapEvent('zoomend');
    });

    expect(leafletMocks.marker).not.toHaveBeenCalled();
    expect(leafletMocks.circleMarker).toHaveBeenCalledTimes(1);
    expect(leafletMocks.circleMarker).toHaveBeenCalledWith(
      [21.01, 105.85],
      expect.objectContaining({ renderer: leafletMocks.canvasInstance })
    );
    expect(leafletMocks.popup).not.toHaveBeenCalled();

    leafletMocks.emitCircleMarkerClick(0, { originalEvent: {} });
    expect(leafletMocks.popup).toHaveBeenCalledTimes(1);
    expect(leafletMocks.popupInstance.setLatLng).toHaveBeenCalledWith([21.01, 105.85]);
    expect(leafletMocks.popupInstance.setContent).toHaveBeenCalledWith(
      expect.stringContaining('VinFast &amp; Highlands &lt;Gate&gt;')
    );
    expect(leafletMocks.popupInstance.openOn).toHaveBeenCalledWith(leafletMocks.mapInstance);
  });

  test('renders selectedPoi rich DOM marker even below POI zoom threshold and suppresses popup while click-picking', () => {
    const selectedPoi = {
      place_id: 'POI_SELECTED',
      name: 'Trạm Sạc VinFast Ocean Park',
      rating: 4.9,
      detour_seconds: 95,
      access_entry: { latitude: 21.0, longitude: 105.91 },
      access_exit: { latitude: 21.001, longitude: 105.911 },
    };

    leafletMocks.setZoom(11);
    const { rerender } = render(
      <NavigationMap
        {...BASE_PROPS}
        pois={[
          {
            place_id: 'POI_SELECTED',
            name: 'Trạm Sạc VinFast Ocean Park',
            category: 'ev_charging',
            brand: 'VinFast',
            rating: 4.9,
            access_entry: { latitude: 21.0, longitude: 105.91 },
          },
          {
            place_id: 'POI_BG',
            name: 'Cà phê nền',
            category: 'cafe',
            rating: 4.1,
            access_entry: { latitude: 21.01, longitude: 105.85 },
          },
        ]}
        selectedPoi={selectedPoi}
        initialRoute={[]}
        startCoord={null}
        destCoord={null}
        carPosition={null}
      />
    );

    expect(leafletMocks.marker).toHaveBeenCalledTimes(1);
    expect(leafletMocks.circle).toHaveBeenCalledTimes(1);
    expect(leafletMocks.circleMarker).not.toHaveBeenCalled();

    act(() => {
      leafletMocks.setZoom(14);
      leafletMocks.emitMapEvent('zoomend');
    });

    // Background circleMarkers exclude selectedPoi
    expect(leafletMocks.circleMarker).toHaveBeenCalledTimes(1);
    expect(leafletMocks.circleMarker).toHaveBeenCalledWith(
      [21.01, 105.85],
      expect.any(Object)
    );

    rerender(
      <NavigationMap
        {...BASE_PROPS}
        pois={[
          {
            place_id: 'POI_BG',
            name: 'Cà phê nền',
            category: 'cafe',
            rating: 4.1,
            access_entry: { latitude: 21.01, longitude: 105.85 },
          },
        ]}
        selectedPoi={selectedPoi}
        clickPickState="start"
        initialRoute={[]}
        startCoord={null}
        destCoord={null}
        carPosition={null}
      />
    );
    leafletMocks.emitCircleMarkerClick(0, {});
    expect(leafletMocks.popup).not.toHaveBeenCalled();
  });

  test('applies per-tile dark class instead of tile-pane CSS filter wrapper', () => {
    const { container } = render(<NavigationMap {...BASE_PROPS} />);
    expect((container.firstElementChild as HTMLElement).classList.contains('map-theme-dark')).toBe(
      false
    );
    expect(leafletMocks.tileLayerCalls[0]?.options).toMatchObject({
      className: 'map-tile-dark',
    });
  });

  test('disengages followCar on user dragstart/zoomstart and preserves followCar across programmatic setView', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<NavigationMap {...BASE_PROPS} />);

    const followButton = screen.getByRole('button', { name: 'Theo dõi xe' });
    expect(followButton.getAttribute('aria-pressed')).toBe('true');
    leafletMocks.mapInstance.panTo.mockClear();
    leafletMocks.mapInstance.setView.mockClear();

    act(() => {
      leafletMocks.emitMapEvent('dragstart');
    });
    expect(followButton.getAttribute('aria-pressed')).toBe('false');

    rerender(<NavigationMap {...BASE_PROPS} carPosition={[21.015, 105.83]} />);
    expect(leafletMocks.mapInstance.panTo).not.toHaveBeenCalled();
    expect(leafletMocks.mapInstance.setView).not.toHaveBeenCalled();

    leafletMocks.mapInstance.setView.mockImplementation(() => {
      leafletMocks.emitMapEvent('zoomstart');
      return leafletMocks.mapInstance;
    });
    await user.click(followButton);
    expect(followButton.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      leafletMocks.emitMapEvent('zoomstart');
    });
    expect(followButton.getAttribute('aria-pressed')).toBe('false');
  });

  test('updates marker imperatively via mapControllerRef with non-animated setView tracking and preserves position across speed changes', () => {
    const controllerRef = createRef<NavigationMapHandle | null>();
    const { rerender } = render(
      <NavigationMap {...BASE_PROPS} mapControllerRef={controllerRef} />
    );

    const carMarker = leafletMocks.marker.mock.results.at(-1)?.value as {
      setLatLng: ReturnType<typeof vi.fn>;
    };
    const kinematicCircle = leafletMocks.circle.mock.results.at(-1)?.value as {
      setLatLng: ReturnType<typeof vi.fn>;
      setRadius: ReturnType<typeof vi.fn>;
    };

    leafletMocks.mapInstance.panTo.mockClear();
    leafletMocks.mapInstance.setView.mockClear();
    carMarker.setLatLng.mockClear();
    kinematicCircle.setLatLng.mockClear();
    kinematicCircle.setRadius.mockClear();

    expect(controllerRef.current).not.toBeNull();
    controllerRef.current!.updateVehiclePose([21.011, 105.845], 102.5, 20);

    expect(carMarker.setLatLng).toHaveBeenCalledWith([21.011, 105.845]);
    expect(kinematicCircle.setLatLng).toHaveBeenCalledWith([21.011, 105.845]);
    expect(leafletMocks.mapInstance.panTo).not.toHaveBeenCalled();
    expect(leafletMocks.mapInstance.setView).toHaveBeenCalledWith(
      [21.011, 105.845],
      13,
      { animate: false }
    );

    // Changing speedMps must update d_min radius without snapping car marker back to stale carPosition prop
    carMarker.setLatLng.mockClear();
    rerender(<NavigationMap {...BASE_PROPS} speedMps={25} mapControllerRef={controllerRef} />);
    expect(carMarker.setLatLng).not.toHaveBeenCalled();
    expect(kinematicCircle.setRadius).toHaveBeenCalled();
  });

  test('unregisters all map listeners and removes map on unmount', () => {
    const { unmount } = render(<NavigationMap {...BASE_PROPS} />);
    unmount();

    expect(leafletMocks.mapInstance.off).toHaveBeenCalledWith('click', expect.any(Function));
    expect(leafletMocks.mapInstance.off).toHaveBeenCalledWith('dragstart', expect.any(Function));
    expect(leafletMocks.mapInstance.off).toHaveBeenCalledWith('zoomstart', expect.any(Function));
    expect(leafletMocks.mapInstance.off).toHaveBeenCalledWith('moveend', expect.any(Function));
    expect(leafletMocks.mapInstance.off).toHaveBeenCalledWith('zoomend', expect.any(Function));
    expect(leafletMocks.mapInstance.remove).toHaveBeenCalledTimes(1);
  });
});
