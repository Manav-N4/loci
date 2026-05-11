import { create } from 'zustand';
import { Session, ConversationTurn, Recommendation, UserLocation } from '../types';

// ---------------------------------------------------------------------------
// Store shape
// ---------------------------------------------------------------------------

interface SessionStore {
  // State
  currentSession: Session | null;
  isSessionActive: boolean;

  // Actions
  startSession: (userId: string, startLocation: UserLocation) => void;
  endSession: () => void;
  addUserTurn: (text: string) => void;
  addAssistantTurn: (text: string, intent?: string) => void;
  addRecommendations: (recs: Recommendation[]) => void;
  markRecommendationActedOn: (recommendationId: string) => void;
  clearSession: () => void;
  getConversationHistory: () => ConversationTurn[];
}

// ---------------------------------------------------------------------------
// Initial state snapshot — reused by clearSession
// ---------------------------------------------------------------------------

const INITIAL_STATE = {
  currentSession: null as Session | null,
  isSessionActive: false,
};

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSessionStore = create<SessionStore>()((set, get) => ({
  // ── State ──────────────────────────────────────────────────────────────────

  ...INITIAL_STATE,

  // ── Actions ────────────────────────────────────────────────────────────────

  /**
   * Creates a brand-new session and marks it as active.
   * Using Date.now().toString() as the id matches the spec and avoids
   * importing a UUID library — ids only need to be unique within a device
   * session, not globally.
   */
  startSession: (userId, startLocation) => {
    const newSession: Session = {
      id: Date.now().toString(),
      userId,
      startTime: Date.now(),
      startLocation,
      recommendations: [],
      conversationHistory: [],
    };

    set({ currentSession: newSession, isSessionActive: true });
  },

  /**
   * Seals the session by stamping endTime and marking it inactive.
   * The session data remains in state so it can be read or flushed to
   * Supabase before clearSession() is called.
   */
  endSession: () => {
    const { currentSession } = get();
    if (!currentSession) return;
    // Idempotency guard — calling set() with a new Date.now() on every render
    // would cause cascading re-renders if endSession is ever called in a loop.
    if (currentSession.endTime !== undefined) return;

    set((state) => ({
      currentSession: state.currentSession
        ? { ...state.currentSession, endTime: Date.now() }
        : null,
      isSessionActive: false,
    }));
  },

  /**
   * Appends a user turn to the conversation history.
   * id suffix '-user' makes it trivial to tell who produced the turn from
   * the id alone without reading the role field.
   */
  addUserTurn: (text) => {
    const { currentSession } = get();
    if (!currentSession) return;

    const turn: ConversationTurn = {
      id: `${Date.now().toString()}-user`,
      role: 'user',
      text,
      timestamp: Date.now(),
    };

    set((state) => ({
      currentSession: state.currentSession
        ? {
            ...state.currentSession,
            conversationHistory: [...state.currentSession.conversationHistory, turn],
          }
        : null,
    }));
  },

  /**
   * Appends an assistant turn. The optional intent comes from the LLM response
   * and is stored for analytics/debugging without being surfaced to the user.
   */
  addAssistantTurn: (text, intent) => {
    const { currentSession } = get();
    if (!currentSession) return;

    const turn: ConversationTurn = {
      id: `${Date.now().toString()}-assistant`,
      role: 'assistant',
      text,
      timestamp: Date.now(),
      ...(intent !== undefined ? { intent } : {}),
    };

    set((state) => ({
      currentSession: state.currentSession
        ? {
            ...state.currentSession,
            conversationHistory: [...state.currentSession.conversationHistory, turn],
          }
        : null,
    }));
  },

  /**
   * Accumulates recommendations across turns — does not replace earlier ones.
   * This lets the end-of-session analytics see everything that was ever surfaced.
   */
  addRecommendations: (recs) => {
    const { currentSession } = get();
    if (!currentSession) return;

    set((state) => ({
      currentSession: state.currentSession
        ? {
            ...state.currentSession,
            recommendations: [...state.currentSession.recommendations, ...recs],
          }
        : null,
    }));
  },

  /**
   * Flips wasActedOn for a single recommendation by id.
   * All other recommendations are left untouched via a map.
   */
  markRecommendationActedOn: (recommendationId) => {
    const { currentSession } = get();
    if (!currentSession) return;

    set((state) => ({
      currentSession: state.currentSession
        ? {
            ...state.currentSession,
            recommendations: state.currentSession.recommendations.map((rec) =>
              rec.id === recommendationId ? { ...rec, wasActedOn: true } : rec,
            ),
          }
        : null,
    }));
  },

  /**
   * Wipes all state back to initial values.
   * Call this after flushing session data to Supabase, not immediately on end.
   */
  clearSession: () => {
    set(INITIAL_STATE);
  },

  /**
   * Selector-style getter for conversation history.
   * Returns an empty array when there is no active session so callers
   * never need to null-check the result.
   */
  getConversationHistory: () => {
    return get().currentSession?.conversationHistory ?? [];
  },
}));
