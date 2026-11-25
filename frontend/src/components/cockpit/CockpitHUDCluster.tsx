import React from 'react';
import { Compass, Gauge, Navigation2, ShieldCheck } from 'lucide-react';
import { MetricNumber } from '@/components/cockpit/MetricNumber';
import type { TripState } from '@/types/telemetry';

interface CockpitHUDClusterProps {
  speedKmh: number;
  speedMps: number;
  headingDeg: number;
  dMinM: number;
  tripState: TripState;
  progressPct: number;
  destinationName: string;
  leftPanelOpen?: boolean;
}

const STATE_STEP_LABELS: Record<TripState, { label: string; dot: string; text: string }> = {
  INIT: {
    label: 'Sẵn sàng',
    dot: 'bg-slate-400',
    text: 'text-muted-foreground',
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
  leftPanelOpen = true,
}) => {
  const stateInfo = STATE_STEP_LABELS[tripState] ?? STATE_STEP_LABELS.INIT;
  const cardinalText = getCardinalDirection(headingDeg);
  const speedColor =
    speedKmh > 80 ? 'text-amber-400' : speedKmh > 50 ? 'text-emerald-400' : 'text-foreground';

  return (
    <section
      aria-label="Thông số buồng lái thời gian thực"
      className={`pointer-events-auto absolute bottom-3 left-3 z-20 flex max-w-[calc(100%-4.75rem)] flex-wrap items-center gap-3 rounded-xl border border-border bg-[var(--panel-bg)] px-4 py-2.5 shadow-2xl backdrop-blur-md transition-[left] duration-200 ${
        leftPanelOpen
          ? 'lg:left-[388px] lg:max-w-[calc(100%-29rem)] xl:left-1/2 xl:-translate-x-1/2 xl:max-w-[calc(100%-30rem)]'
          : 'lg:left-1/2 lg:-translate-x-1/2'
      }`}
    >
      <div className="flex items-baseline gap-1.5 border-r border-border pr-3">
        <Gauge className="h-4 w-4 self-center text-muted-foreground" aria-hidden="true" />
        <span
          className={`font-mono text-xl leading-none font-semibold tabular-nums ${speedColor}`}
          aria-label={`Vận tốc ${speedKmh} km/h`}
        >
          <MetricNumber value={Math.round(speedKmh)} />
        </span>
        <span className="text-[13px] font-medium text-muted-foreground">km/h</span>
        <span className="hidden font-mono text-[13px] tabular-nums text-muted-foreground sm:inline">
          ({speedMps.toFixed(1)} m/s)
        </span>
      </div>

      <div className="flex items-center gap-2 border-r border-border pr-3">
        <div className="relative flex h-5 w-5 items-center justify-center">
          <Compass className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Navigation2
            className="absolute h-3 w-3 text-teal-400 transition-transform duration-200"
            style={{ transform: `rotate(${headingDeg}deg)` }}
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">
            <MetricNumber value={Math.round(headingDeg)} suffix="°" />
          </span>
          <span className="text-[13px] text-muted-foreground">{cardinalText}</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-r border-border pr-3">
        <ShieldCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
        <span className="text-[13px] text-muted-foreground">d_min</span>
        <span className="font-mono text-[13px] font-semibold tabular-nums text-amber-300">
          <MetricNumber
            value={Number(dMinM.toFixed(1))}
            format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
            suffix=" m"
          />
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-1.5 text-[13px] font-medium">
          <span className={`h-2 w-2 rounded-full ${stateInfo.dot}`} />
          <span className={stateInfo.text}>{stateInfo.label}</span>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <div
            className="h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.12]"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Tiến độ chuyến đi tới ${destinationName}`}
          >
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="font-mono text-[13px] tabular-nums text-foreground">
            <MetricNumber value={progressPct} suffix="%" />
          </span>
        </div>
      </div>
    </section>
  );
};
