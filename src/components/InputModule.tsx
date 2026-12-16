import { useState, type CSSProperties } from 'react';
import type { EngineStatus } from '../audio/TunerEngine';
import { micIssueHeadline, type MicEnvironment } from '../audio/environment';
import type { AudioInputDevice } from '../ui/types';
import { clamp } from '../ui/colors';
import { AlertIcon, ChevronIcon, MicIcon, PowerIcon, StopIcon, SunIcon, WaveIcon } from './Icons';
import { ModuleHeader } from './ModuleHeader';

interface InputModuleProps {
  status: EngineStatus;
  rmsDb: number;
  gateDb: number;
  onGateChange: (value: number) => void;
  devices: AudioInputDevice[];
  selectedDeviceId: string;
  onDeviceChange: (deviceId: string) => void;
  onTogglePower: () => void;
  debugEnabled: boolean;
  wakeSupported: boolean;
  wakeActive: boolean;
  micEnv: MicEnvironment;
}

interface VuSegment {
  db: number;
  zone: 'flat' | 'tune' | 'sharp';
  rgb: string;
}

const SEGMENT_COUNT = 30;
const VU_SEGMENTS: VuSegment[] = Array.from({ length: SEGMENT_COUNT }, (_, index) => {
  const db = -60 + ((index + 1) / SEGMENT_COUNT) * 60;
  if (index >= SEGMENT_COUNT - 3) return { db, zone: 'sharp', rgb: '255,94,82' };
  return { db, zone: 'tune', rgb: '61,242,163' };
});
const FLAT_RGB_STR = '255,176,46';

export function InputModule({
  status,
  rmsDb,
  gateDb,
  onGateChange,
  devices,
  selectedDeviceId,
  onDeviceChange,
  onTogglePower,
  debugEnabled,
  wakeSupported,
  wakeActive,
  micEnv,
}: InputModuleProps) {
  const [copied, setCopied] = useState(false);
  const showEnvNotice = !debugEnabled && micEnv.issue !== null;
  const canCopyLink = micEnv.issue === 'in-app-browser' && /^https?:$/.test(micEnv.protocol);

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!url) return;
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const area = document.createElement('textarea');
        area.value = url;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const rmsFinite = Number.isFinite(rmsDb);
  const clampedRms = rmsFinite ? clamp(rmsDb, -60, 0) : -60;
  const gatePct = clamp(((gateDb + 60) / 60) * 100, 1.5, 98.5);

  const powerMode =
    status.state === 'running'
      ? 'running'
      : status.state === 'starting'
        ? 'starting'
        : status.state === 'error'
          ? 'error'
          : 'idle';

  const powerCopy =
    powerMode === 'running'
      ? { label: '停止调音', en: 'STOP', aria: '停止调音' }
      : powerMode === 'starting'
        ? { label: '正在启动 · 点击取消', en: 'CANCEL STARTUP', aria: '取消启动调音' }
        : powerMode === 'error'
          ? { label: '重试调音', en: 'RESTART', aria: '重试启动调音' }
          : { label: '开始调音', en: 'START TUNING', aria: '开始调音' };

  const deviceDisabled = debugEnabled || status.state === 'starting';

  let captureText: string;
  let captureOn = false;
  if (status.state === 'running') {
    const rate = status.sampleRate > 0 ? ` · ${(status.sampleRate / 1000).toFixed(1)} kHz` : '';
    captureText =
      status.captureMode === 'worklet'
        ? `AudioWorklet${rate}`
        : `ScriptProcessor 降级${rate}`;
    captureOn = true;
  } else if (status.state === 'starting') {
    captureText = '采集链路初始化中…';
  } else if (status.state === 'error') {
    captureText = '采集链路错误';
  } else {
    captureText = '待机 · STANDBY';
  }

  const wakeText = wakeSupported ? (wakeActive ? 'WAKE LOCK ON' : 'WAKE LOCK AUTO') : 'WAKE LOCK N/A';

  return (
    <section className="module input-module" aria-label="音频输入与采集">
      <ModuleHeader index="IN" title="输入电平" en="INPUT STAGE">
        <div className="dbfs-readout" data-live={rmsFinite ? 'true' : 'false'}>
          <span className="dbfs-value">{rmsFinite ? rmsDb.toFixed(1) : '−∞'}</span>
          <span className="dbfs-unit">dBFS</span>
        </div>
      </ModuleHeader>

      <div className="field-head">
        <span className="field-label">INPUT SOURCE / 输入设备</span>
        {debugEnabled && <span className="field-note is-amber">调试源已接管</span>}
      </div>
      <div className="device-shell">
        <MicIcon width={16} height={16} />
        <select
          className="device-select"
          aria-label="选择音频输入设备"
          value={selectedDeviceId}
          disabled={deviceDisabled}
          onChange={(event) => onDeviceChange(event.currentTarget.value)}
        >
          <option value="default">系统默认输入</option>
          {devices.map((device) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label}
            </option>
          ))}
        </select>
        <ChevronIcon className="chev" width={14} height={14} />
      </div>

      {showEnvNotice && (
        <div className="env-notice" role="note" data-issue={micEnv.issue ?? undefined}>
          <AlertIcon width={15} height={15} />
          <span className="env-notice-text">{micIssueHeadline(micEnv)}</span>
          {canCopyLink && (
            <button type="button" className="env-copy" onClick={() => void handleCopyLink()}>
              {copied ? '已复制 ✓' : '复制链接'}
            </button>
          )}
        </div>
      )}

      <div
        className="vu-meter"
        role="meter"
        aria-label="实时输入电平"
        aria-valuemin={-60}
        aria-valuemax={0}
        aria-valuenow={Math.round(clampedRms)}
        aria-valuetext={rmsFinite ? `${rmsDb.toFixed(1)} dBFS` : '无信号'}
      >
        <div className="vu-segs" aria-hidden="true">
          {VU_SEGMENTS.map((segment, index) => {
            const lit = rmsFinite && rmsDb >= segment.db - 1e-6;
            const zone = segment.zone === 'sharp' ? 'sharp' : segment.db <= gateDb ? 'flat' : 'tune';
            const segRgb = zone === 'flat' ? FLAT_RGB_STR : segment.rgb;
            return (
              <span
                key={index}
                className="vu-seg"
                data-lit={lit ? 'true' : 'false'}
                data-zone={zone}
                style={{ '--seg-rgb': segRgb } as CSSProperties}
              />
            );
          })}
        </div>
        <div className="vu-gate" style={{ left: `${gatePct}%` }} aria-hidden="true">
          <span className="vu-gate-flag">GATE</span>
        </div>
      </div>
      <div className="vu-scale" aria-hidden="true">
        <span>-60</span>
        <span>-48</span>
        <span>-36</span>
        <span>-24</span>
        <span>-12</span>
        <span>0</span>
      </div>

      <div className="gate-control">
        <div className="field-head">
          <label className="field-label" htmlFor="gate-slider">
            NOISE GATE / 噪声门
          </label>
          <span className="field-value">{gateDb} dBFS</span>
        </div>
        <input
          id="gate-slider"
          className="hw-range"
          type="range"
          min={-75}
          max={-35}
          step={1}
          value={gateDb}
          onChange={(event) => onGateChange(Number(event.currentTarget.value))}
          style={
            {
              '--range-pct': `${((gateDb + 75) / 40) * 100}%`,
              '--range-color': 'var(--color-flat)',
            } as CSSProperties
          }
        />
        <div className="range-ends" aria-hidden="true">
          <span>-75</span>
          <span>RMS 自适应门限</span>
          <span>-35</span>
        </div>
      </div>

      <button
        type="button"
        className="power-btn"
        data-mode={powerMode}
        onClick={onTogglePower}
        aria-label={powerCopy.aria}
        aria-busy={status.state === 'starting'}
      >
        <span className="power-icon" aria-hidden="true">
          {powerMode === 'running' ? (
            <StopIcon width={22} height={22} />
          ) : powerMode === 'starting' ? (
            <span className="spinner" />
          ) : (
            <PowerIcon width={24} height={24} />
          )}
        </span>
        <span className="power-copy">
          <span className="power-label">{powerCopy.label}</span>
          <span className="power-en">{powerCopy.en}</span>
        </span>
      </button>

      <div className="io-foot">
        <span className="io-chip" data-on={captureOn ? 'true' : 'false'} title="音频采集链路">
          <WaveIcon width={12} height={12} />
          <span>{captureText}</span>
        </span>
        <span className="io-chip" data-on={wakeActive ? 'true' : 'false'} title="Screen Wake Lock">
          <SunIcon width={12} height={12} />
          <span>{wakeText}</span>
        </span>
      </div>
    </section>
  );
}
