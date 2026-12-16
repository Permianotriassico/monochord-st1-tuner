export type Rgb = readonly [number, number, number];

export const TUNE_RGB: Rgb = [61, 242, 163];
export const FLAT_RGB: Rgb = [255, 176, 46];
export const SHARP_RGB: Rgb = [255, 94, 82];
export const IDLE_RGB: Rgb = [126, 141, 134];

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function smoothstep(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/**
 * Pitch colour: amber when flat, coral when sharp, blending smoothly to
 * emerald as the deviation enters ±4.5¢ and fully emerald inside ±2.5¢.
 * A locked reading is always emerald.
 */
export function pitchRgb(cents: number, locked = false): Rgb {
  if (!Number.isFinite(cents)) return IDLE_RGB;
  const base = cents < 0 ? FLAT_RGB : SHARP_RGB;
  const t = smoothstep((4.5 - Math.abs(cents)) / 2.0);
  if (locked) return TUNE_RGB;
  return mix(base, TUNE_RGB, t);
}

export function rgba(rgb: Rgb, alpha = 1): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

export function rgb(rgbValue: Rgb): string {
  return `rgb(${rgbValue[0]}, ${rgbValue[1]}, ${rgbValue[2]})`;
}
