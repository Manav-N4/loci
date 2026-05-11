import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

const COLORS = {
  background: '#0A0A0F',
  surface: '#13131A',
  surfaceElevated: '#1C1C26',
  primary: '#7B6EF6',
  primaryGlow: 'rgba(123, 110, 246, 0.15)',
  textPrimary: '#F0EFF8',
  textSecondary: '#6B6A7A',
  error: '#E05A5A',
  success: '#5AE0A0',
};

import { useLocation } from '../hooks/useLocation';
import { useGreeting } from '../hooks/useGreeting';
import { useSessionFlush } from '../hooks/useSessionFlush';
import { useSessionStore } from '../store/sessionStore';
import {
  endVoiceTurn,
  getPipelineState,
  interruptPipeline,
  PipelineState,
  PipelineContext,
  runVoiceTurn,
} from '../services/voice/voicePipeline';
import { fetchNearbyPlaces } from '../services/places/placesService';
import { Place } from '../types';

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function HomeScreen(): React.JSX.Element {
  // ── Location ──────────────────────────────────────────────────────────────
  const { currentLocation, movementMode, permissionGranted } = useLocation();

  // ── Session store — pull actions outside effects for stable refs ──────────
  const startSession = useSessionStore((s) => s.startSession);
  const endSession = useSessionStore((s) => s.endSession);
  const clearSession = useSessionStore((s) => s.clearSession);
  const { flushSession } = useSessionFlush();
  // Capture in a ref so the cleanup useEffect below doesn't need flushSession
  // in its dependency array. If flushSession is not memoised inside useSessionFlush,
  // adding it to deps causes the cleanup to fire on every render — which calls
  // endSession() repeatedly, triggering cascading Zustand updates (infinite loop).
  const flushSessionRef = useRef(flushSession);
  flushSessionRef.current = flushSession;
  const addUserTurn = useSessionStore((s) => s.addUserTurn);
  const addAssistantTurn = useSessionStore((s) => s.addAssistantTurn);
  const addRecommendations = useSessionStore((s) => s.addRecommendations);
  const getConversationHistory = useSessionStore((s) => s.getConversationHistory);
  const currentSession = useSessionStore((s) => s.currentSession);

  // ── Local state ───────────────────────────────────────────────────────────
  const [places, setPlaces] = useState<Place[]>([]);
  const [pipelineState, setPipelineState] = useState<PipelineState>('idle');
  const [error, setError] = useState<string | null>(null);
  // Tracks which step the init sequence is on — visible in the loading screen
  // so you can tell immediately whether the app is stuck on location, the
  // backend, or the greeting rather than seeing a blank spinner forever.
  const [initStatus, setInitStatus] = useState<string>('Waiting for location...');

  // ── Greeting hook ─────────────────────────────────────────────────────────
  const { isGreetingDone, isGreetingPlaying, greetingError, triggerGreeting } =
    useGreeting(currentLocation, places.length);

  // Stable ref to places so voice pipeline callbacks always see the latest list
  const placesRef = useRef<Place[]>([]);
  placesRef.current = places;

  // Guard: run the init sequence only once per location grant
  const hasInitialised = useRef(false);

  // ── Mount / init ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!permissionGranted || !currentLocation || hasInitialised.current) return;
    hasInitialised.current = true;

    let cancelled = false;

    async function init(): Promise<void> {
      if (!currentLocation) return;

      try {
        // 1. Fetch nearby places (Filtered by interesting types so we don't just get banks and pharmacies)
        setInitStatus('Fetching nearby places...');
        const nearby = await fetchNearbyPlaces(currentLocation, 1000, [
          'restaurant', 'cafe', 'park', 'tourist_attraction', 'museum', 'bar', 'shopping_mall', 'bakery'
        ]);
        if (cancelled) return;
        setPlaces(nearby);

        // 2. Start session
        setInitStatus('Starting session...');
        startSession('guest', currentLocation);
        if (cancelled) return;

        // 3. Run greeting
        setInitStatus('Connecting to voice...');
        if (!cancelled) await triggerGreeting();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Initialisation failed.');
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
    };
  }, [permissionGranted, currentLocation, startSession]);

  // ── Unmount cleanup ───────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      interruptPipeline().catch(() => null);
      endSession();
      void flushSessionRef.current().then(() => clearSession());
    };
  }, [endSession, clearSession]); // flushSession intentionally omitted — accessed via ref

  // ── Voice turn helpers ────────────────────────────────────────────────────

  const buildPipelineContext = useCallback((): PipelineContext | null => {
    if (!currentLocation || !currentSession) return null;

    return {
      location: currentLocation,
      places: placesRef.current,
      userProfile: null,
      conversationHistory: getConversationHistory(),
      sessionId: currentSession.id,
    };
  }, [currentLocation, currentSession, getConversationHistory]);

  const handlePressIn = useCallback(async (): Promise<void> => {
    if (!permissionGranted || !isGreetingDone) return;
    if (getPipelineState() !== 'idle') return;

    setError(null);

    const ctx = buildPipelineContext();
    if (!ctx) return;

    await runVoiceTurn(ctx, {
      onListeningStart: () => setPipelineState('listening'),
      onError: (err) => {
        setError(err.message);
        setPipelineState('idle');
      },
    });
  }, [permissionGranted, isGreetingDone, buildPipelineContext]);

  const handlePressOut = useCallback(async (): Promise<void> => {
    if (!permissionGranted || !isGreetingDone) return;
    if (getPipelineState() !== 'listening') return;

    const ctx = buildPipelineContext();
    if (!ctx) return;

    const response = await endVoiceTurn(ctx, {
      onListeningEnd: () => setPipelineState('transcribing'),
      onTranscribed: (text) => {
        addUserTurn(text);
        setPipelineState('thinking');
      },
      onResponseReady: (res) => {
        addAssistantTurn(res.spokenText, res.intent);
        if (res.recommendations.length > 0) {
          addRecommendations(res.recommendations);
        }
      },
      onSpeakingStart: () => setPipelineState('speaking'),
      onSpeakingEnd: () => setPipelineState('idle'),
      onError: (err) => {
        setError(err.message);
        setPipelineState('idle');
      },
    });

    // If the pipeline returned null (silence / no transcript), reset to idle
    if (!response) {
      setPipelineState('idle');
    }
  }, [
    permissionGranted,
    isGreetingDone,
    buildPipelineContext,
    addUserTurn,
    addAssistantTurn,
    addRecommendations,
  ]);

  // ── Derived UI helpers ────────────────────────────────────────────────────

  // Merge hook error and local pipeline error — hook error takes priority
  // only if there is no local pipeline error already set.
  const displayError = error ?? greetingError;

  const isButtonDisabled = pipelineState !== 'idle' && pipelineState !== 'listening';

  const buttonLabel =
    pipelineState === 'listening'
      ? 'Listening...'
      : pipelineState === 'idle'
        ? 'Hold to speak'
        : pipelineState === 'transcribing'
          ? 'Transcribing...'
          : pipelineState === 'thinking'
            ? 'Thinking...'
            : pipelineState === 'speaking'
              ? 'Speaking...'
              : 'Error';

  // ── Render ────────────────────────────────────────────────────────────────

  if (!permissionGranted) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.centered}>
          <Text style={styles.message}>Location permission required</Text>
          <Text style={styles.subMessage}>Enable location in Settings to continue</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isGreetingDone) {
    const loadingError = error ?? greetingError;
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.centered}>
          {!loadingError && (
            <ActivityIndicator size="large" color={COLORS.primary} />
          )}
          <Text style={styles.message}>
            {isGreetingPlaying ? 'Saying hello...' : initStatus}
          </Text>
          {loadingError !== null && (
            <Text style={styles.errorText}>{loadingError}</Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const isListening = pipelineState === 'listening';
  
  const listeningStyle = isListening
    ? {
        borderColor: COLORS.success,
        backgroundColor: 'rgba(90, 224, 160, 0.08)',
        shadowColor: COLORS.success,
        shadowRadius: 24,
        shadowOpacity: 0.4,
      }
    : {};

  const buttonTextColor =
    pipelineState === 'idle'
      ? COLORS.primary
      : isListening
        ? COLORS.success
        : COLORS.textSecondary;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.container}>
        {/* Movement mode indicator */}
        {currentLocation !== null && (
          <Text style={styles.modeText}>Mode: {movementMode}</Text>
        )}

        {/* Pipeline state label */}
        <Text style={styles.stateText}>{pipelineState}</Text>

        {/* Voice button */}
        <TouchableOpacity
          style={[
            styles.voiceButton,
            isButtonDisabled && styles.voiceButtonDisabled,
            listeningStyle,
          ]}
          onPressIn={() => void handlePressIn()}
          onPressOut={() => void handlePressOut()}
          disabled={isButtonDisabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={buttonLabel}
          accessibilityState={{ disabled: isButtonDisabled }}
        >
          <Text style={[styles.voiceButtonText, { color: buttonTextColor }]}>
            {buttonLabel}
          </Text>
        </TouchableOpacity>

        {/* Error display */}
        {displayError !== null && <Text style={styles.errorText}>{displayError}</Text>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 16,
  },
  subMessage: {
    fontSize: 13,
    color: COLORS.textSecondary,
    opacity: 0.6,
    textAlign: 'center',
    marginTop: 8,
  },
  modeText: {
    position: 'absolute',
    top: 60,
    fontSize: 13,
    fontWeight: '400',
    letterSpacing: 2,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
  },
  stateText: {
    fontSize: 28,
    fontWeight: '300',
    letterSpacing: 4,
    textTransform: 'uppercase',
    color: COLORS.primary,
    marginBottom: 60,
  },
  voiceButton: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: 'rgba(123, 110, 246, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  voiceButtonDisabled: {
    opacity: 0.3,
    shadowOpacity: 0,
    elevation: 0,
  },
  voiceButtonText: {
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: 1,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: '400',
    textAlign: 'center',
    position: 'absolute',
    bottom: 60,
  },
});
