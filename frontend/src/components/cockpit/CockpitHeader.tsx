import { Compass, Gauge, ShieldCheck, Wifi, WifiOff, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { WebSocketStatus } from '@/hooks/useTelemetryWebSocket';
import type { NetworkType, SimulationStatusLabel, TripState } from '@/types/telemetry';

interface CockpitHeaderProps {
  startName: string;
  destName: string;
  speedKmh: number;
  headingDeg: number;
  simStatusLabel: SimulationStatusLabel;
  backendTripState: TripState;
  terminalDestinationIntact: boolean;
  wsStatus: WebSocketStatus;
  networkType: NetworkType;
  onSwitchNetwork: (networkType: NetworkType) => void;
}

const SIM_STATUS_STYLES: Record<SimulationStatusLabel, string> = {
  'CHỜ XUẤT PHÁT': 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  'ĐANG LÁI XE': 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  'TẠM DỪNG': 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  'ĐANG Ở TRẠM DỪNG': 'border-cyan-500/30 bg-cyan-500/10 text-cyan-400',
  'ĐÃ TỚI ĐÍCH (D)': 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
};

export function CockpitHeader({
  startName,
  destName,
  speedKmh,
  headingDeg,
  simStatusLabel,
  backendTripState,
  terminalDestinationIntact,
  wsStatus,
  networkType,
  onSwitchNetwork,
}: CockpitHeaderProps) {
  return (
    <header className="z-30 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/95 px-4 py-2.5 shadow-xl backdrop-blur-md">
      {/* Brand & Title */}
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-400 shadow-md shadow-blue-500/20">
          <Zap className="h-4 w-4 text-white" />
        </div>
        <div>
          <h1 className="flex items-center gap-2 text-sm font-bold tracking-tight text-zinc-100">
            <span>HỆ THỐNG ĐIỀU HƯỚNG &amp; GỢI Ý ĐIỂM DỪNG THỜI GIAN THỰC</span>
            <Badge className="border-emerald-500/30 bg-emerald-500/15 text-[10px] font-semibold uppercase text-emerald-400">
              Live Simulation
            </Badge>
          </h1>
          <p className="text-[11px] text-zinc-400">
            Mô phỏng xe chạy thật trên đường từ S tới D &amp; Ra lệnh can thiệp lộ trình thời gian thực
          </p>
        </div>
      </div>

      {/* Central Live Trip Status Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs">
          <span className="text-zinc-400">Hành trình:</span>
          <span className="max-w-[240px] truncate font-semibold text-zinc-100">
            {startName} ➔ {destName}
          </span>
        </div>

        <Badge
          variant="outline"
          className={
            terminalDestinationIntact
              ? 'h-7 gap-1.5 rounded-lg border-emerald-500/30 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-400'
              : 'h-7 gap-1.5 rounded-lg border-rose-500/30 bg-rose-500/10 px-2.5 text-xs font-semibold text-rose-400'
          }
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{terminalDestinationIntact ? 'DESTINATION INTACT' : 'DESTINATION VIOLATED'}</span>
        </Badge>

        <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs">
          <Gauge className="h-3.5 w-3.5 text-emerald-400" />
          <span className="font-mono font-semibold text-zinc-100">{speedKmh.toFixed(0)} km/h</span>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs">
          <Compass className="h-3.5 w-3.5 text-cyan-400" />
          <span className="font-mono font-semibold text-zinc-100">{headingDeg.toFixed(1)}°</span>
        </div>

        <Badge
          variant="outline"
          className={`h-7 rounded-lg px-2.5 text-[11px] font-bold uppercase tracking-wider ${SIM_STATUS_STYLES[simStatusLabel]}`}
          title={`State Machine: ${backendTripState}`}
        >
          {simStatusLabel}
        </Badge>

        <Badge
          variant="outline"
          className={
            wsStatus === 'connected'
              ? 'h-7 gap-1 rounded-lg border-emerald-500/30 bg-emerald-500/10 px-2 text-[10px] font-mono text-emerald-400'
              : 'h-7 gap-1 rounded-lg border-zinc-700 bg-zinc-900 px-2 text-[10px] font-mono text-zinc-400'
          }
          title="WebSocket 1Hz Telemetry Status"
        >
          {wsStatus === 'connected' ? (
            <Wifi className="h-3 w-3" />
          ) : (
            <WifiOff className="h-3 w-3" />
          )}
          <span>{wsStatus === 'connected' ? 'WS 1Hz' : wsStatus.toUpperCase()}</span>
        </Badge>
      </div>

      {/* Network Switcher */}
      <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1">
        <Button
          size="xs"
          variant={networkType === 'sample' ? 'default' : 'ghost'}
          onClick={() => onSwitchNetwork('sample')}
          className={
            networkType === 'sample'
              ? 'bg-blue-600 text-white hover:bg-blue-500'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }
        >
          Hà Nội Test Corridor
        </Button>
        <Button
          size="xs"
          variant={networkType === 'osm' ? 'default' : 'ghost'}
          onClick={() => onSwitchNetwork('osm')}
          className={
            networkType === 'osm'
              ? 'bg-blue-600 text-white hover:bg-blue-500'
              : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
          }
        >
          OSM Quốc Gia (5000+ nodes)
        </Button>
      </div>
    </header>
  );
}
