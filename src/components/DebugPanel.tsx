import { memo, type CSSProperties } from 'react';
import { analyzeFrequency, formatCents, formatFrequency } from '../dsp/notes';
import { clamp } from '../ui/colors';
import { ChevronIcon } from './Icons';
import { Toggle } from './Toggle';

interface DebugPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  enabled: boolean;
  injecting: boolean;
  onToggleEnabled: (next: boolean) => void;
  baseHz: number;
  onSelectTone: (hz: number) => void;
  cents: number;
  onCentsChange: (cents: number) => void;
  a4: number;
  debugFreq: number;
  yinThreshold: number;
  onYinThresholdChange: (value: number) => void;
}

const DEBUG_TONES = [
  { label: 'B0', hz: 30.87 },
  { label: 'E1', hz: 41.2 },
  { label: 'E2', hz: 82.41 },
  { label: 'A2', hz: 110 },
  { label: 'A4', hz: 440 },
];

const DETUNE_QUICK = [-15, 0, 15];

function signedCents(value: number): string {
  const text = formatCents(value);
  if (text.startsWith('+') || text.startsWith('-')) return text;
  return `+${text}`;
}

export const DebugPanel = memo(function DebugPanel({
  open,
  onToggleOpen,
  enabled,
  injecting,
  onToggleEnabled,
  baseHz,
  onSelectTone,
  cents,
  onCentsChange,
  a4,
  debugFreq,
  yinThreshold,
  onYinThresholdChange,
}: DebugPanelProps) {
  const injected = analyzeFrequency(debugFreq, a4);
  const stateLabel = injecting ? '注入中' : enabled ? '测试源已启用' : '已关闭';
  const detunePct = ((clamp(cents, -50, 50) + 50) / 100) * 100;
  const yinPct = ((clamp(yinThreshold, 0.08, 0.2) - 0.08) / 0.12) * 100;

  return (
    <section className="module debug-panel" aria-label="内置测试信号源">
      <div className="debug-head">
        <button
          type="button"
          className="debug-expand"
          aria-expanded={open}
          aria-controls="debug-panel-body"
          onClick={onToggleOpen}
        >
          <span className="debug-chevron" aria-hidden="true">
            <ChevronIcon width={15} height={15} />
          </span>
          <span className="debug-titles">
            <span className="debug-title">内置测试信号源</span>
            <span className="debug-en">DEBUG TONE · NO MIC REQUIRED</span>
          </span>
        </button>
        <span
          className="debug-state"
          data-on={enabled ? 'true' : 'false'}
          data-injecting={injecting ? 'true' : 'false'}
          role="status"
          aria-live="polite"
        >
          <span className="dot" aria-hidden="true" />
          {stateLabel}
        </span>
        <Toggle checked={enabled} onChange={onToggleEnabled} label="启用内置测试信号源" />
      </div>

      {open && (
        <div className="debug-body" id="debug-panel-body">
          <p className="debug-desc">
            无需麦克风：将可调正弦波直接注入 YIN 检测链路，用于验证指针、频闪带、频率读数与 0.6s
            锁定逻辑。
          </p>

          <div className="debug-block">
            <div className="debug-sub">
              <span className="field-label">TEST TONE / 测试音</span>
              <span className="field-value">点击切换基频</span>
            </div>
            <div className="debug-tones" role="group" aria-label="调试测试音预设">
              {DEBUG_TONES.map((tone) => {
                const active = Math.abs(baseHz - tone.hz) < 0.005;
                return (
                  <button
                    key={tone.label}
                    type="button"
                    className="tone-chip"
                    data-active={active ? 'true' : 'false'}
                    aria-pressed={active}
                    aria-label={`${tone.label} ${tone.hz.toFixed(2)} 赫兹`}
                    onClick={() => onSelectTone(tone.hz)}
                  >
                    <strong>{tone.label}</strong>
                    <span>{tone.hz.toFixed(2)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="debug-control">
            <div className="debug-control-head">
              <label className="field-label" htmlFor="debug-detune">
                DETUNE / 失谐
              </label>
              <span className="debug-value">{signedCents(cents)} ¢</span>
            </div>
            <input
              id="debug-detune"
              className="hw-range"
              type="range"
              min={-50}
              max={50}
              step={0.1}
              value={cents}
              onChange={(event) => onCentsChange(Number(event.currentTarget.value))}
              style={
                {
                  '--range-pct': `${detunePct}%`,
                  '--range-color': 'var(--color-tune)',
                } as CSSProperties
              }
            />
            <div className="tone-quick" role="group" aria-label="失谐快捷值">
              {DETUNE_QUICK.map((value) => {
                const active = Math.abs(cents - value) < 0.05;
                const label =
                  value === 0 ? '0 ¢' : value > 0 ? `+${value} ¢` : `-${Math.abs(value)} ¢`;
                return (
                  <button
                    key={value}
                    type="button"
                    className="chip is-mini"
                    data-active={active ? 'true' : 'false'}
                    aria-pressed={active}
                    onClick={() => onCentsChange(value)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="readout-box">
            <div className="inj-main">
              <span className="field-label">INJECTED / 注入频率</span>
              <span className="inj-freq">
                {formatFrequency(debugFreq)}
                <span>Hz</span>
              </span>
            </div>
            <div className="inj-rel">
              <span className="inj-rel-main">
                {injected.label}{' '}
                <b>{signedCents(injected.cents)}¢</b>
              </span>
              <span className="inj-rel-sub">
                相对 A4 = {a4} Hz · 目标 {injected.targetFrequency.toFixed(2)} Hz
              </span>
            </div>
          </div>

          <div className="debug-divider">
            <span>ENGINE CALIBRATION</span>
          </div>

          <div className="debug-control">
            <div className="debug-control-head">
              <label className="field-label" htmlFor="yin-threshold">
                YIN CMNDF 门限
              </label>
              <span className="debug-value">{yinThreshold.toFixed(2)}</span>
            </div>
            <input
              id="yin-threshold"
              className="hw-range"
              type="range"
              min={0.08}
              max={0.2}
              step={0.01}
              value={yinThreshold}
              onChange={(event) => onYinThresholdChange(Number(event.currentTarget.value))}
              style={
                {
                  '--range-pct': `${yinPct}%`,
                  '--range-color': 'var(--color-tune)',
                } as CSSProperties
              }
            />
            <div className="range-ends" aria-hidden="true">
              <span>0.08 严格</span>
              <span>0.20 宽松</span>
            </div>
            <p className="debug-hint">越低越严格（误检更少，但弱音更容易丢失）· 推荐 0.12–0.15</p>
          </div>
        </div>
      )}
    </section>
  );
});
