import type { CoverageBBox, MapEdge } from '@/types/telemetry';

export type LatLngTuple = [number, number];

export function computeBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(((lon2 - lon1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lon2 - lon1) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function getHaversineDist(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function pointToSegmentDistanceM(
  lat: number,
  lon: number,
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const avgLatRad = (((lat1 + lat2) / 2) * Math.PI) / 180;
  const cosLat = Math.cos(avgLatRad);
  const vx = (lon2 - lon1) * cosLat;
  const vy = lat2 - lat1;
  const segLenSq = vx * vx + vy * vy;

  if (segLenSq === 0) {
    return getHaversineDist(lat, lon, lat1, lon1);
  }
  const px = (lon - lon1) * cosLat;
  const py = lat - lat1;
  const t = Math.max(0, Math.min(1, (px * vx + py * vy) / segLenSq));
  const projLat = lat1 + t * (lat2 - lat1);
  const projLon = lon1 + t * (lon2 - lon1);
  return getHaversineDist(lat, lon, projLat, projLon);
}

export function distanceToNetworkEdgesM(lat: number, lon: number, edges: MapEdge[]): number {
  let minDist = Infinity;
  for (const edge of edges) {
    const pts = edge.polyline;
    if (!pts || pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pointToSegmentDistanceM(
        lat,
        lon,
        pts[i].latitude,
        pts[i].longitude,
        pts[i + 1].latitude,
        pts[i + 1].longitude
      );
      if (d < minDist) {
        minDist = d;
      }
    }
  }
  return minDist;
}

export function isCoordinateInCoverage(
  lat: number,
  lon: number,
  coverageBbox: CoverageBBox | null | undefined,
  edges: MapEdge[],
  edgesTruncated: boolean,
  maxSnapM: number
): boolean {
  if (coverageBbox) {
    const latMargin = maxSnapM / 111000;
    const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const lonMargin = maxSnapM / (111000 * cosLat);
    const inBBox =
      lat >= coverageBbox.lat_min - latMargin &&
      lat <= coverageBbox.lat_max + latMargin &&
      lon >= coverageBbox.lon_min - lonMargin &&
      lon <= coverageBbox.lon_max + lonMargin;
    if (!inBBox) return false;
  }

  if (!edgesTruncated && edges.length > 0) {
    return distanceToNetworkEdgesM(lat, lon, edges) <= maxSnapM;
  }

  return Boolean(coverageBbox);
}

export function computeKinematicDMin(speedMps: number): number {
  return speedMps * 2.0 + (speedMps * speedMps) / (2.0 * 2.5);
}

export function parseGeometryPolyline(polylineStr: string): LatLngTuple[] {
  if (!polylineStr) return [];
  return polylineStr
    .split(';')
    .filter(Boolean)
    .map((pair) => {
      const [latStr, lngStr] = pair.split(',');
      return [Number(latStr), Number(lngStr)] as LatLngTuple;
    })
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
}
