import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TunerEngine, type EngineReading, type EngineStatus } from './audio/TunerEngine';
import { detectMicEnvironment } from './audio/environment';
import { clamp, midiToFrequency, roundToStep } from './dsp/notes';
import type { TrackerReading } from './dsp/tracker';
import { READY_EVENT, wasOfflineReady } from './pwa';
import {
  DEFAULT_PRESET_ID,
  TUNING_PRESETS,
  firstPresetOfFamily,
  getPreset,
  type TuningFamily,
} from './tuning/presets';
import { usePersistentState } from './hooks/usePersistentState';
import { useWakeLock } from './hooks/useWakeLock';
import type { AudioInputDevice, LivePitch, PwaState, ViewMode } from './ui/types';
import { DebugPanel } from './components/DebugPanel';
import { FeedbackPanel } from './components/FeedbackPanel';
import { Header } from './components/Header';
import { AlertIcon } from './components/Icons';
import { InputModule } from './components/InputModule';
import { InstrumentPanel } from './components/InstrumentPanel';
import { OledDisplay } from './components/OledDisplay';
import { ReferencePanel } from './components/ReferencePanel';

const IDLE_STATUS: EngineStatus = {
  state: 'idle',
  source: 'mic',
  captureMode: 'none',
  sampleRate: 0,
};

const IDLE_LIVE: LivePitch = {
  active: false,
  cents: 0,
  locked: false,
  inTune: false,
  lockProgress: 0,
};

const VIEW_MODES: ViewMode[] = ['combined', 'needle', 'strobe'];
const REFERENCE_TONE_MS = 1800;

function sanitizeBoolean(fallback: boolean): (raw: unknown) => boolean {
  return (raw) => (typeof raw === 'boolean' ? raw : fallback);
}

function sanitizeNumber(
  min: number,
  max: number,
  step: number,
  fallback: number,
): (raw: unknown) => number {
  return (raw) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
    return clamp(roundToStep(raw, step), min, max);
  };
}

function sanitizePresetId(raw: unknown): string {
  return typeof raw === 'string' && TUNING_PRESETS.some((item) => item.id === raw)
    ? raw
    : DEFAULT_PRESET_ID;
}

function sanitizeView(raw: unknown): ViewMode {
  return VIEW_MODES.includes(raw as ViewMode) ? (raw as ViewMode) : 'combined';
}

function sanitizeDeviceId(raw: unknown): string {
  return typeof raw === 'string' && raw.length > 0 ? raw : 'default';
}

function sanitizeDebugBase(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 10 && raw <= 5000 ? raw : 440;
}

const sanitizeA4 = sanitizeNumber(430, 450, 1, 440);
const sanitizeGate = sanitizeNumber(-75, -35, 1, -55);
const sanitizeYin = sanitizeNumber(0.08, 0.2, 0.01, 0.15);
const sanitizeDebugCents = sanitizeNumber(-50, 50, 0.1, 0);
const sanitizeTrue = sanitizeBoolean(true);
const sanitizeFalse = sanitizeBoolean(false);

export default function App() {
  // ── Persistent console settings ──────────────────────────────────────
  const [presetId, setPresetId] = usePersistentState<string>(
    'presetId',
    DEFAULT_PRESET_ID,
    sanitizePresetId,
  );
  const [a4, setA4] = usePersistentState<number>('a4', 440, sanitizeA4);
  const [view, setView] = usePersistentState<ViewMode>('view', 'combined', sanitizeView);
  const [gateDb, setGateDb] = usePersistentState<number>('gateDb', -55, sanitizeGate);
  const [yinThreshold, setYinThreshold] = usePersistentState<number>('yinThreshold', 0.15, sanitizeYin);
  const [referenceToneEnabled, setReferenceToneEnabled] = usePersistentState<boolean>(
    'referenceToneEnabled',
    true,
    sanitizeTrue,
  );
  const [lockChimeEnabled, setLockChimeEnabled] = usePersistentState<boolean>(
    'lockChimeEnabled',
    false,
    sanitizeFalse,
  );
  // The debug generator is a diagnostic tool: it must never stay "enabled"
  // across reloads, otherwise tapping "开始调音" would silently start the test
  // tone instead of the microphone on the next visit.
  const [debugEnabled, setDebugEnabled] = useState(false);
  const [debugBaseHz, setDebugBaseHz] = usePersistentState<number>(
    'debugBaseHz',
    440,
    sanitizeDebugBase,
  );
  const [debugCents, setDebugCents] = usePersistentState<number>(
    'debugCents',
    0,
    sanitizeDebugCents,
  );
  const [debugPanelOpen, setDebugPanelOpen] = usePersistentState<boolean>(
    'debugPanelOpen',
    false,
    sanitizeFalse,
  );
  const [selectedDeviceId, setSelectedDeviceId] = usePersistentState<string>(
    'selectedDeviceId',
    'default',
    sanitizeDeviceId,
  );

  const preset = useMemo(() => getPreset(presetId), [presetId]);
  const debugFreq = debugBaseHz * 2 ** (debugCents / 1200);

  // ── Engine + transient UI state ───────────────────────────────────────
  const [status, setStatus] = useState<EngineStatus>(IDLE_STATUS);
  const statusRef = useRef<EngineStatus>(IDLE_STATUS);
  const [reading, setReading] = useState<TrackerReading | null>(null);
  const liveRef = useRef<LivePitch>({ ...IDLE_LIVE });
  const rafRef = useRef<number | null>(null);
  const pendingRef = useRef<TrackerReading | null>(null);
  const engineRef = useRef<TunerEngine | null>(null);

  const lockChimeRef = useRef(lockChimeEnabled);
  const debugFreqRef = useRef(debugFreq);
  const selectedDeviceIdRef = useRef(selectedDeviceId);
  const refTimerRef = useRef<number | null>(null);
  const [playingStringId, setPlayingStringId] = useState<string | null>(null);

  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [offlineReady, setOfflineReady] = useState<boolean>(() => wasOfflineReady());

  const tuningActive = status.state === 'running' || status.state === 'starting';
  const wake = useWakeLock(tuningActive);
  const micEnv = useMemo(() => detectMicEnvironment(), []);
  // A standalone single-file build (or a file:// page) has no service worker;
  // show the offline chip instead of claiming an installable PWA is active.
  const isStandaloneDoc =
    (typeof location !== 'undefined' && location.protocol === 'file:') ||
    (typeof window !== 'undefined' &&
      (window as Window & { __ST1_SINGLE_FILE__?: boolean }).__ST1_SINGLE_FILE__ === true);
  const pwaState: PwaState = !online || isStandaloneDoc ? 'offline' : offlineReady ? 'ready' : 'online';

  // ── Engine callbacks (stable) ─────────────────────────────────────────
  const handleReading = useCallback((next: EngineReading) => {
    liveRef.current = {
      active: next.active,
      cents: next.cents,
      locked: next.locked,
      inTune: next.inTune,
      lockProgress: next.lockProgress,
    };
    pendingRef.current = next;
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) setReading(pending);
      });
    }
  }, []);

  const handleStatus = useCallback((next: EngineStatus) => {
    const prev = statusRef.current;
    statusRef.current = next;
    setStatus(next);
    const sourceChanged =
      prev.state === 'running' && next.state === 'running' && prev.source !== next.source;
    if (next.state !== 'running' || sourceChanged) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingRef.current = null;
      liveRef.current = { ...IDLE_LIVE };
      setReading(null);
    }
  }, []);

  const handleLock = useCallback(() => {
    if (lockChimeRef.current) engineRef.current?.playLockChime();
  }, []);

  // Keep latest values available to stable callbacks.
  useEffect(() => {
    lockChimeRef.current = lockChimeEnabled;
  }, [lockChimeEnabled]);
  useEffect(() => {
    debugFreqRef.current = debugFreq;
  }, [debugFreq]);
  useEffect(() => {
    selectedDeviceIdRef.current = selectedDeviceId;
  }, [selectedDeviceId]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Create the engine once per mount. The AudioContext itself is only created
  // lazily by TunerEngine from a user gesture.
  useEffect(() => {
    const engine = new TunerEngine({
      onReading: handleReading,
      onStatus: handleStatus,
      onLock: handleLock,
    });
    engineRef.current = engine;
    return () => {
      engineRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingRef.current = null;
      if (refTimerRef.current !== null) {
        window.clearTimeout(refTimerRef.current);
        refTimerRef.current = null;
      }
      void engine.dispose();
    };
  }, [handleReading, handleStatus, handleLock]);

  // Push settings into the engine as they change.
  useEffect(() => {
    engineRef.current?.updateSettings({
      a4,
      noiseGateDb: gateDb,
      yinThreshold,
      lowpassHz: preset.lowpassHz,
      windowSize: preset.windowSize,
    });
  }, [a4, gateDb, yinThreshold, preset]);

  useEffect(() => {
    engineRef.current?.setToneFrequency(debugFreq);
  }, [debugFreq]);

  // ── Device enumeration ────────────────────────────────────────────────
  const refreshDevices = useCallback(async () => {
    const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!md || typeof md.enumerateDevices !== 'function') return;
    try {
      const all = await md.enumerateDevices();
      const inputs: AudioInputDevice[] = [];
      let index = 0;
      for (const device of all) {
        if (device.kind !== 'audioinput') continue;
        if (!device.deviceId || device.deviceId === 'default' || device.deviceId === 'communications') {
          continue;
        }
        index += 1;
        inputs.push({
          deviceId: device.deviceId,
          label: device.label || `音频输入 ${index}`,
        });
      }
      setDevices(inputs);
      setSelectedDeviceId((prev) =>
        prev === 'default' || inputs.some((item) => item.deviceId === prev) ? prev : 'default',
      );
    } catch (error) {
      console.warn('[ST-1] 无法枚举音频输入设备', error);
    }
  }, [setSelectedDeviceId]);

  useEffect(() => {
    void refreshDevices();
    const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!md || typeof md.addEventListener !== 'function') return;
    const onDeviceChange = () => {
      void refreshDevices();
    };
    md.addEventListener('devicechange', onDeviceChange);
    return () => md.removeEventListener('devicechange', onDeviceChange);
  }, [refreshDevices]);

  // ── Online / PWA status ───────────────────────────────────────────────
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onReady = () => setOfflineReady(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(READY_EVENT, onReady);
    setOfflineReady(wasOfflineReady());
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(READY_EVENT, onReady);
    };
  }, []);

  // ── Reference tone (independent of the tuner engine) ──────────────────
  const stopRefPlayback = useCallback(() => {
    if (refTimerRef.current !== null) {
      window.clearTimeout(refTimerRef.current);
      refTimerRef.current = null;
    }
    engineRef.current?.stopReferenceTone();
    setPlayingStringId(null);
  }, []);

  const handlePlayString = useCallback(
    (stringId: string) => {
      if (!referenceToneEnabled) return;
      const strings = preset.strings;
      if (!strings) return;
      const item = strings.find((entry) => entry.id === stringId);
      if (!item) return;

      if (refTimerRef.current !== null) {
        window.clearTimeout(refTimerRef.current);
        refTimerRef.current = null;
      }
      if (playingStringId === stringId) {
        engineRef.current?.stopReferenceTone();
        setPlayingStringId(null);
        return;
      }
      engineRef.current?.playReferenceTone(midiToFrequency(item.midi, a4));
      setPlayingStringId(stringId);
      refTimerRef.current = window.setTimeout(() => {
        refTimerRef.current = null;
        engineRef.current?.stopReferenceTone();
        setPlayingStringId(null);
      }, REFERENCE_TONE_MS);
    },
    [a4, playingStringId, preset, referenceToneEnabled],
  );

  const handleToggleReferenceTone = useCallback(
    (next: boolean) => {
      setReferenceToneEnabled(next);
      if (!next) stopRefPlayback();
    },
    [setReferenceToneEnabled, stopRefPlayback],
  );

  // ── Preset / tuning controls ──────────────────────────────────────────
  const handleSelectFamily = useCallback(
    (family: TuningFamily) => {
      stopRefPlayback();
      setPresetId((prev) => {
        const current = getPreset(prev);
        if (current.family === family) return prev;
        return firstPresetOfFamily(family).id;
      });
    },
    [setPresetId, stopRefPlayback],
  );

  const handleSelectPreset = useCallback(
    (id: string) => {
      stopRefPlayback();
      setPresetId((prev) => (prev === id ? prev : id));
    },
    [setPresetId, stopRefPlayback],
  );

  const handleA4Change = useCallback(
    (next: number) => {
      setA4(clamp(Math.round(next), 430, 450));
    },
    [setA4],
  );

  const handleGateChange = useCallback(
    (value: number) => {
      setGateDb(clamp(Math.round(value), -75, -35));
    },
    [setGateDb],
  );

  const handleYinChange = useCallback(
    (value: number) => {
      setYinThreshold(clamp(roundToStep(value, 0.01), 0.08, 0.2));
    },
    [setYinThreshold],
  );

  // ── Debug signal source ───────────────────────────────────────────────
  const handleToggleDebugPanel = useCallback(() => {
    setDebugPanelOpen((prev) => !prev);
  }, [setDebugPanelOpen]);

  const handleSelectTone = useCallback(
    (hz: number) => {
      setDebugBaseHz(hz);
      setDebugCents(0);
    },
    [setDebugBaseHz, setDebugCents],
  );

  const handleDebugToggle = useCallback(
    (next: boolean) => {
      setDebugEnabled(next);
      const engine = engineRef.current;
      const st = statusRef.current;
      if (next) {
        setDebugPanelOpen(true);
        stopRefPlayback();
        if (!engine) return;
        if (st.state === 'running' || st.state === 'starting') {
          void engine.switchToTone(debugFreqRef.current);
        } else {
          void engine.startTone(debugFreqRef.current);
        }
        return;
      }
      if (engine && st.source === 'tone' && (st.state === 'running' || st.state === 'starting')) {
        const device = selectedDeviceIdRef.current;
        void engine.switchToMic(device === 'default' ? undefined : device).then(
          () => refreshDevices(),
          () => refreshDevices(),
        );
      }
    },
    [refreshDevices, setDebugEnabled, setDebugPanelOpen, stopRefPlayback],
  );

  // ── Power / source switching ──────────────────────────────────────────
  const handleTogglePower = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const st = statusRef.current;
    if (st.state === 'running' || st.state === 'starting') {
      stopRefPlayback();
      void engine.stop();
      return;
    }
    stopRefPlayback();
    if (debugEnabled) {
      void engine.startTone(debugFreqRef.current);
    } else {
      const device = selectedDeviceIdRef.current;
      void engine.startMic(device === 'default' ? undefined : device).then(
        () => refreshDevices(),
        () => refreshDevices(),
      );
    }
  }, [debugEnabled, refreshDevices, stopRefPlayback]);

  const handleDeviceChange = useCallback(
    (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      selectedDeviceIdRef.current = deviceId;
      const st = statusRef.current;
      if (!debugEnabled && st.state === 'running' && st.source === 'mic') {
        void engineRef.current
          ?.switchToMic(deviceId === 'default' ? undefined : deviceId)
          .then(
            () => refreshDevices(),
            () => refreshDevices(),
          );
      }
    },
    [debugEnabled, refreshDevices, setSelectedDeviceId],
  );

  const detectedMidi = reading && reading.active ? reading.midi : null;
  const injecting = debugEnabled && status.state === 'running' && status.source === 'tone';

  return (
    <div className="app-root">
      <div className="ambient ambient-a" aria-hidden="true" />
      <div className="ambient ambient-b" aria-hidden="true" />
      <div className="shell">
        <Header engineState={status.state} pwaState={pwaState} />

        <main className="pedal">
          <span className="screw screw-tl" aria-hidden="true" />
          <span className="screw screw-tr" aria-hidden="true" />
          <span className="screw screw-bl" aria-hidden="true" />
          <span className="screw screw-br" aria-hidden="true" />

          {status.state === 'error' && (
            <div className="error-banner" role="alert">
              <AlertIcon width={18} height={18} />
              <div className="error-copy">
                <strong>音频引擎启动失败</strong>
                <span>
                  {status.errorMessage ?? '请检查麦克风权限、输入设备与浏览器安全上下文后重试。'}
                </span>
              </div>
              <div className="error-actions">
                <button type="button" className="retry-inline" onClick={handleTogglePower}>
                  重试
                </button>
                {status.source === 'mic' && (
                  <button
                    type="button"
                    className="retry-inline is-debug"
                    onClick={() => handleDebugToggle(true)}
                  >
                    改用测试源
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="console-grid">
            <div className="col col-main">
              <OledDisplay
                reading={reading}
                status={status}
                view={view}
                onViewChange={setView}
                preset={preset}
                a4={a4}
                yinThreshold={yinThreshold}
                liveRef={liveRef}
              />
              <InputModule
                status={status}
                rmsDb={reading?.rmsDb ?? -Infinity}
                gateDb={gateDb}
                onGateChange={handleGateChange}
                devices={devices}
                selectedDeviceId={selectedDeviceId}
                onDeviceChange={handleDeviceChange}
                onTogglePower={handleTogglePower}
                debugEnabled={debugEnabled}
                wakeSupported={wake.supported}
                wakeActive={wake.active}
                micEnv={micEnv}
              />
              <DebugPanel
                open={debugPanelOpen}
                onToggleOpen={handleToggleDebugPanel}
                enabled={debugEnabled}
                injecting={injecting}
                onToggleEnabled={handleDebugToggle}
                baseHz={debugBaseHz}
                onSelectTone={handleSelectTone}
                cents={debugCents}
                onCentsChange={setDebugCents}
                a4={a4}
                debugFreq={debugFreq}
                yinThreshold={yinThreshold}
                onYinThresholdChange={handleYinChange}
              />
            </div>

            <div className="col col-side">
              <InstrumentPanel
                preset={preset}
                detectedMidi={detectedMidi}
                a4={a4}
                referenceToneEnabled={referenceToneEnabled}
                playingStringId={playingStringId}
                onSelectFamily={handleSelectFamily}
                onSelectPreset={handleSelectPreset}
                onToggleReferenceTone={handleToggleReferenceTone}
                onPlayString={handlePlayString}
              />
              <ReferencePanel a4={a4} onChange={handleA4Change} />
              <FeedbackPanel
                lockChimeEnabled={lockChimeEnabled}
                onLockChimeChange={setLockChimeEnabled}
                wakeSupported={wake.supported}
                wakeActive={wake.active}
                wakeFailed={wake.failed}
                tuningActive={tuningActive}
              />
            </div>
          </div>

          <div className="pedal-foot" aria-hidden="true">
            <span>MONOCHORD ST-1 · YIN TIME-DOMAIN ENGINE</span>
            <span>PARABOLIC INTERPOLATION · MEDIAN 5 + EMA</span>
            <span>GUITAR · BASS · UPRIGHT</span>
          </div>
        </main>

        <footer className="page-foot">
          <span>MONOCHORD ST-1 — 全部 DSP 在本机完成，音频不会离开你的设备。</span>
          <span>麦克风需 HTTPS 或 localhost；手机可“添加到主屏幕”离线使用。</span>
        </footer>
      </div>
    </div>
  );
}
