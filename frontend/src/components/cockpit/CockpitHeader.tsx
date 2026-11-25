import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import {
  ArrowRight,
  Command as CommandIcon,
  Navigation,
  PanelRight,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { WebSocketStatus } from '@/hooks/useTelemetryWebSocket';
import type { NetworkType, SimulationStatusLabel, TripState } from '@/types/telemetry';

interface CockpitHeaderProps {
  startName: string;
  destName: string;
  simStatusLabel: SimulationStatusLabel;
  backendTripState: TripState;
  terminalDestinationIntact: boolean;
  wsStatus: WebSocketStatus;
  networkType: NetworkType;
  auditOpen: boolean;
  logCount: number;
  onToggleAudit: () => void;
  onOpenCommandPalette: () => void;
  onSwitchNetwork: (networkType: NetworkType) => void;
}

const SIM_STATUS_DOT: Record<SimulationStatusLabel, string> = {
  'CHỜ XUẤT PHÁT': 'bg-amber-400',
  'ĐANG LÁI XE': 'bg-emerald-400',
  'TẠM DỪNG': 'bg-amber-400',
  'ĐANG Ở TRẠM DỪNG': 'bg-teal-400',
  'ĐÃ TỚI ĐÍCH (D)': 'bg-emerald-400',
};

export function CockpitHeader({
  startName,
  destName,
  simStatusLabel,
  backendTripState,
  terminalDestinationIntact,
  wsStatus,
  networkType,
  auditOpen,
  logCount,
  onToggleAudit,
  onOpenCommandPalette,
  onSwitchNetwork,
}: CockpitHeaderProps) {
  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/35 bg-primary/15 text-primary">
          <Navigation className="h-4 w-4" aria-hidden="true" />
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <h1 className="shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight text-foreground">
            In-Route Cockpit
          </h1>
          <span className="hidden h-4 w-px shrink-0 bg-border xl:inline-block" aria-hidden="true" />
          <div className="hidden min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground xl:flex">
            <span className="max-w-[160px] truncate font-medium text-foreground">{startName}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="max-w-[180px] truncate font-medium text-foreground">{destName}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div
          className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-secondary px-2.5 py-1.5 text-[13px] font-medium text-foreground xl:flex"
          title={`State Machine: ${backendTripState}`}
        >
          <span className={`h-2 w-2 rounded-full ${SIM_STATUS_DOT[simStatusLabel]}`} />
          <span>{simStatusLabel}</span>
        </div>

        <div
          className={
            terminalDestinationIntact
              ? 'hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[13px] font-medium text-emerald-300 md:flex'
              : 'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 py-1.5 text-[13px] font-medium text-rose-200'
          }
          title="Invariant INV-1: Điểm đích cuối cùng không thay đổi khi chèn trạm"
        >
          {terminalDestinationIntact ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          )}
          <span>{terminalDestinationIntact ? 'Đích D bảo toàn' : 'Sai lệch đích D'}</span>
        </div>

        <div
          className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-mono text-[13px] sm:flex ${
            wsStatus === 'connected'
              ? 'border-primary/30 bg-primary/10 text-teal-300'
              : 'border-border bg-secondary text-muted-foreground'
          }`}
          title="Kết nối Telemetry WebSocket 1Hz"
        >
          {wsStatus === 'connected' ? (
            <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{wsStatus === 'connected' ? 'WS 1Hz' : 'Offline'}</span>
        </div>

        <Button
          onClick={onOpenCommandPalette}
          aria-label="Bảng lệnh nhanh (Ctrl+K)"
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-input bg-secondary px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-accent"
          title="Mở bảng lệnh nhanh (Ctrl+K / ⌘K)"
        >
          <CommandIcon className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="hidden md:inline">Lệnh nhanh</span>
          <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[13px] leading-none text-muted-foreground lg:inline">
            ⌘K
          </kbd>
        </Button>

        <SegmentedControl
          aria-label="Chọn mạng lưới đường bộ"
          value={networkType}
          onValueChange={(next) => {
            if (next === 'sample' || next === 'osm') onSwitchNetwork(next);
          }}
          className="shrink-0 items-center rounded-lg border border-input bg-background p-0.5"
        >
          <SegmentedControlIndicator className="rounded-md bg-primary" />
          <SegmentedControlItem
            value="sample"
            className="inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-primary-foreground"
          >
            <span className="sm:hidden">Hà Nội</span>
            <span className="hidden sm:inline">Hà Nội Corridor</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value="osm"
            className="inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-checked:font-semibold data-checked:text-primary-foreground"
          >
            <span className="sm:hidden">OSM</span>
            <span className="hidden sm:inline">OSM Quốc Gia</span>
          </SegmentedControlItem>
        </SegmentedControl>

        <Button
          onClick={onToggleAudit}
          aria-expanded={auditOpen}
          aria-label={`Thẩm định (${logCount} sự kiện)`}
          className={`hidden min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium transition-colors lg:inline-flex ${
            auditOpen
              ? 'border-primary/50 bg-accent text-teal-300'
              : 'border-input bg-secondary text-foreground hover:bg-accent'
          }`}
          title="Ẩn/hiện bảng thẩm định Invariants & nhật ký"
        >
          <PanelRight className="h-4 w-4" aria-hidden="true" />
          <span>Thẩm định</span>
          <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[13px] leading-none tabular-nums text-muted-foreground">
            {logCount}
          </span>
        </Button>
      </div>
    </header>
  );
}
