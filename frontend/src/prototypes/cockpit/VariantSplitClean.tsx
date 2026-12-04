import { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Input } from '@ui-sdk/react/input';
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress';
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import {
  ArrowUpDown,
  ChevronDown,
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
  Send,
  Trash2,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { WorkbenchState } from './CockpitPrototypeHarness';
import { type ProtoSimMode, QUICK_PROMPTS } from './mockData';
import { RouteEndpointPicker } from './RouteEndpointPicker';

const ICONS = {
  fuel: Fuel,
  ev_charging: Zap,
  cafe: Coffee,
  restaurant: UtensilsCrossed,
} as const;

import { MetricNumber } from '@/components/cockpit/MetricNumber';

export function VariantSplitClean({ state: s }: { state: WorkbenchState }) {
  const [routeExpanded, setRouteExpanded] = useState(false);

  return (
    <div className="pointer-events-none relative z-20 flex h-full w-full flex-col overflow-hidden">
      {/* Compact Header — no duplicate S->D or d_min */}
      <header className="pointer-events-auto flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] font-semibold tracking-tight text-foreground">
            In-Route Cockpit
          </span>
          <span className="rounded bg-secondary px-2 py-0.5 font-mono text-[11px] text-teal-300">
            {s.tripState}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Mô phỏng trạng thái"
            value={s.simMode}
            onChange={(e) => s.setSimMode(e.target.value as ProtoSimMode)}
            className="min-h-8 rounded-lg border border-border bg-background px-2 text-[12px] text-foreground outline-none"
          >
            <option value="ready">Trạng thái: Sẵn sàng</option>
            <option value="loading">Đang nạp OSM</option>
            <option value="empty">Tuyến trống</option>
            <option value="out_of_coverage">Ngoài vùng phủ</option>
            <option value="ws_offline">Mất WebSocket</option>
          </select>

          <button
            type="button"
            onClick={() => s.simMode === 'ws_offline' && s.setSimMode('ready')}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[12px] ${
              s.simMode === 'ws_offline'
                ? 'cursor-pointer border-rose-500/45 bg-rose-500/15 text-rose-200'
                : 'border-border bg-secondary text-teal-300'
            }`}
          >
            {s.simMode === 'ws_offline' ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
            <span>{s.simMode === 'ws_offline' ? 'Offline · Retry' : 'WS 1Hz'}</span>
          </button>

          <Button
            onClick={() => s.setCommandOpen(true)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 text-[12px] text-foreground hover:bg-accent"
          >
            <CommandIcon className="h-3.5 w-3.5 text-primary" />
            <span>⌘K</span>
          </Button>

          <Button
            onClick={() => s.setInCabinFocus((v) => !v)}
            className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium ${
              s.inCabinFocus
                ? 'border-primary/50 bg-primary/15 text-teal-300'
                : 'border-border bg-secondary text-foreground hover:bg-accent'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{s.inCabinFocus ? 'Thoát Focus' : 'In-Cabin Focus'}</span>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Left Evaluation Rail: Drive + [1-4] promoted above collapsible S/D */}
        {!s.inCabinFocus && (
          <aside className="pointer-events-auto flex w-[348px] shrink-0 flex-col divide-y divide-border overflow-y-auto border-r border-border bg-card">
            {/* 1. Above-the-fold Drive & Speed */}
            <section className="space-y-2.5 p-3.5">
              <div className="flex items-center gap-2">
                <Button
                  disabled={s.initialRoute.length < 2}
                  onClick={() => s.setIsDriving((v) => !v)}
                  className={`flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold active:scale-[0.985] disabled:opacity-45 ${
                    s.isDriving ? 'bg-amber-400 text-slate-950' : 'bg-primary text-primary-foreground'
                  }`}
                >
                  {s.isDriving ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                  <span>{s.isDriving ? 'Tạm dừng' : 'Bắt đầu lái'}</span>
                </Button>
                <Button
                  onClick={s.resetTrip}
                  aria-label="Đặt lại về S"
                  className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-foreground hover:bg-accent"
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <Slider
                    min={5}
                    max={100}
                    step={1}
                    value={s.speedKmh}
                    onValueChange={(v) => typeof v === 'number' && s.setSpeedKmh(v)}
                  >
                    <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
                      <span>Tốc độ: {s.speedKmh} km/h</span>
                      <span className="font-mono text-amber-300">d_min {s.dMinM.toFixed(1)}m</span>
                    </div>
                    <SliderControl className="relative flex min-h-7 w-full cursor-pointer items-center">
                      <SliderTrack className="relative h-1.5 w-full grow rounded-full bg-white/[0.14]">
                        <SliderIndicator className="absolute top-0 h-full rounded-full bg-primary" />
                        <SliderThumb className="top-1/2 block size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-foreground" />
                      </SliderTrack>
                    </SliderControl>
                  </Slider>
                </div>

                <SegmentedControl
                  value={String(s.simRate)}
                  onValueChange={(v) => s.setSimRate(Number(v) as 1 | 2 | 5 | 10)}
                  className="items-center gap-0.5 rounded-lg border border-border bg-background p-0.5"
                >
                  <SegmentedControlIndicator className="rounded-md bg-secondary" />
                  {([1, 2, 5, 10] as const).map((r) => (
                    <SegmentedControlItem
                      key={r}
                      value={String(r)}
                      className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md px-1.5 font-mono text-[11px] text-muted-foreground data-checked:font-semibold data-checked:text-teal-300"
                    >
                      {r}x
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
              </div>
            </section>

            {/* 2. Quick Prompts [1-4] + Free Text (visible immediately!) */}
            <section className="space-y-2.5 p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-foreground">Trợ lý dẫn đường</span>
                <span className={s.isSpeedLocked ? 'text-amber-300' : 'text-muted-foreground'}>
                  {s.isSpeedLocked ? 'Khóa gõ (>8 km/h)' : 'Phím [1–4]'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_PROMPTS.map((q) => {
                  const Icon = ICONS[q.category];
                  return (
                    <Button
                      key={q.key}
                      disabled={s.simMode === 'empty' || s.simMode === 'loading'}
                      onClick={() => s.triggerQuery(q.category)}
                      className="flex min-h-10 cursor-pointer items-center justify-between rounded-lg border border-border bg-secondary px-2.5 text-[12px] font-medium text-foreground hover:bg-accent active:scale-[0.985] disabled:opacity-45"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate">{q.title}</span>
                      </span>
                      <kbd className="rounded bg-background px-1 font-mono text-[11px] text-muted-foreground">
                        {q.key}
                      </kbd>
                    </Button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!s.queryText.trim() || s.isSpeedLocked) return;
                  s.triggerQuery(s.queryText);
                }}
                className="flex gap-1.5"
              >
                <Input
                  value={s.queryText}
                  onValueChange={s.setQueryText}
                  disabled={s.isSpeedLocked || s.simMode === 'empty'}
                  placeholder={s.isSpeedLocked ? 'Khóa gõ khi > 8 km/h' : 'Nhập nhu cầu (trạm sạc...)'}
                  className="min-h-10 flex-1 rounded-lg border border-input bg-background px-2.5 text-[12px] text-foreground placeholder:text-muted-foreground disabled:opacity-50"
                />
                <Button
                  type="submit"
                  disabled={s.isSpeedLocked || !s.queryText.trim()}
                  aria-label="Gửi truy vấn"
                  className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              </form>
            </section>

            {/* 3. Compact Collapsible S -> D Route Setup */}
            <section className="p-3.5">
              {!routeExpanded ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-foreground">Tuyến S → D</span>
                    <div className="flex items-center gap-1">
                      <Button
                        onClick={() => s.setClickPickState((c) => (c ? null : 'start'))}
                        aria-label="Chọn điểm trên bản đồ"
                        title="Chọn S/D trên bản đồ"
                        className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] ${
                          s.clickPickState
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                            : 'border-border bg-secondary text-foreground'
                        }`}
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>{s.clickPickState ? 'Đang chọn...' : 'Bản đồ'}</span>
                      </Button>
                      <Button
                        onClick={s.swapEndpoints}
                        aria-label="Đảo chiều S và D"
                        className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border border-border bg-secondary text-foreground"
                      >
                        <ArrowUpDown className="h-3 w-3 text-primary" />
                      </Button>
                      <Button
                        onClick={() => setRouteExpanded(true)}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-border bg-secondary px-2 text-[11px] text-foreground"
                      >
                        <span>Sửa S/D</span>
                        <ChevronDown className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-background px-2.5 py-2 text-[12px]">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                      <span className="truncate font-medium text-foreground">{s.startPlace.label}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 truncate">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-rose-400" />
                      <span className="truncate font-medium text-foreground">{s.destPlace.label}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex justify-end">
                    <Button
                      onClick={() => setRouteExpanded(false)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <span>Thu gọn S/D</span>
                      <ChevronUp className="h-3 w-3" />
                    </Button>
                  </div>
                  <RouteEndpointPicker
                    startPlace={s.startPlace}
                    destPlace={s.destPlace}
                    clickPickState={s.clickPickState}
                    hasRoute={s.initialRoute.length > 0}
                    onSelectStart={s.selectStartPlace}
                    onSelectDest={s.selectDestPlace}
                    onSwap={s.swapEndpoints}
                    onToggleClickPick={() => s.setClickPickState((c) => (c ? null : 'start'))}
                    onResetDefault={s.resetTrip}
                    onClearRoute={s.clearRoute}
                  />
                </div>
              )}
            </section>

            {/* 4. Compact Speech-only TTS */}
            <section className="space-y-1.5 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-foreground">
                  TTS {s.isSpeakingTts ? '· Đang phát' : ''}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={s.isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                    onClick={() => s.setIsMuted((m) => !m)}
                    className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {s.isMuted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5 text-primary" />}
                  </button>
                  <button
                    type="button"
                    aria-label="Nghe lại TTS"
                    onClick={() => s.announceTts(s.ttsMessage)}
                    className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="rounded-lg border border-border bg-background px-2.5 py-2 text-[12px] leading-relaxed text-secondary-foreground">
                “{s.ttsMessage}”
              </p>
            </section>
          </aside>
        )}

        {/* Center Map Overlay HUD */}
        <main className="pointer-events-none relative min-w-0 flex-1">
          <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-3 rounded-xl border border-border bg-[var(--panel-bg)] px-3.5 py-2 text-[13px] shadow-xl backdrop-blur-md">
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
        </main>

        {/* Right Evaluation Audit Rail */}
        {!s.inCabinFocus && (
          <aside className="pointer-events-auto flex w-[312px] shrink-0 flex-col divide-y divide-border overflow-y-auto border-l border-border bg-card">
            <section className="space-y-2.5 p-3.5">
              <div className="text-[13px] font-semibold text-foreground">Thẩm định bất biến</div>
              <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                {(
                  [
                    ['INV-1', 'Đích D bảo toàn', s.invariants.INV1],
                    ['INV-2', 'Snap cổng vào', s.invariants.INV2],
                    ['INV-3', 'Look-ahead ≥ d_min', s.invariants.INV3],
                    ['INV-5', 'Chặn quay đầu', s.invariants.INV5],
                  ] as const
                ).map(([code, desc, st]) => (
                  <div
                    key={code}
                    className={`rounded-lg border px-2.5 py-2 ${
                      st === 'pass'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : st === 'fail'
                          ? 'border-rose-500/45 bg-rose-500/12 text-rose-200'
                          : 'border-border bg-background text-muted-foreground'
                    }`}
                  >
                    <div className="font-mono font-semibold">{code}</div>
                    <div className="truncate text-[11px]">{desc}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2.5 p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted-foreground">Utility Score</span>
                <span className="font-mono font-semibold text-teal-300">
                  {s.selectedPoi?.utility_score != null
                    ? `${s.selectedPoi.utility_score.toFixed(1)} / 100`
                    : '— / 100'}
                </span>
              </div>
              <Progress value={s.selectedPoi?.utility_score ?? 0}>
                <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                  <ProgressIndicator className="h-full bg-primary transition-all duration-200" />
                </ProgressTrack>
              </Progress>
              <Button
                onClick={s.exportTestCase}
                className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary text-[12px] font-medium text-foreground hover:bg-accent"
              >
                <Download className="h-3.5 w-3.5 text-primary" />
                <span>Xuất Test Case (JSON)</span>
              </Button>
            </section>

            <section className="flex min-h-0 flex-1 flex-col gap-2 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-foreground">
                  Nhật ký ({s.logs.length})
                </span>
                <button
                  type="button"
                  onClick={s.clearLogs}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Xóa</span>
                </button>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2.5 font-mono text-[11px] text-secondary-foreground">
                {s.logs.length === 0 ? (
                  <div className="py-6 text-center text-muted-foreground">Chưa có sự kiện.</div>
                ) : (
                  s.logs.map((entry) => (
                    <div key={entry.id} className="leading-snug">
                      <span className="text-muted-foreground">[{entry.ts}]</span> {entry.msg}
                    </div>
                  ))
                )}
              </div>
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
