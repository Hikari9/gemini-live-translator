"use client";

import { useCallback, useRef, useState } from "react";
import { base64ToAudioBuffer } from "@/lib/pcm";

/**
 * Audio playback queue.
 *
 * Incoming PCM chunks from Gemini arrive as Base64-encoded 24kHz Int16 mono.
 * We decode them into AudioBuffers and schedule them using precise timing
 * (nextPlayTime) to stitch chunks together seamlessly — no gaps, no overlap,
 * no stutter.
 */

interface UseAudioPlaybackReturn {
  /** Enqueue a Base64 PCM chunk for playback */
  enqueue: (base64: string) => void;
  /** Start the AudioContext (must be called from user gesture) */
  start: () => void;
  /** Stop playback and flush the queue */
  stop: () => void;
  /** Whether audio is currently playing out */
  isSpeaking: boolean;
}

export function useAudioPlayback(): UseAudioPlaybackReturn {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const speakingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const getCtx = useCallback((): AudioContext => {
    if (!ctxRef.current || ctxRef.current.state === "closed") {
      ctxRef.current = new AudioContext({ sampleRate: 24000 });
    }
    return ctxRef.current;
  }, []);

  const markSpeaking = useCallback((durationMs: number) => {
    setIsSpeaking(true);
    if (speakingTimerRef.current) clearTimeout(speakingTimerRef.current);
    speakingTimerRef.current = setTimeout(() => setIsSpeaking(false), durationMs + 200);
  }, []);

  const enqueue = useCallback(
    (base64: string) => {
      const ctx = getCtx();

      let audioBuffer: AudioBuffer;
      try {
        audioBuffer = base64ToAudioBuffer(base64, ctx, 24000);
      } catch {
        return; // malformed chunk, skip
      }

      if (audioBuffer.length === 0) return;

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      // Schedule this chunk to play exactly when the previous one ends
      const now = ctx.currentTime;
      if (nextPlayTimeRef.current < now + 0.01) {
        // Nothing queued or we're behind — play ASAP with a tiny lead
        nextPlayTimeRef.current = now + 0.05;
      }

      source.start(nextPlayTimeRef.current);
      sourcesRef.current.push(source);

      // Advance the play cursor
      nextPlayTimeRef.current += audioBuffer.duration;

      // Track speaking state
      const msUntilEnd = (nextPlayTimeRef.current - now) * 1000;
      markSpeaking(msUntilEnd);

      // Clean up finished sources
      source.onended = () => {
        sourcesRef.current = sourcesRef.current.filter((s) => s !== source);
      };
    },
    [getCtx, markSpeaking]
  );

  const start = useCallback(() => {
    getCtx(); // ensure AudioContext exists (call from user gesture)
  }, [getCtx]);

  const stop = useCallback(() => {
    // Stop all scheduled sources
    for (const source of sourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // already stopped
      }
    }
    sourcesRef.current = [];

    // Reset play cursor
    nextPlayTimeRef.current = 0;

    // Close context
    if (ctxRef.current) {
      ctxRef.current.close();
      ctxRef.current = null;
    }

    if (speakingTimerRef.current) {
      clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    setIsSpeaking(false);
  }, []);

  return { enqueue, start, stop, isSpeaking };
}
