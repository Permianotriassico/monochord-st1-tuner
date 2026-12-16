import { describe, expect, it } from 'vitest';
import {
  analyzeFrequency,
  centsFromFrequency,
  formatCents,
  formatFrequency,
  frequencyToMidi,
  midiToFrequency,
  midiToLabel,
  MIDI_A0,
  MIDI_C8,
} from './notes';

describe('notes', () => {
  it('maps MIDI notes to the standard equal-tempered frequencies', () => {
    expect(midiToFrequency(69, 440)).toBeCloseTo(440, 9);
    expect(midiToFrequency(69, 442)).toBeCloseTo(442, 9);
    // Anchors from the tuning modes.
    expect(midiToFrequency(23, 440)).toBeCloseTo(30.8677, 3); // B0
    expect(midiToFrequency(28, 440)).toBeCloseTo(41.2034, 3); // E1
    expect(midiToFrequency(40, 440)).toBeCloseTo(82.4069, 3); // E2
    expect(midiToFrequency(21, 440)).toBeCloseTo(27.5, 9); // A0
    expect(midiToFrequency(108, 440)).toBeCloseTo(4186.009, 2); // C8
  });

  it('round-trips MIDI and frequency', () => {
    for (const midi of [MIDI_A0, 28, 40, 45, 57, 69, MIDI_C8]) {
      expect(frequencyToMidi(midiToFrequency(midi), 440)).toBeCloseTo(midi, 9);
    }
    expect(frequencyToMidi(442, 442)).toBeCloseTo(69, 9);
  });

  it('converts frequency ratios to cents', () => {
    expect(centsFromFrequency(440, 440)).toBe(0);
    const sharp15Percent = 440 * 2 ** (15 / 1200);
    expect(centsFromFrequency(sharp15Percent, 440)).toBeCloseTo(15, 9);
    expect(centsFromFrequency(220, 440)).toBeCloseTo(-1200, 9);
  });

  it('analyses the nearest note, octave and deviation', () => {
    const low = analyzeFrequency(41.2034, 440);
    expect(low.label).toBe('E1');
    expect(low.midi).toBe(28);
    expect(low.octave).toBe(1);
    expect(low.cents).toBeGreaterThan(-2);
    expect(low.cents).toBeLessThan(2);

    const a4 = analyzeFrequency(440, 440);
    expect(a4.label).toBe('A4');
    expect(a4.cents).toBe(0);

    const a4at442 = analyzeFrequency(442, 442);
    expect(a4at442.label).toBe('A4');
    expect(a4at442.cents).toBe(0);

    const detuned = analyzeFrequency(440 * 2 ** (-2.1 / 1200), 440);
    expect(detuned.label).toBe('A4');
    expect(detuned.cents).toBeCloseTo(-2.1, 6);

    expect(analyzeFrequency(27.5, 440).label).toBe('A0');
    expect(analyzeFrequency(4186.009, 440).label).toBe('C8');
  });

  it('formats labels, cents and frequencies', () => {
    expect(midiToLabel(21)).toBe('A0');
    expect(midiToLabel(23)).toBe('B0');
    expect(midiToLabel(28)).toBe('E1');
    expect(midiToLabel(40)).toBe('E2');
    expect(midiToLabel(61)).toBe('C#4');
    expect(midiToLabel(63)).toBe('D#4'); // sharps only; Eb tuning pads use explicit labels
    expect(midiToLabel(108)).toBe('C8');

    expect(formatCents(1.44)).toBe('+1.4');
    expect(formatCents(-2.06)).toBe('-2.1');
    expect(formatCents(0)).toBe('0.0');
    expect(formatCents(-0.02)).toBe('0.0');
    expect(formatCents(10)).toBe('+10.0');

    expect(formatFrequency(41.2034)).toBe('41.20');
    expect(formatFrequency(440)).toBe('440.00');
    expect(formatFrequency(0)).toBe('---.--');
    expect(formatFrequency(NaN)).toBe('---.--');
  });
});
