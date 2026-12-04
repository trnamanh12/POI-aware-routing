import { ArrowUpDown, Crosshair, RotateCcw, X } from 'lucide-react';
import { Button } from '@ui-sdk/react/button';
import type { ClickPickState, PlaceCandidate } from '@/types/telemetry';
import { HANOI_PLACES } from './mockData';

interface RouteEndpointPickerProps {
  startPlace: PlaceCandidate;
  destPlace: PlaceCandidate;
  clickPickState: ClickPickState;
  hasRoute: boolean;
  compact?: boolean;
  onSelectStart: (place: PlaceCandidate) => void;
  onSelectDest: (place: PlaceCandidate) => void;
  onSwap: () => void;
  onToggleClickPick: () => void;
  onResetDefault: () => void;
  onClearRoute: () => void;
}

export function RouteEndpointPicker({
  startPlace,
  destPlace,
  clickPickState,
  hasRoute,
  compact = false,
  onSelectStart,
  onSelectDest,
  onSwap,
  onToggleClickPick,
  onResetDefault,
  onClearRoute,
}: RouteEndpointPickerProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">Tuyến đường (S → D)</span>
        <div className="flex items-center gap-1.5">
          <Button
            onClick={onToggleClickPick}
            className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
              clickPickState
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-border bg-secondary text-foreground hover:bg-accent'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {clickPickState === 'start'
                ? 'Chọn S...'
                : clickPickState === 'dest'
                  ? 'Chọn D...'
                  : 'Chọn trên bản đồ'}
            </span>
          </Button>

          <Button
            onClick={onSwap}
            aria-label="Đảo chiều S và D"
            title="Đảo chiều S ↔ D"
            className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-foreground hover:bg-accent"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className={compact ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
        <label className="block space-y-1">
          <span className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>Xuất phát (S)</span>
            </span>
            <span className="font-mono">
              {startPlace.latitude.toFixed(3)}, {startPlace.longitude.toFixed(3)}
            </span>
          </span>
          <select
            aria-label="Chọn điểm xuất phát (S)"
            value={
              HANOI_PLACES.some((p) => p.place_id === startPlace.place_id)
                ? startPlace.place_id
                : '__custom__'
            }
            onChange={(e) => {
              const found = HANOI_PLACES.find((p) => p.place_id === e.target.value);
              if (found) onSelectStart(found);
            }}
            className={`min-h-10 w-full rounded-lg border bg-background px-2.5 text-[12px] text-foreground outline-none focus:border-ring ${
              startPlace.in_corridor ? 'border-input' : 'border-amber-500/60'
            }`}
          >
            {!HANOI_PLACES.some((p) => p.place_id === startPlace.place_id) && (
              <option value="__custom__">{startPlace.label}</option>
            )}
            {HANOI_PLACES.map((p) => (
              <option key={p.place_id} value={p.place_id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              <span>Điểm đích (D)</span>
            </span>
            <span className="font-mono">
              {destPlace.latitude.toFixed(3)}, {destPlace.longitude.toFixed(3)}
            </span>
          </span>
          <select
            aria-label="Chọn điểm đích (D)"
            value={
              HANOI_PLACES.some((p) => p.place_id === destPlace.place_id)
                ? destPlace.place_id
                : '__custom__'
            }
            onChange={(e) => {
              const found = HANOI_PLACES.find((p) => p.place_id === e.target.value);
              if (found) onSelectDest(found);
            }}
            className={`min-h-10 w-full rounded-lg border bg-background px-2.5 text-[12px] text-foreground outline-none focus:border-ring ${
              destPlace.in_corridor ? 'border-input' : 'border-amber-500/60'
            }`}
          >
            {!HANOI_PLACES.some((p) => p.place_id === destPlace.place_id) && (
              <option value="__custom__">{destPlace.label}</option>
            )}
            {HANOI_PLACES.map((p) => (
              <option key={p.place_id} value={p.place_id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <Button
          onClick={onResetDefault}
          className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[12px] font-medium text-foreground hover:bg-accent"
        >
          <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Tuyến mặc định S → D</span>
        </Button>
        {hasRoute && (
          <Button
            onClick={onClearRoute}
            aria-label="Xóa tuyến đường"
            title="Xóa tuyến đường"
            className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
