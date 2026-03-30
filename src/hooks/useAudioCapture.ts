"use client";

import { useCallback, useRef, useState } from "react";
import { downsample, floatTo16BitPCM, int16ToBase64, calculateRMS } from "@/lib/pcm";

/** Sample rates */
const DEVICE_SAMPLE_RATE = 48000; // native rate on most hardware
const TARGET_SAMPLE_RATE = 16000;  // Gemini expects 16kHz

interface UseAudioCaptureOptions {
  /** Called with Base64-encoded Int16 PCM data ready to send over WS */
  onAudioData: (base64: string) => void;
  /** Called with RMS level 0–1 for VU meter */
  onLevel: (rms: number) => void;
}

interface UseAudioCaptureReturn {
  start: () => Promise<void>;
  stop: () => void;
  isActive: boolean;
}

export function useAudioCapture({
  onAudioData,
  onLevel,
}: UseAudioCaptureOptions): UseAudioCaptureReturn {
  const [isActive, setIsActive] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);

  const start = useCallback(async () => {
    if (isActive) return;

    // 1. Request microphone with echo cancellation, noise suppression, auto-gain
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        sampleRate: { ideal: DEVICE_SAMPLE_RATE },
        channelCount: { ideal: 1 },
      },
    });
    streamRef.current = stream;

    // 2. Create AudioContext
    const ctx = new AudioContext({ sampleRate: DEVICE_SAMPLE_RATE });
    audioCtxRef.current = ctx;

    // 3. Load the AudioWorklet module from public/
    await ctx.audioWorklet.addModule("/capture-processor.js");

    // 4. Create source from mic stream → worklet node
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "capture-processor");
    nodeRef.current = node;

    // 5. Handle messages from the worklet (Float32 chunks)
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const float32 = e.data;

      // Downsample from device rate → 16kHz
      const downsampled = downsample(float32, ctx.sampleRate, TARGET_SAMPLE_RATE);

      // Convert to Int16 PCM
      const int16 = floatTo16BitPCM(downsampled);

      // Base64-encode and send to the hook consumer
      const b64 = int16ToBase64(int16);
      onAudioData(b64);

      // Calculate RMS for VU meter
      onLevel(calculateRMS(downsampled));
    };

    // Wire mic → worklet (we don't connect to destination to avoid feedback)
    source.connect(node);
    // node is not connected to ctx.destination — no local playback of mic

    setIsActive(true);
  }, [isActive, onAudioData, onLevel]);

  const stop = useCallback(() => {
    // Disconnect worklet node
    if (nodeRef.current) {
      nodeRef.current.disconnect();
      nodeRef.current.port.onmessage = null;
      nodeRef.current = null;
    }

    // Stop mic tracks
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    // Close AudioContext
    if (audioCtxRef.current) {
      audioCtxRef.current.close();
      audioCtxRef.current = null;
    }

    setIsActive(false);
    onLevel(0);
  }, [onLevel]);

  return { start, stop, isActive };
}
