import { MovementMode } from '../services/location/locationService';

export interface UserLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: number;
  movementMode?: MovementMode;
}

export interface Place {
  id: string;
  name: string;
  description?: string;
  address?: string;
  rating?: number;
  totalRatings?: number;
  latitude: number;
  longitude: number;
  distanceMetres?: number;
  types: string[];
  priceLevel?: 0 | 1 | 2 | 3 | 4;
  openNow?: boolean;
  phoneNumber?: string;
  website?: string;
  photos?: string[];
  isBoosted?: boolean;
  boostScore?: number;
}

export interface Recommendation {
  id: string;
  place: Place;
  reasoning: string;
  rank: number;
  wasSpoken: boolean;
  wasActedOn: boolean;
  sessionId: string;
}

export interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  audioUrl?: string;
  timestamp: number;
  intent?: string;
}

export interface UserProfile {
  id: string;
  preferences: string[];
  dislikedCategories: string[];
  favoritePlaces: Place[];
  searchHistory: string[];
  languageCode: string;
  movementPatterns?: {
    typicalMorningMode: string;
    typicalEveningMode: string;
  };
}

export interface Session {
  id: string;
  userId: string;
  startTime: number;
  endTime?: number;
  startLocation: UserLocation;
  recommendations: Recommendation[];
  conversationHistory: ConversationTurn[];
}