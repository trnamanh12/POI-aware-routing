import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLngTuple } from '@/lib/geo';
import {
  DEFAULT_HEADING_DEG,
  DEFAULT_HUD_SYNC_HZ,
  DEFAULT_MAX_FRAME_DT_SEC,
  advanceDistanceM,
  buildPolylineProfile,
  clampFrameDtSec,
  computeHeadingSmoothingAlpha,
  findGeofenceHitDistanceM,
  interpolateHeadingDeg,
  samplePolylineAtDistance,
  type PolylineProfile,
} from '@/lib/routeSimulation';

export interface LiveVehiclePose {
  position: LatLngTuple | null;
  headingDeg: number;
  progressPct: number;
  distanceTraveledM: number;
  remainingM: number;
  reachedEnd: boolean;
  elapsedDriveSec: number;
}

export interface VehicleFramePose {
  position: LatLngTuple;
  headingDeg: number;
  speedMps: number;
}

export interface WaypointGeofenceTarget {
  latitude: number;
  longitude: number;
  radiusM?: number;
}

export interface LoadPathOptions {
  resetElapsed?: boolean;
  preserveHeading?: boolean;
}

export interface UseRouteSimulationOptions {
  isDriving: boolean;
  speedMps: number;
  simRate: number;
  waypointTarget?: WaypointGeofenceTarget | null;
  maxFrameDtSec?: number;
  hudSyncHz?: number;
  onFramePose?: (pose: VehicleFramePose) => void;
  onWaypointReached?: (pose: LiveVehiclePose) => void;
  onDestinationReached?: (pose: LiveVehiclePose) => void;
}

const EMPTY_PROFILE: PolylineProfile = buildPolylineProfile([]);

const INITIAL_POSE: LiveVehiclePose = {
  position: null,
  headingDeg: DEFAULT_HEADING_DEG,
  progressPct: 0,
  distanceTraveledM: 0,
  remainingM: 0,
  reachedEnd: false,
  elapsedDriveSec: 0,
};

export function useRouteSimulation({
  isDriving,
  speedMps,
  simRate,
  waypointTarget = null,
  maxFrameDtSec = DEFAULT_MAX_FRAME_DT_SEC,
  hudSyncHz = DEFAULT_HUD_SYNC_HZ,
  onFramePose,
  onWaypointReached,
  onDestinationReached,
}: UseRouteSimulationOptions) {
  const [activePath, setActivePath] = useState<LatLngTuple[]>([]);
  const [carPosition, setCarPosition] = useState<LatLngTuple | null>(null);
  const [carHeading, setCarHeading] = useState<number>(DEFAULT_HEADING_DEG);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [hasMoved, setHasMoved] = useState<boolean>(false);

  const profileRef = useRef<PolylineProfile>(EMPTY_PROFILE);
  const distanceTraveledMRef = useRef<number>(0);
  const elapsedDriveSecRef = useRef<number>(0);
  const livePoseRef = useRef<LiveVehiclePose>(INITIAL_POSE);

  const speedMpsRef = useRef<number>(speedMps);
  const simRateRef = useRef<number>(simRate);
  const waypointTargetRef = useRef<WaypointGeofenceTarget | null>(waypointTarget);
  const onFramePoseRef = useRef(onFramePose);
  const onWaypointReachedRef = useRef(onWaypointReached);
  const onDestinationReachedRef = useRef(onDestinationReached);

  const lastHudHeadingRef = useRef<number>(Math.round(DEFAULT_HEADING_DEG));
  const lastHudProgressRef = useRef<number>(0);
  const hasMovedRef = useRef<boolean>(false);

  useEffect(() => {
    speedMpsRef.current = speedMps;
  }, [speedMps]);

  useEffect(() => {
    simRateRef.current = simRate;
  }, [simRate]);

  useEffect(() => {
    waypointTargetRef.current = waypointTarget;
  }, [waypointTarget]);

  useEffect(() => {
    onFramePoseRef.current = onFramePose;
  }, [onFramePose]);

  useEffect(() => {
    onWaypointReachedRef.current = onWaypointReached;
  }, [onWaypointReached]);

  useEffect(() => {
    onDestinationReachedRef.current = onDestinationReached;
  }, [onDestinationReached]);

  const syncHudMetrics = useCallback((pose: LiveVehiclePose) => {
    const roundedHeading = ((Math.round(pose.headingDeg) % 360) + 360) % 360;
    const roundedProgress = Math.round(pose.progressPct);

    if (lastHudHeadingRef.current !== roundedHeading) {
      lastHudHeadingRef.current = roundedHeading;
      setCarHeading(roundedHeading);
    }
    if (lastHudProgressRef.current !== roundedProgress) {
      lastHudProgressRef.current = roundedProgress;
      setProgressPct(roundedProgress);
    }
    const moved = pose.distanceTraveledM > 0 || pose.elapsedDriveSec > 0;
    if (hasMovedRef.current !== moved) {
      hasMovedRef.current = moved;
      setHasMoved(moved);
    }
  }, []);

  const syncFullPoseToState = useCallback((pose: LiveVehiclePose) => {
    const roundedHeading = ((Math.round(pose.headingDeg) % 360) + 360) % 360;
    const roundedProgress = Math.round(pose.progressPct);
    const moved = pose.distanceTraveledM > 0 || pose.elapsedDriveSec > 0;

    lastHudHeadingRef.current = roundedHeading;
    lastHudProgressRef.current = roundedProgress;
    hasMovedRef.current = moved;

    setCarPosition(pose.position);
    setCarHeading(pose.headingDeg);
    setProgressPct(roundedProgress);
    setHasMoved(moved);
  }, []);

  const loadPath = useCallback(
    (coords: LatLngTuple[], options: LoadPathOptions = {}) => {
      const { resetElapsed = true, preserveHeading = false } = options;
      const profile = buildPolylineProfile(coords);
      profileRef.current = profile;
      distanceTraveledMRef.current = 0;

      if (resetElapsed) {
        elapsedDriveSecRef.current = 0;
      }

      setActivePath(coords);

      if (profile.coords.length === 0) {
        const emptyPose: LiveVehiclePose = {
          position: null,
          headingDeg: DEFAULT_HEADING_DEG,
          progressPct: 0,
          distanceTraveledM: 0,
          remainingM: 0,
          reachedEnd: false,
          elapsedDriveSec: elapsedDriveSecRef.current,
        };
        livePoseRef.current = emptyPose;
        syncFullPoseToState(emptyPose);
        return;
      }

      const fallbackHeading = preserveHeading ? livePoseRef.current.headingDeg : DEFAULT_HEADING_DEG;
      const initialSample = samplePolylineAtDistance(profile, 0, fallbackHeading);
      const nextHeading = preserveHeading ? livePoseRef.current.headingDeg : initialSample.headingDeg;
      const nextPose: LiveVehiclePose = {
        ...initialSample,
        headingDeg: nextHeading,
        elapsedDriveSec: elapsedDriveSecRef.current,
      };
      livePoseRef.current = nextPose;

      onFramePoseRef.current?.({
        position: initialSample.position,
        headingDeg: nextHeading,
        speedMps: speedMpsRef.current,
      });
      syncFullPoseToState(nextPose);
    },
    [syncFullPoseToState]
  );

  const restartCurrentPath = useCallback(() => {
    const profile = profileRef.current;
    distanceTraveledMRef.current = 0;
    elapsedDriveSecRef.current = 0;
    if (profile.coords.length === 0) return;

    const initialSample = samplePolylineAtDistance(profile, 0, DEFAULT_HEADING_DEG);
    const nextPose: LiveVehiclePose = {
      ...initialSample,
      elapsedDriveSec: 0,
    };
    livePoseRef.current = nextPose;
    onFramePoseRef.current?.({
      position: initialSample.position,
      headingDeg: initialSample.headingDeg,
      speedMps: speedMpsRef.current,
    });
    syncFullPoseToState(nextPose);
  }, [syncFullPoseToState]);

  const flushPoseToState = useCallback(() => {
    syncFullPoseToState(livePoseRef.current);
  }, [syncFullPoseToState]);

  useEffect(() => {
    if (!isDriving) return;

    let rafId = 0;
    let lastFrameMs: number | null = null;
    let lastHudSyncMs: number | null = null;
    let cancelled = false;

    const hudIntervalMs = hudSyncHz > 0 ? 1000 / hudSyncHz : 0;

    const step = (nowMs: number) => {
      if (cancelled) return;

      const profile = profileRef.current;
      if (profile.coords.length < 2 || profile.totalDistanceM <= 0) {
        const endPose: LiveVehiclePose = {
          ...samplePolylineAtDistance(profile, profile.totalDistanceM, livePoseRef.current.headingDeg),
          position: profile.coords.length > 0 ? profile.coords[profile.coords.length - 1] : null,
          reachedEnd: true,
          elapsedDriveSec: elapsedDriveSecRef.current,
        };
        livePoseRef.current = endPose;
        syncFullPoseToState(endPose);
        onDestinationReachedRef.current?.(endPose);
        return;
      }

      const rawDtSec = lastFrameMs === null ? 0 : (nowMs - lastFrameMs) / 1000;
      lastFrameMs = nowMs;
      const dtSec = clampFrameDtSec(rawDtSec, maxFrameDtSec);

      const prevDistanceM = distanceTraveledMRef.current;
      const currentSpeedMps = speedMpsRef.current;
      const currentSimRate = simRateRef.current;

      const nextDistanceM = advanceDistanceM(
        prevDistanceM,
        currentSpeedMps,
        currentSimRate,
        dtSec,
        profile.totalDistanceM,
        maxFrameDtSec
      );

      elapsedDriveSecRef.current += dtSec;

      const waypoint = waypointTargetRef.current;
      if (waypoint) {
        const hitDistanceM = findGeofenceHitDistanceM(
          profile,
          prevDistanceM,
          nextDistanceM,
          waypoint.latitude,
          waypoint.longitude,
          waypoint.radiusM ?? 40.0
        );

        if (hitDistanceM !== null) {
          distanceTraveledMRef.current = hitDistanceM;
          const hitSample = samplePolylineAtDistance(
            profile,
            hitDistanceM,
            livePoseRef.current.headingDeg
          );
          const alpha = computeHeadingSmoothingAlpha(dtSec);
          const smoothedHeading =
            dtSec > 0
              ? interpolateHeadingDeg(livePoseRef.current.headingDeg, hitSample.headingDeg, alpha)
              : hitSample.headingDeg;
          const hitPose: LiveVehiclePose = {
            ...hitSample,
            headingDeg: smoothedHeading,
            elapsedDriveSec: elapsedDriveSecRef.current,
          };
          livePoseRef.current = hitPose;

          onFramePoseRef.current?.({
            position: hitSample.position,
            headingDeg: smoothedHeading,
            speedMps: currentSpeedMps,
          });
          syncFullPoseToState(hitPose);
          onWaypointReachedRef.current?.(hitPose);
          return;
        }
      }

      distanceTraveledMRef.current = nextDistanceM;
      const sample = samplePolylineAtDistance(
        profile,
        nextDistanceM,
        livePoseRef.current.headingDeg
      );

      const alpha = computeHeadingSmoothingAlpha(dtSec);
      const smoothedHeading =
        dtSec > 0
          ? interpolateHeadingDeg(livePoseRef.current.headingDeg, sample.headingDeg, alpha)
          : livePoseRef.current.headingDeg;

      const nextPose: LiveVehiclePose = {
        ...sample,
        headingDeg: smoothedHeading,
        elapsedDriveSec: elapsedDriveSecRef.current,
      };
      livePoseRef.current = nextPose;

      onFramePoseRef.current?.({
        position: sample.position,
        headingDeg: smoothedHeading,
        speedMps: currentSpeedMps,
      });

      if (sample.reachedEnd) {
        syncFullPoseToState(nextPose);
        onDestinationReachedRef.current?.(nextPose);
        return;
      }

      if (lastHudSyncMs === null || nowMs - lastHudSyncMs >= hudIntervalMs) {
        lastHudSyncMs = nowMs;
        syncHudMetrics(nextPose);
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isDriving, maxFrameDtSec, hudSyncHz, syncHudMetrics, syncFullPoseToState]);

  return {
    activePath,
    carPosition,
    carHeading,
    progressPct,
    hasMoved,
    livePoseRef,
    loadPath,
    restartCurrentPath,
    flushPoseToState,
  };
}
