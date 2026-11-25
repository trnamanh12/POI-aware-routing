import React from 'react';
import { Compass, Gauge, Navigation2, ShieldCheck } from 'lucide-react';
import type { TripState } from '@/types/telemetry';

interface CockpitHUDClusterProps {
  speedKmh: number;
  speedMps: number;
  headingDeg: number;
  dMinM: number;
  tripState: TripState;
  progressPct: number;
  destinationName: string;
}

const STATE_STEP_LABELS: Record<TripState, { label: string; dot: string; text: string }> = {
  INIT: {
    label: 'Sẵn sàng',
    dot: 'bg-slate-400',
    text: 'text-slate-300',
  },
  NAVIGATING_DIRECT: {
    label: 'Lộ trình gốc S → D',
    dot: 'bg-sky-400',
    text: 'text-sky-300',
  },
  NAVIGATING_LEG_1: {
    label: 'Chặng 1: Đến trạm',
    dot: 'bg-teal-400',
    text: 'text-teal-300',
  },
  AT_WAYPOINT: {
    label: 'Đang dừng tại trạm',
    dot: 'bg-amber-400',
    text: 'text-amber-300',
  },
  NAVIGATING_LEG_2: {
    label: 'Chặng 2: Về đích D',
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
  },
  TRIP_COMPLETED: {
    label: 'Đã đến đích D',
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
  },
  MISSED_WAYPOINT_HANDLER: {
    label: 'Bỏ qua trạm · Bẻ thẳng D',
    dot: 'bg-rose-400',
    text: 'text-rose-300',
  },
};

function getCardinalDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  if (normalized >= 337.5 || normalized < 22.5) return 'Bắc';
  if (normalized >= 22.5 && normalized < 67.5) return 'Đông Bắc';
  if (normalized >= 67.5 && normalized < 112.5) return 'Đông';
  if (normalized >= 112.5 && normalized < 157.5) return 'Đông Nam';
  if (normalized >= 157.5 && normalized < 202.5) return 'Nam';
  if (normalized >= 202.5 && normalized < 247.5) return 'Tây Nam';
  if (normalized >= 247.5 && normalized < 292.5) return 'Tây';
  return 'Tây Bắc';
}

export const CockpitHUDCluster: React.FC<CockpitHUDClusterProps> = ({
  speedKmh,
  speedMps,
  headingDeg,
  dMinM,
  tripState,
  progressPct,
  destinationName,
}) => {
  const stateInfo = STATE_STEP_LABELS[tripState] ?? STATE_STEP_LABELS.INIT;
  const cardinalText = getCardinalDirection(headingDeg);
  const speedColor =
    speedKmh > 80 ? 'text-amber-400' : speedKmh > 50 ? 'text-emerald-400' : 'text-slate-100';

  return (
    <section
      aria-label="Thông số buồng lái thời gian thực"
      className="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.1] bg-[#11151c]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md max-w-[calc(100%-4.5rem)]"
    >
      {/* Speed */}
      <div className="flex items-baseline gap-1.5 pr-3 border-r border-white/[0.08]">
        <Gauge className="h-3.5 w-3.5 self-center text-slate-400" aria-hidden="true" />
        <span
          className={`font-mono text-xl font-semibold leading-none tabular-nums ${speedColor}`}
          aria-label={`Vận tốc ${speedKmh} km/h`}
        >
          {Math.round(speedKmh)}
        </span>
        <span className="text-[11px] font-medium text-slate-400">km/h</span>
        <span className="hidden font-mono text-[11px] tabular-nums text-slate-500 sm:inline">
          ({speedMps.toFixed(1)} m/s)
        </span>
      </div>

      {/* Heading */}
      <div className="flex items-center gap-2 pr-3 border-r border-white/[0.08]">
        <div className="relative flex h-5 w-5 items-center justify-center">
          <Compass className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <Navigation2
            className="absolute h-3 w-3 text-teal-400 transition-transform duration-200"
            style={{ transform: `rotate(${headingDeg}deg)` }}
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-200">
            {headingDeg.toFixed(0)}°
          </span>
          <span className="text-[11px] text-slate-400">{cardinalText}</span>
        </div>
      </div>

      {/* Kinematic Look-Ahead d_min */}
      <div className="flex items-center gap-1.5 pr-3 border-r border-white/[0.08]">
        <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
        <span className="text-[11px] text-slate-400">d_min</span>
        <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
          {dMinM.toFixed(1)} m
        </span>
      </div>

      {/* State & Route Progress */}
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <span className={`h-1.5 w-1.5 rounded-full ${stateInfo.dot}`} />
          <span className={stateInfo.text}>{stateInfo.label}</span>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <div
            className="h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.08]"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Tiến độ chuyến đi tới ${destinationName}`}
          >
            <div
              className="h-full bg-teal-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-300">{progressPct}%</span>
        </div>
      </div>
    </section>
  );
};
