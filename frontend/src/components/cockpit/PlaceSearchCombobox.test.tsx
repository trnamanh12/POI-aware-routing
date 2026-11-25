import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAgent } from '@ui-sdk/react/agent';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlaceCandidate } from '@/types/telemetry';
import { PlaceSearchCombobox } from './PlaceSearchCombobox';

const DEFAULT_PLACES: PlaceCandidate[] = [
  {
    place_id: 'OSM_ORIGIN_VINHTUY',
    label: 'Nút giao Vĩnh Tuy / Cổ Linh',
    subtitle: 'Điểm xuất phát mặc định · OSM Hà Nội',
    latitude: 21.01234,
    longitude: 105.82115,
    source: 'corridor_poi',
    in_corridor: true,
  },
  {
    place_id: 'S_AEON',
    label: 'Khu vực Aeon Mall Long Biên',
    subtitle: 'Long Biên, Hà Nội',
    latitude: 21.0205,
    longitude: 105.89,
    source: 'corridor_poi',
    in_corridor: true,
  },
];

const agent = createAgent();

describe('PlaceSearchCombobox', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('queries /api/v1/places/search as the user types and selects a matching address', async () => {
    const user = userEvent.setup();
    const onSelectPlace = vi.fn();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            geocoder_status: 'ok',
            results: [
              {
                place_id: 'PHOTON_R_9421131',
                label: 'Quận Hoàn Kiếm',
                subtitle: 'Thành phố Hà Nội, Việt Nam',
                latitude: 21.03078,
                longitude: 105.85406,
                source: 'photon',
                in_corridor: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    render(
      <PlaceSearchCombobox
        label="Điểm xuất phát (S)"
        dotColorClass="bg-emerald-400"
        placeholder="Nhập địa chỉ hoặc chọn điểm..."
        selectedPlace={DEFAULT_PLACES[0]}
        defaultPlaces={DEFAULT_PLACES}
        onSelectPlace={onSelectPlace}
      />
    );

    const input = screen.getByRole('combobox', { name: 'Điểm xuất phát (S)' });
    await user.clear(input);
    await user.type(input, 'Hoan Kiem');

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalledWith(
        '/api/v1/places/search?q=Hoan%20Kiem&limit=8',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });

    const option = await screen.findByRole('option', { name: /Quận Hoàn Kiếm/i });
    await user.click(option);

    expect(onSelectPlace).toHaveBeenCalledWith(
      expect.objectContaining({
        place_id: 'PHOTON_R_9421131',
        label: 'Quận Hoàn Kiếm',
        latitude: 21.03078,
        longitude: 105.85406,
      })
    );
  });

  test('renders persistent out-of-coverage badge and surfaces geocoder outages', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            geocoder_status: 'unavailable',
            results: [],
            error_detail: 'Photon HTTP 503',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    render(
      <PlaceSearchCombobox
        label="Điểm đích (D)"
        dotColorClass="bg-rose-400"
        placeholder="Nhập địa chỉ..."
        selectedPlace={{
          ...DEFAULT_PLACES[0],
          label: 'Đà Nẵng',
          in_corridor: false,
        }}
        defaultPlaces={DEFAULT_PLACES}
        onSelectPlace={vi.fn()}
      />
    );

    expect(screen.getByText('Ngoài vùng phủ')).toBeTruthy();

    const input = screen.getByRole('combobox', { name: 'Điểm đích (D)' });
    await user.clear(input);
    await user.type(input, 'Da Nang');

    await waitFor(() => {
      expect(
        screen.getByText(/Mất kết nối geocoder trực tuyến/i)
      ).toBeTruthy();
    });
  });

  test('an agent can discover the place search combobox and select a default place by label', async () => {
    const onSelectPlace = vi.fn();

    function Harness() {
      const [selected, setSelected] = useState<PlaceCandidate>(DEFAULT_PLACES[0]);
      return (
        <PlaceSearchCombobox
          label="Điểm đích (D)"
          dotColorClass="bg-rose-400"
          placeholder="Nhập địa chỉ đích..."
          selectedPlace={selected}
          defaultPlaces={DEFAULT_PLACES}
          onSelectPlace={(place) => {
            setSelected(place);
            onSelectPlace(place);
          }}
        />
      );
    }

    render(<Harness />);

    const snapshot = agent.snapshot().filter((e) => !e.offPage);
    expect(snapshot.map((e) => e.label)).toContain('Điểm đích (D)');

    const res = await agent.act({
      steps: [
        { ref: 'Điểm đích (D)', action: 'setValue', args: ['Khu vực Aeon Mall Long Biên'] },
      ],
    });
    expect(res.ok, res.error?.message).toBe(true);
    expect(onSelectPlace).toHaveBeenCalledWith(
      expect.objectContaining({ place_id: 'S_AEON' })
    );
  });
});
