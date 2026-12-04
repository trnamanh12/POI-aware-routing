import { Button } from '@ui-sdk/react/button';
import {
  AlertTriangle,
  Command as CommandIcon,
  Eye,
  Map as MapIcon,
  Navigation,
  PanelRight,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { WebSocketStatus } from '@/hooks/useTelemetryWebSocket';
import type { TripState } from '@/types/telemetry';

interface CockpitHeaderProps {
  backendTripState: TripState;
  terminalDestinationIntact: boolean;
  wsStatus: WebSocketStatus;
  totalEdges: number;
  networkError: string | null;
  auditOpen: boolean;
  inCabinFocus: boolean;
  logCount: number;
  onReconnectWs: () => void;
  onToggleAudit: () => void;
  onToggleInCabinFocus: () => void;
  onOpenCommandPalette: () => void;
}

export function CockpitHeader({
  backendTripState,
  terminalDestinationIntact,
  wsStatus,
  totalEdges,
  networkError,
  auditOpen,
  inCabinFocus,
  logCount,
  onReconnectWs,
  onToggleAudit,
  onToggleInCabinFocus,
  onOpenCommandPalette,
}: CockpitHeaderProps) {
  const wsOffline = wsStatus === 'disconnected' || wsStatus === 'error';
  const wsConnecting = wsStatus === 'connecting';

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/35 bg-primary/15 text-primary">
          <Navigation className="h-4 w-4" aria-hidden="true" />
        </div>

        <h1 className="shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight text-foreground">
          In-Route Cockpit
        </h1>

        <span
          className="hidden rounded-md bg-secondary px-2 py-0.5 font-mono text-[12px] font-medium text-teal-300 md:inline-block"
          title="Backend Trip State Machine"
        >
          {backendTripState}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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

        <Button
          onClick={wsOffline ? onReconnectWs : undefined}
          disabled={!wsOffline}
          aria-label={
            wsOffline
              ? 'Mất kết nối WebSocket — nhấn để kết nối lại'
              : wsConnecting
                ? 'Đang kết nối WebSocket'
                : 'Kết nối Telemetry WebSocket 1Hz'
          }
          title={wsOffline ? 'Nhấn để kết nối lại WebSocket' : 'Kết nối Telemetry WebSocket 1Hz'}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 font-mono text-[12px] transition-colors ${
            wsStatus === 'connected'
              ? 'border-primary/30 bg-primary/10 text-teal-300'
              : wsConnecting
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'cursor-pointer border-rose-500/45 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 active:scale-[0.985]'
          }`}
        >
          {wsStatus === 'connected' ? (
            <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : wsConnecting ? (
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {wsStatus === 'connected'
              ? 'WS 1Hz'
              : wsConnecting
                ? 'Connecting'
                : 'Offline · Thử lại'}
          </span>
        </Button>

        <Button
          onClick={onOpenCommandPalette}
          aria-label="Bảng lệnh nhanh (Ctrl+K)"
          className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-input bg-secondary px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-accent active:scale-[0.985]"
          title="Mở bảng lệnh nhanh (Ctrl+K / ⌘K)"
        >
          <CommandIcon className="h-4 w-4 text-primary" aria-hidden="true" />
          <span className="hidden md:inline">Lệnh nhanh</span>
          <kbd className="hidden rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[12px] leading-none text-muted-foreground lg:inline">
            ⌘K
          </kbd>
        </Button>

        <div
          className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[12px] font-medium xl:flex ${
            networkError
              ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
              : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
          }`}
          title={networkError ?? 'Mạng lưới đường bộ OpenStreetMap Hà Nội'}
        >
          {networkError ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
          ) : (
            <MapIcon className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          )}
          <span>
            {networkError
              ? 'Lỗi OSM'
              : totalEdges > 0
                ? `OSM · ${totalEdges.toLocaleString('vi-VN')}`
                : 'OSM Hà Nội'}
          </span>
        </div>

        <Button
          onClick={onToggleInCabinFocus}
          aria-pressed={inCabinFocus}
          aria-label={inCabinFocus ? 'Thoát chế độ In-Cabin Focus (Phím F)' : 'Bật chế độ In-Cabin Focus (Phím F)'}
          title="In-Cabin Focus [F]"
          className={`hidden min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[13px] font-medium transition-colors active:scale-[0.985] lg:inline-flex ${
            inCabinFocus
              ? 'border-primary/50 bg-primary/15 text-teal-300'
              : 'border-input bg-secondary text-foreground hover:bg-accent'
          }`}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span className="hidden xl:inline">{inCabinFocus ? 'Thoát Focus' : 'In-Cabin'}</span>
        </Button>

        {!inCabinFocus && (
          <Button
            onClick={onToggleAudit}
            aria-expanded={auditOpen}
            aria-label={`Thẩm định (${logCount} sự kiện)`}
            className={`hidden min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[13px] font-medium transition-colors active:scale-[0.985] lg:inline-flex ${
              auditOpen
                ? 'border-primary/50 bg-accent text-teal-300'
                : 'border-input bg-secondary text-foreground hover:bg-accent'
            }`}
            title="Ẩn/hiện bảng thẩm định Invariants & nhật ký"
          >
            <PanelRight className="h-4 w-4" aria-hidden="true" />
            <span>Thẩm định</span>
            <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[12px] leading-none tabular-nums text-muted-foreground">
              {logCount}
            </span>
          </Button>
        )}
      </div>
    </header>
  );
}
