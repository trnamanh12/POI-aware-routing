import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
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
  const detourMinutes = selectedPoi ? (selectedPoi.detour_seconds / 60).toFixed(1) : '0.0';
  const totalDistKm = navigationPlan
    ? (navigationPlan.total_distance_meters / 1000).toFixed(2)
    : null;

  // Driver shortcut keys: Enter to Accept, Escape to Dismiss, 'c' to Cancel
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
          className="absolute inset-x-3 top-14 z-30 sm:inset-x-auto sm:top-auto sm:right-3 sm:bottom-14 sm:w-[340px]"
          role="region"
          aria-label="Thẻ gợi ý điểm dừng tiện tuyến"
        >
          <div className="overflow-hidden rounded-xl border border-teal-500/40 bg-[#11151c]/98 shadow-2xl backdrop-blur-md">
            {/* 15-SECOND AUTO-DISMISS PROGRESS BAR */}
            {isRecommendationActive && (
              <div
                className="h-1 w-full bg-white/[0.08]"
                role="progressbar"
                aria-valuenow={countdownSec}
                aria-valuemin={0}
                aria-valuemax={15}
                aria-label={`Tự động ẩn sau ${countdownSec} giây`}
              >
                <div
                  className="h-full bg-teal-400 transition-all duration-1000 ease-linear"
                  style={{ width: `${countdownPercent}%` }}
                />
              </div>
            )}

            <div className="space-y-3 p-4">
              {/* Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-teal-500/30 bg-teal-500/15 px-2 py-0.5 text-[11px] font-medium text-teal-300">
                      <Navigation className="h-3 w-3" aria-hidden="true" />
                      {selectedPoi.arrived ? 'Đã đến trạm dừng' : 'Điểm dừng gợi ý'}
                    </span>

                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-amber-300">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                      {selectedPoi.rating.toFixed(1)}
                    </span>

                    {isRecommendationActive && (
                      <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-amber-300">
                        {countdownSec}s
                      </span>
                    )}
                  </div>

                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
                    <MapPin className="h-4 w-4 shrink-0 text-teal-400" aria-hidden="true" />
                    <span className="truncate">{selectedPoi.name}</span>
                  </h3>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={onDismiss}
                  className="h-7 w-7 shrink-0 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
                  title="Bỏ qua gợi ý (Esc)"
                  aria-label="Đóng thẻ gợi ý"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              {/* Assistant Message */}
              {textNotification && (
                <p className="rounded-lg border border-white/[0.08] bg-[#0b0e13] px-3 py-2 text-xs leading-relaxed text-slate-300">
                  “{textNotification}”
                </p>
              )}

              {/* Metrics */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-white/[0.08] bg-[#171c25] p-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                    <span>Độ lệch Δt</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-100">
                    +{detourMinutes} phút
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-400">
                    +{selectedPoi.detour_seconds}s
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.08] bg-[#171c25] p-2.5">
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Tổng tuyến</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-100">
                    {totalDistKm ? `${totalDistKm} km` : '2 chặng'}
                  </div>
                  <div className="text-[11px] text-emerald-400">Đích D bảo toàn</div>
                </div>
              </div>

              {/* Utility Score */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Điểm tối ưu (Utility)</span>
                  <span className="font-mono font-semibold tabular-nums text-teal-300">
                    {utilityScore.toFixed(1)} / 100
                  </span>
                </div>
                <Progress
                  value={Math.min(100, Math.max(0, utilityScore))}
                  className="h-1.5 bg-white/[0.08] [&>[data-slot=progress-indicator]]:bg-teal-400"
                />
              </div>

              {/* Access Gate Snapping Note */}
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>Đã snap cổng vào vật lý (access_entry).</span>
              </div>

              {/* Action Buttons (44px+ tap target) */}
              {isRecommendationActive && onAcceptStop && (
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    onClick={onAcceptStop}
                    className="min-h-[44px] flex-1 bg-teal-600 text-xs font-semibold text-white hover:bg-teal-500"
                    aria-label="Chấp nhận ghé trạm này"
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Chấp nhận ghé trạm [Enter]
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={onDismiss}
                    className="min-h-[44px] border-white/[0.12] bg-[#171c25] px-3.5 text-xs font-medium text-slate-200 hover:bg-[#1e2530]"
                    aria-label="Bỏ qua gợi ý"
                  >
                    Bỏ qua
                  </Button>
                </div>
              )}

              {!isRecommendationActive && canCancelStop && onCancelStop && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={onCancelStop}
                  className="min-h-[44px] w-full border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
                >
                  <AlertTriangle className="mr-1.5 h-4 w-4 text-rose-400" aria-hidden="true" />
                  Hủy điểm dừng · Về thẳng D [C]
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
