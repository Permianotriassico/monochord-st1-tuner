export type TuningFamily = 'chromatic' | 'guitar' | 'bass' | 'upright';

export type WindowSize = 4096 | 8192;

export interface TuningString {
  id: string;
  /** Display label, e.g. "E1" or "Eb2". */
  label: string;
  /** MIDI note number at A4 = 440; actual frequency follows the A4 setting. */
  midi: number;
}

export interface TuningPreset {
  id: string;
  family: TuningFamily;
  /** Chinese display name. */
  name: string;
  /** Short label for the preset chip. */
  chipLabel: string;
  /** Hardware-style label on the OLED, e.g. "GUITAR / DROP D". */
  oledLabel: string;
  windowSize: WindowSize;
  /** Adaptive low-pass cutoff applied before the DSP tap. */
  lowpassHz: number;
  /** Strings for instrument modes; undefined for chromatic auto-detect. */
  strings?: TuningString[];
  /** Short Chinese description for the info ribbon. */
  description: string;
}

export interface TuningFamilyInfo {
  id: TuningFamily;
  name: string;
  en: string;
}

export const FAMILIES: TuningFamilyInfo[] = [
  { id: 'chromatic', name: '半音阶', en: 'CHROMATIC' },
  { id: 'guitar', name: '吉他', en: 'GUITAR' },
  { id: 'bass', name: '贝斯', en: 'BASS' },
  { id: 'upright', name: '低音提琴', en: 'UPRIGHT' },
];

const str = (label: string, midi: number): TuningString => ({
  id: `${label}-${midi}`,
  label,
  midi,
});

export const TUNING_PRESETS: TuningPreset[] = [
  {
    id: 'chromatic',
    family: 'chromatic',
    name: '半音阶',
    chipLabel: '全音域',
    oledLabel: 'CHROMATIC',
    windowSize: 4096,
    lowpassHz: 1400,
    description: 'A0 — C8 全音域自动识别',
  },
  // ── Guitar ────────────────────────────────────────────────────────────
  {
    id: 'guitar-standard',
    family: 'guitar',
    name: '标准调弦',
    chipLabel: '标准 E',
    oledLabel: 'GUITAR / STANDARD',
    windowSize: 4096,
    lowpassHz: 1400,
    description: 'E2 · A2 · D3 · G3 · B3 · E4',
    strings: [str('E2', 40), str('A2', 45), str('D3', 50), str('G3', 55), str('B3', 59), str('E4', 64)],
  },
  {
    id: 'guitar-drop-d',
    family: 'guitar',
    name: 'Drop D',
    chipLabel: 'Drop D',
    oledLabel: 'GUITAR / DROP D',
    windowSize: 4096,
    lowpassHz: 1400,
    description: 'D2 · A2 · D3 · G3 · B3 · E4',
    strings: [str('D2', 38), str('A2', 45), str('D3', 50), str('G3', 55), str('B3', 59), str('E4', 64)],
  },
  {
    id: 'guitar-eb',
    family: 'guitar',
    name: '降半音 Eb',
    chipLabel: 'Eb 降半音',
    oledLabel: 'GUITAR / Eb TUNING',
    windowSize: 4096,
    lowpassHz: 1400,
    description: 'Eb2 · Ab2 · Db3 · Gb3 · Bb3 · Eb4',
    strings: [str('Eb2', 39), str('Ab2', 44), str('Db3', 49), str('Gb3', 54), str('Bb3', 58), str('Eb4', 63)],
  },
  // ── Bass (8192-sample window, 520 Hz low-pass) ─────────────────────────
  {
    id: 'bass-4',
    family: 'bass',
    name: '四弦贝斯',
    chipLabel: '4 弦',
    oledLabel: 'BASS / 4-STRING',
    windowSize: 8192,
    lowpassHz: 520,
    description: 'E1 · A1 · D2 · G2',
    strings: [str('E1', 28), str('A1', 33), str('D2', 38), str('G2', 43)],
  },
  {
    id: 'bass-5',
    family: 'bass',
    name: '五弦贝斯',
    chipLabel: '5 弦',
    oledLabel: 'BASS / 5-STRING',
    windowSize: 8192,
    lowpassHz: 520,
    description: 'B0 · E1 · A1 · D2 · G2',
    strings: [str('B0', 23), str('E1', 28), str('A1', 33), str('D2', 38), str('G2', 43)],
  },
  {
    id: 'bass-6',
    family: 'bass',
    name: '六弦贝斯',
    chipLabel: '6 弦',
    oledLabel: 'BASS / 6-STRING',
    windowSize: 8192,
    lowpassHz: 520,
    description: 'B0 · E1 · A1 · D2 · G2 · C3',
    strings: [str('B0', 23), str('E1', 28), str('A1', 33), str('D2', 38), str('G2', 43), str('C3', 48)],
  },
  // ── Upright / contrabass (8192-sample window, 520 Hz low-pass) ────────
  {
    id: 'upright-standard',
    family: 'upright',
    name: '低音提琴 · 标准',
    chipLabel: '标准 EADG',
    oledLabel: 'UPRIGHT / EADG',
    windowSize: 8192,
    lowpassHz: 520,
    description: 'E1 · A1 · D2 · G2',
    strings: [str('E1', 28), str('A1', 33), str('D2', 38), str('G2', 43)],
  },
  {
    id: 'upright-low-c',
    family: 'upright',
    name: '低音提琴 · Low C',
    chipLabel: 'Low C 扩展',
    oledLabel: 'UPRIGHT / LOW C',
    windowSize: 8192,
    lowpassHz: 520,
    description: 'C1 · E1 · A1 · D2 · G2',
    strings: [str('C1', 24), str('E1', 28), str('A1', 33), str('D2', 38), str('G2', 43)],
  },
];

export const DEFAULT_PRESET_ID = 'guitar-standard';

export function getPreset(id: string): TuningPreset {
  return TUNING_PRESETS.find((preset) => preset.id === id) ?? TUNING_PRESETS[0];
}

export function getFamilyInfo(family: TuningFamily): TuningFamilyInfo {
  return FAMILIES.find((item) => item.id === family) ?? FAMILIES[0];
}

export function presetsByFamily(family: TuningFamily): TuningPreset[] {
  return TUNING_PRESETS.filter((preset) => preset.family === family);
}

export function firstPresetOfFamily(family: TuningFamily): TuningPreset {
  return presetsByFamily(family)[0] ?? TUNING_PRESETS[0];
}

/** Low-pass cutoff for a given DSP window size. */
export function lowpassForWindow(windowSize: WindowSize): number {
  return windowSize === 8192 ? 520 : 1400;
}

/** Analysis hop that yields roughly 20–45 ms update intervals. */
export function hopForWindow(windowSize: WindowSize): number {
  return windowSize === 8192 ? 2048 : 1024;
}
