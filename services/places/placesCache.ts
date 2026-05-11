import { Place } from '../../types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CacheEntry {
  places: Place[];
  expiresAt: number; // Unix ms
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TTL_MS = 10 * 60 * 1_000; // 10 minutes
const MAX_ENTRIES = 50;

// ---------------------------------------------------------------------------
// Cache store (module-level singleton — intentional, no React involved)
// ---------------------------------------------------------------------------

/** Insertion-ordered map so we can evict the oldest entry cheaply. */
const cache = new Map<string, CacheEntry>();

// ---------------------------------------------------------------------------
// Key generation
// ---------------------------------------------------------------------------

/**
 * Rounds lat/lng to 3 decimal places (≈ 111 m precision per degree of latitude)
 * so locations within ~100 m share the same cache bucket.
 */
export function generateKey(
  location: { latitude: number; longitude: number },
  radius: number,
): string {
  const lat = location.latitude.toFixed(3);
  const lng = location.longitude.toFixed(3);
  return `${lat},${lng},r${radius}`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function get(key: string): Place[] | null {
  const entry = cache.get(key);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }

  return entry.places;
}

export function set(key: string, places: Place[]): void {
  // Evict oldest entry if we are at the limit.
  // Map preserves insertion order, so the first key is always the oldest.
  if (cache.size >= MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }

  cache.set(key, {
    places,
    expiresAt: Date.now() + TTL_MS,
  });
}

export function clear(): void {
  cache.clear();
}
