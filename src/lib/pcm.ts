/**
 * PCM audio conversion utilities.
 *
 * Gemini Live API expects 16kHz, 16-bit, mono PCM (little-endian).
 * Server responses come as 24kHz PCM that we feed into AudioContext playback.
 */

/**
 * Downsample a Float32Array from one sample rate to another using linear interpolation.
 */
export function downsample(
  buffer: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate) return buffer;
  const ratio = fromRate / toRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const idx = Math.floor(srcIndex);
    const frac = srcIndex - idx;
    const a = buffer[idx] ?? 0;
    const b = buffer[idx + 1] ?? a;
    result[i] = a + (b - a) * frac;
  }
  return result;
}

/**
 * Convert Float32 [-1.0, 1.0] → Int16 [-32768, 32767] PCM.
 */
export function floatTo16BitPCM(buffer: Float32Array): Int16Array {
  const result = new Int16Array(buffer.length);
  for (let i = 0; i < buffer.length; i++) {
    const s = Math.max(-1, Math.min(1, buffer[i]));
    result[i] = s < 0 ? s * 32768 : s * 32767;
  }
  return result;
}

/**
 * Encode an Int16Array to a Base64 string (little-endian byte order).
 */
export function int16ToBase64(buffer: Int16Array): string {
  // Reinterpret the Int16Array as raw bytes
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  // Convert bytes → binary string → Base64
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Decode a Base64-encoded PCM string to an AudioBuffer for playback.
 * Assumes 24kHz, 16-bit, mono PCM (Gemini's output format).
 */
export function base64ToAudioBuffer(
  base64: string,
  ctx: AudioContext,
  sampleRate = 24000
): AudioBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  // Interpret as little-endian Int16
  const int16 = new Int16Array(bytes.buffer);
  // Convert to Float32 for AudioBuffer
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / (int16[i] < 0 ? 32768 : 32767);
  }
  const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
  audioBuffer.getChannelData(0).set(float32);
  return audioBuffer;
}

/**
 * Calculate RMS (root-mean-square) of a Float32Array for VU metering.
 */
export function calculateRMS(buffer: Float32Array): number {
  let sumSquares = 0;
  for (let i = 0; i < buffer.length; i++) {
    sumSquares += buffer[i] * buffer[i];
  }
  return Math.sqrt(sumSquares / buffer.length);
}
