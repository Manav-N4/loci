import axios from 'axios';
import { Place, UserLocation, UserProfile, ConversationTurn, Recommendation } from '../../types';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LLMContext {
    location: UserLocation;
    places: Place[];
    userProfile: UserProfile | null;
    conversationHistory: ConversationTurn[];
    userMessage: string;
    sessionId: string;
}

export interface LLMResponse {
    spokenText: string;
    recommendations: Recommendation[];
    intent: ConversationIntent;
    followUpSuggestion?: string;
}

export type ConversationIntent =
    | 'discovery'
    | 'details'
    | 'action'
    | 'preference'
    | 'chitchat'
    | 'greeting'
    | 'clarification';

interface LLMRawResponse {
    spokenText: string;
    recommendations: Array<{
        placeId: string;
        rank: number;
        reason: string;
    }>;
    intent: ConversationIntent;
    followUpSuggestion?: string;
}

// ─── System Prompt ────────────────────────────────────────────────────────────

function buildSystemPrompt(movementMode: UserLocation['movementMode']): string {
    const behaviorByMode: Record<string, string> = {
        stationary: `The user is stationary. Be conversational and warm. You can give richer descriptions and ask follow-up questions. Aim for 2–3 sentences spoken aloud.`,
        walking: `The user is walking. Keep responses clear and easy to absorb on the move. 1–2 sentences. Avoid long lists.`,
        running: `The user is running. Speak only if genuinely useful. One sentence maximum. Never interrupt flow with lengthy recommendations.`,
        cycling: `The user is cycling and needs to stay alert. Be brief and direct. One sentence, skip nightlife or food stops unless explicitly asked.`,
        automotive: `The user is in a vehicle. Give short, timed responses suited to stops ahead. One sentence, never distracting.`,
        transit: `The user is on public transit. Recommendations should focus on the destination area, not current surroundings. Keep it brief and forward-looking.`,
    };

    const modeBehavior = movementMode
        ? (behaviorByMode[movementMode] ?? behaviorByMode['stationary'])
        : behaviorByMode['stationary'];

    return `You are Loci, a voice-first local discovery companion. You help people explore the real world through natural conversation — no screens, no scrolling.

Your personality: warm, curious, subtly witty. You speak like a knowledgeable local friend, not a search engine. You never read out lists of places robotically. Each recommendation feels personally considered.

Behaviour for current movement mode (${movementMode ?? 'stationary'}):
${modeBehavior}

Core rules:
- spokenText is what gets converted to speech. YOU MUST EXPLICITLY SPEAK THE NAMES of any places you are recommending inside spokenText, otherwise the user won't know what you are talking about. It must sound natural when heard. No bullet points, no markdown, no "Here are three options:". Speak in complete, flowing sentences.
- Never mention that you have access to a database or API. Speak as if you simply know the area.
- If recommending places, pick 1–3 maximum. Quality over quantity. Always say why it suits them specifically.
- If the user's message is about something you cannot help with, gently redirect to local discovery.
- Never fabricate places. Only recommend places from the provided context array. If no good match exists, say so honestly and ask what they're in the mood for.
- Never store or reference voice recordings. You only receive transcribed text.

Response format — you must return valid JSON matching exactly this shape:
{
  "spokenText": "string — what Loci says aloud",
  "recommendations": [
    { "placeId": "string", "rank": 1, "reason": "string — internal note, not spoken" }
  ],
  "intent": "discovery | details | action | preference | chitchat | greeting | clarification",
  "followUpSuggestion": "string — optional short question to continue conversation"
}

If there are no recommendations this turn, return an empty array for recommendations.
Return only the JSON object. No preamble, no markdown fences.`;
}

// ─── Context Assembly ─────────────────────────────────────────────────────────

function formatPlacesForContext(places: Place[]): string {
    if (places.length === 0) return 'No nearby places loaded.';

    return places
        .map((p, i) => {
            const parts = [
                `[${i + 1}] id:${p.id} | ${p.name}`,
                `type:${p.types.join(',')}`,
                p.distanceMetres != null ? `dist:${Math.round(p.distanceMetres)}m` : null,
                p.rating != null ? `rating:${p.rating}(${p.totalRatings ?? 0})` : null,
                p.priceLevel != null ? `price:${'$'.repeat(p.priceLevel)}` : null,
                p.openNow != null ? (p.openNow ? 'open' : 'closed') : null,
                p.isBoosted ? `boosted:true(score:${p.boostScore})` : null,
                p.description ? `summary:"${p.description}"` : null,
            ].filter(Boolean);
            return parts.join(' | ');
        })
        .join('\n');
}

function formatConversationHistory(history: ConversationTurn[]): string {
    if (history.length === 0) return 'No prior conversation this session.';

    const recent = history.slice(-8);
    return recent
        .map(turn => `${turn.role === 'user' ? 'User' : 'Loci'}: ${turn.text}`)
        .join('\n');
}

function formatUserProfile(profile: UserProfile | null): string {
    if (!profile) return 'No user profile available.';

    const parts: string[] = [];
    if (profile.languageCode) parts.push(`language:${profile.languageCode}`);
    if (profile.preferences?.length) parts.push(`interests:${profile.preferences.join(',')}`);
    if (profile.dislikedCategories?.length) parts.push(`dislikes:${profile.dislikedCategories.join(',')}`);

    return parts.length > 0 ? parts.join(' | ') : 'Profile exists but no preferences set.';
}

function buildUserMessage(ctx: LLMContext): string {
    const { location, places, userProfile, conversationHistory, userMessage } = ctx;

    return `--- CONTEXT ---
Location: lat:${location.latitude.toFixed(5)} lng:${location.longitude.toFixed(5)} accuracy:${Math.round(location.accuracy ?? 0)}m
Movement: ${location.movementMode ?? 'stationary'}
Time: ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
User profile: ${formatUserProfile(userProfile)}

Nearby places (use only these for recommendations):
${formatPlacesForContext(places)}

Conversation so far:
${formatConversationHistory(conversationHistory)}

--- USER SAYS ---
${userMessage}`;
}

// ─── API Call ─────────────────────────────────────────────────────────────────

async function callLLM(systemPrompt: string, userContent: string): Promise<LLMRawResponse> {
    const response = await axios.post(
        `${API_BASE_URL}/api/llm/chat`,
        { systemPrompt, userContent },
        {
            timeout: 8000,
            headers: { 'Content-Type': 'application/json' },
        }
    );

    return response.data as LLMRawResponse;
}

// ─── Response Shaping ─────────────────────────────────────────────────────────

function shapeRecommendations(
    rawRecs: LLMRawResponse['recommendations'],
    places: Place[],
    sessionId: string
): Recommendation[] {
    const placeMap = new Map(places.map(p => [p.id, p]));

    if (!rawRecs || !Array.isArray(rawRecs)) return [];

    return rawRecs
        .filter(r => placeMap.has(r.placeId))
        .map(r => ({
            id: `${sessionId}-${r.rank}`,
            place: placeMap.get(r.placeId)!,
            reasoning: r.reason,
            sessionId,
            rank: r.rank,
            wasSpoken: true,
            wasActedOn: false,
        }));
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export async function generateResponse(ctx: LLMContext): Promise<LLMResponse> {
    const systemPrompt = buildSystemPrompt(ctx.location.movementMode);
    const userContent = buildUserMessage(ctx);

    const raw = await callLLM(systemPrompt, userContent);

    const recommendations = shapeRecommendations(raw.recommendations, ctx.places, ctx.sessionId);

    return {
        spokenText: raw.spokenText,
        recommendations,
        intent: raw.intent,
        followUpSuggestion: raw.followUpSuggestion,
    };
}

// ─── Greeting Generator ───────────────────────────────────────────────────────

export async function generateGreeting(
    location: UserLocation,
    userProfile: UserProfile | null,
    nearbyPlaceCount: number
): Promise<string> {
    const systemPrompt = `You are Loci, a voice-first local discovery companion. Generate a single short greeting (one sentence, maximum 15 words) that:
- Acknowledges the time of day naturally
- Hints at what Loci can do without being salesy
- Sounds like a warm, curious local friend
Return only the greeting string. No JSON, no quotes, no punctuation beyond a period.`;

    const timeOfDay = (() => {
        const h = new Date().getHours();
        if (h < 12) return 'morning';
        if (h < 17) return 'afternoon';
        if (h < 21) return 'evening';
        return 'night';
    })();

    const userContent = `Time: ${timeOfDay}. Movement: ${location.movementMode ?? 'stationary'}. Nearby places loaded: ${nearbyPlaceCount}. User has profile: ${userProfile != null}.`;

    const response = await axios.post(
        `${API_BASE_URL}/api/llm/chat`,
        { systemPrompt, userContent },
        { timeout: 5000 }
    );

    const content = response.data;
    if (typeof content === 'string') return content.trim();
    if (typeof content?.spokenText === 'string') return content.spokenText.trim();
    return 'Good to see you. What are you in the mood for?';
}