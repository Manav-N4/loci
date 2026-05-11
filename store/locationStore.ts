import { create } from 'zustand';
import { UserLocation } from '../types';
import { MovementMode, detectMovementMode } from '../services/location/locationService';

interface LocationState {
  currentLocation: UserLocation | null;
  previousLocation: UserLocation | null;
  movementMode: MovementMode;
  isTracking: boolean;
  permissionGranted: boolean;

  // Actions
  setLocation: (location: UserLocation) => void;
  setPermissionGranted: (granted: boolean) => void;
  setIsTracking: (tracking: boolean) => void;
}

export const useLocationStore = create<LocationState>((set, get) => ({
  // -------------------------------------------------------------------------
  // Initial state
  // -------------------------------------------------------------------------
  currentLocation: null,
  previousLocation: null,
  movementMode: 'stationary',
  isTracking: false,
  permissionGranted: false,

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /**
   * Receives a fresh location fix.
   * - Shifts the current location into previousLocation before overwriting it.
   * - Re-derives movementMode from the two-point delta so all derived state
   *   stays in sync in a single atomic update.
   */
  setLocation: (location: UserLocation) => {
    const { currentLocation } = get();
    const movementMode = detectMovementMode(location, currentLocation);

    set({
      previousLocation: currentLocation,
      currentLocation: location,
      movementMode,
    });
  },

  setPermissionGranted: (granted: boolean) => set({ permissionGranted: granted }),

  setIsTracking: (tracking: boolean) => set({ isTracking: tracking }),
}));
