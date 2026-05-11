import * as FileSystem from 'expo-file-system/legacy';
import { Audio, AVPlaybackStatus } from 'expo-av';
import axios from 'axios';
import { Buffer } from 'buffer';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PlaybackResult {
    durationMs: number;
}

// ─── State ────────────────────────────────────────────────────────────────────

let activeSound: Audio.Sound | null = null;

// ─── Synthesis + Playback ─────────────────────────────────────────────────────

export async function speak(text: string): Promise<PlaybackResult> {
    const startTime = Date.now();

    await stopSpeaking();

    const response = await axios.post(
        `${API_BASE_URL}/api/voice/synthesise`,
        { text },
        {
            timeout: 6000,
            responseType: 'arraybuffer',
            headers: { 'Content-Type': 'application/json' },
        }
    );

    const tempUri = `${FileSystem.cacheDirectory}loci_tts_${Date.now()}.mp3`;
    const base64Audio = Buffer.from(response.data).toString('base64');
    await FileSystem.writeAsStringAsync(tempUri, base64Audio, {
        encoding: FileSystem.EncodingType.Base64,
    });

    await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
    });

    const { sound } = await Audio.Sound.createAsync(
        { uri: tempUri },
        { shouldPlay: true }
    );

    activeSound = sound;

    await new Promise<void>((resolve) => {
        sound.setOnPlaybackStatusUpdate((status: AVPlaybackStatus) => {
            if (status.isLoaded && status.didJustFinish) {
                resolve();
            }
        });
    });

    await sound.unloadAsync();
    activeSound = null;
    await FileSystem.deleteAsync(tempUri, { idempotent: true });

    return { durationMs: Date.now() - startTime };
}

export async function stopSpeaking(): Promise<void> {
    if (activeSound) {
        try {
            await activeSound.stopAsync();
            await activeSound.unloadAsync();
        } catch {
            // Already unloaded — safe to ignore
        }
        activeSound = null;
    }
}

export function isSpeaking(): boolean {
    return activeSound !== null;
}