"use client";

import { useCallback, useRef, useState } from "react";
import type { ConnectionState, GeminiConfig } from "@/lib/types";

const WS_ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.LlmBidiService/BidiGenerateContent";

interface UseGeminiWebSocketOptions {
  config: GeminiConfig;
  /** Called with Base64 PCM audio data from the server */
  onAudioResponse: (base64: string) => void;
  /** Called when text transcript arrives (optional logging) */
  onTranscript?: (text: string) => void;
}

interface UseGeminiWebSocketReturn {
  connectionState: ConnectionState;
  connect: () => void;
  disconnect: () => void;
  sendAudio: (base64: string) => void;
  isStreaming: boolean;
}

export function useGeminiWebSocket({
  config,
  onAudioResponse,
  onTranscript,
}: UseGeminiWebSocketOptions): UseGeminiWebSocketReturn {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("disconnected");
  const [isStreaming, setIsStreaming] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const buildSetupPayload = useCallback(() => {
    return {
      setup: {
        model: config.model,
        generation_config: {
          response_modalities: ["AUDIO"],
          speech_config: {
            voice_config: {
              prebuilt_voice_config: { voice_name: config.voiceName },
            },
          },
        },
        realtime_input_config: {
          activity_handling: "NO_INTERRUPTION",
        },
        system_instruction: {
          parts: [
            {
              text: config.systemInstruction,
            },
          ],
        },
      },
    };
  }, [config]);

  /**
   * Parse incoming WebSocket messages from Gemini.
   * The API can return JSON with different shapes depending on content type.
   */
  const handleMessage = useCallback(
    (event: MessageEvent) => {
      // Binary frames are sometimes sent; handle gracefully
      if (event.data instanceof Blob) {
        // Some Gemini responses arrive as binary — skip for now
        return;
      }

      try {
        const msg = JSON.parse(event.data as string);

        // Audio data — look for inlineData in model turn parts
        if (msg.serverContent?.modelTurn?.parts) {
          for (const part of msg.serverContent.modelTurn.parts) {
            if (part.inlineData?.data && part.inlineData?.mimeType?.includes("audio")) {
              onAudioResponse(part.inlineData.data);
            }
            if (part.text && onTranscript) {
              onTranscript(part.text);
            }
          }
        }

        // Also handle the alternative draft path
        if (msg.serverContent?.modelDraft?.parts) {
          for (const part of msg.serverContent.modelDraft.parts) {
            if (part.inlineData?.data && part.inlineData?.mimeType?.includes("audio")) {
              onAudioResponse(part.inlineData.data);
            }
            if (part.text && onTranscript) {
              onTranscript(part.text);
            }
          }
        }

        // Turn complete signals
        if (msg.serverContent?.turnComplete) {
          // Could emit a "turn complete" signal if needed
        }
      } catch {
        // Non-JSON messages from the API — safe to ignore
      }
    },
    [onAudioResponse, onTranscript]
  );

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimerRef.current) return;
    setConnectionState("reconnecting");
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      connect();
    }, 2000);
  }, []);

  const connect = useCallback(() => {
    if (
      wsRef.current?.readyState === WebSocket.OPEN ||
      wsRef.current?.readyState === WebSocket.CONNECTING
    ) {
      return;
    }

    setConnectionState("connecting");

    const url = `${WS_ENDPOINT}?key=${encodeURIComponent(config.apiKey)}`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.onopen = () => {
      setConnectionState("connected");
      setIsStreaming(true);

      // Send the setup message immediately
      ws.send(JSON.stringify(buildSetupPayload()));
    };

    ws.onmessage = handleMessage;

    ws.onerror = () => {
      setConnectionState("error");
    };

    ws.onclose = (ev) => {
      setIsStreaming(false);
      // If we were streaming and didn't call disconnect() ourselves, auto-reconnect
      if (ev.code !== 1000) {
        scheduleReconnect();
      } else {
        setConnectionState("disconnected");
      }
    };
  }, [config.apiKey, buildSetupPayload, handleMessage, scheduleReconnect]);

  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close(1000, "User stopped streaming");
      wsRef.current = null;
    }
    setConnectionState("disconnected");
    setIsStreaming(false);
  }, []);

  const sendAudio = useCallback((base64: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(
      JSON.stringify({
        realtime_input: {
          media_chunks: [
            {
              mime_type: "audio/pcm",
              data: base64,
            },
          ],
        },
      })
    );
  }, []);

  return { connectionState, connect, disconnect, sendAudio, isStreaming };
}
