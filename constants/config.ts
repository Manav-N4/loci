// Client-side safe — these are designed to be public
export const CONFIG = {
  supabase: {
    url: process.env.EXPO_PUBLIC_SUPABASE_URL || '',
    anonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '',
  },
};

// These never leave your backend — do not add EXPO_PUBLIC_ prefix
// Access these only from your Express backend, never from the app directly
export const SERVER_CONFIG = {
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
  },
  deepgram: {
    apiKey: process.env.DEEPGRAM_API_KEY || '',
  },
  googlePlaces: {
    apiKey: process.env.GOOGLE_PLACES_API_KEY || '',
  },
};

// Runtime check — call this when your Express server starts
// so you know immediately if any key is missing
export const validateServerConfig = (): void => {
  const missing: string[] = [];

  if (!SERVER_CONFIG.openai.apiKey) missing.push('OPENAI_API_KEY');
  if (!SERVER_CONFIG.deepgram.apiKey) missing.push('DEEPGRAM_API_KEY');
  if (!SERVER_CONFIG.googlePlaces.apiKey) missing.push('GOOGLE_PLACES_API_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
};