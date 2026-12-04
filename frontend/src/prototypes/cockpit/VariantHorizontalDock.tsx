import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import {
  ArrowUpDown,
  ChevronUp,
  Coffee,
  Command as CommandIcon,
  Crosshair,
  Download,
  Eye,
  Fuel,
  Pause,
  Play,
  RotateCcw,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { MetricNumber } from '@/components/cockpit/MetricNumber';
import type { WorkbenchState } from './CockpitPrototypeHarness';
import { HANOI_PLACES, type ProtoSimMode, QUICK_PROMPTS } from './mockData';

const ICONS = {
  fuel: Fuel,
  ev_charging: Zap,
  cafe: Coffee,
  restaurant: UtensilsCrossed,
} as const;

export function VariantHorizontalDock({ state: s }: { state: WorkbenchState }) {
  const [logPopoverOpen, setLogPopoverOpen] = useState(false);

  return (
    <div className="pointer-events-none relative z-20 flex h-full w-full flex-col overflow-hidden">
      {/* Top Horizontal Route & Status Strip */}
      <header className="pointer-events-auto z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-[13px] font-semibold text-foreground">In-Route</span>

          {!s.inCabinFocus && (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Chọn điểm xuất phát (S)"
                value={
                  HANOI_PLACES.some((p) => p.place_id === s.startPlace.place_id)
                    ? s.startPlace.place_id
                    : '__custom__'
                }
                onChange={(e) => {
                  const found = HANOI_PLACES.find((p) => p.place_id === e.target.value);
                  if (found) s.selectStartPlace(found);
                }}
                className="min-h-9 max-w-[180px] rounded-lg border border-input bg-background px-2 text-[12px] text-foreground"
              >
                {!HANOI_PLACES.some((p) => p.place_id === s.startPlace.place_id) && (
                  <option value="__custom__">{s.startPlace.label}</option>
                )}
                {HANOI_PLACES.map((p) => (
                  <option key={p.place_id} value={p.place_id}>
                    S: {p.label}
                  </option>
                ))}
              </select>

              <Button
                onClick={s.swapEndpoints}
                aria-label="Đảo chiều S và D"
                className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-foreground"
              >
                <ArrowUpDown className="h-3.5 w-3.5 text-primary" />
              </Button>

              <select
                aria-label="Chọn điểm đích (D)"
                value={
                  HANOI_PLACES.some((p) => p.place_id === s.destPlace.place_id)
                    ? s.destPlace.place_id
                    : '__custom__'
                }
                onChange={(e) => {
                  const found = HANOI_PLACES.find((p) => p.place_id === e.target.value);
                  if (found) s.selectDestPlace(found);
                }}
                className="min-h-9 max-w-[180px] rounded-lg border border-input bg-background px-2 text-[12px] text-foreground"
              >
                {!HANOI_PLACES.some((p) => p.place_id === s.destPlace.place_id) && (
                  <option value="__custom__">{s.destPlace.label}</option>
                )}
                {HANOI_PLACES.map((p) => (
                  <option key={p.place_id} value={p.place_id}>
                    D: {p.label}
                  </option>
                ))}
              </select>

              <Button
                onClick={() => s.setClickPickState((c) => (c ? null : 'start'))}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[12px] ${
                  s.clickPickState
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-border bg-secondary text-foreground'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>{s.clickPickState ? 'Đang chọn...' : 'Bản đồ'}</span>
              </Button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <select
            aria-label="Mô phỏng trạng thái"
            value={s.simMode}
            onChange={(e) => s.setSimMode(e.target.value as ProtoSimMode)}
            className="min-h-9 rounded-lg border border-border bg-background px-2 text-[12px]"
          >
            <option value="ready">Sẵn sàng</option>
            <option value="loading">Đang nạp</option>
            <option value="empty">Trống</option>
            <option value="out_of_coverage">Ngoài vùng</option>
            <option value="ws_offline">Mất WS</option>
          </select>

          <button
            type="button"
            onClick={() => s.simMode === 'ws_offline' && s.setSimMode('ready')}
            className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 font-mono text-[12px] ${
              s.simMode === 'ws_offline'
                ? 'cursor-pointer border-rose-500/45 bg-rose-500/15 text-rose-200'
                : 'border-border bg-secondary text-teal-300'
            }`}
          >
            {s.simMode === 'ws_offline' ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
            <span>{s.simMode === 'ws_offline' ? 'Retry' : '1Hz'}</span>
          </button>

          <Button
            onClick={() => s.setCommandOpen(true)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-[12px]"
          >
            <CommandIcon className="h-3.5 w-3.5 text-primary" />
            <span>⌘K</span>
          </Button>

          <Button
            onClick={() => s.setInCabinFocus((v) => !v)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-primary-foreground"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{s.inCabinFocus ? 'Mở Dock' : 'Focus'}</span>
          </Button>
        </div>
      </header>

      {/* 100% Full-Width Map Overlay */}
      <main className="pointer-events-none relative min-h-0 flex-1">
        {/* Expandable Audit Log Popover above Dock */}
        {logPopoverOpen && !s.inCabinFocus && (
          <div className="pointer-events-auto absolute right-4 bottom-20 z-30 w-96 rounded-xl border border-border bg-[var(--panel-bg)] p-3.5 shadow-2xl backdrop-blur-md">
            <div className="mb-2 flex items-center justify-between text-[12px] font-semibold">
              <span>Nhật ký sự kiện ({s.logs.length})</span>
              <button
                type="button"
                onClick={s.clearLogs}
                className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
              >
                Xóa
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border bg-background p-2 font-mono text-[11px] text-secondary-foreground">
              {s.logs.map((entry) => (
                <div key={entry.id}>
                  <span className="text-muted-foreground">[{entry.ts}]</span> {entry.msg}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Bottom Floating Horizontal Evaluation Dock */}
        <div className="pointer-events-auto absolute inset-x-4 bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-[var(--panel-bg)] px-4 py-2.5 shadow-2xl backdrop-blur-md">
          {/* Left: Drive & Quick Prompts */}
          <div className="flex items-center gap-2">
            <Button
              disabled={s.initialRoute.length < 2}
              onClick={() => s.setIsDriving((v) => !v)}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold disabled:opacity-45 ${
                s.isDriving ? 'bg-amber-400 text-slate-950' : 'bg-primary text-primary-foreground'
              }`}
            >
              {s.isDriving ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
              <span>{s.isDriving ? 'Dừng' : 'Lái'}</span>
            </Button>

            <Button
              onClick={s.resetTrip}
              aria-label="Đặt lại"
              className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>

            {!s.inCabinFocus &&
              QUICK_PROMPTS.map((q) => {
                const Icon = ICONS[q.category];
                return (
                  <Button
                    key={q.key}
                    disabled={s.simMode === 'empty'}
                    onClick={() => s.triggerQuery(q.category)}
                    className="hidden min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[12px] font-medium hover:bg-accent xl:inline-flex"
                  >
                    <Icon className="h-3.5 w-3.5 text-primary" />
                    <span>{q.title}</span>
                  </Button>
                );
              })}
          </div>

          {/* Center: Live Telemetry */}
          <div className="flex items-center gap-3">
            <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
              <MetricNumber value={s.speedKmh} /> <span className="text-[12px] font-normal text-muted-foreground">km/h</span>
            </span>
            <span className="h-4 w-px bg-border" />
            <span className="font-mono text-[12px] tabular-nums text-amber-300">
              d_min <MetricNumber value={Number(s.dMinM.toFixed(1))} suffix=" m" />
            </span>
            <span className="h-4 w-px bg-border" />
            <span className="font-mono text-[12px] tabular-nums text-teal-300">
              <MetricNumber value={s.progressPct} suffix="%" />
            </span>
          </div>

          {/* Right: Invariants + Log + Export */}
          {!s.inCabinFocus && (
            <div className="flex items-center gap-1.5">
              {(
                [
                  ['INV1', s.invariants.INV1],
                  ['INV2', s.invariants.INV2],
                  ['INV3', s.invariants.INV3],
                  ['INV5', s.invariants.INV5],
                ] as const
              ).map(([code, st]) => (
                <span
                  key={code}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold ${
                    st === 'pass'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : st === 'fail'
                        ? 'border-rose-500/45 bg-rose-500/12 text-rose-200'
                        : 'border-border bg-background text-muted-foreground'
                  }`}
                >
                  {code}
                </span>
              ))}

              <Button
                onClick={() => setLogPopoverOpen((o) => !o)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-[12px]"
              >
                <ChevronUp className={`h-3.5 w-3.5 transition-transform ${logPopoverOpen ? 'rotate-180' : ''}`} />
                <span>Log ({s.logs.length})</span>
              </Button>

              <Button
                onClick={s.exportTestCase}
                aria-label="Xuất JSON"
                className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-primary"
              >
                <Download className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
