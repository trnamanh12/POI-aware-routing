import React from 'react';
import {
  Compass,
  Gauge,
  Navigation2,
  ShieldCheck,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import type { TripState } from '@/types/telemetry';

interface CockpitHUDClusterProps {
  speedKmh: number;
  speedMps: number;
  headingDeg: number;
  dMinM: number;
  tripState: TripState;
  terminalDestinationIntact: boolean;
  progressPct: number;
  destinationName: string;
}

const STATE_STEP_LABELS: Record<
  TripState,
  { label: string; subtext: string; color: string; badgeBg: string }
> = {
  INIT: {
    label: 'KHỞI TẠO',
    subtext: 'Chờ xuất phát',
    color: 'text-zinc-400',
    badgeBg: 'bg-zinc-800/80 border-zinc-700 text-zinc-300',
  },
  NAVIGATING_DIRECT: {
    label: 'LỘ TRÌNH GỐC (S ➔ D)',
    subtext: 'Điều hướng trực tiếp',
    color: 'text-cyan-400',
    badgeBg: 'bg-cyan-950/80 border-cyan-500/40 text-cyan-300',
  },
  NAVIGATING_LEG_1: {
    label: 'CHẶNG 1 (C_t ➔ POI)',
    subtext: 'Rẽ vào trạm dừng',
    color: 'text-amber-400',
    badgeBg: 'bg-amber-950/80 border-amber-500/40 text-amber-300',
  },
  AT_WAYPOINT: {
    label: 'ĐÃ ĐẾN TRẠM DỪNG',
    subtext: 'Xe đang dừng tại POI',
    color: 'text-purple-400',
    badgeBg: 'bg-purple-950/80 border-purple-500/40 text-purple-300',
  },
  NAVIGATING_LEG_2: {
    label: 'CHẶNG 2 (POI ➔ D)',
    subtext: 'Tiếp tục về đích cuối',
    color: 'text-sky-400',
    badgeBg: 'bg-sky-950/80 border-sky-500/40 text-sky-300',
  },
  TRIP_COMPLETED: {
    label: 'ĐÃ ĐẾN ĐÍCH (D)',
    subtext: 'Hành trình hoàn tất',
    color: 'text-emerald-400',
    badgeBg: 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300',
  },
  MISSED_WAYPOINT_HANDLER: {
    label: 'BỎ QUA TRẠM DỪNG',
    subtext: 'Tự động bẻ thẳng về D',
    color: 'text-rose-400',
    badgeBg: 'bg-rose-950/80 border-rose-500/40 text-rose-300',
  },
};

function getCardinalDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  if (normalized >= 337.5 || normalized < 22.5) return 'Bắc (N)';
  if (normalized >= 22.5 && normalized < 67.5) return 'Đông Bắc (NE)';
  if (normalized >= 67.5 && normalized < 112.5) return 'Đông (E)';
  if (normalized >= 112.5 && normalized < 157.5) return 'Đông Nam (SE)';
  if (normalized >= 157.5 && normalized < 202.5) return 'Nam (S)';
  if (normalized >= 202.5 && normalized < 247.5) return 'Tây Nam (SW)';
  if (normalized >= 247.5 && normalized < 292.5) return 'Tây (W)';
  return 'Tây Bắc (NW)';
}

export const CockpitHUDCluster: React.FC<CockpitHUDClusterProps> = ({
  speedKmh,
  speedMps,
  headingDeg,
  dMinM,
  tripState,
  terminalDestinationIntact,
  progressPct,
  destinationName,
}) => {
  const currentStateInfo = STATE_STEP_LABELS[tripState] ?? STATE_STEP_LABELS.INIT;
  const cardinalText = getCardinalDirection(headingDeg);

  // Speed level styling
  const isHighSpeed = speedKmh > 80;
  const speedColor = isHighSpeed
    ? 'text-rose-400'
    : speedKmh > 50
      ? 'text-emerald-400'
      : 'text-cyan-400';

  return (
    <section
      aria-label="Cụm hiển thị thông tin buồng lái HUD"
      className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950/90 px-4 py-2.5 backdrop-blur-md"
    >
      {/* 1. SPEEDOMETER & SPEED PROFILE */}
      <div className="flex items-center gap-3">
        <div className="flex items-baseline gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-1.5 shadow-inner">
          <Gauge className="h-4 w-4 text-zinc-400" aria-hidden="true" />
          <span
            className={`font-mono text-2xl font-black tracking-tight ${speedColor}`}
            aria-label={`Vận tốc hiện tại ${speedKmh} ki-lô-mét trên giờ`}
          >
            {Math.round(speedKmh)}
          </span>
          <span className="text-[10px] font-bold uppercase text-zinc-400">km/h</span>
          <span className="ml-1 text-[10px] font-mono text-zinc-500">
            ({speedMps.toFixed(1)} m/s)
          </span>
        </div>

        {/* 2. COMPASS GYRO */}
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 shadow-inner">
          <div className="relative flex h-6 w-6 items-center justify-center">
            <Compass className="h-5 w-5 text-zinc-500" aria-hidden="true" />
            <Navigation2
              className="absolute h-3.5 w-3.5 text-cyan-400 transition-transform duration-200"
              style={{ transform: `rotate(${headingDeg}deg)` }}
              aria-hidden="true"
            />
          </div>
          <div className="flex flex-col">
            <span className="font-mono text-xs font-extrabold text-zinc-200">
              {headingDeg.toFixed(1)}°
            </span>
            <span className="text-[9px] font-semibold text-zinc-400">{cardinalText}</span>
          </div>
        </div>

        {/* 3. KINEMATIC LOOKAHEAD SAFETY (d_min) */}
        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 shadow-inner">
          <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-bold uppercase text-zinc-400">
                Khoảng An Toàn d_min:
              </span>
              <span className="font-mono text-xs font-black text-amber-300">
                {dMinM.toFixed(1)} m
              </span>
            </div>
            <span className="text-[9px] font-medium text-emerald-400">
              ✓ Ngăn chặn phanh gập góc
            </span>
          </div>
        </div>
      </div>

      {/* 4. CURRENT TRIP STATE & DESTINATION INTEGRITY */}
      <div className="flex items-center gap-3">
        {/* DESTINATION INTEGRITY BADGE (INV-1) */}
        <div
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
            terminalDestinationIntact
              ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/60 text-rose-300'
          }`}
          title="Bảo toàn điểm đích cuối cùng bất biến theo Invariant INV-1"
        >
          {terminalDestinationIntact ? (
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
          )}
          <span className="font-mono tracking-wider">
            {terminalDestinationIntact ? 'INV-1: ĐÍCH D BẢO TOÀN' : 'CẢNH BÁO: SAI LỆCH ĐÍCH D'}
          </span>
        </div>

        {/* ACTIVE STATE PILL */}
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-1 text-xs font-bold shadow-sm ${currentStateInfo.badgeBg}`}
        >
          <span className="relative flex h-2 w-2">
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                tripState === 'TRIP_COMPLETED' ? 'bg-emerald-400' : 'bg-cyan-400'
              }`}
            />
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                tripState === 'TRIP_COMPLETED' ? 'bg-emerald-500' : 'bg-cyan-500'
              }`}
            />
          </span>
          <div className="flex flex-col text-left">
            <span className="text-[11px] font-black uppercase tracking-wide">
              {currentStateInfo.label}
            </span>
            <span className="text-[9px] font-normal opacity-80">{currentStateInfo.subtext}</span>
          </div>
        </div>

        {/* PROGRESS MINI BAR */}
        <div className="hidden sm:flex flex-col items-end gap-0.5">
          <span className="text-[10px] font-mono text-zinc-400">
            Tiến độ: <strong className="text-zinc-200">{progressPct}%</strong>
          </span>
          <div
            className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Tiến độ chuyến đi tới ${destinationName}`}
          >
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
