import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAgent } from '@ui-sdk/react/agent';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { NavigationMap } from './NavigationMap';

const leafletMocks = vi.hoisted(() => {
  const mapInstance = {
    setView: vi.fn(),
    on: vi.fn(),
    remove: vi.fn(),
    removeLayer: vi.fn(),
    fitBounds: vi.fn(),
    panTo: vi.fn(),
    invalidateSize: vi.fn(),
  };
  mapInstance.setView.mockReturnValue(mapInstance);

  const bounds = {
    pad: vi.fn(),
    extend: vi.fn(),
  };
  bounds.pad.mockReturnValue(bounds);
  bounds.extend.mockReturnValue(bounds);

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
      setLatLng: vi.fn(),
    };
    m.addTo.mockReturnValue(m);
    return m;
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
  const divIcon = vi.fn((opts: unknown) => opts);
  const controlZoom = vi.fn(() => ({ addTo: vi.fn() }));

  return {
    mapInstance,
    bounds,
    tileLayerCalls,
    canvasInstance,
    map,
    canvas,
    layerGroup,
    tileLayer,
    polyline,
    marker,
    circle,
    divIcon,
    controlZoom,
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
    circle: leafletMocks.circle,
    divIcon: leafletMocks.divIcon,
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
    leafletMocks.tileLayerCalls.length = 0;
    leafletMocks.mapInstance.setView.mockReturnValue(leafletMocks.mapInstance);
    leafletMocks.bounds.pad.mockReturnValue(leafletMocks.bounds);
    leafletMocks.bounds.extend.mockReturnValue(leafletMocks.bounds);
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

  test('applies per-tile dark class instead of tile-pane CSS filter wrapper', () => {
    const { container } = render(<NavigationMap {...BASE_PROPS} />);
    expect((container.firstElementChild as HTMLElement).classList.contains('map-theme-dark')).toBe(
      false
    );
    expect(leafletMocks.tileLayerCalls[0]?.options).toMatchObject({
      className: 'map-tile-dark',
    });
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
});
