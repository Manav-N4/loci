import axios from 'axios';
import { useSessionStore } from '../store/sessionStore';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

export function useSessionFlush(): { flushSession: () => Promise<void> } {
  const getState = useSessionStore.getState;

  async function flushSession(): Promise<void> {
    const { currentSession } = getState();

    // Only flush sealed (ended) sessions
    if (!currentSession || currentSession.endTime === undefined) return;

    try {
      const session = {
        id: currentSession.id,
        userId: currentSession.userId,
        startTime: currentSession.startTime,
        endTime: currentSession.endTime,
        startLat: currentSession.startLocation.latitude,
        startLng: currentSession.startLocation.longitude,
        movementMode: currentSession.startLocation.movementMode,
      };

      const recommendations = currentSession.recommendations.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        placeId: r.place.id,
        placeName: r.place.name,
        placeTypes: r.place.types,
        rank: r.rank,
        wasSpoken: r.wasSpoken,
        wasActedOn: r.wasActedOn,
        reasoning: r.reasoning,
        isBoosted: r.place.isBoosted ?? false,
        boostScore: r.place.boostScore,
      }));

      const conversationTurns = currentSession.conversationHistory.map((t) => ({
        id: t.id,
        sessionId: currentSession.id,
        role: t.role,
        text: t.text,
        intent: t.intent,
        turnTimestamp: t.timestamp,
      }));

      await axios.post(
        `${API_BASE_URL}/api/analytics/session`,
        { session, recommendations, conversationTurns },
        { timeout: 8000, headers: { 'Content-Type': 'application/json' } }
      );
    } catch (err) {
      console.error('[useSessionFlush] Failed to flush session:', err);
      // Best-effort — never rethrow
    }
  }

  return { flushSession };
}
