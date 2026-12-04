import { useCallback, useState } from 'react';
import { RecommendationCard } from '@/components/cockpit/RecommendationCard';
import { NavigationMap } from '@/components/map/NavigationMap';
import { PROTO_EDGES, PROTO_POIS, usePrototypeWorkbenchState } from './mockData';
import { ProtoCommandDialog, ProtoMapStateOverlays } from './ProtoOverlays';
import { ProtoPicker } from './ProtoPicker';
import { VariantHorizontalDock } from './VariantHorizontalDock';
import { VariantSplitClean } from './VariantSplitClean';
import { VariantUnifiedRail } from './VariantUnifiedRail';

const VARIANTS = [
  { id: 'split-clean', label: 'Split-Clean' },
  { id: 'unified-rail', label: 'Unified-Rail' },
  { id: 'horizontal-dock', label: 'Horizontal-Dock' },
] as const;

export type WorkbenchState = ReturnType<typeof usePrototypeWorkbenchState>;

function readInitialVariantIndex(): number {
  if (typeof window === 'undefined') return 0;
  const requested = parseInt(new URLSearchParams(window.location.search).get('v') ?? '', 10);
  return requested >= 1 && requested <= VARIANTS.length ? requested - 1 : 0;
}

export function CockpitPrototypeHarness() {
  const [activeIndex, setActiveIndex] = useState<number>(readInitialVariantIndex);
  const [replayNonce, setReplayNonce] = useState<number>(0);
  const state = usePrototypeWorkbenchState();

  const handleSelect = useCallback((index: number) => {
    if (index < 0 || index >= VARIANTS.length) return;
    setActiveIndex(index);
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(index + 1));
    window.history.replaceState(null, '', url);
  }, []);

  const handleReplay = useCallback(() => {
    setReplayNonce((n) => n + 1);
  }, []);

  const handleCommand = (id: string) => {
    state.setCommandOpen(false);
    if (id === 'toggle-drive') state.setIsDriving((v) => !v);
    else if (id === 'pick-map') state.setClickPickState((c) => (c ? null : 'start'));
    else if (id === 'export-json') state.exportTestCase();
    else state.triggerQuery(id);
  };

  const mapPaddingClass = state.inCabinFocus
    ? activeIndex === 0
      ? 'pt-12'
      : activeIndex === 2
        ? 'pt-14'
        : ''
    : activeIndex === 0
      ? 'pt-12 pl-[348px] pr-[312px]'
      : activeIndex === 1
        ? 'pl-[376px]'
        : 'pt-14';

  const mountKey = `${VARIANTS[activeIndex].id}-${replayNonce}`;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-background text-foreground">
      {/* Single Persistent NavigationMap instance — never unmounts across variant switches */}
      <div className={`absolute inset-0 ${mapPaddingClass}`}>
        <div className="relative h-full w-full">
          <NavigationMap
            edges={PROTO_EDGES}
            pois={PROTO_POIS}
            startCoord={state.startCoord}
            destCoord={state.destCoord}
            snappedStart={state.snappedStart}
            snappedDest={state.snappedDest}
            initialRoute={state.initialRoute}
            leg1Route={state.leg1Route}
            leg2Route={state.leg2Route}
            carPosition={state.carPosition}
            carHeading={state.carHeading}
            speedMps={state.speedKmh / 3.6}
            progressPct={state.progressPct}
            selectedPoi={state.selectedPoi}
            clickPickState={state.clickPickState}
            onMapClickPick={state.handleMapClickPick}
          />
          <ProtoMapStateOverlays
            simMode={state.simMode}
            outOfCoverage={state.outOfCoverage}
            onRecoverDefault={state.resetTrip}
          />
          <RecommendationCard
            selectedPoi={state.pendingPoi ?? state.selectedPoi}
            navigationPlan={state.activePlan}
            textNotification={state.ttsMessage}
            visible={Boolean(state.pendingPoi || state.selectedPoi)}
            isRecommendationActive={Boolean(state.pendingPoi)}
            countdownSec={state.pendingPoi ? state.countdownSec : undefined}
            canCancelStop={!state.pendingPoi && Boolean(state.selectedPoi)}
            onAcceptStop={state.acceptPendingPoi}
            onCancelStop={state.cancelSelectedPoi}
            onDismiss={() => state.setPendingPoi(null)}
          />
        </div>
      </div>

      <ProtoPicker
        variants={VARIANTS}
        activeIndex={activeIndex}
        onSelect={handleSelect}
        onReplay={handleReplay}
        position="top"
      />

      {activeIndex === 0 && <VariantSplitClean key={mountKey} state={state} />}
      {activeIndex === 1 && <VariantUnifiedRail key={mountKey} state={state} />}
      {activeIndex === 2 && <VariantHorizontalDock key={mountKey} state={state} />}

      <ProtoCommandDialog
        open={state.commandOpen}
        onOpenChange={state.setCommandOpen}
        onAction={handleCommand}
      />
    </div>
  );
}
