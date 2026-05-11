import axios from 'axios';
import { Place, UserLocation } from '../../types';
import { MovementMode } from '../location/locationService';
import { haversineDistance, LatLng } from '../../utils/haversine';
import * as placesCache from './placesCache';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

/**
 * Base URL of our Express backend.
 * Kept here (not in CONFIG) because this is a runtime-configurable endpoint,
 * not an API key — it will differ between dev, staging, and prod.
 * Override via EXPO_PUBLIC_API_BASE_URL in your .env.
 */
const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:3000';

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/**
 * Adapts a Place to the LatLng interface so haversineDistance can accept it
 * without knowing about the full Place shape.
 */
function placeToLatLng(place: Place): LatLng {
  return { latitude: place.latitude, longitude: place.longitude };
}

/**
 * Maps a raw backend response object to our internal Place interface.
 * Keeps the mapping in one place so we only update it when the backend
 * response shape changes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapToPlace(raw: any): Place {
  return {
    id: String(raw.id ?? raw.place_id ?? ''),
    name: String(raw.name ?? ''),
    description: raw.description ?? raw.editorial_summary?.overview ?? undefined,
    address: raw.address ?? raw.vicinity ?? raw.formatted_address ?? undefined,
    rating: typeof raw.rating === 'number' ? raw.rating : undefined,
    totalRatings: typeof raw.user_ratings_total === 'number' ? raw.user_ratings_total : undefined,
    latitude: Number(raw.latitude ?? raw.geometry?.location?.lat ?? 0),
    longitude: Number(raw.longitude ?? raw.geometry?.location?.lng ?? 0),
    distanceMetres: typeof raw.distanceMetres === 'number' ? raw.distanceMetres : undefined,
    types: Array.isArray(raw.types) ? raw.types : [],
    priceLevel: raw.price_level ?? raw.priceLevel ?? undefined,
    openNow: raw.opening_hours?.open_now ?? raw.openNow ?? undefined,
    phoneNumber: raw.formatted_phone_number ?? raw.phoneNumber ?? undefined,
    website: raw.website ?? undefined,
    photos: Array.isArray(raw.photos)
      ? raw.photos
        .map((p: any) => (typeof p === 'string' ? p : p?.photo_reference ?? null))
        .filter((p: string | null): p is string => p !== null)
      : undefined,
    isBoosted: raw.isBoosted ?? false,
    boostScore: raw.boostScore ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Fetches places near a given location from the Express backend.
 *
 * - Checks the in-memory cache first; returns immediately on a hit.
 * - On a miss, calls GET /api/places/nearby with lat, lng, radius, and
 *   optional type filters, maps the response, sorts by distance, caps at 20.
 * - Stores the result in cache before returning.
 */
export async function fetchNearbyPlaces(
  location: UserLocation,
  radius: number,
  types?: string[],
): Promise<Place[]> {
  const cacheKey = placesCache.generateKey(location, radius);
  const cached = placesCache.get(cacheKey);
  if (cached) return cached;

  const params: Record<string, string | number> = {
    latitude: location.latitude,
    longitude: location.longitude,
    radius,
  };
  if (types && types.length > 0) {
    params.types = types.join(',');
  }

  const { data } = await axios.get<{ places: unknown[] }>(`${API_BASE}/api/places/nearby`, {
    params,
  });

  const rawPlaces: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.places)
      ? data.places
      : [];

  const places: Place[] = rawPlaces
    .map(mapToPlace)
    .sort(
      (a, b) =>
        calculateDistance(location, a) - calculateDistance(location, b),
    )
    .slice(0, 20);

  placesCache.set(cacheKey, places);
  return places;
}

/**
 * Fetches full details for a single place by its ID.
 * Detail calls are intentionally not cached — they are infrequent and the
 * data (open hours, phone number) is more time-sensitive than list data.
 */
export async function fetchPlaceDetails(placeId: string): Promise<Place> {
  const { data } = await axios.get<unknown>(`${API_BASE}/api/places/${placeId}`);
  return mapToPlace(data);
}

/**
 * Returns the straight-line distance in metres between the user's current
 * location and a Place, delegating to the shared Haversine utility.
 */
export function calculateDistance(from: UserLocation, to: Place): number {
  return haversineDistance(from, placeToLatLng(to));
}

// ---------------------------------------------------------------------------
// Movement-mode filtering
// ---------------------------------------------------------------------------

/**
 * Place type strings as returned by Google Places / our backend.
 * Centralised here so filter logic reads declaratively, not as magic strings.
 */
const EXCLUDED: Record<string, string[]> = {
  running: ['restaurant', 'cafe', 'bar', 'food', 'bakery', 'meal_takeaway', 'meal_delivery'],
  cycling: ['bar', 'night_club', 'casino', 'liquor_store'],
  automotive: [], // allow-list approach — see below
};

const AUTOMOTIVE_ALLOW: Set<string> = new Set([
  'gas_station',
  'parking',
  'shopping_mall',
  'supermarket',
  'convenience_store',
  // "drive_through" is not an official Google type; backends may surface it
  // as a special tag — include it so filtering is forward-compatible.
  'drive_through',
]);

/**
 * Filters a place array based on how the user is moving.
 *
 * This function is pure — it does not mutate the input array.
 * Radius hints are documented here for the caller but not enforced.
 *
 * stationary  → all types             (hint: 400 m)
 * walking     → all types             (hint: 500 m)
 * running     → exclude food/drink    (hint: 1 000 m)
 * cycling     → exclude nightlife     (hint: 2 000 m)
 * automotive  → allow-list only       (hint: 5 000 m)
 */
export function filterPlacesByMovementMode(
  places: Place[],
  movementMode: MovementMode,
): Place[] {
  switch (movementMode) {
    case 'stationary':
    case 'walking':
      return places;

    case 'running': {
      const excluded = new Set(EXCLUDED.running);
      return places.filter(
        (p) => !p.types.some((t) => excluded.has(t)),
      );
    }

    case 'cycling': {
      const excluded = new Set(EXCLUDED.cycling);
      return places.filter(
        (p) => !p.types.some((t) => excluded.has(t)),
      );
    }

    case 'automotive':
      return places.filter(
        (p) => p.types.some((t) => AUTOMOTIVE_ALLOW.has(t)),
      );

    default:
      return places;
  }
}
