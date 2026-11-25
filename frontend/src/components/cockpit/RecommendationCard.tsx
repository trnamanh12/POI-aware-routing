import { useEffect } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Progress, ProgressIndicator, ProgressTrack } from '@ui-sdk/react/progress';
import { AnimatePresence, motion } from 'framer-motion';
import { MetricNumber } from '@/components/cockpit/MetricNumber';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CornerDownRight,
  MapPin,
  Navigation,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type { NavigationPlan, SelectedPOI } from '@/types/telemetry';

interface RecommendationCardProps {
  selectedPoi: SelectedPOI | null;
  navigationPlan: NavigationPlan | null;
  textNotification: string | null;
  visible: boolean;
  isRecommendationActive?: boolean;
  countdownSec?: number;
  canCancelStop?: boolean;
  onAcceptStop?: () => void;
  onCancelStop?: () => void;
  onDismiss: () => void;
}

export function RecommendationCard({
  selectedPoi,
  navigationPlan,
  textNotification,
  visible,
  isRecommendationActive = false,
  countdownSec = 15,
  canCancelStop = false,
  onAcceptStop,
  onCancelStop,
  onDismiss,
}: RecommendationCardProps) {
  const utilityScore = selectedPoi?.utility_score ?? 0;
  const detourMinutes = selectedPoi ? Number((selectedPoi.detour_seconds / 60).toFixed(1)) : 0;
  const totalDistKm = navigationPlan
    ? (navigationPlan.total_distance_meters / 1000).toFixed(2)
    : null;

  useEffect(() => {
    if (!visible) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      } else if (e.key === 'Enter' && isRecommendationActive && onAcceptStop) {
        e.preventDefault();
        onAcceptStop();
      } else if ((e.key === 'c' || e.key === 'C') && canCancelStop && onCancelStop) {
        e.preventDefault();
        onCancelStop();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, isRecommendationActive, canCancelStop, onAcceptStop, onCancelStop, onDismiss]);

  const countdownPercent = isRecommendationActive ? Math.max(0, (countdownSec / 15) * 100) : 100;

  return (
    <AnimatePresence>
      {visible && selectedPoi && (
        <motion.div
          key={selectedPoi.place_id}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
          className="absolute inset-x-3 top-16 z-30 sm:inset-x-auto sm:top-auto sm:right-16 sm:bottom-16 sm:w-[356px]"
          role="region"
          aria-label="Thẻ gợi ý điểm dừng tiện tuyến"
        >
          <div className="overflow-hidden rounded-xl border border-primary/50 bg-[var(--panel-bg)] shadow-2xl backdrop-blur-md">
            {isRecommendationActive && (
              <div
                className="h-1 w-full bg-white/[0.1]"
                role="progressbar"
                aria-valuenow={countdownSec}
                aria-valuemin={0}
                aria-valuemax={15}
                aria-label={`Tự động ẩn sau ${countdownSec} giây`}
              >
                <div
                  className="h-full bg-primary transition-all duration-1000 ease-linear"
                  style={{ width: `${countdownPercent}%` }}
                />
              </div>
            )}

            <div className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/15 px-2 py-0.5 text-[13px] font-medium text-teal-300">
                      <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                      {selectedPoi.arrived ? 'Đã đến trạm dừng' : 'Điểm dừng gợi ý'}
                    </span>

                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[13px] font-medium tabular-nums text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                      {selectedPoi.rating.toFixed(1)}
                    </span>

                    {isRecommendationActive && (
                      <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[13px] tabular-nums text-amber-300">
                        <MetricNumber value={countdownSec} suffix="s" />
                      </span>
                    )}
                  </div>

                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">{selectedPoi.name}</span>
                  </h3>
                </div>

                <Button
                  onClick={onDismiss}
                  className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  title="Bỏ qua gợi ý (Esc)"
                  aria-label="Đóng thẻ gợi ý"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              {textNotification && (
                <p className="rounded-lg border border-border bg-background px-3 py-2 text-[13px] leading-relaxed text-secondary-foreground">
                  “{textNotification}”
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-border bg-secondary p-2.5">
                  <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
                    <Clock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Độ lệch Δt</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                    <MetricNumber
                      value={detourMinutes}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      prefix="+"
                      suffix=" phút"
                    />
                  </div>
                  <div className="font-mono text-[13px] tabular-nums text-muted-foreground">
                    +{selectedPoi.detour_seconds}s
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-secondary p-2.5">
                  <div className="flex items-center gap-1 text-[13px] text-muted-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Tổng tuyến</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                    {totalDistKm ? `${totalDistKm} km` : '2 chặng'}
                  </div>
                  <div className="text-[13px] text-emerald-400">Đích D bảo toàn</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-muted-foreground">Điểm tối ưu (Utility)</span>
                  <span className="font-mono font-semibold tabular-nums text-teal-300">
                    <MetricNumber
                      value={utilityScore}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      suffix=" / 100"
                    />
                  </span>
                </div>
                <Progress
                  value={Math.min(100, Math.max(0, utilityScore))}
                  aria-label="Điểm tối ưu Utility"
                >
                  <ProgressTrack className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                    <ProgressIndicator className="h-full bg-primary transition-all duration-300" />
                  </ProgressTrack>
                </Progress>
              </div>

              <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>Đã snap cổng vào vật lý (access_entry).</span>
              </div>

              {isRecommendationActive && onAcceptStop && (
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    onClick={onAcceptStop}
                    className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-teal-400"
                    aria-label="Chấp nhận ghé trạm này"
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    <span>Chấp nhận [Enter]</span>
                  </Button>

                  <Button
                    onClick={onDismiss}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-input bg-secondary px-4 text-[13px] font-medium text-foreground transition-colors hover:bg-accent"
                    aria-label="Bỏ qua gợi ý"
                  >
                    Bỏ qua
                  </Button>
                </div>
              )}

              {!isRecommendationActive && canCancelStop && onCancelStop && (
                <Button
                  onClick={onCancelStop}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-rose-500/45 bg-rose-500/15 px-3 text-[13px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25"
                >
                  <AlertTriangle className="mr-1.5 h-4 w-4 text-rose-400" aria-hidden="true" />
                  <span>Hủy điểm dừng · Về thẳng D [C]</span>
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
