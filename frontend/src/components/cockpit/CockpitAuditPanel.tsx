import type { RefObject } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress';
import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import type { LogEntry, SelectedPOI, TripState } from '@/types/telemetry';

export type InvariantCheckState = 'pending' | 'pass' | 'fail';

interface CockpitAuditPanelProps {
  hasBackendSession: boolean;
  backendTripState: TripState;
  startName: string;
  destName: string;
  startInCorridor: boolean;
  destInCorridor: boolean;
  hasPlannedRoute: boolean;
  isDriving: boolean;
  terminalDestinationIntact: boolean;
  outOfCoverage: boolean;
  promptTriggeredAtSecond: number | null;
  selectedPoi: SelectedPOI | null;
  snapInfo: { startM?: number; destM?: number } | null;
  logs: LogEntry[];
  logBoxRef: RefObject<HTMLDivElement | null>;
  onExportTestCase: () => void;
  onClearLogs: () => void;
}

function getInvariantCardClass(status: InvariantCheckState): string {
  if (status === 'pass') {
    return 'border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-300';
  }
  if (status === 'fail') {
    return 'border-rose-500/45 bg-rose-500/12 text-rose-200';
  }
  return 'border-border bg-background text-muted-foreground';
}

export function CockpitAuditPanel({
  hasBackendSession,
  backendTripState,
  startName,
  destName,
  startInCorridor,
  destInCorridor,
  hasPlannedRoute,
  isDriving,
  terminalDestinationIntact,
  outOfCoverage,
  promptTriggeredAtSecond,
  selectedPoi,
  snapInfo,
  logs,
  logBoxRef,
  onExportTestCase,
  onClearLogs,
}: CockpitAuditPanelProps) {
  const inv1: InvariantCheckState = !terminalDestinationIntact
    ? 'fail'
    : hasPlannedRoute
      ? 'pass'
      : 'pending';
  const inv2: InvariantCheckState = selectedPoi ? 'pass' : 'pending';
  const inv3: InvariantCheckState = outOfCoverage
    ? 'fail'
    : selectedPoi || isDriving
      ? 'pass'
      : 'pending';
  const inv5: InvariantCheckState =
    backendTripState === 'MISSED_WAYPOINT_HANDLER'
      ? 'fail'
      : selectedPoi
        ? 'pass'
        : 'pending';

  const invariants: ReadonlyArray<{ code: string; desc: string; status: InvariantCheckState }> = [
    { code: 'INV-1', desc: 'Đích D bất biến', status: inv1 },
    { code: 'INV-2', desc: 'Snap cổng vào', status: inv2 },
    { code: 'INV-3', desc: 'Look-ahead ≥ d_min', status: inv3 },
    { code: 'INV-5', desc: 'Chặn quay đầu', status: inv5 },
  ];

  return (
    <div className="flex flex-1 flex-col divide-y divide-border">
      <section className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Thẩm định bất biến</span>
          </h2>
          <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[12px] font-medium text-foreground">
            {hasBackendSession ? backendTripState : 'READY'}
          </span>
        </div>

        <dl className="space-y-1.5 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">Xuất phát (S)</dt>
            <dd className="flex max-w-[180px] items-center gap-1.5 font-medium text-foreground">
              <span className="truncate">{startName}</span>
              {!startInCorridor && (
                <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                  Ngoài vùng
                </span>
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Thời điểm lệnh</dt>
            <dd className="font-mono tabular-nums text-teal-300">
              {promptTriggeredAtSecond !== null ? `${promptTriggeredAtSecond}s` : 'Chưa phát'}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Điểm dừng</dt>
            <dd className="max-w-[175px] truncate font-medium text-amber-300">
              {selectedPoi ? selectedPoi.name : 'Chưa chèn'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted-foreground">Đích cuối (D)</dt>
            <dd className="flex max-w-[180px] items-center gap-1.5 font-medium text-emerald-300">
              <span className="truncate">{destName}</span>
              {!destInCorridor && (
                <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                  Ngoài vùng
                </span>
              )}
            </dd>
          </div>
          {snapInfo && (snapInfo.startM !== undefined || snapInfo.destM !== undefined) && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Độ lệch snap đường</dt>
              <dd className="font-mono tabular-nums text-secondary-foreground">
                S {snapInfo.startM ?? '—'}m · D {snapInfo.destM ?? '—'}m
              </dd>
            </div>
          )}
        </dl>

        <div className="grid grid-cols-2 gap-2 pt-1 text-[13px]">
          {invariants.map((item) => (
            <div
              key={item.code}
              className={`rounded-lg border px-2.5 py-2 ${getInvariantCardClass(item.status)}`}
            >
              <div className="font-mono font-semibold">{item.code}</div>
              <div className="truncate text-[12px] opacity-90">{item.desc}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-foreground">Điểm tối ưu tuyến</h2>
          <span className="font-mono text-[13px] font-semibold tabular-nums text-teal-300">
            {selectedPoi?.utility_score != null
              ? `${selectedPoi.utility_score.toFixed(1)} / 100`
              : '— / 100'}
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-[13px]">
            <span className="text-muted-foreground">Độ lệch thời gian (Δt)</span>
            <span className="font-mono tabular-nums text-foreground">
              {selectedPoi
                ? `+${(selectedPoi.detour_seconds / 60).toFixed(1)} phút (${selectedPoi.detour_seconds}s)`
                : '0s'}
            </span>
          </div>
          <Progress value={selectedPoi?.utility_score ?? 0} aria-label="Điểm tối ưu tuyến">
            <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
              <ProgressIndicator className="h-full bg-primary transition-all duration-300" />
            </ProgressTrack>
          </Progress>
        </div>

        <Button
          onClick={onExportTestCase}
          className="flex min-h-10 w-full cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary px-3 text-[13px] font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent active:scale-[0.985]"
        >
          <Download className="mr-2 h-4 w-4 text-primary" aria-hidden="true" />
          <span>Xuất Test Case (JSON)</span>
        </Button>
      </section>

      <section className="flex min-h-0 flex-1 flex-col gap-2.5 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-foreground">
            Nhật ký sự kiện <span className="font-mono text-muted-foreground">({logs.length})</span>
          </h2>
          <Button
            onClick={onClearLogs}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="Xóa nhật ký sự kiện"
            aria-label="Xóa danh sách nhật ký sự kiện"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Xóa</span>
          </Button>
        </div>

        <div
          ref={logBoxRef}
          className="cockpit-scroll min-h-[160px] flex-1 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-background p-3 font-mono text-[12px] text-secondary-foreground"
        >
          {logs.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">Chưa có sự kiện nào.</div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="leading-snug">
                <span className="tabular-nums text-muted-foreground">[{entry.timestamp}]</span>{' '}
                <span>{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
