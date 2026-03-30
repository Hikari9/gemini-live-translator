/**
 * AudioWorkletProcessor for capturing microphone audio.
 *
 * Runs on the audio thread — completely isolated from the main/UI thread.
 * Receives raw audio frames from the mic at the device's native sample rate,
 * and posts Float32Array buffers back to the main thread for conversion
 * to 16kHz Int16 PCM before streaming to the Gemini API.
 *
 * This file MUST live in the public/ directory so it can be loaded via
 * `audioContext.audioWorklet.addModule('/capture-processor.js')`.
 */

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // Buffer to accumulate samples before posting (reduces message overhead).
    // ~2048 samples at 16kHz ≈ 128ms of audio — a good latency/cost tradeoff.
    this.bufferSize = 2048;
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
  }

  /**
   * Called by the browser with blocks of 128 frames (at the native rate).
   * We accumulate into our internal buffer and flush when full.
   *
   * @param {Float32Array[][]} inputs — inputs[0][0] is the mono mic channel
   * @returns {boolean} true to keep the processor alive
   */
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const samples = input[0]; // Float32Array of 128 frames

    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.bufferIndex++] = samples[i];

      if (this.bufferIndex >= this.bufferSize) {
        // Copy the filled buffer and send to main thread
        this.port.postMessage(this.buffer.slice(0, this.bufferIndex));
        this.bufferIndex = 0;
      }
    }

    return true; // keep processor alive
  }
}

registerProcessor("capture-processor", CaptureProcessor);
