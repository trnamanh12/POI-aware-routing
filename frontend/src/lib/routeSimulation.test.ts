import { describe, expect, test } from 'vitest';
import { computeBearing, getHaversineDist, type LatLngTuple } from '@/lib/geo';
import {
  DEFAULT_MAX_FRAME_DT_SEC,
  advanceDistanceM,
  buildPolylineProfile,
  clampFrameDtSec,
  computeHeadingSmoothingAlpha,
  findGeofenceHitDistanceM,
  interpolateHeadingDeg,
  samplePolylineAtDistance,
} from '@/lib/routeSimulation';

const HANOI_SEGMENT_A: LatLngTuple = [21.01, 105.82];
const HANOI_SEGMENT_B: LatLngTuple = [21.01, 105.83]; // due east (~1038m)
const HANOI_SEGMENT_C: LatLngTuple = [21.02, 105.83]; // due north (~1112m)

describe('routeSimulation kinematics', () => {
  test('builds cumulative Haversine distances and samples accurately across segments', () => {
    const coords: LatLngTuple[] = [HANOI_SEGMENT_A, HANOI_SEGMENT_B, HANOI_SEGMENT_C];
    const profile = buildPolylineProfile(coords);

    const seg1Dist = getHaversineDist(...HANOI_SEGMENT_A, ...HANOI_SEGMENT_B);
    const seg2Dist = getHaversineDist(...HANOI_SEGMENT_B, ...HANOI_SEGMENT_C);
    const expectedTotal = seg1Dist + seg2Dist;

    expect(profile.cumulativeDistancesM[0]).toBe(0);
    expect(profile.cumulativeDistancesM[1]).toBeCloseTo(seg1Dist, 6);
    expect(profile.cumulativeDistancesM[2]).toBeCloseTo(expectedTotal, 6);
    expect(profile.totalDistanceM).toBeCloseTo(expectedTotal, 6);

    const atStart = samplePolylineAtDistance(profile, 0);
    expect(atStart.position).toEqual(HANOI_SEGMENT_A);
    expect(atStart.progressPct).toBe(0);
    expect(atStart.distanceTraveledM).toBe(0);
    expect(atStart.remainingM).toBeCloseTo(expectedTotal, 6);
    expect(atStart.reachedEnd).toBe(false);
    expect(atStart.headingDeg).toBeCloseTo(
      computeBearing(...HANOI_SEGMENT_A, ...HANOI_SEGMENT_B),
      4
    );

    const midSeg1 = samplePolylineAtDistance(profile, seg1Dist * 0.5);
    expect(midSeg1.position[0]).toBeCloseTo(21.01, 6);
    expect(midSeg1.position[1]).toBeCloseTo(105.825, 6);
    expect(midSeg1.progressPct).toBeCloseTo(((seg1Dist * 0.5) / expectedTotal) * 100, 5);
    expect(midSeg1.remainingM).toBeCloseTo(expectedTotal - seg1Dist * 0.5, 6);
    expect(midSeg1.reachedEnd).toBe(false);

    const quarterSeg2 = samplePolylineAtDistance(profile, seg1Dist + seg2Dist * 0.25);
    expect(quarterSeg2.position[0]).toBeCloseTo(21.0125, 6);
    expect(quarterSeg2.position[1]).toBeCloseTo(105.83, 6);
    expect(quarterSeg2.headingDeg).toBeCloseTo(
      computeBearing(...HANOI_SEGMENT_B, ...HANOI_SEGMENT_C),
      4
    );

    const pastEnd = samplePolylineAtDistance(profile, expectedTotal + 500);
    expect(pastEnd.position).toEqual(HANOI_SEGMENT_C);
    expect(pastEnd.progressPct).toBe(100);
    expect(pastEnd.distanceTraveledM).toBeCloseTo(expectedTotal, 6);
    expect(pastEnd.remainingM).toBe(0);
    expect(pastEnd.reachedEnd).toBe(true);
  });

  test('handles duplicate zero-length vertices, empty paths, and single-vertex paths without NaN', () => {
    const dupCoords: LatLngTuple[] = [
      HANOI_SEGMENT_A,
      HANOI_SEGMENT_A,
      HANOI_SEGMENT_B,
      HANOI_SEGMENT_B,
      HANOI_SEGMENT_C,
    ];
    const profile = buildPolylineProfile(dupCoords);
    const seg1Dist = getHaversineDist(...HANOI_SEGMENT_A, ...HANOI_SEGMENT_B);

    const atStart = samplePolylineAtDistance(profile, 0);
    expect(Number.isFinite(atStart.position[0])).toBe(true);
    expect(Number.isFinite(atStart.headingDeg)).toBe(true);
    expect(atStart.headingDeg).toBeCloseTo(
      computeBearing(...HANOI_SEGMENT_A, ...HANOI_SEGMENT_B),
      4
    );

    const atDuplicateCorner = samplePolylineAtDistance(profile, seg1Dist);
    expect(atDuplicateCorner.position[0]).toBeCloseTo(HANOI_SEGMENT_B[0], 6);
    expect(atDuplicateCorner.position[1]).toBeCloseTo(HANOI_SEGMENT_B[1], 6);
    expect(atDuplicateCorner.headingDeg).toBeCloseTo(
      computeBearing(...HANOI_SEGMENT_B, ...HANOI_SEGMENT_C),
      4
    );

    const emptySample = samplePolylineAtDistance(buildPolylineProfile([]), 10, 45);
    expect(emptySample.reachedEnd).toBe(true);
    expect(emptySample.headingDeg).toBe(45);

    const singleSample = samplePolylineAtDistance(buildPolylineProfile([HANOI_SEGMENT_A]), 0, 120);
    expect(singleSample.position).toEqual(HANOI_SEGMENT_A);
    expect(singleSample.reachedEnd).toBe(true);
    expect(singleSample.headingDeg).toBe(120);
  });

  test('interpolates heading across the 359°/1° boundary along the shortest arc', () => {
    expect(interpolateHeadingDeg(359, 1, 0.5)).toBeCloseTo(0, 6);
    expect(interpolateHeadingDeg(1, 359, 0.5)).toBeCloseTo(0, 6);
    expect(interpolateHeadingDeg(350, 10, 0.25)).toBeCloseTo(355, 6);
    expect(interpolateHeadingDeg(10, 350, 0.25)).toBeCloseTo(5, 6);
    expect(interpolateHeadingDeg(350, 10, 0.75)).toBeCloseTo(5, 6);
    expect(interpolateHeadingDeg(-10, 370, 0.5)).toBeCloseTo(0, 6);

    const alpha60 = computeHeadingSmoothingAlpha(1 / 60, 12);
    const alpha30 = computeHeadingSmoothingAlpha(1 / 30, 12);
    expect(alpha60).toBeGreaterThan(0);
    expect(alpha60).toBeLessThan(alpha30);
    expect(alpha30).toBeLessThan(1);
  });

  test('scales travel distance by speedMps * simRate and clamps tab-backgrounding dt spikes', () => {
    const speedMps = 60 / 3.6; // 16.6667 m/s
    const totalDistanceM = 5000;

    expect(clampFrameDtSec(5.0)).toBe(DEFAULT_MAX_FRAME_DT_SEC);
    expect(clampFrameDtSec(-0.5)).toBe(0);
    expect(clampFrameDtSec(Number.NaN)).toBe(0);

    const dRate1 = advanceDistanceM(0, speedMps, 1, 0.05, totalDistanceM);
    const dRate5 = advanceDistanceM(0, speedMps, 5, 0.05, totalDistanceM);
    expect(dRate1).toBeCloseTo(speedMps * 1 * 0.05, 6);
    expect(dRate5).toBeCloseTo(dRate1 * 5, 6);

    // Tab backgrounded for 8 seconds must clamp to 0.1s (not 8s teleportation)
    const afterSpike = advanceDistanceM(100, speedMps, 2, 8.0, totalDistanceM, 0.1);
    expect(afterSpike).toBeCloseTo(100 + speedMps * 2 * 0.1, 6);

    // Clamps cleanly at totalDistanceM
    const atArrival = advanceDistanceM(4995, speedMps, 10, 0.1, totalDistanceM);
    expect(atArrival).toBe(totalDistanceM);
  });

  test('detects waypoint geofence intersection across a single fast frame without skipping', () => {
    const profile = buildPolylineProfile([HANOI_SEGMENT_A, HANOI_SEGMENT_B]);
    const midDist = profile.totalDistanceM * 0.5;
    const midCoord = samplePolylineAtDistance(profile, midDist).position;

    // Step jumps 120m across the midpoint; neither endpoint is within 40m of midCoord.
    const prevDist = midDist - 60;
    const nextDist = midDist + 60;
    const startPoint = samplePolylineAtDistance(profile, prevDist).position;
    const endPoint = samplePolylineAtDistance(profile, nextDist).position;
    expect(getHaversineDist(...startPoint, ...midCoord)).toBeGreaterThan(40);
    expect(getHaversineDist(...endPoint, ...midCoord)).toBeGreaterThan(40);

    const hitDist = findGeofenceHitDistanceM(
      profile,
      prevDist,
      nextDist,
      midCoord[0],
      midCoord[1],
      40
    );
    expect(hitDist).not.toBeNull();
    expect(hitDist!).toBeCloseTo(midDist, 1);

    // Offset 100m north of the road — outside 40m geofence
    const missDist = findGeofenceHitDistanceM(
      profile,
      prevDist,
      nextDist,
      midCoord[0] + 0.001,
      midCoord[1],
      40
    );
    expect(missDist).toBeNull();
  });
});
