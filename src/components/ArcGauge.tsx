import { useEffect, useRef, type RefObject } from 'react';
import { FLAT_RGB, IDLE_RGB, SHARP_RGB, TUNE_RGB, clamp, pitchRgb, rgba, type Rgb } from '../ui/colors';
import type { LivePitch } from '../ui/types';

interface ArcGaugeProps {
  liveRef: RefObject<LivePitch>;
  large?: boolean;
}

interface Dims {
  w: number;
  h: number;
  dpr: number;
}

function angleForCents(cents: number): number {
  const norm = (clamp(cents, -50, 50) + 50) / 100;
  return Math.PI + norm * Math.PI; // π (left, -50¢) → 1.5π (top, 0¢) → 2π (right, +50¢)
}

const ZONES: Array<{ from: number; to: number; color: Rgb; alpha: number }> = [
  { from: -50, to: -3.2, color: FLAT_RGB, alpha: 0.52 },
  { from: -3.2, to: 3.2, color: TUNE_RGB, alpha: 0.9 },
  { from: 3.2, to: 50, color: SHARP_RGB, alpha: 0.52 },
];

const LABEL_VALUES = [-50, -25, 0, 25, 50];

/**
 * 60 fps canvas needle gauge covering ±50 cents. Reads the live pitch via a
 * ref so pointer motion never depends on React render cadence.
 */
export function ArcGauge({ liveRef, large = false }: ArcGaugeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dims: Dims = { w: 0, h: 0, dpr: 1 };
    let raf = 0;
    let last = performance.now();
    let needle = 0;

    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width * dpr));
      const height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      dims.w = rect.width;
      dims.h = rect.height;
      dims.dpr = dpr;
    };

    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    measure();

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      const live = liveRef.current;
      const active = !!live && live.active && Number.isFinite(live.cents);
      const target = active ? clamp(live.cents, -50, 50) : 0;
      const k = 1 - Math.exp(-dt * (active ? 14 : 9));
      needle += (target - needle) * k;
      if (Math.abs(target - needle) < 0.002) needle = target;

      const { w, h, dpr } = dims;
      if (w < 1 || h < 1) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h - 14;
      const R = Math.max(24, Math.min(w / 2 - 30, h - 46));
      const lineW = clamp(R * 0.042, 3, 5.5);

      // Dim full-scale track.
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(238, 242, 237, 0.07)';
      ctx.lineWidth = lineW + 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, R, Math.PI, Math.PI * 2);
      ctx.stroke();

      // Flat / in-tune / sharp zones.
      ctx.lineWidth = lineW;
      for (const zone of ZONES) {
        ctx.strokeStyle = rgba(zone.color, zone.alpha);
        ctx.beginPath();
        ctx.arc(cx, cy, R, angleForCents(zone.from), angleForCents(zone.to));
        ctx.stroke();
      }

      // Inner reference arc.
      const innerR = R - Math.max(8, R * 0.075);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(238, 242, 237, 0.07)';
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, Math.PI, Math.PI * 2);
      ctx.stroke();

      const pitchColor = active ? pitchRgb(needle, live.locked) : IDLE_RGB;

      // Active arc from the centre line to the (smoothed) needle angle.
      if (active) {
        const a0 = Math.PI * 1.5;
        const a1 = angleForCents(needle);
        ctx.strokeStyle = rgba(pitchColor, 0.82);
        ctx.lineWidth = 2.6;
        ctx.shadowColor = rgba(pitchColor, 0.85);
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(cx, cy, innerR, Math.min(a0, a1), Math.max(a0, a1));
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
      }

      // Ticks every 5¢; longer ticks at 10¢ and 25¢.
      const tickOuter = R - lineW / 2 - 3;
      for (let value = -50; value <= 50; value += 5) {
        const major = value % 25 === 0;
        const medium = !major && value % 10 === 0;
        const len = major ? 11 : medium ? 7 : 4.5;
        const a = angleForCents(value);
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        ctx.strokeStyle = major
          ? value === 0
            ? rgba(TUNE_RGB, 0.85)
            : 'rgba(238, 242, 237, 0.55)'
          : 'rgba(238, 242, 237, 0.24)';
        ctx.lineWidth = major ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(cx + cos * tickOuter, cy + sin * tickOuter);
        ctx.lineTo(cx + cos * (tickOuter - len), cy + sin * (tickOuter - len));
        ctx.stroke();
      }

      // Scale labels outside the arc.
      const labelSize = clamp(R * 0.098, 9, 11.5);
      ctx.font = `600 ${labelSize}px "JetBrains Mono Variable", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const value of LABEL_VALUES) {
        const a = angleForCents(value);
        const lr = R + 16;
        ctx.fillStyle =
          value === 0 ? rgba(TUNE_RGB, 0.88) : 'rgba(238, 242, 237, 0.56)';
        const text = value > 0 ? `+${value}` : `${value}`;
        ctx.fillText(text, cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
      }

      // Needle: tapered wedge from the pivot to the band.
      const a = angleForCents(active ? needle : 0);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const tipR = R - 1;
      const tipX = cx + cos * tipR;
      const tipY = cy + sin * tipR;
      const baseHalf = clamp(R * 0.03, 2.6, 4.2);
      const perpX = -sin * baseHalf;
      const perpY = cos * baseHalf;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(cx + perpX, cy + perpY);
      ctx.lineTo(cx - perpX, cy - perpY);
      ctx.closePath();
      if (active) {
        ctx.shadowColor = rgba(pitchColor, 0.8);
        ctx.shadowBlur = 15;
      }
      ctx.fillStyle = rgba(pitchColor, active ? 0.96 : 0.34);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';

      // Pivot hub.
      const hubR = clamp(R * 0.075, 6, 9);
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
      ctx.fillStyle = '#0a0d0c';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(238, 242, 237, 0.26)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, hubR * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pitchColor, active ? 1 : 0.45);
      ctx.fill();
      if (active) {
        ctx.shadowColor = rgba(pitchColor, 0.85);
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [liveRef]);

  return (
    <div className={`gauge-wrap${large ? ' is-large' : ''}`}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
