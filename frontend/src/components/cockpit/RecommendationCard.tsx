import { AnimatePresence, motion } from 'framer-motion';
import { Clock, MapPin, Navigation, ShieldCheck, Star, X } from 'lucide-react';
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
  countdownSec,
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

  return (
    <AnimatePresence>
      {visible && selectedPoi && (
        <motion.div
          key={selectedPoi.place_id}
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="absolute right-4 bottom-4 z-20 w-80"
        >
          <Card className="gap-3 border-zinc-800 bg-zinc-950/95 py-3 shadow-2xl backdrop-blur-md ring-1 ring-emerald-500/30">
            <CardHeader className="flex flex-row items-start justify-between gap-2 px-3.5 pb-0">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Badge className="border-emerald-500/30 bg-emerald-500/15 text-[10px] font-semibold uppercase text-emerald-400">
                    <Navigation className="mr-1 h-2.5 w-2.5" />
                    {selectedPoi.arrived ? 'Đã tới trạm dừng' : 'Điểm dừng tối ưu'}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="border-amber-500/30 bg-amber-500/10 text-[10px] font-mono text-amber-300"
                  >
                    <Star className="mr-0.5 h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                    {selectedPoi.rating.toFixed(1)}
                  </Badge>
                </div>
                <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-zinc-100">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">{selectedPoi.name}</span>
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onDismiss}
                className="text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="Ẩn thẻ gợi ý"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </CardHeader>

            <CardContent className="space-y-2.5 px-3.5 text-xs">
              {textNotification && (
                <p className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-2 text-[11px] leading-relaxed italic text-zinc-300">
                  &ldquo;{textNotification}&rdquo;
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] text-zinc-400">
                    <Clock className="h-3 w-3 text-cyan-400" />
                    Độ lệch (Detour)
                  </span>
                  <span className="font-mono text-xs font-bold text-zinc-100">
                    +{detourMinutes} phút
                  </span>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5">
                  <span className="flex items-center gap-1 text-[10px] text-zinc-400">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    Tổng lộ trình
                  </span>
                  <span className="font-mono text-xs font-bold text-zinc-100">
                    {totalDistKm ? `${totalDistKm} km` : '2 chặng'}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-400">Utility Score</span>
                  <span className="font-mono font-bold text-blue-400">
                    {utilityScore.toFixed(1)} / 100
                  </span>
                </div>
                <Progress
                  value={Math.min(100, Math.max(0, utilityScore))}
                  className="h-1.5 bg-zinc-800 [&>[data-slot=progress-indicator]]:bg-emerald-500"
                />
              </div>

              {isRecommendationActive && onAcceptStop && (
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={onAcceptStop}
                    className="h-9 flex-1 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    ADD STOP{typeof countdownSec === 'number' ? ` (${countdownSec}s)` : ''}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onDismiss}
                    className="h-9 border-zinc-700 bg-zinc-900 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    Dismiss
                  </Button>
                </div>
              )}

              {!isRecommendationActive && canCancelStop && onCancelStop && (
                <div className="pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onCancelStop}
                    className="h-8 w-full border-rose-500/40 bg-rose-950/30 text-xs font-semibold text-rose-300 hover:bg-rose-900/50"
                  >
                    Cancel Stop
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
