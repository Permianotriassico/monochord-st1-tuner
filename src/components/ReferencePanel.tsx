import { memo } from 'react';
import { clamp } from '../ui/colors';
import { ModuleHeader } from './ModuleHeader';

interface ReferencePanelProps {
  a4: number;
  onChange: (next: number) => void;
}

const QUICK_PITCHES = [
  { value: 440, zh: '标准', en: 'STANDARD' },
  { value: 442, zh: '乐团', en: 'ORCHESTRA' },
  { value: 432, zh: '自然', en: 'NATURAL' },
];

export const ReferencePanel = memo(function ReferencePanel({ a4, onChange }: ReferencePanelProps) {
  const setClamped = (value: number) => {
    onChange(clamp(Math.round(value), 430, 450));
  };

  return (
    <section className="module reference-module" aria-label="标准音参考">
      <ModuleHeader index="02" title="标准音参考" en="REFERENCE PITCH" />

      <div className="ref-display">
        <div className="a4-value" aria-live="polite" aria-atomic="true">
          <span className="a4-number">{a4}</span>
          <span className="a4-unit">Hz</span>
        </div>
        <div className="a4-right">
          <span className="a4-note">A4 · CONCERT PITCH</span>
          <div className="stepper" role="group" aria-label="微调标准音 A4">
            <button
              type="button"
              className="step-btn"
              aria-label="降低标准音 A4 1 Hz"
              disabled={a4 <= 430}
              onClick={() => setClamped(a4 - 1)}
            >
              −
            </button>
            <button
              type="button"
              className="step-btn"
              aria-label="升高标准音 A4 1 Hz"
              disabled={a4 >= 450}
              onClick={() => setClamped(a4 + 1)}
            >
              +
            </button>
          </div>
        </div>
      </div>

      <div className="ref-step-note">
        <span>430 – 450 Hz · 1 Hz STEP</span>
        <span className="ref-step-live">实时作用于判定与参考音</span>
      </div>

      <div className="ref-quick" role="group" aria-label="常用标准音快捷选择">
        {QUICK_PITCHES.map((item) => {
          const active = a4 === item.value;
          return (
            <button
              key={item.value}
              type="button"
              className="ref-chip"
              data-active={active ? 'true' : 'false'}
              aria-pressed={active}
              onClick={() => setClamped(item.value)}
            >
              <strong>{item.value} Hz</strong>
              <span>
                {item.zh} · {item.en}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
});
