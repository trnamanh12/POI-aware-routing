import { Button } from '@ui-sdk/react/button';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { ArrowRight, Navigation, PanelRight, ShieldAlert, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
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
  onSwitchNetwork,
}: CockpitHeaderProps) {
  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#11151c] px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-teal-500/30 bg-teal-500/10 text-teal-400">
          <Navigation className="h-4 w-4" aria-hidden="true" />
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <h1 className="shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight text-slate-100">
            In-Route Cockpit
          </h1>
          <span className="hidden h-4 w-px shrink-0 bg-white/10 xl:inline-block" aria-hidden="true" />
          <div className="hidden min-w-0 items-center gap-1.5 text-xs text-slate-400 xl:flex">
            <span className="max-w-[160px] truncate font-medium text-slate-200">{startName}</span>
            <ArrowRight className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
            <span className="max-w-[180px] truncate font-medium text-slate-200">{destName}</span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div
          className="hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-white/[0.08] bg-[#171c25] px-2.5 py-1 text-xs font-medium text-slate-200 xl:flex"
          title={`State Machine: ${backendTripState}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${SIM_STATUS_DOT[simStatusLabel]}`} />
          <span>{simStatusLabel}</span>
        </div>

        <div
          className={
            terminalDestinationIntact
              ? 'hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 md:flex'
              : 'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-300'
          }
          title="Invariant INV-1: Điểm đích cuối cùng không thay đổi khi chèn trạm"
        >
          {terminalDestinationIntact ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
          )}
          <span>{terminalDestinationIntact ? 'Đích D bảo toàn' : 'Sai lệch đích D'}</span>
        </div>

        <div
          className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-1 font-mono text-[11px] sm:flex ${
            wsStatus === 'connected'
              ? 'border-teal-500/25 bg-teal-500/10 text-teal-300'
              : 'border-white/[0.08] bg-[#171c25] text-slate-400'
          }`}
          title="Kết nối Telemetry WebSocket 1Hz"
        >
          {wsStatus === 'connected' ? (
            <Wifi className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{wsStatus === 'connected' ? 'WS 1Hz' : 'Offline'}</span>
        </div>

        <SegmentedControl
          aria-label="Chọn mạng lưới đường bộ"
          value={networkType}
          onValueChange={(next) => {
            if (next === 'sample' || next === 'osm') onSwitchNetwork(next);
          }}
          className="shrink-0 items-center rounded-lg border border-white/[0.08] bg-[#0b0e13] p-0.5"
        >
          <SegmentedControlIndicator className="rounded-md bg-teal-600" />
          <SegmentedControlItem
            value="sample"
            className="h-7 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-white hover:text-slate-100"
          >
            <span className="sm:hidden">Hà Nội</span>
            <span className="hidden sm:inline">Hà Nội Corridor</span>
          </SegmentedControlItem>
          <SegmentedControlItem
            value="osm"
            className="h-7 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 data-checked:text-white hover:text-slate-100"
          >
            <span className="sm:hidden">OSM</span>
            <span className="hidden sm:inline">OSM Quốc Gia</span>
          </SegmentedControlItem>
        </SegmentedControl>

        <Button
          onClick={onToggleAudit}
          aria-expanded={auditOpen}
          aria-label={`Thẩm định (${logCount} sự kiện)`}
          className={`hidden h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 lg:inline-flex ${
            auditOpen
              ? 'border-teal-500/30 bg-[#1c222d] text-teal-300'
              : 'border-white/[0.1] bg-[#171c25] text-slate-300 hover:bg-[#1c222d] hover:text-slate-100'
          }`}
          title="Ẩn/hiện bảng thẩm định Invariants & nhật ký"
        >
          <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Thẩm định</span>
          <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
            {logCount}
          </span>
        </Button>
      </div>
    </header>
  );
}
