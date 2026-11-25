import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { LatLngTuple } from '@/lib/geo';
import { buildPolylineProfile, samplePolylineAtDistance } from '@/lib/routeSimulation';
import { useRouteSimulation, type UseRouteSimulationOptions } from '@/hooks/useRouteSimulation';

const ROUTE_L_SHAPE: LatLngTuple[] = [
  [21.01, 105.82],
  [21.01, 105.83], // ~1038m east
  [21.02, 105.83], // ~1112m north
];

interface RafController {
  step: (timestampMs: number) => void;
  pendingCount: () => number;
}

function installManualRaf(): RafController {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();

  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  });

  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    callbacks.delete(id);
  });

  return {
    step(timestampMs: number) {
      const batch = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of batch) {
        cb(timestampMs);
      }
    },
    pendingCount: () => callbacks.size,
  };
}

describe('useRouteSimulation', () => {
  let raf: RafController;

  beforeEach(() => {
    raf = installManualRaf();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('drives imperative onFramePose at 60fps while throttling React HUD re-renders to hudSyncHz', () => {
    const onFramePose = vi.fn();
    let renderCount = 0;

    const { result, rerender } = renderHook(
      (props: UseRouteSimulationOptions) => {
        renderCount += 1;
        return useRouteSimulation(props);
      },
      {
        initialProps: {
          isDriving: false,
          speedMps: 20, // 72 km/h
          simRate: 2,
          hudSyncHz: 10,
          onFramePose,
        } as UseRouteSimulationOptions,
      }
    );

    act(() => {
      result.current.loadPath(ROUTE_L_SHAPE);
    });

    const rendersBeforeDrive = renderCount;
    onFramePose.mockClear();

    rerender({
      isDriving: true,
      speedMps: 20,
      simRate: 2,
      hudSyncHz: 10,
      onFramePose,
    });

    // Simulate 1 full second at 60fps (61 frames: t=0..1000ms in 16.6667ms steps)
    const frameCount = 61;
    act(() => {
      for (let i = 0; i < frameCount; i++) {
        raf.step(i * (1000 / 60));
      }
    });

    // Imperative marker callback fires every animation frame
    expect(onFramePose).toHaveBeenCalledTimes(frameCount);

    // Distance traveled matches velocity * simRate * elapsed (20 m/s * 2x * 1s = 40m)
    expect(result.current.livePoseRef.current.distanceTraveledM).toBeCloseTo(40, 1);

    // React re-renders during 60fps driving stay well below frame rate (capped by 10Hz HUD sync)
    const rendersDuringDrive = renderCount - rendersBeforeDrive - 1; // subtract rerender({isDriving: true})
    expect(rendersDuringDrive).toBeLessThanOrEqual(11);
  });

  test('scales velocity immediately when speedMps or simRate changes and preserves continuity on pause/resume/reroute', () => {
    const onFramePose = vi.fn();

    const { result, rerender } = renderHook(
      (props: UseRouteSimulationOptions) => useRouteSimulation(props),
      {
        initialProps: {
          isDriving: true,
          speedMps: 10,
          simRate: 1,
          onFramePose,
        } as UseRouteSimulationOptions,
      }
    );

    act(() => {
      result.current.loadPath(ROUTE_L_SHAPE);
      raf.step(0);
      raf.step(50); // 0.05s * 10 m/s * 1x = 0.5m
    });
    expect(result.current.livePoseRef.current.distanceTraveledM).toBeCloseTo(0.5, 4);

    // Increase speed to 25 m/s and simRate to 4x mid-drive without restarting loop
    rerender({
      isDriving: true,
      speedMps: 25,
      simRate: 4,
      onFramePose,
    });

    act(() => {
      raf.step(100); // 0.05s * 25 m/s * 4x = 5.0m -> total 5.5m
    });
    expect(result.current.livePoseRef.current.distanceTraveledM).toBeCloseTo(5.5, 4);
    expect(result.current.livePoseRef.current.elapsedDriveSec).toBeCloseTo(0.1, 4);

    // Pause flushes exact live pose to React state
    act(() => {
      result.current.flushPoseToState();
    });
    rerender({
      isDriving: false,
      speedMps: 25,
      simRate: 4,
      onFramePose,
    });
    const pausedPos = result.current.carPosition;
    expect(pausedPos).toEqual(result.current.livePoseRef.current.position);
    expect(raf.pendingCount()).toBe(0);

    // Reroute resets distance along the new path while preserving elapsedDriveSec
    act(() => {
      result.current.loadPath(
        [
          [21.01, 105.825],
          [21.02, 105.835],
        ],
        { resetElapsed: false, preserveHeading: true }
      );
    });
    expect(result.current.livePoseRef.current.distanceTraveledM).toBe(0);
    expect(result.current.livePoseRef.current.elapsedDriveSec).toBeCloseTo(0.1, 4);

    // Full reset clears elapsedDriveSec back to 0
    act(() => {
      result.current.loadPath(ROUTE_L_SHAPE, { resetElapsed: true });
    });
    expect(result.current.livePoseRef.current.elapsedDriveSec).toBe(0);
    expect(result.current.progressPct).toBe(0);
  });

  test('clamps tab-backgrounding dt spikes and catches waypoint geofence without skipping', () => {
    const profile = buildPolylineProfile(ROUTE_L_SHAPE);
    // Place waypoint at 37m with a tight 10m radius:
    // - At d=0: 37m away (outside)
    // - After a 10s tab-backgrounding spike clamped to 0.1s (25m step -> d=25m): 12m away (still outside, did NOT teleport past 37m!)
    // - On the next 0.1s step (d=25m -> d=50m): endpoints are 12m and 13m away (both outside 10m),
    //   yet swept segment geofence catches the exact crossing at 37m.
    const waypointDist = 37;
    const waypointCoord = samplePolylineAtDistance(profile, waypointDist).position;

    const onWaypointReached = vi.fn();
    const onDestinationReached = vi.fn();

    const { result } = renderHook(
      (props: UseRouteSimulationOptions) => useRouteSimulation(props),
      {
        initialProps: {
          isDriving: true,
          speedMps: 25,
          simRate: 10, // 250 m/s effective -> 25m per 0.1s clamped frame
          maxFrameDtSec: 0.1,
          waypointTarget: {
            latitude: waypointCoord[0],
            longitude: waypointCoord[1],
            radiusM: 10,
          },
          onWaypointReached,
          onDestinationReached,
        } satisfies UseRouteSimulationOptions,
      }
    );

    act(() => {
      result.current.loadPath(ROUTE_L_SHAPE);
      raf.step(0);
      // Tab backgrounded for 10 full seconds; dt clamps to 0.1s (25m, not 2500m)
      raf.step(10_000);
    });

    expect(onWaypointReached).not.toHaveBeenCalled();
    expect(onDestinationReached).not.toHaveBeenCalled();
    expect(result.current.livePoseRef.current.elapsedDriveSec).toBeCloseTo(0.1, 6);
    expect(result.current.livePoseRef.current.distanceTraveledM).toBeCloseTo(25, 4);

    act(() => {
      // Next 0.1s frame steps 25m -> 50m, sweeping straight across the 37m waypoint
      raf.step(10_100);
    });

    expect(onWaypointReached).toHaveBeenCalledTimes(1);
    expect(onDestinationReached).not.toHaveBeenCalled();
    expect(result.current.livePoseRef.current.elapsedDriveSec).toBeCloseTo(0.2, 6);
    expect(result.current.livePoseRef.current.distanceTraveledM).toBeCloseTo(waypointDist, 1);
    expect(raf.pendingCount()).toBe(0);
  });

  test('fires onDestinationReached and stops rAF loop at end of route', () => {
    const shortRoute: LatLngTuple[] = [
      [21.01, 105.82],
      [21.01, 105.8205], // ~52m east
    ];
    const onDestinationReached = vi.fn();

    const { result } = renderHook(
      (props: UseRouteSimulationOptions) => useRouteSimulation(props),
      {
        initialProps: {
          isDriving: true,
          speedMps: 30,
          simRate: 10, // 300 m/s effective -> 30m per 0.1s clamped frame
          maxFrameDtSec: 0.1,
          onDestinationReached,
        } satisfies UseRouteSimulationOptions,
      }
    );

    act(() => {
      result.current.loadPath(shortRoute);
      raf.step(0);
      raf.step(100); // 30m
      raf.step(200); // 60m -> clamped to ~52m end of route
    });

    expect(onDestinationReached).toHaveBeenCalledTimes(1);
    expect(result.current.progressPct).toBe(100);
    expect(result.current.livePoseRef.current.reachedEnd).toBe(true);
    expect(result.current.carPosition).toEqual(shortRoute[1]);
    expect(raf.pendingCount()).toBe(0);
  });
});
