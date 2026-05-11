import * as FileSystem from 'expo-file-system/legacy';
import { Audio } from 'expo-av';
import axios from 'axios';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RecordingResult {
    uri: string;
    durationMs: number;
}

export interface TranscriptionResult {
    text: string;
    confidence: number;
    durationMs: number;
}

// ─── Recording ────────────────────────────────────────────────────────────────

let activeRecording: Audio.Recording | null = null;

export async function startRecording(): Promise<void> {
    const permission = await Audio.requestPermissionsAsync();
    if (permission.status !== 'granted') {
        throw new Error('Microphone permission not granted');
    }

    if (activeRecording) {
        await stopRecording().catch(() => null);
    }

    await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
    });

    const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
    );

    activeRecording = recording;
}

export async function stopRecording(): Promise<RecordingResult | null> {
    if (!activeRecording) {
        return null;
    }

    await activeRecording.stopAndUnloadAsync();
    const status = await activeRecording.getStatusAsync();
    const uri = activeRecording.getURI();
    activeRecording = null;

    await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
    });

    if (!uri) throw new Error('Recording URI is null after stop');

    return {
        uri,
        durationMs: status.canRecord ? 0 : (status.durationMillis ?? 0),
    };
}

export function isRecording(): boolean {
    return activeRecording !== null;
}

// ─── Transcription ────────────────────────────────────────────────────────────

export async function transcribeAudio(
    recordingUri: string
): Promise<TranscriptionResult> {
    const startTime = Date.now();

    const base64Audio = await FileSystem.readAsStringAsync(recordingUri, {
        encoding: FileSystem.EncodingType.Base64,
    });

    // Delete immediately — never persist raw audio
    await FileSystem.deleteAsync(recordingUri, { idempotent: true });

    const response = await axios.post(
        `${API_BASE_URL}/api/voice/transcribe`,
        { audio: base64Audio, mimeType: 'audio/m4a' },
        {
            timeout: 6000,
            headers: { 'Content-Type': 'application/json' },
        }
    );

    const { text, confidence } = response.data;

    return {
        text: (text ?? '').trim(),
        confidence: confidence ?? 1.0,
        durationMs: Date.now() - startTime,
    };
}