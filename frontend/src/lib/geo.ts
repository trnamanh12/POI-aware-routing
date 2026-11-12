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
