/**
 * Pure-JS ring window used by the ScriptProcessor fallback when AudioWorklet
 * is unavailable (older mobile browsers, some in-app webviews).
 *
 * It mirrors the snapshot semantics of `public/pitch-processor.js`: frames are
 * emitted in chronological order once a full window has been collected, then
 * every `hopSize` samples.
 */
export class RingWindow {
  private windowSize: number;
  private hopSize: number;
  private ring: Float32Array;
  private writePos = 0;
  private totalSamples = 0;
  private sincePost = 0;

  constructor(windowSize: number, hopSize: number) {
    this.windowSize = Math.max(1, Math.floor(windowSize));
    this.hopSize = Math.max(1, Math.floor(hopSize));
    this.ring = new Float32Array(this.windowSize);
  }

  /** Resize and clear the ring. */
  configure(windowSize: number, hopSize: number): void {
    this.windowSize = Math.max(1, Math.floor(windowSize));
    this.hopSize = Math.max(1, Math.floor(hopSize));
    this.ring = new Float32Array(this.windowSize);
    this.reset();
  }

  /** Drop captured samples without changing the configuration. */
  reset(): void {
    this.writePos = 0;
    this.totalSamples = 0;
    this.sincePost = 0;
  }

  /** Push one block of mono samples. Returns a window snapshot when ready. */
  push(block: Float32Array): Float32Array | null {
    const ring = this.ring;
    const windowSize = this.windowSize;
    let writePos = this.writePos;

    for (let i = 0; i < block.length; i++) {
      ring[writePos++] = block[i];
      if (writePos >= windowSize) writePos = 0;
    }
    this.writePos = writePos;
    this.totalSamples += block.length;
    this.sincePost += block.length;

    if (this.totalSamples < windowSize || this.sincePost < this.hopSize) return null;

    this.sincePost %= this.hopSize;
    return this.snapshot();
  }

  /** Chronological copy of the last `windowSize` samples. */
  snapshot(): Float32Array {
    const n = this.windowSize;
    const out = new Float32Array(n);
    const split = this.writePos;
    if (split === 0) {
      out.set(this.ring, 0);
    } else {
      out.set(this.ring.subarray(split, n), 0);
      out.set(this.ring.subarray(0, split), n - split);
    }
    return out;
  }
}
