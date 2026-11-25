import { useAsyncOptions } from '@ui-sdk/react/async-options';
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxStatus,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox';
import { useCallback, useMemo, useState } from 'react';
import { Check, ChevronDown, MapPin, Navigation, X } from 'lucide-react';
import type { NetworkType, PlaceCandidate } from '@/types/telemetry';

interface PlaceSearchComboboxProps {
  label: string;
  dotColorClass: string;
  placeholder: string;
  selectedPlace: PlaceCandidate;
  defaultPlaces: PlaceCandidate[];
  networkType: NetworkType;
  onSelectPlace: (place: PlaceCandidate) => void;
}

const SOURCE_BADGES: Record<PlaceCandidate['source'], string> = {
  preset: 'Mẫu',
  corridor_poi: 'POI',
  photon: 'OSM',
  nominatim: 'OSM',
  map_pick: 'Bản đồ',
};

export function PlaceSearchCombobox({
  label,
  dotColorClass,
  placeholder,
  selectedPlace,
  defaultPlaces,
  networkType,
  onSelectPlace,
}: PlaceSearchComboboxProps) {
  const [remoteById, setRemoteById] = useState<Record<string, PlaceCandidate>>({});
  const [fieldEl, setFieldEl] = useState<HTMLDivElement | null>(null);
  const [clearedPlaceId, setClearedPlaceId] = useState<string | null>(null);

  const comboboxValue =
    clearedPlaceId === selectedPlace.place_id ? null : selectedPlace.place_id;

  const catalog = useMemo(() => {
    const map = new Map<string, PlaceCandidate>();
    for (const item of defaultPlaces) {
      map.set(item.place_id, item);
    }
    for (const [id, item] of Object.entries(remoteById)) {
      map.set(id, item);
    }
    map.set(selectedPlace.place_id, selectedPlace);
    return map;
  }, [defaultPlaces, remoteById, selectedPlace]);

  const loadPlaces = useCallback(
    async (query: string, { signal }: { signal: AbortSignal }) => {
      const trimmed = query.trim();
      if (trimmed.length < 2) {
        const needle = trimmed.toLowerCase();
        const filtered = defaultPlaces.filter(
          (item) =>
            !needle ||
            item.label.toLowerCase().includes(needle) ||
            item.subtitle.toLowerCase().includes(needle)
        );
        return filtered.map((item) => ({
          value: item.place_id,
          label: item.label,
        }));
      }

      try {
        const res = await fetch(
          `/api/v1/places/search?q=${encodeURIComponent(trimmed)}&network_type=${encodeURIComponent(networkType)}&limit=8`,
          { signal }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as { results?: PlaceCandidate[] };
        const results = data.results ?? [];
        setRemoteById((prev) => {
          const next = { ...prev };
          for (const candidate of results) {
            next[candidate.place_id] = candidate;
          }
          return next;
        });
        return results.map((item) => ({
          value: item.place_id,
          label: item.label,
        }));
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          throw err;
        }
        const needle = trimmed.toLowerCase();
        return defaultPlaces
          .filter((item) => item.label.toLowerCase().includes(needle))
          .map((item) => ({ value: item.place_id, label: item.label }));
      }
    },
    [defaultPlaces, networkType]
  );

  const asyncPlaces = useAsyncOptions<{ value: string; label: string }>(loadPlaces, {
    debounce: 280,
    immediate: true,
    query: '',
  });

  const itemToLabel = useCallback(
    (placeId: string) => catalog.get(placeId)?.label ?? placeId,
    [catalog]
  );

  const renderedCandidates = useMemo(() => {
    const out: PlaceCandidate[] = [];
    for (const item of asyncPlaces.items) {
      const full = catalog.get(item.value);
      if (full) out.push(full);
    }
    return out;
  }, [asyncPlaces.items, catalog]);

  return (
    <Combobox
      items={asyncPlaces.items}
      value={comboboxValue}
      filter={false}
      status={asyncPlaces.status}
      itemToLabel={itemToLabel}
      onQueryChange={(nextQuery, details) => {
        if (details.reason === 'input-change' || details.reason === 'clear-press') {
          asyncPlaces.setQuery(nextQuery);
        }
      }}
      onOpenChange={(open) => {
        if (!open) {
          setClearedPlaceId(null);
        }
      }}
      onValueChange={(nextId) => {
        if (!nextId) {
          setClearedPlaceId(selectedPlace.place_id);
          return;
        }
        setClearedPlaceId(null);
        const chosen = catalog.get(nextId);
        if (chosen) {
          onSelectPlace(chosen);
        }
      }}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <ComboboxLabel className="flex items-center gap-1.5 font-medium text-secondary-foreground">
            <span className={`inline-block h-2 w-2 rounded-full ${dotColorClass}`} />
            <span>{label}</span>
          </ComboboxLabel>
          <span className="font-mono text-[13px] tabular-nums text-muted-foreground">
            {selectedPlace.latitude.toFixed(4)}, {selectedPlace.longitude.toFixed(4)}
          </span>
        </div>

        <div
          ref={setFieldEl}
          className="relative flex items-center rounded-lg border border-input bg-background transition-colors focus-within:border-ring hover:border-muted-foreground"
        >
          <ComboboxInput
            placeholder={placeholder}
            className="min-h-11 min-w-0 flex-1 bg-transparent pr-1 pl-3 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <ComboboxClear
            aria-label={`Xóa ${label}`}
            className="inline-flex min-h-11 min-w-10 shrink-0 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </ComboboxClear>
          <ComboboxTrigger
            aria-label={`Mở gợi ý ${label}`}
            className="inline-flex min-h-11 min-w-10 shrink-0 cursor-pointer items-center justify-center border-l border-border text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </ComboboxTrigger>
        </div>
      </div>

      <ComboboxContent
        anchor={fieldEl}
        className="z-50 mt-1 w-(--anchor-width) overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <ComboboxStatus className="border-b border-border px-3 py-1.5 text-[13px] text-muted-foreground">
          {(state) =>
            state.loading
              ? 'Đang tìm địa điểm...'
              : state.status === 'error'
                ? 'Không thể tải gợi ý trực tuyến.'
                : state.count > 0
                  ? `${state.count} địa điểm phù hợp`
                  : 'Nhập tối thiểu 2 ký tự để tìm địa chỉ'
          }
        </ComboboxStatus>

        <ComboboxEmpty className="px-3 py-4 text-center text-[13px] text-muted-foreground empty:hidden">
          {(state) =>
            state.empty && !state.loading ? 'Không tìm thấy địa điểm khớp từ khóa.' : null
          }
        </ComboboxEmpty>

        <ComboboxList className="max-h-72 overflow-y-auto p-1">
          {renderedCandidates.map((candidate) => (
            <ComboboxItem
              key={candidate.place_id}
              value={candidate.place_id}
              label={candidate.label}
              className="flex min-h-11 cursor-pointer items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground outline-none data-highlighted:bg-accent data-selected:bg-primary/15"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                {candidate.in_corridor ? (
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <Navigation
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-foreground">{candidate.label}</div>
                  <div className="flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
                    <span className="truncate">{candidate.subtitle}</span>
                    <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-secondary-foreground">
                      {SOURCE_BADGES[candidate.source]}
                    </span>
                    {!candidate.in_corridor && (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                        Ngoài hành lang
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <ComboboxItemIndicator className="mt-0.5 shrink-0">
                <Check className="h-4 w-4 text-primary" aria-hidden="true" />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
