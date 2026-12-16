import { analyzeFrequency, clamp, frequencyToMidi, MIDI_A0, MIDI_C8 } from './notes';

export interface TrackerOptions {
  a4: number;
  noiseGateDb: number;
  yinThreshold: number;
  lockToleranceCents: number;
  lockReleaseCents: number;
  lockHoldMs: number;
  medianLength: number;
  emaAlpha: number;
  minMidi: number;
  maxMidi: number;
}

export interface PitchFrame {
  /** Raw YIN fundamental in Hz. */
  frequency: number;
  /** CMNDF value at the selected dip. */
  cmndf: number;
  /** 1 − cmndf. */
  confidence: number;
  /** Window RMS in dBFS. */
  rmsDb: number;
  /** Monotonic timestamp in milliseconds. */
  timestamp: number;
}

export interface TrackerReading {
  active: boolean;
  midi: number;
  pitchClass: number;
  name: string;
  octave: number;
  label: string;
  /** Median + EMA smoothed frequency in Hz. */
  frequency: number;
  /** Raw frequency reported by YIN for the current frame. */
  rawFrequency: number;
  /** Target frequency of the quantised note at the current A4 reference. */
  targetFrequency: number;
  /** Signed deviation from the target note, positive = sharp. */
  cents: number;
  confidence: number;
  /** Smoothed RMS level in dBFS. */
  rmsDb: number;
  /** True while the reading is within the lock tolerance. */
  inTune: boolean;
  /** True once the pitch has stayed inside ±tolerance for lockHoldMs. */
  locked: boolean;
  /** True only on the frame the lock engaged. */
  justLocked: boolean;
  /** 0..1 progress towards lock. */
  lockProgress: number;
  /** True when this frame was discarded as an octave artefact. */
  octaveJumpRejected: boolean;
  timestamp: number;
}

export const DEFAULT_TRACKER_OPTIONS: TrackerOptions = {
  a4: 440,
  noiseGateDb: -55,
  yinThreshold: 0.15,
  lockToleranceCents: 3,
  lockReleaseCents: 4.5,
  lockHoldMs: 600,
  medianLength: 5,
  emaAlpha: 0.32,
  minMidi: MIDI_A0,
  maxMidi: MIDI_C8,
};

export function createEmptyReading(timestamp = 0): TrackerReading {
  const info = analyzeFrequency(440, 440);
  return {
    active: false,
    midi: info.midi,
    pitchClass: info.pitchClass,
    name: info.name,
    octave: info.octave,
    label: info.label,
    frequency: 0,
    rawFrequency: 0,
    targetFrequency: info.targetFrequency,
    cents: 0,
    confidence: 0,
    rmsDb: -Infinity,
    inTune: false,
    locked: false,
    justLocked: false,
    lockProgress: 0,
    octaveJumpRejected: false,
    timestamp,
  };
}

const RMS_ALPHA = 0.3;
/** Smoothed-RMS drop per frame that counts as sustain decay. */
const DECAY_DB_PER_FRAME = 0.05;
/** Consecutive octave-related frames required to accept a switch when not decaying. */
const OCTAVE_SWITCH_FRAMES = 4;
/** Semitone tolerance for "this candidate is the same pitch shifted by 1–2 octaves". */
const OCTAVE_SEMITONE_WINDOW = 0.75;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Turns noisy per-frame YIN estimates into a stable, musical reading:
 *   • noise gate + CMNDF acceptance
 *   • 5-frame median filter followed by EMA smoothing
 *   • anti-octave-jump guard that is especially strict while the note decays
 *   • ±tolerance lock timer with hysteresis release
 */
export class PitchTracker {
  private options: TrackerOptions;
  private candidateHistory: number[] = [];
  private smoothedFrequency = 0;
  private rmsEmaDb = -Infinity;

  private locked = false;
  private candidateSince: number | null = null;

  private octaveStreak = 0;
  private lastTimestamp = 0;

  constructor(options: Partial<TrackerOptions> = {}) {
    this.options = { ...DEFAULT_TRACKER_OPTIONS, ...options };
  }

  getOptions(): TrackerOptions {
    return this.options;
  }

  updateOptions(options: Partial<TrackerOptions>): void {
    this.options = { ...this.options, ...options };
    // Changing the musical reference or gate invalidates smoothed state.
    this.resetPitchState();
    this.lastTimestamp = 0;
    this.rmsEmaDb = -Infinity;
  }

  /** Clear all pitch history (call on source / buffer changes). */
  reset(): void {
    this.resetPitchState();
    this.rmsEmaDb = -Infinity;
  }

  private resetPitchState(): void {
    this.candidateHistory = [];
    this.smoothedFrequency = 0;
    this.locked = false;
    this.candidateSince = null;
    this.octaveStreak = 0;
  }

  private invalidReading(frame: PitchFrame, octaveJumpRejected = false): TrackerReading {
    const base = createEmptyReading(frame.timestamp);
    base.rmsDb = frame.rmsDb;
    base.confidence = frame.confidence;
    base.octaveJumpRejected = octaveJumpRejected;
    base.frequency = 0;
    base.rawFrequency = frame.frequency;
    return base;
  }

  process(frame: PitchFrame): TrackerReading {
    const opts = this.options;
    const timestamp = frame.timestamp;
    if (timestamp > this.lastTimestamp) this.lastTimestamp = timestamp;

    // --- RMS smoothing runs even on rejected frames (drives the VU) -------
    const prevRmsEma = this.rmsEmaDb;
    if (Number.isFinite(frame.rmsDb)) {
      this.rmsEmaDb = Number.isFinite(this.rmsEmaDb)
        ? this.rmsEmaDb + RMS_ALPHA * (frame.rmsDb - this.rmsEmaDb)
        : frame.rmsDb;
    } else {
      this.rmsEmaDb = frame.rmsDb;
    }
    const smoothedRmsDb = this.rmsEmaDb;

    // --- Acceptance checks ------------------------------------------------
    const midiExact = frame.frequency > 0 ? frequencyToMidi(frame.frequency, opts.a4) : NaN;
    const nearestMidi = Number.isFinite(midiExact) ? Math.round(midiExact) : NaN;
    const valid =
      Number.isFinite(frame.frequency) &&
      frame.frequency > 0 &&
      Number.isFinite(frame.rmsDb) &&
      frame.rmsDb >= opts.noiseGateDb &&
      Number.isFinite(frame.cmndf) &&
      frame.cmndf <= opts.yinThreshold &&
      Number.isFinite(nearestMidi) &&
      nearestMidi >= opts.minMidi &&
      nearestMidi <= opts.maxMidi;

    if (!valid) {
      this.resetPitchState();
      const out = this.invalidReading(frame);
      out.rmsDb = smoothedRmsDb;
      return out;
    }

    // --- Anti-octave-jump guard ------------------------------------------
    let octaveJumpRejected = false;
    if (this.smoothedFrequency > 0) {
      const semitoneGap = Math.abs(12 * Math.log2(frame.frequency / this.smoothedFrequency));
      const octaveRelated =
        Math.abs(semitoneGap - 12) <= OCTAVE_SEMITONE_WINDOW ||
        Math.abs(semitoneGap - 24) <= OCTAVE_SEMITONE_WINDOW;

      if (octaveRelated) {
        // Decaying sustain -> a sudden octave-related candidate is almost
        // always a harmonic artefact; hold the previous pitch indefinitely.
        // "Decaying" means the smoothed level is still falling this frame; as
        // soon as the level stabilises the smoothed RMS stops dropping and
        // the normal consecutive-frame confirmation applies again.
        const decaying =
          Number.isFinite(prevRmsEma) &&
          Number.isFinite(this.rmsEmaDb) &&
          this.rmsEmaDb < prevRmsEma - DECAY_DB_PER_FRAME;
        if (decaying) {
          this.octaveStreak = 0;
          octaveJumpRejected = true;
        } else {
          this.octaveStreak++;
          if (this.octaveStreak < OCTAVE_SWITCH_FRAMES) {
            octaveJumpRejected = true;
          } else {
            // A genuinely re-fretted octave: adopt the new pitch immediately
            // and drop stale history from the old octave.
            this.smoothedFrequency = frame.frequency;
            this.candidateHistory = [frame.frequency];
            this.candidateSince = null;
            this.locked = false;
            this.octaveStreak = 0;
          }
        }
      } else {
        this.octaveStreak = 0;
      }
    }

    if (octaveJumpRejected) {
      // Hold the previous musical reading; only refresh metering fields.
      return this.buildHeldReading(frame, smoothedRmsDb);
    }

    // --- Median filter + EMA smoothing -----------------------------------
    this.candidateHistory.push(frame.frequency);
    if (this.candidateHistory.length > opts.medianLength) this.candidateHistory.shift();
    const med = median(this.candidateHistory);

    if (this.smoothedFrequency <= 0) {
      this.smoothedFrequency = med;
    } else {
      this.smoothedFrequency += opts.emaAlpha * (med - this.smoothedFrequency);
    }

    return this.buildActiveReading(frame, smoothedRmsDb);
  }

  private buildHeldReading(frame: PitchFrame, smoothedRmsDb: number): TrackerReading {
    const opts = this.options;
    if (this.smoothedFrequency <= 0) {
      const out = this.invalidReading(frame, true);
      out.rmsDb = smoothedRmsDb;
      return out;
    }
    const info = analyzeFrequency(this.smoothedFrequency, opts.a4);
    return {
      active: true,
      midi: info.midi,
      pitchClass: info.pitchClass,
      name: info.name,
      octave: info.octave,
      label: info.label,
      frequency: this.smoothedFrequency,
      rawFrequency: frame.frequency,
      targetFrequency: info.targetFrequency,
      cents: info.cents,
      confidence: clamp(frame.confidence, 0, 1),
      rmsDb: smoothedRmsDb,
      inTune: Math.abs(info.cents) <= opts.lockToleranceCents,
      locked: this.locked,
      justLocked: false,
      lockProgress: this.locked ? 1 : 0,
      octaveJumpRejected: true,
      timestamp: this.lastTimestamp,
    };
  }

  private buildActiveReading(frame: PitchFrame, smoothedRmsDb: number): TrackerReading {
    const opts = this.options;
    const frequency = this.smoothedFrequency;
    const info = analyzeFrequency(frequency, opts.a4);
    const absCents = Math.abs(info.cents);
    const inTune = absCents <= opts.lockToleranceCents;

    let justLocked = false;
    if (this.locked) {
      if (absCents > opts.lockReleaseCents) {
        this.locked = false;
        this.candidateSince = null;
      }
    } else if (inTune) {
      if (this.candidateSince === null) this.candidateSince = this.lastTimestamp;
      const elapsed = this.lastTimestamp - this.candidateSince;
      if (elapsed >= opts.lockHoldMs) {
        this.locked = true;
        this.candidateSince = null;
        justLocked = true;
      }
    } else {
      this.candidateSince = null;
    }

    let lockProgress = 0;
    if (this.locked) {
      lockProgress = 1;
    } else if (this.candidateSince !== null) {
      const elapsed = this.lastTimestamp - this.candidateSince;
      lockProgress = clamp(elapsed / opts.lockHoldMs, 0, 1);
    }

    return {
      active: true,
      midi: info.midi,
      pitchClass: info.pitchClass,
      name: info.name,
      octave: info.octave,
      label: info.label,
      frequency,
      rawFrequency: frame.frequency,
      targetFrequency: info.targetFrequency,
      cents: info.cents,
      confidence: clamp(frame.confidence, 0, 1),
      rmsDb: smoothedRmsDb,
      inTune,
      locked: this.locked,
      justLocked,
      lockProgress,
      octaveJumpRejected: false,
      timestamp: this.lastTimestamp,
    };
  }
}
