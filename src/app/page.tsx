"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAudioCapture } from "@/hooks/useAudioCapture";
import { useGeminiWebSocket } from "@/hooks/useGeminiWebSocket";
import { useAudioPlayback } from "@/hooks/useAudioPlayback";
import type { ConnectionState, StreamMetrics, GeminiConfig } from "@/lib/types";

// ---------------------------------------------------------------------------
// Default Gemini config (user-supplied API key overrides)
// ---------------------------------------------------------------------------
const DEFAULT_SYSTEM_INSTRUCTION = `You are a real-time simultaneous translator for a live sermon. Do not wait for the speaker to finish their sentences. Translate continuously into conversational Taglish as soon as you have enough context. Stay 2-3 seconds behind the speaker. Maintain a respectful yet engaging energy.`;

const DEFAULT_CONFIG: Omit<GeminiConfig, "apiKey"> = {
  model: "models/gemini-2.0-flash-live-preview-04-09",
  voiceName: "Aoede",
  systemInstruction: DEFAULT_SYSTEM_INSTRUCTION,
};

// ---------------------------------------------------------------------------
// VU Meter component
// ---------------------------------------------------------------------------
function VUMeter({ level, label, color }: { level: number; label: string; color: string }) {
  const pct = Math.min(100, level * 400);
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-mono text-zinc-400 w-16 shrink-0">{label}</span>
      <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-75 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-mono text-zinc-500 w-10 text-right">
        {Math.round(pct)}%
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status dot
// ---------------------------------------------------------------------------
function StatusDot({ state }: { state: ConnectionState }) {
  const colors: Record<ConnectionState, string> = {
    connected: "bg-emerald-500 shadow-emerald-500/50",
    connecting: "bg-amber-500 shadow-amber-500/50 animate-pulse",
    reconnecting: "bg-amber-500 shadow-amber-500/50 animate-pulse",
    disconnected: "bg-zinc-600",
    error: "bg-red-500 shadow-red-500/50",
  };
  return (
    <span
      className={`inline-block w-2.5 h-2.5 rounded-full shadow-lg ${colors[state]}`}
    />
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function HomePage() {
  const [apiKey, setApiKey] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [transcript, setTranscript] = useState<string[]>([]);
  const [status, setStatus] = useState<"idle" | "streaming">("idle");
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  const metricsRef = useRef<StreamMetrics>({
    micLevel: 0,
    bytesSent: 0,
    bytesReceived: 0,
    chunksPlayed: 0,
  });
  const [metrics, setMetrics] = useState(metricsRef.current);

  // Periodic metrics tick
  useEffect(() => {
    const id = setInterval(() => {
      setMetrics({ ...metricsRef.current });
    }, 200);
    return () => clearInterval(id);
  }, []);

  // --- Audio playback queue ---
  const playback = useAudioPlayback();

  // --- WebSocket ---
  const ws = useGeminiWebSocket({
    config: { ...DEFAULT_CONFIG, apiKey: apiKey || "MISSING" },
    onAudioResponse: useCallback(
      (b64: string) => {
        metricsRef.current.bytesReceived += b64.length;
        metricsRef.current.chunksPlayed++;
        playback.enqueue(b64);
      },
      [playback]
    ),
    onTranscript: useCallback((text: string) => {
      setTranscript((prev) => {
        const next = [...prev, text];
        return next.length > 200 ? next.slice(-200) : next;
      });
    }, []),
  });

  // --- Audio capture ---
  const capture = useAudioCapture({
    onAudioData: useCallback(
      (b64: string) => {
        ws.sendAudio(b64);
        metricsRef.current.bytesSent += b64.length;
      },
      [ws]
    ),
    onLevel: useCallback((rms: number) => {
      metricsRef.current.micLevel = rms;
      setMicLevel(rms);
    }, []),
  });

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  // --- Start / Stop ---
  const handleStart = async () => {
    if (!apiKey.trim()) return;
    playback.start(); // must happen in user gesture
    ws.connect();
    await capture.start();
    setStatus("streaming");
  };

  const handleStop = () => {
    capture.stop();
    ws.disconnect();
    playback.stop();
    setStatus("idle");
  };

  const canStart = keySaved && apiKey.trim().length > 0;

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------
  return (
    <div className="min-h-full flex flex-col">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-sm font-bold">
            GL
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight">Gemini Live Translator</h1>
            <p className="text-xs text-zinc-500">Real-time Taglish Sermon Dubbing</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <StatusDot state={ws.connectionState} />
          <span className="text-xs font-mono text-zinc-400 uppercase">
            {ws.connectionState}
          </span>
        </div>
      </header>

      {/* ── Main content ────────────────────────────────────────────────── */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-0">
        {/* Left: Controls */}
        <section className="border-r border-zinc-800 p-6 flex flex-col gap-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Controls
          </h2>

          {/* API Key */}
          <div className="space-y-1.5">
            <label htmlFor="apikey" className="text-xs font-medium text-zinc-400">
              Gemini API Key
            </label>
            <div className="flex gap-2">
              <input
                id="apikey"
                type="password"
                placeholder="AIza..."
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setKeySaved(false);
                }}
                disabled={status === "streaming" || keySaved}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-violet-600 disabled:opacity-50"
              />
              {keySaved ? (
                <button
                  onClick={() => setKeySaved(false)}
                  disabled={status === "streaming"}
                  className="px-3 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-zinc-300 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  Edit
                </button>
              ) : (
                <button
                  onClick={() => apiKey.trim() && setKeySaved(true)}
                  disabled={!apiKey.trim() || status === "streaming"}
                  className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white text-xs font-medium transition-colors"
                >
                  Save
                </button>
              )}
            </div>
            <p className="text-[10px] text-zinc-600">
              {keySaved
                ? "✓ Key saved in session — click Edit to change."
                : "Paste your key and click Save to lock it in."}
            </p>
          </div>

          {/* Start / Stop */}
          {status === "idle" ? (
            <button
              onClick={handleStart}
              disabled={!canStart}
              className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors"
            >
              ▶ Start Streaming
            </button>
          ) : (
            <button
              onClick={handleStop}
              className="w-full py-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-sm transition-colors"
            >
              ■ Stop Streaming
            </button>
          )}

          {/* Metrics */}
          <div className="space-y-3 pt-4 border-t border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Metrics
            </h3>
            <div className="text-xs font-mono text-zinc-400 space-y-1">
              <div className="flex justify-between">
                <span>Sent</span>
                <span>{(metrics.bytesSent / 1024).toFixed(1)} KB</span>
              </div>
              <div className="flex justify-between">
                <span>Received</span>
                <span>{(metrics.bytesReceived / 1024).toFixed(1)} KB</span>
              </div>
              <div className="flex justify-between">
                <span>Chunks played</span>
                <span>{metrics.chunksPlayed}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Center: Activity meters */}
        <section className="border-r border-zinc-800 p-6 flex flex-col gap-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Activity
          </h2>

          <div className="space-y-4">
            <VUMeter level={micLevel} label="Mic" color="bg-emerald-500" />
            <VUMeter
              level={playback.isSpeaking ? 0.8 : 0}
              label="Speaker"
              color="bg-violet-500"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                capture.isActive ? "bg-emerald-500" : "bg-zinc-700"
              }`}
            />
            <span className="text-zinc-400">Microphone {capture.isActive ? "active" : "off"}</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                playback.isSpeaking ? "bg-violet-500 animate-pulse" : "bg-zinc-700"
              }`}
            />
            <span className="text-zinc-400">AI {playback.isSpeaking ? "speaking" : "silent"}</span>
          </div>
        </section>

        {/* Right: Transcript */}
        <section className="p-6 flex flex-col gap-4 min-h-0">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Transcript
          </h2>
          <div className="flex-1 overflow-y-auto space-y-1 min-h-[200px]">
            {transcript.length === 0 ? (
              <p className="text-xs text-zinc-600 italic">
                Waiting for translation output…
              </p>
            ) : (
              transcript.map((line, i) => (
                <p key={i} className="text-sm text-zinc-300 leading-relaxed">
                  {line}
                </p>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>
      </main>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer className="border-t border-zinc-800 px-6 py-2 flex items-center justify-between">
        <p className="text-[10px] text-zinc-600">
          Audio: 16kHz In / 24kHz Out · AudioWorklet · WebSocket Live API
        </p>
        <p className="text-[10px] text-zinc-600">
          Gemini 2.0 Flash Live · Voice: Aoede
        </p>
      </footer>
    </div>
  );
}
