import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from '@ui-sdk/react/slider';
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  Crosshair,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { AcousticVoiceAssistant } from '@/components/cockpit/AcousticVoiceAssistant';
import { PlaceSearchCombobox } from '@/components/cockpit/PlaceSearchCombobox';
import { QueryInputBar } from '@/components/cockpit/QueryInputBar';
import type { ClickPickState, PlaceCandidate, SimRate } from '@/types/telemetry';

const SIM_RATES: SimRate[] = [1, 2, 5, 10];

interface CockpitControlsPanelProps {
  startPlace: PlaceCandidate;
  destPlace: PlaceCandidate;
  defaultOriginCandidate: PlaceCandidate;
  defaultDestCandidate: PlaceCandidate;
  clickPickState: ClickPickState;
  hasPlannedRoute: boolean;
  activePathLength: number;
  isDriving: boolean;
  hasMoved: boolean;
  speedKmh: number;
  dMinM: number;
  simRate: SimRate;
  isQuerying: boolean;
  isSpeedLocked: boolean;
  ttsMessage: string;
  isTtsSpeaking: boolean;
  networkError: string | null;
  routeAlert: { status: string; message: string } | null;
  maxSnapDistanceM: number;
  onToggleDrive: () => void;
  onResetTrip: () => void;
  onSpeedChange: (speedKmh: number) => void;
  onSimRateChange: (rate: SimRate) => void;
  onSubmitQuery: (queryText: string) => void;
  onToggleClickPick: () => void;
  onSelectStartPlace: (place: PlaceCandidate) => void;
  onSelectDestPlace: (place: PlaceCandidate) => void;
  onSwapEndpoints: () => void;
  onPlanRoute: () => void;
  onClearRoute: () => void;
  onRecoverDefaultRoute: () => void;
}

export function CockpitControlsPanel({
  startPlace,
  destPlace,
  defaultOriginCandidate,
  defaultDestCandidate,
  clickPickState,
  hasPlannedRoute,
  activePathLength,
  isDriving,
  hasMoved,
  speedKmh,
  dMinM,
  simRate,
  isQuerying,
  isSpeedLocked,
  ttsMessage,
  isTtsSpeaking,
  networkError,
  routeAlert,
  maxSnapDistanceM,
  onToggleDrive,
  onResetTrip,
  onSpeedChange,
  onSimRateChange,
  onSubmitQuery,
  onToggleClickPick,
  onSelectStartPlace,
  onSelectDestPlace,
  onSwapEndpoints,
  onPlanRoute,
  onClearRoute,
  onRecoverDefaultRoute,
}: CockpitControlsPanelProps) {
  const hasRouteIssue = Boolean(
    networkError || routeAlert || !startPlace.in_corridor || !destPlace.in_corridor
  );
  const [routeOpen, setRouteOpen] = useState(false);
  const isRouteExpanded = routeOpen || hasRouteIssue;

  return (
    <div className="divide-y divide-border">
      <section className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-foreground">Mô phỏng di chuyển</h2>
          <span className="font-mono text-[13px] font-semibold tabular-nums text-teal-300">
            {speedKmh} km/h
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={onToggleDrive}
            disabled={activePathLength < 2}
            className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-[13px] font-semibold transition-all duration-100 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45 ${
              isDriving
                ? 'cursor-pointer bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'cursor-pointer bg-primary text-primary-foreground hover:bg-teal-400'
            }`}
          >
            {isDriving ? (
              <>
                <Pause className="mr-1.5 h-4 w-4" aria-hidden="true" />
                <span>Tạm dừng [Space]</span>
              </>
            ) : (
              <>
                <Play className="mr-1.5 h-4 w-4 fill-current" aria-hidden="true" />
                <span>{hasMoved ? 'Tiếp tục lái [Space]' : 'Bắt đầu lái [Space]'}</span>
              </>
            )}
          </Button>

          <Button
            onClick={onResetTrip}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary p-0 text-foreground transition-colors hover:bg-accent active:scale-[0.985]"
            title="Đặt lại về vị trí S [R]"
            aria-label="Đặt lại về vị trí xuất phát S (Phím R)"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <Field className="space-y-1.5 pt-0.5">
          <Slider
            min={5}
            max={100}
            step={1}
            value={speedKmh}
            onValueChange={(next) => {
              if (typeof next === 'number') onSpeedChange(next);
            }}
          >
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <FieldLabel className="text-muted-foreground">Vận tốc giả lập</FieldLabel>
              <span className="font-mono tabular-nums text-amber-300">
                d_min {dMinM.toFixed(1)} m
              </span>
            </div>
            <SliderControl className="relative flex min-h-10 w-full cursor-pointer touch-none items-center select-none">
              <SliderTrack className="relative h-2 w-full grow rounded-full bg-white/[0.14]">
                <SliderIndicator className="absolute top-0 h-full rounded-full bg-primary" />
                <SliderThumb className="top-1/2 block size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-foreground shadow" />
              </SliderTrack>
            </SliderControl>
          </Slider>
        </Field>

        <div className="flex items-center justify-between pt-0.5 text-[13px]">
          <span className="text-muted-foreground">Nhịp mô phỏng</span>
          <SegmentedControl
            aria-label="Nhịp mô phỏng"
            value={String(simRate)}
            onValueChange={(next) => {
              const parsed = Number(next) as SimRate;
              if (SIM_RATES.includes(parsed)) onSimRateChange(parsed);
            }}
            className="items-center gap-0.5 rounded-lg border border-input bg-background p-0.5"
          >
            <SegmentedControlIndicator className="rounded-md bg-secondary" />
            {SIM_RATES.map((rate) => (
              <SegmentedControlItem
                key={rate}
                value={String(rate)}
                className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-md px-2 font-mono text-[13px] font-medium tabular-nums text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-teal-300"
              >
                {rate}x
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      </section>

      <div className="p-4">
        <QueryInputBar
          isLoading={isQuerying}
          isSpeedLocked={isSpeedLocked}
          onSubmitQuery={onSubmitQuery}
        />
      </div>

      <section className="space-y-2.5 p-4" aria-label="Thiết lập tuyến đường S đến D">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
            <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Tuyến đường (S → D)</span>
          </h2>
          <div className="flex items-center gap-1">
            <Button
              onClick={onToggleClickPick}
              aria-label="Chọn điểm S và D trên bản đồ"
              className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[12px] font-medium transition-colors ${
                clickPickState
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-input bg-secondary text-foreground hover:bg-accent'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {clickPickState === 'start'
                  ? 'Chọn S...'
                  : clickPickState === 'dest'
                    ? 'Chọn D...'
                    : 'Bản đồ'}
              </span>
            </Button>

            <Button
              onClick={onSwapEndpoints}
              aria-label="Đảo chiều điểm xuất phát và điểm đích"
              title="Đảo chiều S ↔ D"
              className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <details
          className="route-disclosure space-y-2.5"
          open={isRouteExpanded}
          onToggle={(e) => setRouteOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-[12px] transition-colors hover:bg-secondary/60">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                <span className="truncate font-medium text-foreground">{startPlace.label}</span>
              </div>
              <div className="flex items-center gap-1.5 truncate">
                <span className="h-2 w-2 shrink-0 rounded-full bg-rose-400" />
                <span className="truncate font-medium text-foreground">{destPlace.label}</span>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                isRouteExpanded ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </summary>

          <div className="space-y-3 pt-1">
            <PlaceSearchCombobox
              label="Điểm xuất phát (S)"
              dotColorClass="bg-emerald-400"
              placeholder="Nhập địa chỉ hoặc chọn điểm xuất phát..."
              selectedPlace={startPlace}
              defaultPlaces={[defaultOriginCandidate]}
              onSelectPlace={onSelectStartPlace}
            />

            <PlaceSearchCombobox
              label="Điểm đích (D)"
              dotColorClass="bg-rose-400"
              placeholder="Nhập địa chỉ hoặc chọn điểm đích..."
              selectedPlace={destPlace}
              defaultPlaces={[defaultDestCandidate]}
              onSelectPlace={onSelectDestPlace}
            />

            {hasRouteIssue && (
              <div
                role="alert"
                className={`space-y-2 rounded-lg border px-3 py-2 text-[13px] ${
                  networkError || routeAlert
                    ? 'border-rose-500/45 bg-rose-500/12 text-rose-200'
                    : 'border-amber-500/45 bg-amber-500/12 text-amber-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-medium">
                      {networkError
                        ? 'Mạng lưới OSM lỗi'
                        : routeAlert
                          ? `Không thể định tuyến (${routeAlert.status})`
                          : 'Điểm đã chọn nằm ngoài vùng phủ OSM'}
                    </div>
                    <div className="text-[12px] opacity-90">
                      {networkError ??
                        routeAlert?.message ??
                        `Một hoặc cả hai điểm S/D cách mạng lưới đường quá ${maxSnapDistanceM}m.`}
                    </div>
                  </div>
                </div>
                {!networkError && (
                  <Button
                    onClick={onRecoverDefaultRoute}
                    className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center rounded-md bg-amber-400 px-3 text-[12px] font-semibold text-slate-950 hover:bg-amber-300"
                  >
                    Dùng điểm mặc định trong vùng phủ
                  </Button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                onClick={onPlanRoute}
                className="flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary text-[13px] font-medium text-foreground transition-colors hover:bg-accent"
              >
                <RefreshCw className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{hasPlannedRoute ? 'Tính lại tuyến S → D' : 'Vẽ tuyến S → D'}</span>
              </Button>

              {hasPlannedRoute && (
                <Button
                  onClick={onClearRoute}
                  aria-label="Xóa tuyến đường khỏi bản đồ"
                  title="Xóa tuyến đường khỏi bản đồ"
                  className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </details>
      </section>

      <div className="p-4">
        <AcousticVoiceAssistant ttsMessage={ttsMessage} isSpeaking={isTtsSpeaking} />
      </div>
    </div>
  );
}
