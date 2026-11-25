import { computeBearing, getHaversineDist, type LatLngTuple } from '@/lib/geo';

export const DEFAULT_MAX_FRAME_DT_SEC = 0.1;
export const DEFAULT_HUD_SYNC_HZ = 10;
export const DEFAULT_TELEMETRY_EMIT_HZ = 1;
export const DEFAULT_HEADING_DEG = 80.0;
export const DEFAULT_HEADING_RESPONSE_RATE = 12;

export interface PolylineProfile {
  readonly coords: readonly LatLngTuple[];
  readonly cumulativeDistancesM: readonly number[];
  readonly segmentBearingsDeg: readonly number[];
  readonly totalDistanceM: number;
}

export interface PolylineSample {
  position: LatLngTuple;
  headingDeg: number;
  progressPct: number;
  distanceTraveledM: number;
  remainingM: number;
  reachedEnd: boolean;
}

export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

export function clampFrameDtSec(
  dtSec: number,
  maxFrameDtSec: number = DEFAULT_MAX_FRAME_DT_SEC
): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return 0;
  const maxDt = Number.isFinite(maxFrameDtSec) && maxFrameDtSec > 0 ? maxFrameDtSec : DEFAULT_MAX_FRAME_DT_SEC;
  return Math.min(dtSec, maxDt);
}

export function advanceDistanceM(
  currentDistanceM: number,
  speedMps: number,
  simRate: number,
  dtSec: number,
  totalDistanceM: number,
  maxFrameDtSec: number = DEFAULT_MAX_FRAME_DT_SEC
): number {
  const safeTotal = Number.isFinite(totalDistanceM) && totalDistanceM > 0 ? totalDistanceM : 0;
  const safeCurrent = Number.isFinite(currentDistanceM) ? Math.max(0, currentDistanceM) : 0;
  if (safeTotal === 0) return 0;

  const clampedDt = clampFrameDtSec(dtSec, maxFrameDtSec);
  const safeSpeed = Number.isFinite(speedMps) && speedMps > 0 ? speedMps : 0;
  const safeRate = Number.isFinite(simRate) && simRate > 0 ? simRate : 0;

  return Math.min(safeTotal, safeCurrent + safeSpeed * safeRate * clampedDt);
}

export function interpolateHeadingDeg(prevDeg: number, targetDeg: number, alpha: number): number {
  const prev = normalizeAngleDeg(prevDeg);
  const target = normalizeAngleDeg(targetDeg);
  const clampedAlpha = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;

  const delta = ((target - prev + 540) % 360) - 180;
  return normalizeAngleDeg(prev + delta * clampedAlpha);
}

export function computeHeadingSmoothingAlpha(
  dtSec: number,
  responseRatePerSec: number = DEFAULT_HEADING_RESPONSE_RATE
): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return 0;
  if (!Number.isFinite(responseRatePerSec) || responseRatePerSec <= 0) return 1;
  return 1 - Math.exp(-responseRatePerSec * dtSec);
}

export function buildPolylineProfile(coords: readonly LatLngTuple[]): PolylineProfile {
  const n = coords.length;
  if (n === 0) {
    return {
      coords: [],
      cumulativeDistancesM: [],
      segmentBearingsDeg: [],
      totalDistanceM: 0,
    };
  }

  const copiedCoords: LatLngTuple[] = coords.map(([lat, lng]) => [lat, lng]);
  if (n === 1) {
    return {
      coords: copiedCoords,
      cumulativeDistancesM: [0],
      segmentBearingsDeg: [],
      totalDistanceM: 0,
    };
  }

  const cumulativeDistancesM = new Array<number>(n);
  const segmentBearingsDeg = new Array<number>(n - 1);
  const hasBearing = new Array<boolean>(n - 1).fill(false);

  cumulativeDistancesM[0] = 0;
  let runningDist = 0;
  let lastValidBearing: number | null = null;

  for (let i = 0; i < n - 1; i++) {
    const [lat1, lon1] = copiedCoords[i];
    const [lat2, lon2] = copiedCoords[i + 1];
    const segDist = getHaversineDist(lat1, lon1, lat2, lon2);
    runningDist += segDist;
    cumulativeDistancesM[i + 1] = runningDist;

    if (segDist > 0) {
      const bearing = normalizeAngleDeg(computeBearing(lat1, lon1, lat2, lon2));
      segmentBearingsDeg[i] = bearing;
      hasBearing[i] = true;
      lastValidBearing = bearing;
    } else if (lastValidBearing !== null) {
      segmentBearingsDeg[i] = lastValidBearing;
      hasBearing[i] = true;
    } else {
      segmentBearingsDeg[i] = 0;
    }
  }

  // Backfill any leading zero-length segments with the first valid downstream bearing.
  let nextValidBearing: number | null = null;
  for (let i = n - 2; i >= 0; i--) {
    if (hasBearing[i]) {
      nextValidBearing = segmentBearingsDeg[i];
    } else if (nextValidBearing !== null) {
      segmentBearingsDeg[i] = nextValidBearing;
    }
  }

  return {
    coords: copiedCoords,
    cumulativeDistancesM,
    segmentBearingsDeg,
    totalDistanceM: runningDist,
  };
}

/**
 * Returns the first index `idx` in `[0, cumulativeDistancesM.length - 1]`
 * with `cumulativeDistancesM[idx] > distanceM`, or `cumulativeDistancesM.length`
 * if no such index exists.
 */
function findUpperBoundIndex(cumulativeDistancesM: readonly number[], distanceM: number): number {
  let lo = 0;
  let hi = cumulativeDistancesM.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cumulativeDistancesM[mid] <= distanceM) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export function samplePolylineAtDistance(
  profile: PolylineProfile,
  distanceM: number,
  fallbackHeadingDeg: number = DEFAULT_HEADING_DEG
): PolylineSample {
  const n = profile.coords.length;
  const normalizedFallback = normalizeAngleDeg(fallbackHeadingDeg);

  if (n === 0) {
    return {
      position: [0, 0],
      headingDeg: normalizedFallback,
      progressPct: 0,
      distanceTraveledM: 0,
      remainingM: 0,
      reachedEnd: true,
    };
  }

  if (n === 1 || profile.totalDistanceM <= 0) {
    const [lat, lng] = profile.coords[n - 1];
    return {
      position: [lat, lng],
      headingDeg: normalizedFallback,
      progressPct: 100,
      distanceTraveledM: 0,
      remainingM: 0,
      reachedEnd: true,
    };
  }

  const total = profile.totalDistanceM;
  const safeDist = Number.isFinite(distanceM) ? distanceM : 0;

  if (safeDist >= total) {
    const [lat, lng] = profile.coords[n - 1];
    const lastBearing = profile.segmentBearingsDeg[n - 2] ?? normalizedFallback;
    return {
      position: [lat, lng],
      headingDeg: lastBearing,
      progressPct: 100,
      distanceTraveledM: total,
      remainingM: 0,
      reachedEnd: true,
    };
  }

  const clampedDist = Math.max(0, safeDist);
  // Because 0 <= clampedDist < cumulativeDistancesM[n - 1], upperIdx is in [1, n - 1]
  // and segLen = cum[upperIdx] - cum[upperIdx - 1] is strictly positive even with duplicate vertices.
  const upperIdx = findUpperBoundIndex(profile.cumulativeDistancesM, clampedDist);
  const segIdx = Math.max(0, Math.min(n - 2, upperIdx - 1));

  const segStartDist = profile.cumulativeDistancesM[segIdx];
  const segEndDist = profile.cumulativeDistancesM[segIdx + 1];
  const segLen = segEndDist - segStartDist;
  const t = segLen > 0 ? (clampedDist - segStartDist) / segLen : 0;

  const [lat1, lon1] = profile.coords[segIdx];
  const [lat2, lon2] = profile.coords[segIdx + 1];
  const lat = lat1 + (lat2 - lat1) * t;
  const lon = lon1 + (lon2 - lon1) * t;

  return {
    position: [lat, lon],
    headingDeg: profile.segmentBearingsDeg[segIdx] ?? normalizedFallback,
    progressPct: (clampedDist / total) * 100,
    distanceTraveledM: clampedDist,
    remainingM: Math.max(0, total - clampedDist),
    reachedEnd: false,
  };
}

/**
 * Checks every polyline sub-segment traversed between `prevDistanceM` and `nextDistanceM`
 * against a circular geofence around `(targetLat, targetLon)`. Returns the earliest
 * closest-approach distance along the polyline inside `[prevDistanceM, nextDistanceM]`
 * where the path comes within `radiusM`, or `null` if the step does not intersect it.
 */
export function findGeofenceHitDistanceM(
  profile: PolylineProfile,
  prevDistanceM: number,
  nextDistanceM: number,
  targetLat: number,
  targetLon: number,
  radiusM: number
): number | null {
  if (profile.coords.length === 0 || !Number.isFinite(radiusM) || radiusM < 0) {
    return null;
  }

  const total = profile.totalDistanceM;
  const startDist = Math.max(0, Math.min(Number.isFinite(prevDistanceM) ? prevDistanceM : 0, total));
  const endDist = Math.max(
    startDist,
    Math.min(Number.isFinite(nextDistanceM) ? nextDistanceM : startDist, total)
  );

  const startCoord = samplePolylineAtDistance(profile, startDist).position;
  if (endDist <= startDist || total <= 0) {
    const dist = getHaversineDist(targetLat, targetLon, startCoord[0], startCoord[1]);
    return dist <= radiusM ? startDist : null;
  }

  const knots: Array<{ dist: number; coord: LatLngTuple }> = [{ dist: startDist, coord: startCoord }];

  const firstIntermediateIdx = findUpperBoundIndex(profile.cumulativeDistancesM, startDist);
  for (let i = firstIntermediateIdx; i < profile.coords.length; i++) {
    const vertexDist = profile.cumulativeDistancesM[i];
    if (vertexDist >= endDist) break;
    if (vertexDist > knots[knots.length - 1].dist) {
      knots.push({ dist: vertexDist, coord: profile.coords[i] });
    }
  }

  const endCoord = samplePolylineAtDistance(profile, endDist).position;
  knots.push({ dist: endDist, coord: endCoord });

  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[i];
    const b = knots[i + 1];
    const avgLatRad = (((a.coord[0] + b.coord[0]) / 2) * Math.PI) / 180;
    const cosLat = Math.cos(avgLatRad);
    const vx = (b.coord[1] - a.coord[1]) * cosLat;
    const vy = b.coord[0] - a.coord[0];
    const segLenSq = vx * vx + vy * vy;

    const t =
      segLenSq === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((targetLon - a.coord[1]) * cosLat * vx + (targetLat - a.coord[0]) * vy) / segLenSq
            )
          );

    const projLat = a.coord[0] + t * (b.coord[0] - a.coord[0]);
    const projLon = a.coord[1] + t * (b.coord[1] - a.coord[1]);
    const distM = getHaversineDist(targetLat, targetLon, projLat, projLon);

    if (distM <= radiusM) {
      return a.dist + t * (b.dist - a.dist);
    }
  }

  return null;
}
