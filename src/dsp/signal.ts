export interface Harmonic {
  /** Integer multiple of the fundamental. */
  mult: number;
  amp: number;
  /** Phase offset in radians. */
  phase?: number;
}

export interface SignalOptions {
  sampleRate: number;
  /** Number of samples to generate. */
  length: number;
  phase?: number;
  amplitude?: number;
}

/** Generate a pure sine wave. */
export function generateSine(frequency: number, options: SignalOptions): Float32Array {
  const { sampleRate, length, phase = 0, amplitude = 0.8 } = options;
  const out = new Float32Array(length);
  const w = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin(w * i + phase);
  }
  return out;
}

/**
 * Generate a plucked-string-like harmonic-rich waveform. Defaults to a strong
 * 2nd and 3rd harmonic, which is the classic case where naive peak picking
 * and naive autocorrelation pick the wrong octave.
 */
export function generatePluck(frequency: number, options: SignalOptions, harmonics?: Harmonic[]): Float32Array {
  const { sampleRate, length, phase = 0, amplitude = 0.8 } = options;
  const partials: Harmonic[] = harmonics ?? [
    { mult: 1, amp: 1, phase: 0 },
    { mult: 2, amp: 0.6, phase: 0.3 },
    { mult: 3, amp: 0.35, phase: 1.1 },
  ];
  const out = new Float32Array(length);
  // Normalise so the peak stays comfortably below 1.0 regardless of partials.
  const norm = amplitude / partials.reduce((sum, h) => sum + Math.abs(h.amp), 0);
  const base = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (const h of partials) {
      sum += h.amp * Math.sin(base * h.mult * i + phase * h.mult + (h.phase ?? 0));
    }
    out[i] = sum * norm;
  }
  return out;
}

/** Deterministic PRNG (mulberry32) so noise-based tests are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Add deterministic white noise with the given RMS level (in linear amplitude). */
export function addNoise(samples: Float32Array, rms: number, seed = 1): Float32Array {
  const random = mulberry32(seed);
  // Box–Muller for approximately Gaussian noise.
  for (let i = 0; i < samples.length; i += 2) {
    const u1 = Math.max(1e-12, random());
    const u2 = random();
    const mag = rms * Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    samples[i] += mag * Math.cos(angle);
    if (i + 1 < samples.length) samples[i + 1] += mag * Math.sin(angle);
  }
  return samples;
}

/** Exponentially decaying amplitude envelope for pluck simulations. */
export function applyDecay(samples: Float32Array, sampleRate: number, decayPerSecond: number): Float32Array {
  const factor = Math.exp(-decayPerSecond / sampleRate);
  let env = 1;
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= env;
    env *= factor;
  }
  return samples;
}
