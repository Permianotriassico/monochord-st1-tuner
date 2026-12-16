/* global AudioWorkletProcessor, registerProcessor, sampleRate */
/**
 * MONOCHORD ST-1 pitch tap.
 *
 * Runs on the audio rendering thread and forwards chronological analysis
 * windows (4096 or 8192 samples) to the main thread every `hopSize` samples.
 * Keeping the ring buffer here means the DSP never misses samples because of
 * main-thread jank, and the main thread only receives ~23–47 small buffers
 * per second.
 */

class PitchTapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this._windowSize = PitchTapProcessor._clampInt(opts.windowSize, 2048, 16384, 4096);
    this._hopSize = PitchTapProcessor._clampInt(opts.hopSize, 256, 8192, 1024);
    this._allocate();
    this._port = this.port;
    this._port.onmessage = (event) => this._onMessage(event.data);
  }

  static _clampInt(value, min, max, fallback) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  _allocate() {
    this._ring = new Float32Array(this._windowSize);
    this._writePos = 0;
    this._totalSamples = 0;
    this._sincePost = 0;
  }

  _onMessage(message) {
    if (!message || message.type !== 'configure') return;
    const nextWindow = PitchTapProcessor._clampInt(message.windowSize, 2048, 16384, this._windowSize);
    const nextHop = PitchTapProcessor._clampInt(message.hopSize, 256, 8192, this._hopSize);
    const changed = nextWindow !== this._windowSize || nextHop !== this._hopSize;
    this._windowSize = nextWindow;
    this._hopSize = nextHop;
    if (changed) this._allocate();
    // Even when unchanged, a configure message means the caller wants a fresh
    // capture (source switch, preset change, debug frequency change).
    this._writePos = 0;
    this._totalSamples = 0;
    this._sincePost = 0;
  }

  _snapshot() {
    const n = this._windowSize;
    const out = new Float32Array(n);
    const split = this._writePos;
    // Oldest samples start at writePos (the next slot to overwrite).
    if (split === 0) {
      out.set(this._ring, 0);
    } else {
      out.set(this._ring.subarray(split, n), 0);
      out.set(this._ring.subarray(0, split), n - split);
    }
    return out;
  }

  process(inputs, outputs) {
    // Pass silence through so downstream nodes keep being pulled by the graph.
    const output = outputs[0];
    if (output) {
      for (let channel = 0; channel < output.length; channel++) {
        const out = output[channel];
        if (out) out.fill(0);
      }
    }

    const input = inputs[0];
    const channel = input && input[0] ? input[0] : null;
    if (!channel || channel.length === 0) return true;

    const ring = this._ring;
    const windowSize = this._windowSize;
    const hopSize = this._hopSize;
    let writePos = this._writePos;

    for (let i = 0; i < channel.length; i++) {
      ring[writePos] = channel[i];
      writePos++;
      if (writePos >= windowSize) writePos = 0;
    }
    this._writePos = writePos;

    const count = channel.length;
    this._totalSamples += count;
    this._sincePost += count;

    if (this._totalSamples >= windowSize && this._sincePost >= hopSize) {
      this._sincePost %= hopSize;
      const snapshot = this._snapshot();
      this._port.postMessage(snapshot.buffer, [snapshot.buffer]);
    }

    return true;
  }
}

registerProcessor('st1-pitch-tap', PitchTapProcessor);
