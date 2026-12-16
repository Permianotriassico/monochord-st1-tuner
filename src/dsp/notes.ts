export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

/** MIDI note number of A0 — the lowest note of a standard 88-key piano. */
export const MIDI_A0 = 21;
/** MIDI note number of C8 — the highest note of a standard 88-key piano. */
export const MIDI_C8 = 108;

export interface NoteInfo {
  midi: number;
  pitchClass: number;
  name: string;
  octave: number;
  label: string;
  targetFrequency: number;
  cents: number;
}

/** Equal-tempered frequency for a MIDI note, relative to A4 (MIDI 69). */
export function midiToFrequency(midi: number, a4 = 440): number {
  return a4 * 2 ** ((midi - 69) / 12);
}

/** Continuous (fractional) MIDI note number for a frequency. */
export function frequencyToMidi(frequency: number, a4 = 440): number {
  return 69 + 12 * Math.log2(frequency / a4);
}

/** Signed cents from `referenceFrequency` to `frequency` (positive = sharp). */
export function centsFromFrequency(frequency: number, referenceFrequency: number): number {
  return 1200 * Math.log2(frequency / referenceFrequency);
}

/** Pitch-class index (0 = C … 11 = B) for a MIDI note. */
export function pitchClassOf(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

/** Octave number in scientific pitch notation (middle C = C4). */
export function octaveOf(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

/** Human label for a MIDI note, e.g. 28 → "E1". Always uses sharps. */
export function midiToLabel(midi: number): string {
  return `${NOTE_NAMES[pitchClassOf(midi)]}${octaveOf(midi)}`;
}

/** Quantise an arbitrary frequency to the nearest equal-tempered note. */
export function analyzeFrequency(frequency: number, a4 = 440): NoteInfo {
  const exactMidi = frequencyToMidi(frequency, a4);
  const midi = Math.min(MIDI_C8, Math.max(MIDI_A0, Math.round(exactMidi)));
  const pitchClass = pitchClassOf(midi);
  const octave = octaveOf(midi);
  const name = NOTE_NAMES[pitchClass];
  const targetFrequency = midiToFrequency(midi, a4);
  return {
    midi,
    pitchClass,
    name,
    octave,
    label: `${name}${octave}`,
    targetFrequency,
    cents: centsFromFrequency(frequency, targetFrequency),
  };
}

/** Format a signed cents offset with one decimal, e.g. "+1.4" / "-2.1" / "0.0". */
export function formatCents(cents: number): string {
  if (!Number.isFinite(cents)) return '--';
  const rounded = Math.abs(cents) < 0.05 ? 0 : Math.round(cents * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

/** Format a frequency with two decimals, e.g. "41.20". */
export function formatFrequency(frequency: number): string {
  if (!Number.isFinite(frequency) || frequency <= 0) return '---.--';
  return frequency.toFixed(2);
}

/** Round to an arbitrary step (used by sliders / debug controls). */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function roundToStep(value: number, step: number): number {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number((Math.round(value / step) * step).toFixed(decimals));
}
