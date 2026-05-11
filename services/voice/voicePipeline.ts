import { startRecording, stopRecording, transcribeAudio, isRecording } from './sttService';
import { speak, stopSpeaking, isSpeaking } from './ttsService';
import { generateResponse, generateGreeting, LLMContext, LLMResponse } from '../llm/llmService';
import { Place, UserLocation, UserProfile, ConversationTurn } from '../../types';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PipelineCallbacks {
    onListeningStart?: () => void;
    onListeningEnd?: () => void;
    onTranscribed?: (text: string) => void;
    onResponseReady?: (response: LLMResponse) => void;
    onSpeakingStart?: () => void;
    onSpeakingEnd?: () => void;
    onError?: (error: Error) => void;
}

export interface PipelineContext {
    location: UserLocation;
    places: Place[];
    userProfile: UserProfile | null;
    conversationHistory: ConversationTurn[];
    sessionId: string;
}

export type PipelineState =
    | 'idle'
    | 'listening'
    | 'transcribing'
    | 'thinking'
    | 'speaking'
    | 'error';

// ─── Pipeline ─────────────────────────────────────────────────────────────────

let currentState: PipelineState = 'idle';

export function getPipelineState(): PipelineState {
    return currentState;
}

function setState(state: PipelineState): void {
    currentState = state;
}

// Full turn: record → transcribe → LLM → speak
export async function runVoiceTurn(
    ctx: PipelineContext,
    callbacks: PipelineCallbacks = {}
): Promise<LLMResponse | null> {
    // Don't start a new turn if already busy
    if (currentState !== 'idle') return null;

    try {
        // 1. Listen
        setState('listening');
        callbacks.onListeningStart?.();
        await startRecording();

        // Caller is responsible for calling endVoiceTurn() when user stops speaking.
        // This function suspends here — execution continues in endVoiceTurn().
        return null;
    } catch (err) {
        setState('error');
        callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        return null;
    }
}

// Called when user lifts finger / VAD detects silence
export async function endVoiceTurn(
    ctx: PipelineContext,
    callbacks: PipelineCallbacks = {}
): Promise<LLMResponse | null> {
    if (currentState !== 'listening') return null;

    try {
        // 2. Stop recording
        setState('transcribing');
        callbacks.onListeningEnd?.();

        const recording = await stopRecording();

        if (!recording) {
            setState('idle');
            return null; // Recording never fully started (e.g., fast tap or permission prompt)
        }

        // 3. Transcribe (Deepgram via backend)
        const transcription = await transcribeAudio(recording.uri);

        if (!transcription.text) {
            setState('idle');
            return null; // Silence or noise — do nothing
        }

        callbacks.onTranscribed?.(transcription.text);

        // 4. LLM
        setState('thinking');
        const llmCtx: LLMContext = {
            location: ctx.location,
            places: ctx.places,
            userProfile: ctx.userProfile,
            conversationHistory: ctx.conversationHistory,
            userMessage: transcription.text,
            sessionId: ctx.sessionId,
        };

        const response = await generateResponse(llmCtx);
        callbacks.onResponseReady?.(response);

        // 5. Speak
        setState('speaking');
        callbacks.onSpeakingStart?.();
        await speak(response.spokenText);
        callbacks.onSpeakingEnd?.();

        setState('idle');
        return response;
    } catch (err) {
        setState('error');
        callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        return null;
    }
}

// Warm greeting — fires once at session start while STT/TTS warm up
export async function runGreeting(
    location: UserLocation,
    userProfile: UserProfile | null,
    nearbyPlaceCount: number,
    callbacks: Pick<PipelineCallbacks, 'onSpeakingStart' | 'onSpeakingEnd' | 'onError'> = {}
): Promise<string> {
    try {
        setState('speaking');
        callbacks.onSpeakingStart?.();

        const greeting = await generateGreeting(location, userProfile, nearbyPlaceCount);
        await speak(greeting);

        callbacks.onSpeakingEnd?.();
        setState('idle');

        return greeting;
    } catch (err) {
        setState('error');
        callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        return '';
    }
}

// Interrupt — stops speaking and resets to idle
export async function interruptPipeline(): Promise<void> {
    await stopSpeaking();
    if (isRecording()) {
        await stopRecording().catch(() => null);
    }
    setState('idle');
}