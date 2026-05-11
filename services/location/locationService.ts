import * as Location from 'expo-location';
import { UserLocation } from '../../types';
import { haversineDistance } from '../../utils/haversine';

export type MovementMode = 'stationary' | 'walking' | 'running' | 'cycling' | 'automotive';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Requests foreground location permission from the OS.
 * Returns true if granted, false otherwise.
 */
export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === Location.PermissionStatus.GRANTED;
}

/**
 * Returns a single snapshot of the user's current location.
 */
export async function getCurrentLocation(): Promise<UserLocation> {
  const result = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });

  return {
    latitude: result.coords.latitude,
    longitude: result.coords.longitude,
    accuracy: result.coords.accuracy,
    timestamp: result.timestamp,
  };
}

/**
 * Starts continuous location tracking.
 * - Accuracy.Balanced — a deliberate trade-off between precision and battery life.
 * - 8 000 ms / 20 m intervals — prevents excessive wakeups on slow or stopped users.
 *
 * Returns a cleanup function; call it to stop tracking (e.g., on component unmount).
 */
export async function startLocationTracking(
  callback: (location: UserLocation) => void,
): Promise<() => void> {
  const subscription = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 8_000,   // minimum ms between updates
      distanceInterval: 20,  // minimum metres between updates
    },
    (result) => {
      const location: UserLocation = {
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
        accuracy: result.coords.accuracy,
        timestamp: result.timestamp,
      };
      callback(location);
    },
  );

  // Return a zero-argument cleanup function that the caller can store and invoke.
  return () => subscription.remove();
}

/**
 * Infers how the user is moving by comparing current and previous locations.
 *
 * Speed thresholds (m/s):
 *   < 0.5          → stationary
 *   0.5 – 2.5      → walking
 *   2.5 – 5.0      → running
 *   5.0 – 15.0     → cycling
 *   ≥ 15.0         → automotive
 *
 * If previousLocation is null the function returns 'stationary' because we
 * have no baseline to compute a delta from.
 */
export function detectMovementMode(
  location: UserLocation,
  previousLocation: UserLocation | null,
): MovementMode {
  if (!previousLocation) return 'stationary';

  const deltaMs = location.timestamp - previousLocation.timestamp;

  // Guard: if the timestamps are identical or reversed, treat as stationary.
  if (deltaMs <= 0) return 'stationary';

  const distanceMetres = haversineDistance(previousLocation, location);
  const speedMs = distanceMetres / (deltaMs / 1_000); // convert ms → seconds

  if (speedMs < 0.5) return 'stationary';
  if (speedMs < 2.5) return 'walking';
  if (speedMs < 5.0) return 'running';
  if (speedMs < 15.0) return 'cycling';
  return 'automotive';
}
