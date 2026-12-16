import { memo } from 'react';
import type { EngineState } from '../audio/TunerEngine';
import type { PwaState } from '../ui/types';
import { WaveIcon, WifiIcon, WifiOffIcon } from './Icons';

interface HeaderProps {
  engineState: EngineState;
  pwaState: PwaState;
}

const ENGINE_CHIP: Record<EngineState, { label: string; tone: 'tune' | 'flat' | 'sharp' | 'idle' }> = {
  idle: { label: 'STANDBY', tone: 'idle' },
  starting: { label: 'SYNC', tone: 'flat' },
  running: { label: 'LIVE', tone: 'tune' },
  error: { label: 'ERROR', tone: 'sharp' },
};

export const Header = memo(function Header({ engineState, pwaState }: HeaderProps) {
  const engine = ENGINE_CHIP[engineState];
  const pwa =
    pwaState === 'ready'
      ? { label: 'PWA 离线就绪', tone: 'tune' as const, title: '应用已缓存，可离线使用并安装到主屏幕' }
      : pwaState === 'offline'
        ? { label: '离线运行', tone: 'flat' as const, title: '当前处于离线状态' }
        : { label: '在线 · PWA', tone: 'idle' as const, title: '在线状态；首次加载后自动缓存离线资源' };

  return (
    <header className="topbar">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 44 44" aria-hidden="true">
          <defs>
            <linearGradient id="st1-mark-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#262d2e" />
              <stop offset="1" stopColor="#0a0d0d" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="42" height="42" rx="12" fill="url(#st1-mark-bg)" stroke="#37423f" />
          <rect
            x="4.5"
            y="4.5"
            width="35"
            height="35"
            rx="9"
            fill="none"
            stroke="rgba(255,255,255,0.05)"
          />
          <path
            d="M8.5 31.5a13.5 13.5 0 0 1 27 0"
            fill="none"
            stroke="#2a3a33"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M8.6 31.5a13.5 13.5 0 0 1 6.6-11.5"
            fill="none"
            stroke="#ffb02e"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M15.4 20a13.5 13.5 0 0 1 13.2 0"
            fill="none"
            stroke="#3df2a3"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M28.8 20a13.5 13.5 0 0 1 6.6 11.5"
            fill="none"
            stroke="#ff5e52"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <line
            x1="22"
            y1="32"
            x2="30.2"
            y2="21.4"
            stroke="#ffb02e"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="22" cy="32" r="3.1" fill="#0a0d0c" stroke="rgba(238,242,237,0.55)" strokeWidth="1" />
          <circle cx="22" cy="32" r="1.2" fill="#ffb02e" />
        </svg>
        <div className="brand-text">
          <div className="brand-word">
            <strong>MONOCHORD</strong>
            <span className="brand-badge">ST-1</span>
          </div>
          <span className="brand-tag">PRECISION STROBE TUNER</span>
        </div>
      </div>

      <div className="top-chips" aria-label="系统状态">
        <span className="hchip hchip-yin hide-sm" data-tone="idle" title="YIN 时域基频检测 + 抛物线插值">
          <WaveIcon width={12} height={12} />
          YIN · PARABOLIC
        </span>
        <span className="hchip hchip-engine" data-tone={engine.tone} title="音频引擎状态">
          <span className="chip-dot" aria-hidden="true" />
          ENGINE · {engine.label}
        </span>
        <span className="hchip hchip-pwa" data-tone={pwa.tone} title={pwa.title}>
          {pwaState === 'offline' ? (
            <WifiOffIcon width={12} height={12} />
          ) : (
            <WifiIcon width={12} height={12} />
          )}
          {pwa.label}
        </span>
      </div>
    </header>
  );
});
