import { useState } from 'react';
import { UserLocation } from '../types';
import { runGreeting } from '../services/voice/voicePipeline';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface UseGreetingReturn {
  isGreetingDone: boolean;
  isGreetingPlaying: boolean;
  greetingError: string | null;
  triggerGreeting: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Encapsulates the one-shot greeting sequence that fires at session start.
 *
 * - triggerGreeting() is always called explicitly by the parent — this hook
 *   never auto-triggers via useEffect.
 * - State is intentionally local: the parent doesn't need to own it.
 * - No useEffect, useCallback, or useRef — per spec; useState only.
 */
export function useGreeting(
  location: UserLocation | null,
  nearbyPlaceCount: number,
): UseGreetingReturn {
  const [isGreetingDone, setIsGreetingDone] = useState(false);
  const [isGreetingPlaying, setIsGreetingPlaying] = useState(false);
  const [greetingError, setGreetingError] = useState<string | null>(null);

  async function triggerGreeting(): Promise<void> {
    // Guards — do nothing if any of these are true
    if (location === null) return;
    if (isGreetingPlaying) return;
    if (isGreetingDone) return;

    // Reset error from any previous failed attempt, mark as in-progress
    setGreetingError(null);
    setIsGreetingPlaying(true);

    try {
      await runGreeting(location, null, nearbyPlaceCount, {
        // onSpeakingStart: isGreetingPlaying is already true — no state change needed
        onSpeakingEnd: () => {
          setIsGreetingDone(true);
          setIsGreetingPlaying(false);
        },
        onError: (err) => {
          // Greeting is cosmetic — a backend / OpenAI failure must NOT block
          // the main screen. Mark done so the app proceeds and show the error
          // as an informational message rather than a hard gate.
          setGreetingError(err.message);
          setIsGreetingPlaying(false);
          setIsGreetingDone(true);
        },
      });

      // Defensive: if runGreeting returns without firing any callback (edge
      // case in the pipeline), make sure isGreetingPlaying isn't left stuck.
    } catch (err) {
      setGreetingError(err instanceof Error ? err.message : 'Greeting failed.');
      setIsGreetingPlaying(false);
      setIsGreetingDone(true); // always unblock, even on unexpected throws
    }
  }

  return {
    isGreetingDone,
    isGreetingPlaying,
    greetingError,
    triggerGreeting,
  };
}
