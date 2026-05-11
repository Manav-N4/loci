import { useEffect, useRef } from 'react';
import {
  requestLocationPermission,
  startLocationTracking,
  MovementMode,
} from '../services/location/locationService';
import { useLocationStore } from '../store/locationStore';
import { UserLocation } from '../types';

interface UseLocationReturn {
  currentLocation: UserLocation | null;
  movementMode: MovementMode;
  permissionGranted: boolean;
  isTracking: boolean;
}

/**
 * Manages the full location lifecycle for whichever screen mounts it.
 *
 * Mount  → request permission → start tracking → push updates into the store.
 * Unmount → call the cleanup function returned by startLocationTracking so the
 *           underlying expo-location subscription is removed and we stop
 *           waking the GPS radio unnecessarily.
 */
export function useLocation(): UseLocationReturn {
  // Pull granular slices so components only re-render when a specific slice changes.
  const currentLocation = useLocationStore((s) => s.currentLocation);
  const movementMode = useLocationStore((s) => s.movementMode);
  const permissionGranted = useLocationStore((s) => s.permissionGranted);
  const isTracking = useLocationStore((s) => s.isTracking);

  const setLocation = useLocationStore((s) => s.setLocation);
  const setPermissionGranted = useLocationStore((s) => s.setPermissionGranted);
  const setIsTracking = useLocationStore((s) => s.setIsTracking);

  // Stable ref so the cleanup function survives re-renders without triggering
  // additional effects.
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false; // guard for the async race below

    async function init() {
      // Step 1 — request OS permission
      const granted = await requestLocationPermission();
      setPermissionGranted(granted);

      if (!granted || cancelled) return;

      // Step 2 — begin tracking; store the cleanup handle
      const stopTracking = await startLocationTracking((location) => {
        setLocation(location);
      });

      if (cancelled) {
        // The component unmounted while we were awaiting permission/start.
        // Immediately clean up to avoid a dangling subscription.
        stopTracking();
        return;
      }

      cleanupRef.current = stopTracking;
      setIsTracking(true);
    }

    init();

    // Cleanup: runs on unmount or if the effect re-fires (shouldn't happen
    // since there are no dependencies, but defensive is good).
    return () => {
      cancelled = true;
      cleanupRef.current?.();
      cleanupRef.current = null;
      setIsTracking(false);
    };
  }, []); // empty — intentional; this effect owns the full mount/unmount lifecycle

  return { currentLocation, movementMode, permissionGranted, isTracking };
}
