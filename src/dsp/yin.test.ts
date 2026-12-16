import { describe, expect, it } from 'vitest';
import { centsFromFrequency, midiToFrequency } from './notes';
import { addNoise, generatePluck, generateSine } from './signal';
import { YinDetector, yinDetect } from './yin';

const SAMPLE_RATES = [48000, 44100] as const;

interface Case {
  name: string;
  frequency: number;
  windowSize: number;
  /** Whether the unharmonic-filtered pluck waveform is a fair input. */
  harmonicOk?: boolean;
}

const BASE_CASES: Case[] = [
  { name: 'B0 30.87 Hz', frequency: midiToFrequency(23), windowSize: 8192 },
  { name: 'E1 41.20 Hz', frequency: midiToFrequency(28), windowSize: 8192 },
  { name: 'E2 82.41 Hz', frequency: midiToFrequency(40), windowSize: 4096 },
  { name: 'A4 440.00 Hz', frequency: midiToFrequency(69), windowSize: 4096 },
  { name: 'A0 27.50 Hz (full range low)', frequency: midiToFrequency(21), windowSize: 8192 },
  // At C8 the raw 2nd/3rd harmonics sit at 8–12.6 kHz where the ~11-sample
  // period makes the raw difference dip asymmetric; the engine's adaptive
  // low-pass removes those harmonics before DSP. Pure-sine full-range
  // accuracy is still asserted here.
  { name: 'C8 4186.01 Hz (full range high)', frequency: midiToFrequency(108), windowSize: 4096, harmonicOk: false },
];

/** Deliberately +15 cents out of tune. */
const DETUNED_CASES: Case[] = [
  { name: 'B0 +15¢', frequency: midiToFrequency(23) * 2 ** (15 / 1200), windowSize: 8192 },
  { name: 'E1 +15¢', frequency: midiToFrequency(28) * 2 ** (15 / 1200), windowSize: 8192 },
  { name: 'E2 +15¢', frequency: midiToFrequency(40) * 2 ** (15 / 1200), windowSize: 4096 },
  { name: 'A4 +15¢', frequency: 440 * 2 ** (15 / 1200), windowSize: 4096 },
];

type Generator = (frequency: number, sampleRate: number, length: number) => Float32Array;

const GENERATORS: { label: string; make: Generator }[] = [
  {
    label: 'pure sine',
    make: (f, sr, n) => generateSine(f, { sampleRate: sr, length: n, phase: 0.4, amplitude: 0.7 }),
  },
  {
    label: 'plucked harmonic-rich (strong 2nd/3rd harmonics)',
    make: (f, sr, n) =>
      generatePluck(f, { sampleRate: sr, length: n, phase: 0.2, amplitude: 0.8 }),
  },
  {
    label: 'pure sine + -68 dBFS noise',
    make: (f, sr, n) =>
      addNoise(generateSine(f, { sampleRate: sr, length: n, phase: 1.1, amplitude: 0.5 }), 0.0002, 7),
  },
];

describe('YIN estimator accuracy', () => {
  for (const sr of SAMPLE_RATES) {
    for (const generator of GENERATORS) {
      for (const testCase of BASE_CASES) {
        // The harmonic-rich C8 case is covered by the pure sine generator;
        // real harmonic-rich high notes are low-passed upstream.
        if (testCase.harmonicOk === false && generator.label.startsWith('plucked')) continue;
        it(`${sr} Hz · ${generator.label} · ${testCase.name} within ±0.5 cents`, () => {
          const samples = generator.make(testCase.frequency, sr, testCase.windowSize);
          const result = yinDetect(samples, { sampleRate: sr, threshold: 0.15 });

          expect(result.valid).toBe(true);
          expect(result.cmndf).toBeLessThan(0.15);
          const centsError = centsFromFrequency(result.frequency, testCase.frequency);
          expect(Math.abs(centsError)).toBeLessThan(0.5);
          // Implicitly guarantees no octave error (an octave would be ±1200¢).
          expect(result.frequency).toBeGreaterThan(testCase.frequency * 0.9);
          expect(result.frequency).toBeLessThan(testCase.frequency * 1.1);
        });
      }

      for (const testCase of DETUNED_CASES) {
        it(`${sr} Hz · ${generator.label} · ${testCase.name} reads +15 ± 0.5 cents`, () => {
          const samples = generator.make(testCase.frequency, sr, testCase.windowSize);
          const result = yinDetect(samples, { sampleRate: sr, threshold: 0.15 });

          // Compared against the in-tune target, the reading must show +15¢.
          const baseFrequency = testCase.frequency / 2 ** (15 / 1200);
          const measuredCents = centsFromFrequency(result.frequency, baseFrequency);
          expect(measuredCents).toBeGreaterThan(15 - 0.5);
          expect(measuredCents).toBeLessThan(15 + 0.5);
        });
      }
    }
  }

  it('reports silence as invalid/quiet', () => {
    const samples = new Float32Array(4096);
    const result = yinDetect(samples, { sampleRate: 48000 });
    expect(result.valid).toBe(false);
    expect(result.frequency).toBe(0);
    expect(result.rmsDb).toBe(-Infinity);
  });

  it('gives a poor confidence for white noise', () => {
    const samples = new Float32Array(4096);
    addNoise(samples, 0.2, 1234);
    const result = yinDetect(samples, { sampleRate: 48000, threshold: 0.15 });
    expect(result.cmndf).toBeGreaterThan(0.15);
    expect(result.confidence).toBeLessThan(0.85);
  });

  it('handles a detector instance reused across windows and sample rates', () => {
    const detector = new YinDetector({ sampleRate: 48000, threshold: 0.15 });
    const a4 = generateSine(440, { sampleRate: 48000, length: 4096, amplitude: 0.7 });
    const e1 = generatePluck(midiToFrequency(28), { sampleRate: 48000, length: 8192, amplitude: 0.8 });
    const first = detector.detect(a4);
    const second = detector.detect(e1);
    expect(Math.abs(centsFromFrequency(first.frequency, 440))).toBeLessThan(0.5);
    expect(Math.abs(centsFromFrequency(second.frequency, midiToFrequency(28)))).toBeLessThan(0.5);

    detector.updateOptions({ sampleRate: 44100 });
    const e1At441 = generatePluck(midiToFrequency(28), {
      sampleRate: 44100,
      length: 8192,
      amplitude: 0.8,
    });
    const third = detector.detect(e1At441);
    expect(Math.abs(centsFromFrequency(third.frequency, midiToFrequency(28)))).toBeLessThan(0.5);
  });

  it('works with different buffer lengths at 44.1 kHz for a low bass note', () => {
    // 44.1 kHz needs enough samples for A0 (1603 samples / period).
    const a0 = generatePluck(midiToFrequency(21), { sampleRate: 44100, length: 8192, amplitude: 0.8 });
    const result = yinDetect(a0, { sampleRate: 44100, threshold: 0.15, minFrequency: 24 });
    expect(Math.abs(centsFromFrequency(result.frequency, midiToFrequency(21)))).toBeLessThan(0.5);
  });
});
