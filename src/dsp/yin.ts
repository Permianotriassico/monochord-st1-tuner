/**
 * YIN fundamental frequency estimator (de Cheveigné & Kawahara, 2002).
 *
 * Pipeline:
 *   1. Cumulative-mean-normalised difference function (CMNDF).
 *   2. First-dip selection below an absolute threshold (falling back to the
 *      global minimum, which avoids octave-UP errors on weak fundamentals).
 *   3. Sub-sample refinement: parabolic interpolation around the dip.
 *
 * The estimator is deliberately time-domain — no FFT peak picking.
 */

export interface YinOptions {
  sampleRate: number;
  /** Absolute CMNDF threshold used to pick the first dip (0 < t <= 1). */
  threshold?: number;
  /** Lowest fundamental the search is allowed to report. */
  minFrequency?: number;
  /** Highest fundamental (keeps the lag search away from lag 0). */
  maxFrequency?: number;
}

export interface YinResult {
  /** Estimated fundamental in Hz (0 when no analysis was possible). */
  frequency: number;
  /** Refined fractional lag in samples (0 when no analysis was possible). */
  refinedLag: number;
  /** CMNDF value at the selected dip (0 = perfectly periodic). */
  cmndf: number;
  /** 1 − cmndf, clamped to [0, 1]. */
  confidence: number;
  /** RMS level of the analysis window in dBFS (-Infinity for silence). */
  rmsDb: number;
  /** True when the buffer was too short to estimate anything. */
  valid: boolean;
}

export interface YinDetectorConfig extends YinOptions {
  threshold: number;
  minFrequency: number;
  maxFrequency: number;
}

const DEFAULTS: Omit<YinDetectorConfig, 'sampleRate'> = {
  threshold: 0.15,
  minFrequency: 24,
  maxFrequency: 4500,
};

const EPSILON = 1e-12;

/**
 * Parabolic vertex of a discrete minimum given cursor + its left/right
 * neighbours. Returns the offset from the cursor in samples, clamped to ±1.
 */
function parabolicOffset(left: number, center: number, right: number): number {
  const denom = left - 2 * center + right;
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-18) return 0;
  const delta = (0.5 * (left - right)) / denom;
  if (!Number.isFinite(delta)) return 0;
  return Math.max(-1, Math.min(1, delta));
}

export class YinDetector {
  private sampleRate: number;
  private threshold: number;
  private minFrequency: number;
  private maxFrequency: number;

  /** Reusable scratch buffers, grown on demand. */
  private diff = new Float64Array(0);
  private cmndf = new Float64Array(0);

  constructor(options: YinOptions) {
    this.sampleRate = options.sampleRate;
    this.threshold = options.threshold ?? DEFAULTS.threshold;
    this.minFrequency = options.minFrequency ?? DEFAULTS.minFrequency;
    this.maxFrequency = options.maxFrequency ?? DEFAULTS.maxFrequency;
  }

  updateOptions(options: Partial<YinOptions>): void {
    if (options.sampleRate !== undefined && options.sampleRate !== this.sampleRate) {
      this.sampleRate = options.sampleRate;
    }
    if (options.threshold !== undefined) this.threshold = options.threshold;
    if (options.minFrequency !== undefined) this.minFrequency = options.minFrequency;
    if (options.maxFrequency !== undefined) this.maxFrequency = options.maxFrequency;
  }

  getSampleRate(): number {
    return this.sampleRate;
  }

  /**
   * Analyse one window. `samples` may be any length (AudioWorklet snapshots are
   * 4096 or 8192 samples on this site); only the first half is used as the
   * integration window and the second half as the lag search region.
   */
  detect(samples: Float32Array): YinResult {
    const sr = this.sampleRate;
    const n = samples.length;

    // RMS over the whole window (used for the VU meter and the noise gate).
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const v = samples[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, n));
    const rmsDb = rms > 1e-9 ? 20 * Math.log10(rms) : -Infinity;

    // Digital silence (or denormal-level noise): nothing periodic to find.
    if (rms < 1e-7) {
      return { frequency: 0, refinedLag: 0, cmndf: 1, confidence: 0, rmsDb, valid: false };
    }

    // Integration window W takes half the buffer; the lag search uses samples
    // W .. W + tauMax - 1. This keeps bass windows (8192) affordable while
    // still covering A0 (27.5 Hz) at 44.1/48 kHz.
    const w = Math.floor(n / 2);
    const tauMax = Math.min(n - w, Math.floor(sr / this.minFrequency));
    const tauMin = Math.max(2, Math.ceil(sr / this.maxFrequency));

    if (w < 64 || tauMax < tauMin || tauMax < 2) {
      return { frequency: 0, refinedLag: 0, cmndf: 1, confidence: 0, rmsDb, valid: false };
    }

    if (this.diff.length < tauMax + 1) {
      this.diff = new Float64Array(tauMax + 1);
      this.cmndf = new Float64Array(tauMax + 1);
    }
    const d = this.diff;
    const cm = this.cmndf;

    // --- Step 1: squared-difference function d(τ) --------------------------
    // d[0] is never selected; the loop starts at 1 so index 0 can be used as
    // the lead-in element required by the parabolic interpolation below.
    d[0] = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      // Four-way unrolled accumulation helps JITs auto-vectorise.
      let i = 0;
      const w4 = w - 3;
      for (; i < w4; i += 4) {
        const a0 = samples[i] - samples[i + tau];
        const a1 = samples[i + 1] - samples[i + tau + 1];
        const a2 = samples[i + 2] - samples[i + tau + 2];
        const a3 = samples[i + 3] - samples[i + tau + 3];
        sum += a0 * a0 + a1 * a1 + a2 * a2 + a3 * a3;
      }
      for (; i < w; i++) {
        const a = samples[i] - samples[i + tau];
        sum += a * a;
      }
      d[tau] = sum;
    }

    // --- Step 2: cumulative mean normalised difference -------------------
    cm[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      runningSum += d[tau];
      cm[tau] = runningSum > EPSILON ? (d[tau] * tau) / runningSum : 1;
    }

    // --- Step 3: choose the dip ------------------------------------------
    let tauEstimate = -1;
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (cm[tau] < this.threshold) {
        // Walk down to the bottom of this dip so a slightly-before-the-bottom
        // crossing does not stop the search early.
        while (tau + 1 < tauMax && cm[tau + 1] < cm[tau]) tau++;
        tauEstimate = tau;
        break;
      }
    }
    if (tauEstimate < 0) {
      // No dip under the absolute threshold: fall back to the global minimum
      // in the permitted lag range. Callers decide whether the CMNDF is good
      // enough (PitchTracker rejects frames above its own threshold).
      let best = tauMin;
      for (let tau = tauMin + 1; tau <= tauMax; tau++) {
        if (cm[tau] < cm[best]) best = tau;
      }
      tauEstimate = best;
    }
    if (tauEstimate < 1 || tauEstimate > tauMax) {
      return { frequency: 0, refinedLag: 0, cmndf: 1, confidence: 0, rmsDb, valid: false };
    }

    const cmndfValue = cm[tauEstimate];

    // --- Step 4: parabolic interpolation ---------------------------------
    // Interpolate on the raw difference function d(τ): at the true period d is
    // locally symmetric, whereas the CMNDF carries a cumulative bias.
    let refinedLag = tauEstimate;
    if (tauEstimate > 1 && tauEstimate < tauMax) {
      const offset = parabolicOffset(d[tauEstimate - 1], d[tauEstimate], d[tauEstimate + 1]);
      refinedLag = tauEstimate + offset;
    }
    if (!Number.isFinite(refinedLag) || refinedLag <= 0) refinedLag = tauEstimate;

    // --- Step 5: frequency & confidence ----------------------------------
    const frequency = sr / refinedLag;
    const confidence = Math.max(0, Math.min(1, 1 - cmndfValue));

    return {
      frequency,
      refinedLag,
      cmndf: cmndfValue,
      confidence,
      rmsDb,
      valid: true,
    };
  }
}

/** One-shot convenience wrapper (allocates a detector per call). */
export function yinDetect(samples: Float32Array, options: YinOptions): YinResult {
  return new YinDetector(options).detect(samples);
}

/** True when the result sits under the absolute CMNDF threshold. */
export function isConfident(result: YinResult, threshold = DEFAULTS.threshold): boolean {
  return result.valid && result.frequency > 0 && result.cmndf <= threshold;
}
