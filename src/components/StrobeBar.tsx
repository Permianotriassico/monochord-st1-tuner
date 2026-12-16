import { useEffect, useRef, useState, type RefObject } from 'react';
import { IDLE_RGB, clamp, pitchRgb, rgba, smoothstep } from '../ui/colors';
import type { LivePitch, StrobeHint } from '../ui/types';

interface StrobeBarProps {
  liveRef: RefObject<LivePitch>;
  /** Taller optical band used when only the strobe is displayed. */
  hero?: boolean;
}

const HINTS: Record<StrobeHint, string> = {
  idle: '等待信号',
  flat: '← 偏低',
  sharp: '偏高 →',
  tuned: '已对准',
  locked: '已锁定',
};

function categorize(live: LivePitch | null): StrobeHint {
  if (!live || !live.active || !Number.isFinite(live.cents)) return 'idle';
  if (live.locked) return 'locked';
  if (live.inTune) return 'tuned';
  return live.cents < 0 ? 'flat' : 'sharp';
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

interface Dims {
  w: number;
  h: number;
  dpr: number;
}

/**
 * Optical strobe band. Bars drift left when flat and right when sharp; their
 * speed falls to zero as the pitch approaches the centre, locking into the
 * reticle slot when in tune.
 */
export function StrobeBar({ liveRef, hero = false }: StrobeBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hint, setHint] = useState<StrobeHint>('idle');
  const hintRef = useRef<StrobeHint>('idle');

  const spacing = hero ? 30 : 24;
  const barW = hero ? 11 : 8;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dims: Dims = { w: 0, h: 0, dpr: 1 };
    let raf = 0;
    let last = performance.now();
    let offset = 0;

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
      const cents = active ? clamp(live.cents, -100, 100) : 0;
      const still = active && (live.locked || Math.abs(cents) < 0.25);

      if (active && !still) {
        offset += clamp(cents * 9, -420, 420) * dt;
        offset = ((((offset + spacing / 2) % spacing) + spacing) % spacing) - spacing / 2;
      } else if (active) {
        offset += (0 - offset) * (1 - Math.exp(-dt * 16));
        if (Math.abs(offset) < 0.02) offset = 0;
      } else {
        offset += (0 - offset) * (1 - Math.exp(-dt * 8));
        if (Math.abs(offset) < 0.02) offset = 0;
      }

      const nextHint = categorize(live);
      if (nextHint !== hintRef.current) {
        hintRef.current = nextHint;
        setHint(nextHint);
      }

      const { w, h, dpr } = dims;
      if (w < 1 || h < 1) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const color = active ? pitchRgb(cents, live.locked) : IDLE_RGB;

      // Subtle centre slot highlight.
      ctx.fillStyle = active ? rgba(color, 0.055) : 'rgba(238, 242, 237, 0.03)';
      ctx.fillRect(cx - spacing / 2, 0, spacing, h);

      const barH = Math.max(12, h * (hero ? 0.64 : 0.68));
      const kMax = Math.ceil((w / 2 + spacing * 2) / spacing);
      for (let k = -kMax; k <= kMax; k++) {
        const x = cx + offset + k * spacing;
        if (x < -barW || x > w + barW) continue;
        const dist = Math.abs(x - cx);
        const edge = 1 - smoothstep((dist - w * 0.22) / (w * 0.26));
        if (edge <= 0.015) continue;
        const inSlot = dist < spacing * 0.5;

        let alpha: number;
        if (active) {
          alpha = (0.16 + 0.84 * edge) * (inSlot ? 1 : 0.86);
        } else {
          alpha = 0.09 + 0.17 * edge;
        }

        ctx.fillStyle = rgba(color, alpha);
        if (active && edge > 0.05) {
          ctx.shadowColor = rgba(color, 0.62 * edge);
          ctx.shadowBlur = (hero ? 15 : 10) * edge;
        } else {
          ctx.shadowBlur = 0;
          ctx.shadowColor = 'transparent';
        }
        roundRect(ctx, x - barW / 2, cy - barH / 2, barW, barH, Math.min(barW / 2, 4));
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';

      // Reticle rails framing the centre slot.
      const railX = spacing * 0.5;
      ctx.strokeStyle = active ? rgba(color, 0.42) : 'rgba(238, 242, 237, 0.2)';
      ctx.lineWidth = 1;
      for (const sx of [-1, 1]) {
        const x = Math.round(cx + sx * railX) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 4);
        ctx.lineTo(x, h - 4);
        ctx.stroke();
      }

      // Small triangular index marks at the top and bottom of the slot.
      ctx.fillStyle = active ? rgba(color, 0.75) : 'rgba(238, 242, 237, 0.35)';
      for (const dir of [1, -1]) {
        const yEdge = dir === 1 ? 1.5 : h - 1.5;
        const yBase = dir === 1 ? 6.5 : h - 6.5;
        ctx.beginPath();
        ctx.moveTo(cx, yEdge);
        ctx.lineTo(cx - 3.5, yBase);
        ctx.lineTo(cx + 3.5, yBase);
        ctx.closePath();
        ctx.fill();
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [liveRef, spacing, barW, hero]);

  return (
    <div className={`strobe${hero ? ' is-hero' : ''}`} data-hint={hint}>
      <div className="strobe-canvas-wrap">
        <canvas ref={canvasRef} aria-hidden="true" />
      </div>
      <div className="strobe-meta">
        <span className="strobe-meta-label">STROBE / 频闪带</span>
        <span className="strobe-hint" data-kind={hint}>
          {HINTS[hint]}
        </span>
      </div>
    </div>
  );
}
