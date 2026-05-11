/**
 * Minimal coordinate shape Haversine needs.
 * Both UserLocation and an adapter over Place satisfy this interface.
 */
export interface LatLng {
  latitude: number;
  longitude: number;
}

/**
 * Returns the great-circle distance in metres between two coordinates
 * using the Haversine formula.
 */
export function haversineDistance(a: LatLng, b: LatLng): number {
  const R = 6_371_000; // Earth radius in metres
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * sinDLon * sinDLon;

  return 2 * R * Math.asin(Math.sqrt(h));
}
