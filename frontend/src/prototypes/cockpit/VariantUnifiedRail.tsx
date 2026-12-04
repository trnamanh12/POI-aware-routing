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
  Coffee,
  Command as CommandIcon,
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
import { MetricNumber } from '@/components/cockpit/MetricNumber';
import type { WorkbenchState } from './CockpitPrototypeHarness';
import { type ProtoSimMode, QUICK_PROMPTS } from './mockData';
import { RouteEndpointPicker } from './RouteEndpointPicker';

const ICONS = {
  fuel: Fuel,
  ev_charging: Zap,
  cafe: Coffee,
  restaurant: UtensilsCrossed,
} as const;

export function VariantUnifiedRail({ state: s }: { state: WorkbenchState }) {
  const [tab, setTab] = useState<'drive' | 'audit'>('drive');

  return (
    <div className="pointer-events-none relative z-20 flex h-full w-full overflow-hidden">
      {/* Single Unified Left Workbench Rail -> leaves 75%+ unobstructed map */}
      {!s.inCabinFocus && (
        <aside className="pointer-events-auto flex w-[376px] shrink-0 flex-col border-r border-border bg-card">
          {/* Rail Header + Live INV Strip */}
          <div className="space-y-2.5 border-b border-border p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-foreground">In-Route Cockpit</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => s.simMode === 'ws_offline' && s.setSimMode('ready')}
                  className={`inline-flex min-h-7 items-center gap-1 rounded-md px-2 font-mono text-[11px] ${
                    s.simMode === 'ws_offline'
                      ? 'cursor-pointer bg-rose-500/15 text-rose-200'
                      : 'bg-secondary text-teal-300'
                  }`}
                >
                  {s.simMode === 'ws_offline' ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
                  <span>{s.simMode === 'ws_offline' ? 'Retry' : 'WS'}</span>
                </button>
                <Button
                  onClick={() => s.setCommandOpen(true)}
                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-border bg-secondary px-2 text-[11px] text-foreground"
                >
                  <CommandIcon className="h-3 w-3 text-primary" />
                  <span>⌘K</span>
                </Button>
              </div>
            </div>

            {/* Always-visible 4-Invariant Truth Strip */}
            <div className="grid grid-cols-4 gap-1 text-center font-mono text-[11px]">
              {(
                [
                  ['INV-1', s.invariants.INV1],
                  ['INV-2', s.invariants.INV2],
                  ['INV-3', s.invariants.INV3],
                  ['INV-5', s.invariants.INV5],
                ] as const
              ).map(([code, st]) => (
                <div
                  key={code}
                  className={`rounded-md border py-1 font-semibold ${
                    st === 'pass'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : st === 'fail'
                        ? 'border-rose-500/45 bg-rose-500/12 text-rose-200'
                        : 'border-border bg-background text-muted-foreground'
                  }`}
                >
                  {code}
                </div>
              ))}
            </div>

            {/* Tab Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-0.5">
              <button
                type="button"
                onClick={() => setTab('drive')}
                className={`min-h-8 cursor-pointer rounded-md text-[12px] font-medium transition-colors ${
                  tab === 'drive' ? 'bg-secondary text-foreground' : 'text-muted-foreground'
                }`}
              >
                Tuyến &amp; Điều khiển
              </button>
              <button
                type="button"
                onClick={() => setTab('audit')}
                className={`min-h-8 cursor-pointer rounded-md text-[12px] font-medium transition-colors ${
                  tab === 'audit' ? 'bg-secondary text-foreground' : 'text-muted-foreground'
                }`}
              >
                Thẩm định &amp; Log ({s.logs.length})
              </button>
            </div>
          </div>

          {/* Tab Body */}
          {tab === 'drive' ? (
            <div className="flex-1 divide-y divide-border overflow-y-auto">
              <section className="space-y-2.5 p-3.5">
                <div className="flex items-center gap-2">
                  <Button
                    disabled={s.initialRoute.length < 2}
                    onClick={() => s.setIsDriving((v) => !v)}
                    className={`flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-45 ${
                      s.isDriving ? 'bg-amber-400 text-slate-950' : 'bg-primary text-primary-foreground'
                    }`}
                  >
                    {s.isDriving ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                    <span>{s.isDriving ? 'Tạm dừng' : 'Bắt đầu lái'}</span>
                  </Button>
                  <Button
                    onClick={s.resetTrip}
                    aria-label="Đặt lại"
                    className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-secondary text-foreground"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>

                <Slider
                  min={5}
                  max={100}
                  step={1}
                  value={s.speedKmh}
                  onValueChange={(v) => typeof v === 'number' && s.setSpeedKmh(v)}
                >
                  <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
                    <span>Vận tốc: {s.speedKmh} km/h</span>
                    <span className="font-mono text-amber-300">d_min {s.dMinM.toFixed(1)} m</span>
                  </div>
                  <SliderControl className="relative flex min-h-7 w-full cursor-pointer items-center">
                    <SliderTrack className="relative h-1.5 w-full grow rounded-full bg-white/[0.14]">
                      <SliderIndicator className="absolute top-0 h-full rounded-full bg-primary" />
                      <SliderThumb className="top-1/2 block size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-foreground" />
                    </SliderTrack>
                  </SliderControl>
                </Slider>

                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-muted-foreground">Nhịp mô phỏng</span>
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
                        className="flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 text-[12px] font-medium text-foreground hover:bg-accent disabled:opacity-45"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate">{q.title}</span>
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
                    placeholder={s.isSpeedLocked ? 'Khóa gõ khi > 8 km/h' : 'Nhập nhu cầu...'}
                    className="min-h-9 flex-1 rounded-lg border border-input bg-background px-2.5 text-[12px]"
                  />
                  <Button
                    type="submit"
                    disabled={s.isSpeedLocked || !s.queryText.trim()}
                    aria-label="Gửi"
                    className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-45"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </section>

              <section className="p-3.5">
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
              </section>

              <section className="space-y-1.5 p-3.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-foreground">Phản hồi TTS</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => s.setIsMuted((m) => !m)}
                      className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      {s.isMuted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5 text-primary" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => s.announceTts(s.ttsMessage)}
                      className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="rounded-lg border border-border bg-background px-2.5 py-2 text-[12px] text-secondary-foreground">
                  “{s.ttsMessage}”
                </p>
              </section>
            </div>
          ) : (
            <div className="flex flex-1 flex-col divide-y divide-border overflow-y-auto">
              <section className="space-y-2.5 p-3.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-muted-foreground">Mô phỏng lỗi / trạng thái</span>
                  <select
                    value={s.simMode}
                    onChange={(e) => s.setSimMode(e.target.value as ProtoSimMode)}
                    className="min-h-8 rounded-md border border-border bg-background px-2 text-[12px]"
                  >
                    <option value="ready">Sẵn sàng</option>
                    <option value="loading">Đang nạp OSM</option>
                    <option value="empty">Tuyến trống</option>
                    <option value="out_of_coverage">Ngoài vùng phủ</option>
                    <option value="ws_offline">Mất WebSocket</option>
                  </select>
                </div>

                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-muted-foreground">Utility Score</span>
                  <span className="font-mono font-semibold text-teal-300">
                    {s.selectedPoi?.utility_score != null ? `${s.selectedPoi.utility_score.toFixed(1)} / 100` : '— / 100'}
                  </span>
                </div>
                <Progress value={s.selectedPoi?.utility_score ?? 0}>
                  <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                    <ProgressIndicator className="h-full bg-primary" />
                  </ProgressTrack>
                </Progress>
                <Button
                  onClick={s.exportTestCase}
                  className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-secondary text-[12px] font-medium text-foreground"
                >
                  <Download className="h-3.5 w-3.5 text-primary" />
                  <span>Xuất Test Case (JSON)</span>
                </Button>
              </section>

              <section className="flex min-h-0 flex-1 flex-col gap-2 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-foreground">Nhật ký sự kiện</span>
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
                  {s.logs.map((entry) => (
                    <div key={entry.id}>
                      <span className="text-muted-foreground">[{entry.ts}]</span> {entry.msg}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </aside>
      )}

      {/* Wide Unobstructed Map Overlay */}
      <main className="pointer-events-none relative min-w-0 flex-1">
        {/* Top-Left Focus Toggle Pill */}
        <div className="pointer-events-auto absolute top-3 left-3 z-20 flex items-center gap-2">
          <Button
            onClick={() => s.setInCabinFocus((v) => !v)}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-[var(--panel-bg)] px-3 text-[12px] font-medium text-foreground shadow-xl backdrop-blur-md"
          >
            <Eye className="h-3.5 w-3.5 text-primary" />
            <span>{s.inCabinFocus ? 'Mở Workbench' : 'In-Cabin Focus'}</span>
          </Button>
        </div>

        {/* Bottom HUD */}
        <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-3 rounded-xl border border-border bg-[var(--panel-bg)] px-4 py-2 text-[13px] shadow-xl backdrop-blur-md">
          <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
            <MetricNumber value={s.speedKmh} /> <span className="text-[12px] font-normal text-muted-foreground">km/h</span>
          </span>
          <span className="h-4 w-px bg-border" />
          <span className="font-mono text-[12px] tabular-nums text-amber-300">
            d_min <MetricNumber value={Number(s.dMinM.toFixed(1))} suffix=" m" />
          </span>
          <span className="h-4 w-px bg-border" />
          <span className="font-mono text-[12px] tabular-nums text-teal-300">
            {s.tripState} · <MetricNumber value={s.progressPct} suffix="%" />
          </span>
        </div>
      </main>
    </div>
  );
}
