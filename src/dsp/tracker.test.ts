import { describe, expect, it } from 'vitest';
import { centsFromFrequency, midiToFrequency } from './notes';
import { addNoise, generatePluck } from './signal';
import { PitchTracker, type PitchFrame } from './tracker';
import { YinDetector } from './yin';

const E2 = midiToFrequency(40, 440); // 82.41 Hz
const E3 = midiToFrequency(52, 440); // 164.81 Hz
const A4 = 440;

function frame(frequency: number, timestamp: number, overrides: Partial<PitchFrame> = {}): PitchFrame {
  return {
    frequency,
    cmndf: 0.03,
    confidence: 0.97,
    rmsDb: -14,
    timestamp,
    ...overrides,
  };
}

function centsAt(cents: number, base = A4): number {
  return base * 2 ** (cents / 1200);
}

describe('PitchTracker', () => {
  it('reports an inactive reading below the noise gate', () => {
    const tracker = new PitchTracker({ noiseGateDb: -55 });
    const out = tracker.process(frame(440, 100, { rmsDb: -70 }));
    expect(out.active).toBe(false);
    expect(out.frequency).toBe(0);
    expect(out.locked).toBe(false);
  });

  it('reports an inactive reading when the CMNDF threshold is not met', () => {
    const tracker = new PitchTracker({ yinThreshold: 0.15 });
    const out = tracker.process(frame(440, 100, { cmndf: 0.3, confidence: 0.7 }));
    expect(out.active).toBe(false);
  });

  it('rejects out-of-range notes outside A0–C8', () => {
    const tracker = new PitchTracker();
    const below = tracker.process(frame(18, 100));
    expect(below.active).toBe(false);
    const above = tracker.process(frame(6000, 200));
    expect(above.active).toBe(false);
  });

  it('uses the current A4 reference for note and cents', () => {
    const tracker = new PitchTracker({ a4: 442 });
    const out = tracker.process(frame(442, 100));
    expect(out.active).toBe(true);
    expect(out.label).toBe('A4');
    expect(out.targetFrequency).toBeCloseTo(442, 8);
    expect(out.cents).toBeCloseTo(0, 8);
  });

  it('rejects a single outlier frame through the 5-frame median filter', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(440, 0));
    for (let i = 1; i < 6; i++) out = tracker.process(frame(440, i * 20));
    expect(out.frequency).toBeCloseTo(440, 6);

    // One wild frame (still inside the A4 bin) must not move the output.
    out = tracker.process(frame(centsAt(40), 140));
    expect(out.frequency).toBeCloseTo(440, 6);
    expect(out.cents).toBeCloseTo(0, 5);

    // Next normal frame: the outlier leaves the median untouched.
    out = tracker.process(frame(440, 160));
    expect(out.frequency).toBeCloseTo(440, 6);
  });

  it('smooths step changes with the EMA after the median fills', () => {
    const tracker = new PitchTracker({ emaAlpha: 0.3 });
    for (let i = 0; i < 5; i++) tracker.process(frame(440, i * 20));
    const readings: number[] = [];
    for (let i = 5; i < 16; i++) {
      readings.push(tracker.process(frame(444, i * 20)).frequency);
    }
    // The 5-frame median holds 440 for the first two 444 Hz frames …
    expect(readings[0]).toBeCloseTo(440, 6);
    expect(readings[1]).toBeCloseTo(440, 6);
    // … then the EMA glides towards 444 without ever jumping straight there.
    expect(readings[2]).toBeGreaterThan(440);
    expect(readings[2]).toBeLessThan(442);
    for (let i = 1; i < readings.length; i++) {
      expect(readings[i]).toBeGreaterThanOrEqual(readings[i - 1] - 1e-9);
    }
    expect(readings[readings.length - 1]).toBeGreaterThan(443);
    expect(readings[readings.length - 1]).toBeLessThan(444);
  });

  it('locks after 600 ms continuously inside ±3 cents and reports progress', () => {
    const tracker = new PitchTracker();
    const target = centsAt(2.0);
    const first = tracker.process(frame(target, 1000));
    expect(first.inTune).toBe(true);
    expect(first.locked).toBe(false);
    expect(first.lockProgress).toBe(0);

    const mid = tracker.process(frame(target, 1300));
    expect(mid.locked).toBe(false);
    expect(mid.lockProgress).toBeCloseTo(0.5, 6);

    const almost = tracker.process(frame(target, 1599));
    expect(almost.locked).toBe(false);
    expect(almost.lockProgress).toBeGreaterThan(0.99);

    const locked = tracker.process(frame(target, 1600));
    expect(locked.locked).toBe(true);
    expect(locked.justLocked).toBe(true);
    expect(locked.lockProgress).toBe(1);

    const after = tracker.process(frame(target, 1650));
    expect(after.locked).toBe(true);
    expect(after.justLocked).toBe(false);
  });

  it('resets the lock timer when the pitch leaves the ±3 cent window', () => {
    // No median/EMA lag here: we want to observe the lock timer directly.
    const tracker = new PitchTracker({ medianLength: 1, emaAlpha: 1 });
    tracker.process(frame(centsAt(2), 0));
    tracker.process(frame(centsAt(2), 400));
    const outOfTune = tracker.process(frame(centsAt(8), 450));
    expect(outOfTune.inTune).toBe(false);
    expect(outOfTune.lockProgress).toBe(0);

    // Return to tune: timing restarts from zero.
    const back = tracker.process(frame(centsAt(2), 500));
    expect(back.inTune).toBe(true);
    expect(back.lockProgress).toBe(0);
    expect(back.locked).toBe(false);
    const later = tracker.process(frame(centsAt(2), 900));
    expect(later.lockProgress).toBeCloseTo(400 / 600, 5);
    expect(later.locked).toBe(false);
    const final = tracker.process(frame(centsAt(2), 1100));
    expect(final.locked).toBe(true);
    expect(final.justLocked).toBe(true);
  });

  it('keeps the lock with hysteresis up to 4.5 cents and releases beyond it', () => {
    const tracker = new PitchTracker();
    const target = centsAt(0);
    // Reach lock.
    let out = tracker.process(frame(target, 0));
    for (let t = 50; t <= 600; t += 50) out = tracker.process(frame(target, t));
    expect(out.locked).toBe(true);

    // 4.0 cents is outside ±3 (inTune false) yet inside the 4.5 hysteresis.
    for (let i = 0; i < 20; i++) out = tracker.process(frame(centsAt(4), 650 + i * 20));
    expect(out.locked).toBe(true);
    expect(out.inTune).toBe(false);

    // 5.5 cents must release the lock.
    for (let i = 0; i < 25; i++) out = tracker.process(frame(centsAt(5.5), 1100 + i * 20));
    expect(out.locked).toBe(false);
    expect(out.cents).toBeGreaterThan(4.5);
  });

  it('clears all pitch state when the signal drops below the gate', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(440, 0));
    for (let t = 50; t <= 600; t += 50) out = tracker.process(frame(440, t));
    expect(out.locked).toBe(true);

    out = tracker.process(frame(440, 650, { rmsDb: -90 }));
    expect(out.active).toBe(false);
    expect(out.locked).toBe(false);
    expect(out.lockProgress).toBe(0);

    // After silence the median filter starts fresh: one frame is enough.
    out = tracker.process(frame(440, 700));
    expect(out.active).toBe(true);
    expect(out.frequency).toBeCloseTo(440, 5);
    expect(out.locked).toBe(false);
  });

  it('rejects octave-up candidates while the sustain decays', () => {
    const tracker = new PitchTracker();
    // Establish E2 at a healthy sustain level.
    let out = tracker.process(frame(E2, 0, { rmsDb: -12 }));
    for (let i = 1; i <= 10; i++) out = tracker.process(frame(E2, i * 20, { rmsDb: -12 }));
    expect(out.label).toBe('E2');

    // The fundamental vanishes; YIN now hears the 2nd harmonic (E3) while the
    // string decays. Every such frame must be refused and E2 held.
    for (let i = 1; i <= 30; i++) {
      out = tracker.process(frame(E3, 200 + i * 20, { rmsDb: -12 - i * 0.9 }));
      expect(out.active).toBe(true);
      expect(out.octaveJumpRejected).toBe(true);
      expect(out.label).toBe('E2');
      expect(out.frequency).toBeCloseTo(E2, 6);
    }
  });

  it('rejects a sudden octave-down candidate during steady sustain until confirmed', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(E3, 0, { rmsDb: -14 }));
    for (let i = 1; i <= 8; i++) out = tracker.process(frame(E3, i * 20, { rmsDb: -14 }));

    // Four consecutive octave candidates on a steady signal: first three held.
    out = tracker.process(frame(E2, 200, { rmsDb: -14 }));
    expect(out.octaveJumpRejected).toBe(true);
    expect(out.label).toBe('E3');
    out = tracker.process(frame(E2, 220, { rmsDb: -14 }));
    expect(out.label).toBe('E3');
    out = tracker.process(frame(E2, 240, { rmsDb: -14 }));
    expect(out.label).toBe('E3');

    // Fourth consecutive candidate is accepted as a real re-fret.
    out = tracker.process(frame(E2, 260, { rmsDb: -14 }));
    expect(out.octaveJumpRejected).toBe(false);
    expect(out.label).toBe('E2');
    expect(out.frequency).toBeCloseTo(E2, 4);
  });

  it('resets the octave confirmation streak when a normal frame arrives', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(E3, 0, { rmsDb: -14 }));
    for (let i = 1; i <= 5; i++) out = tracker.process(frame(E3, i * 20, { rmsDb: -14 }));

    out = tracker.process(frame(E2, 200, { rmsDb: -14 }));
    out = tracker.process(frame(E2, 220, { rmsDb: -14 }));
    out = tracker.process(frame(E2, 240, { rmsDb: -14 }));
    expect(out.label).toBe('E3');

    // Normal, non-octave frame (a fifth up) clears the octave streak.
    out = tracker.process(frame(midiToFrequency(59), 260, { rmsDb: -14 }));
    expect(out.octaveJumpRejected).toBe(false);

    // Now E3 must be confirmed again from scratch.
    out = tracker.process(frame(E2, 280, { rmsDb: -14 }));
    expect(out.octaveJumpRejected).toBe(true);
    out = tracker.process(frame(E2, 300, { rmsDb: -14 }));
    out = tracker.process(frame(E2, 320, { rmsDb: -14 }));
    expect(out.label).not.toBe('E2');
    out = tracker.process(frame(E2, 340, { rmsDb: -14 }));
    expect(out.label).toBe('E2');
  });

  it('accepts an octave change after decay stops and the new pitch is stable', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(E2, 0, { rmsDb: -12 }));
    for (let i = 1; i <= 8; i++) out = tracker.process(frame(E2, i * 20, { rmsDb: -12 }));

    // Decay with octave-up artefacts: held.
    for (let i = 1; i <= 10; i++) {
      out = tracker.process(frame(E3, 160 + i * 20, { rmsDb: -12 - i * 0.8 }));
      expect(out.octaveJumpRejected).toBe(true);
    }
    const held = -12 - 10 * 0.8;

    // Level becomes steady at the new octave. It takes a few frames for the
    // smoothed RMS to stop falling (decay detector), then four consecutive
    // steady octave frames confirm the genuine switch.
    out = tracker.process(frame(E3, 380, { rmsDb: held }));
    expect(out.octaveJumpRejected).toBe(true);
    expect(out.label).toBe('E2');

    let acceptedAt = -1;
    for (let i = 1; i <= 16; i++) {
      out = tracker.process(frame(E3, 380 + i * 20, { rmsDb: held }));
      expect(out.active).toBe(true);
      if (!out.octaveJumpRejected && acceptedAt < 0) acceptedAt = i;
    }
    expect(acceptedAt).toBeGreaterThanOrEqual(4);
    expect(acceptedAt).toBeLessThanOrEqual(12);
    expect(out.octaveJumpRejected).toBe(false);
    expect(out.label).toBe('E3');
    expect(out.frequency).toBeCloseTo(E3, 4);
  });

  it('holds the fundamental when YIN starts reporting the 2nd harmonic during decay (end-to-end)', () => {
    const sampleRate = 48000;
    const windowSize = 4096;
    const detector = new YinDetector({ sampleRate, threshold: 0.15 });
    const tracker = new PitchTracker({ noiseGateDb: -60, yinThreshold: 0.15 });

    const consume = (samples: Float32Array, timestamp: number) => {
      const yin = detector.detect(samples);
      return tracker.process({
        frequency: yin.frequency,
        cmndf: yin.cmndf,
        confidence: yin.confidence,
        rmsDb: yin.rmsDb,
        timestamp,
      });
    };

    // Healthy pluck: strong fundamental + harmonics at E2.
    const fundamentalRich = generatePluck(E2, { sampleRate, length: windowSize, amplitude: 0.8 });
    let out = consume(fundamentalRich, 0);
    for (let i = 1; i <= 6; i++) out = consume(fundamentalRich, i * 21.3);
    expect(out.active).toBe(true);
    expect(out.label).toBe('E2');
    expect(out.octaveJumpRejected).toBe(false);

    // Decay phase: fundamental disappears; a harmonic-only signal remains at
    // the octave (strong 2nd harmonic of E2 = E3). Amplitude falls smoothly.
    const harmonicOnly: Parameters<typeof generatePluck>[2] = [
      { mult: 1, amp: 1, phase: 0 },
      { mult: 2, amp: 2.2, phase: 0.4 },
    ];
    const harmonicBase = generatePluck(E3, { sampleRate, length: windowSize, amplitude: 0.5 }, harmonicOnly);
    let rejectedCount = 0;
    for (let i = 1; i <= 25; i++) {
      const decayed = new Float32Array(harmonicBase.length);
      const gain = 0.8 * Math.exp(-i * 0.06);
      for (let k = 0; k < harmonicBase.length; k++) decayed[k] = harmonicBase[k] * gain;
      addNoise(decayed, 0.0001, i);
      out = consume(decayed, 200 + i * 21.3);
      expect(out.active).toBe(true);
      expect(out.label).toBe('E2');
      if (out.octaveJumpRejected) rejectedCount++;
    }
    expect(rejectedCount).toBeGreaterThan(15);
    expect(out.frequency).toBeCloseTo(E2, 3);
  });

  it('resets and updates options cleanly', () => {
    const tracker = new PitchTracker();
    let out = tracker.process(frame(440, 0));
    for (let t = 50; t <= 650; t += 50) out = tracker.process(frame(440, t));
    expect(out.locked).toBe(true);

    tracker.reset();
    out = tracker.process(frame(440, 700));
    expect(out.locked).toBe(false);
    expect(out.frequency).toBeCloseTo(440, 8);

    tracker.updateOptions({ a4: 432 });
    out = tracker.process(frame(432, 720));
    expect(out.label).toBe('A4');
    expect(out.cents).toBeCloseTo(0, 5);
    expect(Math.abs(centsFromFrequency(out.frequency, 432))).toBeLessThan(0.2);
  });
});
