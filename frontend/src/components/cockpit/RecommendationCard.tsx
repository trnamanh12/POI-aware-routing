import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  MapPin,
  Navigation,
  ShieldCheck,
  Star,
  X,
  CheckCircle2,
  AlertTriangle,
  CornerDownRight,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
          initial={{ opacity: 0, y: 32, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.95 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="absolute right-4 bottom-4 z-30 w-88 max-w-[calc(100vw-2rem)]"
          role="region"
          aria-label="Thẻ gợi ý điểm dừng tiện tuyến"
        >
          <Card className="overflow-hidden border border-emerald-500/40 bg-zinc-950/95 shadow-2xl backdrop-blur-xl ring-1 ring-emerald-500/30">
            {/* 15-SECOND AUTO-DISMISS PROGRESS BAR (T-06 ASIL-B) */}
            {isRecommendationActive && (
              <div
                className="h-1.5 w-full bg-zinc-800"
                role="progressbar"
                aria-valuenow={countdownSec}
                aria-valuemin={0}
                aria-valuemax={15}
                aria-label={`Tự động ẩn sau ${countdownSec} giây`}
              >
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-amber-400 transition-all duration-1000 ease-linear"
                  style={{ width: `${countdownPercent}%` }}
                />
              </div>
            )}

            <CardHeader className="flex flex-row items-start justify-between gap-2 px-4 pt-3.5 pb-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge className="border-emerald-500/30 bg-emerald-500/20 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <Navigation className="mr-1 h-3 w-3" aria-hidden="true" />
                    {selectedPoi.arrived ? 'ĐÃ ĐẾN TRẠM DỪNG' : 'ĐIỂM DỪNG TIỆN TUYẾN'}
                  </Badge>

                  <Badge
                    variant="outline"
                    className="border-amber-500/40 bg-amber-500/10 text-[10px] font-mono font-bold text-amber-300"
                  >
                    <Star className="mr-1 h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {selectedPoi.rating.toFixed(1)} / 5.0
                  </Badge>

                  {isRecommendationActive && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-400">
                      ⏱ {countdownSec}s
                    </span>
                  )}
                </div>

                <CardTitle className="flex items-center gap-1.5 text-base font-extrabold text-zinc-100">
                  <MapPin className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span className="truncate">{selectedPoi.name}</span>
                </CardTitle>
              </div>

              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onDismiss}
                className="h-7 w-7 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="Bỏ qua gợi ý (Esc)"
                aria-label="Đóng thẻ gợi ý"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardHeader>

            <CardContent className="space-y-3 px-4 pb-4 text-xs">
              {/* ACOUSTIC ASSISTANT CALLOUT */}
              {textNotification && (
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-2.5 text-[11px] leading-relaxed text-zinc-300">
                  <span className="font-semibold text-cyan-300">Trợ lý dẫn đường: </span>
                  <span className="italic">&ldquo;{textNotification}&rdquo;</span>
                </div>
              )}

              {/* DETOUR METRICS GRID */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-medium text-zinc-400">
                    <Clock className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                    <span>Thời Gian Detour (Δt)</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-black text-cyan-300">
                    +{detourMinutes} phút
                  </div>
                  <div className="text-[9px] text-zinc-500">
                    ({selectedPoi.detour_seconds}s lệch tuyến)
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
                  <div className="flex items-center gap-1 text-[10px] font-medium text-zinc-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Lộ Trình Đích Cuối</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-black text-emerald-300">
                    {totalDistKm ? `${totalDistKm} km` : '2 Chặng'}
                  </div>
                  <div className="text-[9px] text-zinc-500">Bảo toàn điểm đích D (INV-1)</div>
                </div>
              </div>

              {/* UTILITY SCORE PROGRESS */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-400">Chỉ số tối ưu đa mục tiêu (Utility):</span>
                  <span className="font-mono font-black text-cyan-400">
                    {utilityScore.toFixed(1)} / 100
                  </span>
                </div>
                <Progress
                  value={Math.min(100, Math.max(0, utilityScore))}
                  className="h-2 bg-zinc-800 [&>[data-slot=progress-indicator]]:bg-gradient-to-r [&>[data-slot=progress-indicator]]:from-cyan-500 [&>[data-slot=progress-indicator]]:to-emerald-500"
                />
              </div>

              {/* PHYSICAL GATE SNAPPING ASSURANCE (INV-2) */}
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-2.5 py-1.5 text-[10px] text-zinc-400">
                <CornerDownRight className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>
                  Đã snap vào cổng vào vật lý (access_entry), không snap tâm khu đất.
                </span>
              </div>

              {/* IN-CABIN PRIMARY ACTION BUTTONS (48px+ TOUCH TARGET) */}
              {isRecommendationActive && onAcceptStop && (
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    onClick={onAcceptStop}
                    className="min-h-[48px] flex-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-emerald-600/30 hover:from-emerald-500 hover:to-teal-500"
                    aria-label="Chấp nhận ghé trạm này"
                  >
                    <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    CHẤP NHẬN GHÉ TRẠM [Enter]
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={onDismiss}
                    className="min-h-[48px] border-zinc-700 bg-zinc-900 px-4 text-xs font-bold text-zinc-300 hover:bg-zinc-800 hover:text-white"
                    aria-label="Bỏ qua gợi ý"
                  >
                    Bỏ Qua [Esc]
                  </Button>
                </div>
              )}

              {/* CANCEL STOP BUTTON WHEN NAVIGATING_LEG_1 */}
              {!isRecommendationActive && canCancelStop && onCancelStop && (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onCancelStop}
                    className="min-h-[44px] w-full border-rose-500/50 bg-rose-950/40 text-xs font-bold uppercase tracking-wider text-rose-300 shadow hover:bg-rose-900/60 hover:text-white"
                  >
                    <AlertTriangle className="mr-1.5 h-4 w-4 text-rose-400" aria-hidden="true" />
                    HỦY ĐIỂM DỪNG (REROUTE VỀ ĐÍCH D) [C]
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
