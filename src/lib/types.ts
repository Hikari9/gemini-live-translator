/**
 * Shared types for the Gemini Live Translator.
 */

/** Connection state for the WebSocket */
export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting" | "error";

/** Overall streaming status */
export type StreamingStatus = "idle" | "streaming" | "stopping";

/** Metrics exposed to the UI */
export interface StreamMetrics {
  /** Root-mean-square mic level 0–1 */
  micLevel: number;
  /** Bytes sent upstream */
  bytesSent: number;
  /** Bytes received downstream */
  bytesReceived: number;
  /** Number of audio chunks received from Gemini */
  chunksPlayed: number;
}

/** Config for the Gemini Live session */
export interface GeminiConfig {
  apiKey: string;
  /** Gemini model identifier */
  model: string;
  /** Voice to use for TTS output */
  voiceName: string;
  /** System instruction for the translator */
  systemInstruction: string;
}
