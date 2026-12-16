import type { RefObject } from 'react';
import type { EngineStatus } from '../audio/TunerEngine';
import type { TrackerReading } from '../dsp/tracker';
import { formatCents, formatFrequency } from '../dsp/notes';
import { getFamilyInfo, type TuningPreset } from '../tuning/presets';
import { clamp } from '../ui/colors';
import type { LivePitch, ViewMode } from '../ui/types';
import { ArcGauge } from './ArcGauge';
import { StrobeBar } from './StrobeBar';

interface OledDisplayProps {
  reading: TrackerReading | null;
  status: EngineStatus;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  preset: TuningPreset;
  a4: number;
  yinThreshold: number;
  liveRef: RefObject<LivePitch>;
}

type OledState =
  | 'standby'
  | 'sync'
  | 'listening'
  | 'flat'
  | 'sharp'
  | 'intune'
  | 'locked'
  | 'error';

const VIEW_OPTIONS: Array<{ id: ViewMode; label: string; en: string }> = [
  { id: 'combined', label: '组合', en: 'Combined gauge + strobe' },
  { id: 'needle', label: '指针', en: 'Needle gauge' },
  { id: 'strobe', label: '频闪', en: 'Optical strobe' },
];

const STATE_COPY: Record<OledState, { en: string; zh: string }> = {
  standby: { en: 'STANDBY', zh: '待机 · 点击开始调音' },
  sync: { en: 'SYNCING', zh: '正在初始化音频链路…' },
  listening: { en: 'LISTENING', zh: '请拨动琴弦或靠近声源' },
  flat: { en: 'FLAT', zh: '偏低 · 请收紧琴弦' },
  sharp: { en: 'SHARP', zh: '偏高 · 请放松琴弦' },
  intune: { en: 'IN TUNE', zh: '已对准 · 保持稳定即可锁定' },
  locked: { en: 'LOCKED', zh: '已锁定 · 音准稳定' },
  error: { en: 'ERROR', zh: '音频启动失败，请检查权限或设备' },
};

function deriveState(status: EngineStatus, reading: TrackerReading | null): OledState {
  if (status.state === 'error') return 'error';
  if (status.state === 'starting') return 'sync';
  if (status.state !== 'running') return 'standby';
  if (!reading || !reading.active) return 'listening';
  if (reading.locked) return 'locked';
  if (reading.inTune) return 'intune';
  return reading.cents < 0 ? 'flat' : 'sharp';
}

export function OledDisplay({
  reading,
  status,
  view,
  onViewChange,
  preset,
  yinThreshold,
  liveRef,
}: OledDisplayProps) {
  const state = deriveState(status, reading);
  const active = status.state === 'running' && !!reading && reading.active;
  const liveReading = active ? reading : null;
  const locked = !!liveReading && liveReading.locked;
  const cents = liveReading ? liveReading.cents : 0;
  const inTune = locked || (!!liveReading && liveReading.inTune);

  const noteTone = !liveReading ? 'idle' : inTune ? 'tune' : 'neutral';
  const centsTone = !liveReading ? 'idle' : inTune ? 'tune' : cents < 0 ? 'flat' : 'sharp';
  const frequencyText = liveReading ? formatFrequency(liveReading.frequency) : '---.--';
  const noteText = liveReading ? liveReading.label : '--';
  const centsText = liveReading ? formatCents(cents) : '--.-';
  const lockProgress = liveReading
    ? clamp(locked ? 1 : liveReading.lockProgress, 0, 1)
    : 0;
  const lockVisible = !!liveReading && (inTune || locked);

  const family = getFamilyInfo(preset.family);
  const presetZh = preset.family === 'chromatic' ? '全音域自动识别' : `${family.name} · ${preset.name}`;
  const copy = STATE_COPY[state];
  const specRate =
    status.sampleRate > 0 ? `${(status.sampleRate / 1000).toFixed(2)} kHz` : '48.00 kHz';
  const specText = `${preset.windowSize} · ${specRate} · YIN ${yinThreshold.toFixed(2)}`;

  const readout = (
    <div className="readout">
      <div className="readout-cell is-freq">
        <span className="readout-label">FREQ</span>
        <span className="readout-value is-frequency" data-tone={liveReading ? 'live' : 'idle'}>
          {frequencyText}
          <span className="readout-unit">Hz</span>
        </span>
      </div>
      <div className="readout-cell is-note">
        <span className="readout-label">NOTE</span>
        <span className="oled-note" data-tone={noteTone}>
          {noteText}
        </span>
      </div>
      <div className="readout-cell is-cents">
        <span className="readout-label">OFFSET</span>
        <span className="readout-value is-cents" data-tone={centsTone}>
          {centsText}
          <span className="readout-unit">¢</span>
        </span>
      </div>
    </div>
  );

  return (
    <section
      className="oled"
      data-state={state}
      data-view={view}
      data-locked={locked ? 'true' : 'false'}
      aria-label="调音显示"
    >
      <div className="oled-top">
        <div className="oled-preset">
          <span className="oled-preset-en">{preset.oledLabel}</span>
          <span className="oled-preset-zh">{presetZh}</span>
        </div>
        <div className="view-toggle" role="group" aria-label="显示模式">
          {VIEW_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option.id}
              title={option.en}
              onClick={() => onViewChange(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="oled-stage" data-view={view}>
        {view === 'combined' && (
          <>
            <ArcGauge liveRef={liveRef} />
            {readout}
            <StrobeBar liveRef={liveRef} />
          </>
        )}
        {view === 'needle' && (
          <>
            <ArcGauge liveRef={liveRef} large />
            {readout}
          </>
        )}
        {view === 'strobe' && (
          <>
            <StrobeBar liveRef={liveRef} hero />
            {readout}
          </>
        )}
      </div>

      <div className="oled-foot">
        <div className="oled-status" role="status" aria-live="polite" aria-atomic="true">
          <span className="status-dot" aria-hidden="true" />
          <span className="status-text">
            <span className="status-en">{copy.en}</span>
            <span className="status-zh">{copy.zh}</span>
          </span>
        </div>
        <div
          className="lock-meter"
          data-visible={lockVisible ? 'true' : 'false'}
          data-locked={locked ? 'true' : 'false'}
          aria-hidden="true"
        >
          <span className="lock-meter-label">LOCK 0.6s</span>
          <span className="lock-track">
            <span className="lock-fill" style={{ width: `${Math.round(lockProgress * 100)}%` }} />
          </span>
        </div>
        <div className="oled-spec" aria-hidden="true">
          {specText}
        </div>
      </div>
    </section>
  );
}
