import { render, screen, waitFor } from '@testing-library/react';
import { createAgent } from '@ui-sdk/react/agent';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from './App';

vi.mock('@/components/map/NavigationMap', () => ({
  NavigationMap: () => <div data-testid="mock-navigation-map" />,
}));

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = MockWebSocket.CLOSED;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  send() {}
  close() {}
}

describe('In-Route Cockpit UI & Agent Readiness', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/map/network')) {
          return new Response(
            JSON.stringify({
              edges: [],
              pois: [],
              total_edges: 3420,
              max_snap_distance_m: 500,
              coverage_bbox: {
                lat_min: 20.92,
                lon_min: 105.72,
                lat_max: 21.12,
                lon_max: 106.02,
              },
              default_origin: {
                place_id: 'OSM_ORIGIN_VINHTUY',
                name: 'Nút giao Vĩnh Tuy / Cổ Linh',
                coordinate: { latitude: 21.01234, longitude: 105.82115 },
              },
              destination: {
                place_id: 'DEST_OCEANPARK_MAIN',
                name: 'Đại học VinUniversity · Ocean Park',
                access_coordinate: { latitude: 20.9856, longitude: 105.945 },
              },
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
        if (url.includes('/api/v1/places/search')) {
          return new Response(
            JSON.stringify({
              geocoder_status: 'ok',
              results: [
                {
                  place_id: 'PHOTON_AEON',
                  label: 'Khu vực Aeon Mall Long Biên',
                  subtitle: 'Long Biên, Hà Nội',
                  latitude: 21.0205,
                  longitude: 105.89,
                  source: 'photon',
                  in_corridor: true,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/api/v1/route/plan')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              coordinates: [
                { latitude: 21.01234, longitude: 105.82115 },
                { latitude: 20.9856, longitude: 105.945 },
              ],
              distance_meters: 14200,
              duration_sec: 1200,
              start_snap_distance_m: 12.5,
              dest_snap_distance_m: 8.4,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/api/v1/recommend')) {
          return new Response(
            JSON.stringify({
              trip_id: 'TRIP_SIM',
              status: 'SUCCESS',
              selected_poi: {
                place_id: 'POI_PETRO',
                name: 'Petrolimex Cổ Linh',
                rating: 4.5,
                detour_seconds: 120,
                utility_score: 88.4,
                access_entry: { latitude: 21.021, longitude: 105.901 },
                access_exit: { latitude: 21.0212, longitude: 105.902 },
              },
              navigation_plan: {
                total_duration_sec: 1320,
                total_distance_meters: 14800,
                terminal_destination_intact: true,
                legs: [],
              },
              text_notification: 'Gợi ý ghé Petrolimex Cổ Linh, lệch 2.0 phút.',
              candidate_summaries: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );
  });

  test('an agent can discover all named controls and operate cockpit state', async () => {
    const agent = createAgent();
    render(<App />);

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/v1/map/network');
    });
    const initialPlanCalls = vi
      .mocked(fetch)
      .mock.calls.filter(([input]) => String(input).includes('/api/v1/route/plan'));
    expect(initialPlanCalls).toHaveLength(0);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== 'more');

    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }

    const labels = components.map((entry) => entry.label);
    for (const expectedLabel of [
      'Điểm xuất phát (S)',
      'Điểm đích (D)',
      'Vận tốc giả lập',
      'Nhịp mô phỏng',
      'Nhu cầu chặng dừng',
      'Khung nhìn buồng lái',
    ]) {
      expect(labels, `${expectedLabel} is missing from the snapshot`).toContain(expectedLabel);
    }

    const result = await agent.act({
      steps: [
        { ref: 'Điểm xuất phát (S)', action: 'setValue', args: ['Nút giao Vĩnh Tuy / Cổ Linh'] },
        { ref: 'Vận tốc giả lập', action: 'setValue', args: [75] },
        { ref: 'Nhịp mô phỏng', action: 'setValue', args: ['5x'] },
        {
          ref: 'Nhu cầu chặng dừng',
          action: 'setValue',
          args: ['Tìm trạm xăng gần nhất'],
        },
        { ref: 'Tìm trạm', action: 'press' },
      ],
    });

    expect(result.ok, result.error?.message).toBe(true);
    expect(screen.getByText('75 km/h')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Petrolimex Cổ Linh')).toBeTruthy();
      expect(screen.getByText('88.4 / 100')).toBeTruthy();
    });

    const collapseResult = await agent.act({
      steps: [
        { ref: 'Thu gọn bảng điều khiển', action: 'press' },
        { ref: 'Mở bảng điều khiển', action: 'press' },
        { ref: 'Bảng lệnh nhanh (Ctrl+K)', action: 'press' },
      ],
    });
    expect(collapseResult.ok, collapseResult.error?.message).toBe(true);
    expect(screen.getByRole('heading', { name: 'Bảng lệnh điều hướng nhanh' })).toBeTruthy();
  });

  test('fails loudly and disables driving when route plan returns OUT_OF_COVERAGE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/map/network')) {
          return new Response(
            JSON.stringify({
              edges: [],
              pois: [],
              total_edges: 3420,
              max_snap_distance_m: 500,
              coverage_bbox: {
                lat_min: 20.92,
                lon_min: 105.72,
                lat_max: 21.12,
                lon_max: 106.02,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/api/v1/route/plan')) {
          return new Response(
            JSON.stringify({
              status: 'OUT_OF_COVERAGE',
              error_code: 'ORIGIN_OUT_OF_COVERAGE',
              detail: 'Điểm xuất phát (S) cách mạng lưới đường khả dụng 580000m (giới hạn 500m).',
              coordinates: [],
              edge_ids: [],
              distance_meters: 0,
              duration_sec: 0,
              start_snap_distance_m: 580000,
              dest_snap_distance_m: 15,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const agent = createAgent();
    render(<App />);

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/v1/map/network');
    });

    const planRes = await agent.act({
      steps: [{ ref: 'Vẽ tuyến S → D', action: 'press' }],
    });
    expect(planRes.ok, planRes.error?.message).toBe(true);

    await waitFor(() => {
      expect(screen.getByText(/Không thể định tuyến \(OUT_OF_COVERAGE\)/i)).toBeTruthy();
      expect(screen.getByText('Ngoài vùng phủ')).toBeTruthy();
    });

    const driveButton = screen.getByRole('button', { name: /Bắt đầu lái/i }) as HTMLButtonElement;
    expect(driveButton.disabled).toBe(true);
  });
});
