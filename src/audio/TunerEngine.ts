import { YinDetector } from '../dsp/yin';
import { PitchTracker, type PitchFrame, type TrackerReading } from '../dsp/tracker';
import { createEmptyReading } from '../dsp/tracker';
import { hopForWindow, type WindowSize } from '../tuning/presets';
import { RingWindow } from './ringBuffer';
import { describeMicFailure, detectMicEnvironment, micEnvironmentMessage } from './environment';

export type EngineState = 'idle' | 'starting' | 'running' | 'error';
export type EngineSource = 'mic' | 'tone';
export type CaptureMode = 'worklet' | 'script' | 'none';

export interface EngineStatus {
  state: EngineState;
  source: EngineSource;
  captureMode: CaptureMode;
  sampleRate: number;
  errorMessage?: string;
}

export interface EngineSettings {
  a4: number;
  noiseGateDb: number;
  yinThreshold: number;
  lowpassHz: number;
  windowSize: WindowSize;
}

export interface EngineReading extends TrackerReading {
  windowSize: number;
  captureMode: CaptureMode;
  source: EngineSource;
}

export interface EngineCallbacks {
  onReading: (reading: EngineReading) => void;
  onStatus: (status: EngineStatus) => void;
  onLock: () => void;
}

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  a4: 440,
  noiseGateDb: -55,
  yinThreshold: 0.15,
  lowpassHz: 1400,
  windowSize: 4096,
};

const HIGHPASS_HZ = 25;
const FILTER_Q = 0.7071;
const TONE_GAIN = 0.35;
/** App auto-stops at 1.8 s; this safety timer only matters if the app fails. */
const REFERENCE_SAFETY_MS = 4000;

let inlineWorkletUrl: string | null = null;

/** Build (once) a Blob URL for the AudioWorklet source embedded in the single-file build. */
function getInlineWorkletUrl(source: string): string {
  if (inlineWorkletUrl) return inlineWorkletUrl;
  if (
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    inlineWorkletUrl = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
  } else {
    inlineWorkletUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`;
  }
  return inlineWorkletUrl;
}

interface GraphHandles {
  highpass: BiquadFilterNode;
  lowpass: BiquadFilterNode;
  sink: GainNode;
  workletNode: AudioWorkletNode | null;
  scriptNode: ScriptProcessorNode | null;
  ringWindow: RingWindow | null;
  captureMode: 'worklet' | 'script';
}

interface ReferenceGroup {
  ctx: AudioContext;
  master: GainNode;
  oscillators: OscillatorNode[];
  sources: AudioNode[];
  timers: number[];
}

function stopTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* already ended */
    }
  }
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    /* not connected */
  }
}

function safeStopOscillator(osc: OscillatorNode | null | undefined, when?: number): void {
  if (!osc) return;
  try {
    if (when === undefined) osc.stop();
    else osc.stop(when);
  } catch {
    /* already stopped or never started */
  }
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error) {
    return String((error as { name?: unknown }).name ?? '');
  }
  return '';
}

/** Turn DOM/media exceptions into actionable Chinese UI copy. */
export function describeAudioError(error: unknown): string {
  const name = errorName(error);
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return '麦克风权限被拒绝。请在浏览器地址栏或系统设置中允许访问麦克风，然后重试。';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '未找到可用的音频输入设备。请连接麦克风或音频接口后重试。';
    case 'NotReadableError':
    case 'TrackStartError':
      return '音频输入设备无法读取，可能正被其他应用占用。请关闭占用程序后重试。';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return '所选输入设备不可用，请重新选择音频输入。';
    case 'SecurityError':
      return '当前页面不是安全上下文。手机端请通过 HTTPS 或 localhost 访问以启用麦克风。';
    case 'AbortError':
      return '音频启动被中断，请重试。';
    default:
      break;
  }
  if (error instanceof Error && error.message) return error.message;
  return '音频引擎启动失败，请检查设备与浏览器权限后重试。';
}

function describeMediaSupportError(): string {
  return '当前浏览器不支持 Web Audio 或麦克风采集。请使用最新版 Chrome、Edge、Safari 或 Firefox。';
}

/**
 * Audio graph, capture and pitch analysis for the ST-1 tuner.
 *
 *   mic / debug oscillator
 *        │
 *        ▼
 *   high-pass 25 Hz ──► adaptive low-pass (1400 / 520 Hz)
 *        │
 *        ▼
 *   AudioWorklet pitch tap (or ScriptProcessor ring fallback)
 *        │  chronological 4096 / 8192-sample windows
 *        ▼
 *   YIN detector ──► PitchTracker ──► onReading / onLock
 *
 * The tap chain terminates in a zero-gain sink, so mic monitoring never
 * reaches the speakers. The AudioContext is only created from a user gesture.
 */
export class TunerEngine {
  private callbacks: EngineCallbacks;
  private settings: EngineSettings;
  private status: EngineStatus = { state: 'idle', source: 'mic', captureMode: 'none', sampleRate: 0 };

  private ctx: AudioContext | null = null;
  private tracker: PitchTracker;
  private yin: YinDetector | null = null;
  private yinSampleRate = 0;

  // Active pipeline nodes
  private highpass: BiquadFilterNode | null = null;
  private lowpass: BiquadFilterNode | null = null;
  private sink: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private ringWindow: RingWindow | null = null;
  private sourceNode: AudioNode | null = null;
  private stream: MediaStream | null = null;
  private toneOsc: OscillatorNode | null = null;
  private toneGain: GainNode | null = null;

  /** Token of the active capture graph; stale worklet/script messages are ignored. */
  private activeRunId = 0;
  /** Monotonic token for async start/stop races. */
  private token = 0;

  private toneFrequency = 440;
  private referenceGroup: ReferenceGroup | null = null;
  private disposed = false;
  /** addModule() is per-AudioContext; remember successful loads for reuse. */
  private workletModuleLoads = new WeakMap<BaseAudioContext, Promise<void>>();
  /** Context whose 'statechange' event we currently listen to (iOS interruption recovery). */
  private watchedCtx: AudioContext | null = null;
  private watchedStateHandler: (() => void) | null = null;

  constructor(callbacks: EngineCallbacks, settings: Partial<EngineSettings> = {}) {
    this.callbacks = callbacks;
    this.settings = { ...DEFAULT_ENGINE_SETTINGS, ...settings };
    this.tracker = new PitchTracker(this.trackerOptionsFromSettings());
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
  }

  /**
   * Mobile browsers (especially iOS Safari) can suspend or "interrupt" an
   * AudioContext when the tab goes to the background, a call arrives or the
   * screen locks. Re-acquire the audio hardware when the page is visible again.
   */
  private handleVisibility = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    const ctx = this.ctx;
    if (!ctx || this.status.state !== 'running') return;
    const state = ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      try {
        void ctx.resume().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  };

  private watchContext(ctx: AudioContext): void {
    if (this.watchedCtx === ctx) return;
    this.unwatchContext();
    const onState = () => {
      if (this.ctx !== ctx) return;
      // After an interruption or background suspension, drop capture frames
      // from before the gap so stale audio never reaches the tracker.
      if ((ctx.state as string) === 'running') this.resetCapture();
    };
    try {
      ctx.addEventListener('statechange', onState);
      this.watchedCtx = ctx;
      this.watchedStateHandler = onState;
    } catch {
      /* ignore */
    }
  }

  private unwatchContext(): void {
    if (this.watchedCtx && this.watchedStateHandler) {
      try {
        this.watchedCtx.removeEventListener('statechange', this.watchedStateHandler);
      } catch {
        /* ignore */
      }
    }
    this.watchedCtx = null;
    this.watchedStateHandler = null;
  }

  getStatus(): EngineStatus {
    return { ...this.status };
  }

  getSettings(): EngineSettings {
    return { ...this.settings };
  }

  private trackerOptionsFromSettings() {
    return {
      a4: this.settings.a4,
      noiseGateDb: this.settings.noiseGateDb,
      yinThreshold: this.settings.yinThreshold,
    };
  }

  private setStatus(next: EngineStatus): void {
    const prev = this.status;
    const same =
      prev.state === next.state &&
      prev.source === next.source &&
      prev.captureMode === next.captureMode &&
      prev.sampleRate === next.sampleRate &&
      prev.errorMessage === next.errorMessage;
    this.status = next;
    if (!same) this.callbacks.onStatus({ ...next });
  }

  // ──────────────────────────────────────────────────────────────────────
  // Context management
  // ──────────────────────────────────────────────────────────────────────

  private ensureContext(): AudioContext {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    // The debug tone works without getUserMedia, so only bail out here when
    // Web Audio itself is missing; mic acquisition checks mediaDevices itself.
    if (!Ctor) throw new Error(describeMediaSupportError());

    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive', sampleRate: 48000 });
    } catch {
      try {
        ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        throw new Error(describeMediaSupportError());
      }
    }
    this.ctx = ctx;
    return ctx;
  }

  private closeContextIfCurrent(ctx: AudioContext | null): void {
    if (!ctx) return;
    if (this.ctx === ctx) this.ctx = null;
    if (ctx.state !== 'closed') {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  }

  // ──────────────────────────────────────────────────────────────────────
  // Settings
  // ──────────────────────────────────────────────────────────────────────

  updateSettings(patch: Partial<EngineSettings>): void {
    const prev = this.settings;
    const next = { ...prev, ...patch };
    this.settings = next;

    if (
      prev.a4 !== next.a4 ||
      prev.noiseGateDb !== next.noiseGateDb ||
      prev.yinThreshold !== next.yinThreshold
    ) {
      this.tracker.updateOptions(this.trackerOptionsFromSettings());
    }
    if (prev.yinThreshold !== next.yinThreshold && this.yin) {
      this.yin.updateOptions({ threshold: next.yinThreshold });
    }
    if (prev.lowpassHz !== next.lowpassHz && this.lowpass && this.ctx) {
      try {
        this.lowpass.frequency.setTargetAtTime(next.lowpassHz, this.ctx.currentTime, 0.02);
      } catch {
        this.lowpass.frequency.value = next.lowpassHz;
      }
    }
    if (prev.windowSize !== next.windowSize) {
      // Reset ring buffers + tracker so frames from mixed window lengths do
      // not leak into the median filter.
      this.resetCapture();
    }
  }

  /** Reconfigure ring + tracker without touching the audio context. */
  private resetCapture(): void {
    const windowSize = this.settings.windowSize;
    const hopSize = hopForWindow(windowSize);
    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage({ type: 'configure', windowSize, hopSize });
      } catch {
        /* port closed during teardown */
      }
    }
    if (this.ringWindow) this.ringWindow.configure(windowSize, hopSize);
    this.tracker.reset();
  }

  // ──────────────────────────────────────────────────────────────────────
  // Public start / stop / source switching
  // ──────────────────────────────────────────────────────────────────────

  async startMic(deviceId?: string): Promise<void> {
    await this.startInternal('mic', { deviceId });
  }

  async startTone(frequency: number): Promise<void> {
    this.toneFrequency = frequency;
    await this.startInternal('tone');
  }

  /**
   * Called when the debug generator is toggled on while the tuner is already
   * running: swap the source in place without rebuilding the worklet graph.
   */
  async switchToTone(frequency: number): Promise<void> {
    this.toneFrequency = frequency;
    const ctx = this.ctx;
    const reusable =
      this.status.state === 'running' &&
      ctx !== null &&
      ctx.state !== 'closed' &&
      this.highpass !== null &&
      this.activeRunId !== 0;

    if (!reusable) {
      await this.startInternal('tone');
      return;
    }
    try {
      this.releaseCurrentSource();
      this.tracker.reset();
      this.attachToneSource(ctx!, this.toneFrequency);
      // Reset the capture ring so the tail of the mic buffer does not show up.
      this.resetCapture();
      this.setStatus({
        state: 'running',
        source: 'tone',
        captureMode: this.status.captureMode,
        sampleRate: ctx!.sampleRate,
      });
      this.watchContext(ctx!);
      if ((ctx!.state as string) !== 'running') {
        void ctx!.resume().catch(() => undefined);
      }
    } catch (error) {
      this.failStarting('tone', error);
    }
  }

  /** Called when debug mode is switched off while running on the tone source. */
  async switchToMic(deviceId?: string): Promise<void> {
    // Rebuilding via startInternal gives us the same race-safe path used for a
    // cold start and ensures the worklet/fallback tap matches the current
    // preset window size. The old tone source is released first.
    await this.startInternal('mic', { deviceId });
  }

  /** Smoothly retune the debug oscillator without rebuilding the graph. */
  setToneFrequency(frequency: number): void {
    if (!Number.isFinite(frequency) || frequency <= 0) return;
    const changed = Math.abs(frequency - this.toneFrequency) > 1e-7;
    this.toneFrequency = frequency;
    if (!changed) return;
    const ctx = this.ctx;
    if (
      !ctx ||
      ctx.state === 'closed' ||
      this.status.state !== 'running' ||
      this.status.source !== 'tone' ||
      !this.toneOsc
    ) {
      return;
    }
    try {
      this.toneOsc.frequency.setTargetAtTime(frequency, ctx.currentTime, 0.006);
    } catch {
      this.toneOsc.frequency.value = frequency;
    }
    // Deliberately keep the ring buffer; only drop the tracker's median/EMA
    // state so the display can follow the slider without an 85 ms gap.
    this.tracker.reset();
  }

  async stop(): Promise<void> {
    this.token++;
    this.activeRunId = 0;
    const hadReference = this.referenceGroup !== null;
    this.stopReferenceTone();
    this.teardownPipeline();
    this.tracker.reset();
    this.yin = null;
    this.yinSampleRate = 0;

    const ctx = this.ctx;
    this.ctx = null;
    this.setStatus({
      state: 'idle',
      source: this.status.source,
      captureMode: 'none',
      sampleRate: 0,
    });

    if (ctx && ctx.state !== 'closed') {
      if (hadReference) {
        // Let the reference-tone release ramp finish before closing.
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 140);
        });
      }
      try {
        if ((ctx.state as AudioContextState) !== 'closed') await ctx.close();
      } catch {
        /* already closed */
      }
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
    this.unwatchContext();
    await this.stop();
    this.callbacks = {
      onReading: () => undefined,
      onStatus: () => undefined,
      onLock: () => undefined,
    };
  }

  // ──────────────────────────────────────────────────────────────────────
  // Start path
  // ──────────────────────────────────────────────────────────────────────

  private async startInternal(source: EngineSource, options?: { deviceId?: string }): Promise<void> {
    if (this.disposed) return;
    const token = ++this.token;
    this.activeRunId = 0;
    this.stopReferenceTone();
    this.teardownPipeline();
    this.tracker.reset();

    let ctx: AudioContext;
    try {
      ctx = this.ensureContext();
    } catch (error) {
      if (token === this.token) this.failStarting(source, error);
      return;
    }

    // Kick resume() off synchronously inside the tap-handler call stack, which
    // keeps iOS Safari's user-activation requirement satisfied.
    let resumePromise: Promise<void>;
    try {
      resumePromise = Promise.resolve(ctx.resume());
    } catch {
      resumePromise = Promise.resolve();
    }

    this.setStatus({
      state: 'starting',
      source,
      captureMode: 'none',
      sampleRate: ctx.sampleRate,
    });

    let stream: MediaStream | null = null;
    let graph: GraphHandles | null = null;
    let mediaSource: MediaStreamAudioSourceNode | null = null;
    let toneOsc: OscillatorNode | null = null;
    let toneGain: GainNode | null = null;

    const cleanupLocals = () => {
      safeDisconnect(mediaSource);
      if (toneGain) safeDisconnect(toneGain);
      if (toneOsc) {
        safeStopOscillator(toneOsc);
        safeDisconnect(toneOsc);
      }
      if (graph) this.disposeGraph(graph);
      stopTracks(stream);
    };

    try {
      if (source === 'mic') {
        stream = await this.acquireMic(options?.deviceId);
        if (token !== this.token) {
          cleanupLocals();
          return;
        }
      }

      graph = await this.buildGraph(ctx, token);
      if (token !== this.token) {
        cleanupLocals();
        return;
      }

      if (source === 'mic') {
        mediaSource = ctx.createMediaStreamSource(stream!);
        mediaSource.connect(graph.highpass);
      } else {
        toneOsc = ctx.createOscillator();
        toneOsc.type = 'sine';
        toneOsc.frequency.value = this.toneFrequency;
        toneGain = ctx.createGain();
        toneGain.gain.value = TONE_GAIN;
        toneOsc.connect(toneGain);
        toneGain.connect(graph.highpass);
        toneOsc.start();
      }

      await resumePromise;
      if (token !== this.token) {
        cleanupLocals();
        return;
      }
      if (ctx.state !== 'running') {
        await ctx.resume();
        if (token !== this.token) {
          cleanupLocals();
          return;
        }
      }

      // Commit the new pipeline atomically.
      this.ctx = ctx;
      this.highpass = graph.highpass;
      this.lowpass = graph.lowpass;
      this.sink = graph.sink;
      this.workletNode = graph.workletNode;
      this.scriptNode = graph.scriptNode;
      this.ringWindow = graph.ringWindow;
      this.stream = stream;
      this.sourceNode = mediaSource ?? toneGain;
      this.toneOsc = toneOsc;
      this.toneGain = toneGain;
      this.activeRunId = token;
      // Use the freshest debug frequency if it moved while we were starting.
      if (source === 'tone' && toneOsc) toneOsc.frequency.value = this.toneFrequency;

      this.setStatus({
        state: 'running',
        source,
        captureMode: graph.captureMode,
        sampleRate: ctx.sampleRate,
      });
      this.watchContext(ctx);
    } catch (error) {
      cleanupLocals();
      if (token !== this.token) return;
      this.activeRunId = 0;
      this.closeContextIfCurrent(ctx);
      this.failStarting(source, error);
    }
  }

  private failStarting(source: EngineSource, error: unknown): void {
    this.activeRunId = 0;
    this.teardownPipeline();
    this.tracker.reset();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
    this.setStatus({
      state: 'error',
      source,
      captureMode: 'none',
      sampleRate: 0,
      errorMessage: describeAudioError(error),
    });
  }

  private async acquireMic(deviceId?: string): Promise<MediaStream> {
    const env = detectMicEnvironment();
    // Local files, in-app browsers (WeChat / QQ / …) and plain HTTP pages can
    // never show a microphone prompt. Detect them before calling getUserMedia
    // so the user gets real guidance instead of a misleading "permission
    // denied" message for a prompt that never existed.
    if (env.issue) throw new Error(micEnvironmentMessage(env));

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      throw new Error(micEnvironmentMessage({ ...env, issue: 'unsupported-api' }));
    }
    const base: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
    };
    const wanted = deviceId && deviceId !== 'default' ? deviceId : undefined;
    const buildConstraints = (specific?: string): MediaStreamConstraints => ({
      audio: specific ? { ...base, deviceId: { exact: specific } } : base,
      video: false,
    });

    try {
      return await mediaDevices.getUserMedia(buildConstraints(wanted));
    } catch (error) {
      const name = errorName(error);
      if (wanted && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        // The chosen interface disappeared (or Safari only accepts "default"):
        // fall back to the system default input rather than failing outright.
        try {
          return await mediaDevices.getUserMedia(buildConstraints());
        } catch (fallbackError) {
          throw new Error(await describeMicFailure(fallbackError, env));
        }
      }
      throw new Error(await describeMicFailure(error, env));
    }
  }

  private loadWorkletModule(ctx: AudioContext): Promise<void> {
    const cached = this.workletModuleLoads.get(ctx);
    if (cached) return cached;
    // In the single-file build the processor source is embedded in the page
    // (window.__ST1_WORKLET_SOURCE__) and loaded through a Blob URL. The normal
    // multi-file build loads pitch-processor.js from the page's base URI.
    const inlineSource =
      typeof window !== 'undefined'
        ? (window as Window & { __ST1_WORKLET_SOURCE__?: string }).__ST1_WORKLET_SOURCE__
        : undefined;
    let workletUrl: string;
    if (typeof inlineSource === 'string' && inlineSource.length > 0) {
      workletUrl = getInlineWorkletUrl(inlineSource);
    } else {
      workletUrl = new URL('pitch-processor.js', document.baseURI).href;
    }
    const load = ctx.audioWorklet.addModule(workletUrl).catch((error: unknown) => {
      this.workletModuleLoads.delete(ctx);
      throw error;
    });
    this.workletModuleLoads.set(ctx, load);
    return load;
  }

  private async buildGraph(ctx: AudioContext, token: number): Promise<GraphHandles> {
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = HIGHPASS_HZ;
    highpass.Q.value = FILTER_Q;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = this.settings.lowpassHz;
    lowpass.Q.value = FILTER_Q;

    const sink = ctx.createGain();
    sink.gain.value = 0;

    const windowSize = this.settings.windowSize;
    const hopSize = hopForWindow(windowSize);

    let workletNode: AudioWorkletNode | null = null;
    let scriptNode: ScriptProcessorNode | null = null;
    let ringWindow: RingWindow | null = null;
    let captureMode: 'worklet' | 'script' = 'script';

    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        // Load the processor module once per AudioContext (subsequent starts
        // on the same context reuse the registered processor).
        await this.loadWorkletModule(ctx);
        const node = new AudioWorkletNode(ctx, 'st1-pitch-tap', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: 'explicit',
          channelInterpretation: 'speakers',
          processorOptions: { windowSize, hopSize },
        });
        node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          if (!(event.data instanceof ArrayBuffer)) return;
          this.handleBlock(new Float32Array(event.data), token);
        };
        node.onprocessorerror = () => {
          // Ignored here; the engine keeps running with the worklet until stop.
        };
        workletNode = node;
        captureMode = 'worklet';
      } catch (error) {
        console.warn('[ST-1] AudioWorklet unavailable, using ScriptProcessor fallback.', error);
        workletNode = null;
      }
    }

    if (!workletNode) {
      const node = ctx.createScriptProcessor(2048, 1, 1);
      const ring = new RingWindow(windowSize, hopSize);
      node.onaudioprocess = (event: AudioProcessingEvent) => {
        const input = event.inputBuffer.getChannelData(0);
        const snapshot = ring.push(input);
        if (snapshot) this.handleBlock(snapshot, token);
      };
      scriptNode = node;
      ringWindow = ring;
      captureMode = 'script';
    }

    try {
      const tap: AudioNode = workletNode ?? scriptNode!;
      highpass.connect(lowpass);
      lowpass.connect(tap);
      tap.connect(sink);
      sink.connect(ctx.destination);
    } catch (error) {
      this.disposeGraph({
        highpass,
        lowpass,
        sink,
        workletNode,
        scriptNode,
        ringWindow,
        captureMode,
      });
      throw error;
    }

    return { highpass, lowpass, sink, workletNode, scriptNode, ringWindow, captureMode };
  }

  private disposeGraph(graph: GraphHandles): void {
    if (graph.workletNode) {
      try {
        graph.workletNode.port.onmessage = null;
      } catch {
        /* ignore */
      }
      try {
        graph.workletNode.port.close();
      } catch {
        /* ignore */
      }
    }
    if (graph.scriptNode) {
      try {
        graph.scriptNode.onaudioprocess = null;
      } catch {
        /* ignore */
      }
    }
    safeDisconnect(graph.highpass);
    safeDisconnect(graph.lowpass);
    safeDisconnect(graph.workletNode);
    safeDisconnect(graph.scriptNode);
    safeDisconnect(graph.sink);
  }

  // ──────────────────────────────────────────────────────────────────────
  // Source helpers
  // ──────────────────────────────────────────────────────────────────────

  private releaseCurrentSource(): void {
    safeDisconnect(this.sourceNode);
    this.sourceNode = null;
    if (this.toneOsc) {
      safeStopOscillator(this.toneOsc);
      safeDisconnect(this.toneOsc);
      this.toneOsc = null;
    }
    if (this.toneGain) {
      safeDisconnect(this.toneGain);
      this.toneGain = null;
    }
    if (this.stream) {
      stopTracks(this.stream);
      this.stream = null;
    }
  }

  private attachToneSource(ctx: AudioContext, frequency: number): void {
    if (!this.highpass) throw new Error('音频管线尚未就绪');
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.value = TONE_GAIN;
    osc.connect(gain);
    gain.connect(this.highpass);
    osc.start();
    this.toneOsc = osc;
    this.toneGain = gain;
    this.sourceNode = gain;
  }

  private teardownPipeline(): void {
    this.unwatchContext();
    this.releaseCurrentSource();
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
      } catch {
        /* ignore */
      }
      try {
        this.workletNode.port.close();
      } catch {
        /* ignore */
      }
    }
    if (this.scriptNode) {
      try {
        this.scriptNode.onaudioprocess = null;
      } catch {
        /* ignore */
      }
    }
    safeDisconnect(this.workletNode);
    safeDisconnect(this.scriptNode);
    safeDisconnect(this.lowpass);
    safeDisconnect(this.highpass);
    safeDisconnect(this.sink);
    this.workletNode = null;
    this.scriptNode = null;
    this.ringWindow = null;
    this.lowpass = null;
    this.highpass = null;
    this.sink = null;
  }

  // ──────────────────────────────────────────────────────────────────────
  // Capture → DSP
  // ──────────────────────────────────────────────────────────────────────

  private handleBlock(samples: Float32Array, runId: number): void {
    if (runId !== this.activeRunId) return;
    if (this.status.state !== 'running') return;
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;

    try {
      if (!this.yin || this.yinSampleRate !== ctx.sampleRate) {
        this.yin = new YinDetector({ sampleRate: ctx.sampleRate, threshold: this.settings.yinThreshold });
        this.yinSampleRate = ctx.sampleRate;
      }
      const result = this.yin.detect(samples);
      const frame: PitchFrame = {
        frequency: result.frequency,
        cmndf: result.cmndf,
        confidence: result.confidence,
        rmsDb: result.rmsDb,
        timestamp: performance.now(),
      };
      const reading = this.tracker.process(frame);
      const payload: EngineReading = {
        ...reading,
        windowSize: this.settings.windowSize,
        captureMode: this.status.captureMode,
        source: this.status.source,
      };
      this.callbacks.onReading(payload);
      if (reading.justLocked) this.callbacks.onLock();
    } catch (error) {
      console.warn('[ST-1] DSP frame failed.', error);
    }
  }

  // ──────────────────────────────────────────────────────────────────────
  // Reference tone (string pads) — independent of tuning state
  // ──────────────────────────────────────────────────────────────────────

  /**
   * Plays a gentle reference tone even while the tuner is idle. Uses a
   * triangle fundamental with quiet sine 2nd/3rd partials and an ADSR envelope
   * so repeated taps never click. Stop it with stopReferenceTone() (the app
   * auto-stops after ~1.8 s).
   */
  playReferenceTone(frequency: number): void {
    if (this.disposed || !Number.isFinite(frequency) || frequency <= 0) return;
    this.stopReferenceTone();

    let ctx: AudioContext;
    try {
      ctx = this.ensureContext();
    } catch (error) {
      console.warn('[ST-1] Reference tone unavailable.', error);
      return;
    }
    try {
      void ctx.resume().catch(() => undefined);
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      const partials: { type: OscillatorType; mult: number; gain: number }[] = [
        { type: 'triangle', mult: 1, gain: 0.7 },
        { type: 'sine', mult: 2, gain: 0.12 },
        { type: 'sine', mult: 3, gain: 0.045 },
      ];
      const oscillators: OscillatorNode[] = [];
      const sources: AudioNode[] = [master];

      for (const partial of partials) {
        const osc = ctx.createOscillator();
        osc.type = partial.type;
        osc.frequency.value = frequency * partial.mult;
        const g = ctx.createGain();
        g.gain.value = partial.gain;
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        oscillators.push(osc);
        sources.push(g);
      }

      // Smooth ADSR: 30 ms attack, short decay to sustain; release in stop().
      const peak = 0.24;
      const sustain = 0.17;
      master.gain.setValueAtTime(0, now);
      master.gain.linearRampToValueAtTime(peak, now + 0.03);
      master.gain.linearRampToValueAtTime(sustain, now + 0.12);

      const group: ReferenceGroup = { ctx, master, oscillators, sources, timers: [] };
      const safety = window.setTimeout(() => {
        if (this.referenceGroup === group) this.stopReferenceTone();
      }, REFERENCE_SAFETY_MS);
      group.timers.push(safety);
      this.referenceGroup = group;
    } catch (error) {
      console.warn('[ST-1] Reference tone failed to start.', error);
    }
  }

  stopReferenceTone(): void {
    const group = this.referenceGroup;
    if (!group) return;
    this.referenceGroup = null;

    const { ctx, master, oscillators } = group;
    for (const timer of group.timers) {
      try {
        clearTimeout(timer);
      } catch {
        /* ignore */
      }
    }
    group.timers = [];

    if (ctx.state === 'closed') {
      return;
    }
    try {
      const now = ctx.currentTime;
      const param = master.gain;
      const hold = (param as AudioParam & { cancelAndHoldAtTime?: (when: number) => AudioParam })
        .cancelAndHoldAtTime;
      if (typeof hold === 'function') {
        hold.call(param, now);
      } else {
        const current = param.value;
        param.cancelScheduledValues(now);
        param.setValueAtTime(current, now);
      }
      param.setTargetAtTime(0, now, 0.04);
      for (const osc of oscillators) safeStopOscillator(osc, now + 0.35);
    } catch {
      for (const osc of oscillators) safeStopOscillator(osc);
    }

    const cleanup = window.setTimeout(() => {
      this.disconnectReferenceGroup(group);
      this.maybeCloseIdleContext();
    }, 650);
    group.timers.push(cleanup);
  }

  private disconnectReferenceGroup(group: ReferenceGroup): void {
    for (const osc of group.oscillators) safeDisconnect(osc);
    for (const src of group.sources) safeDisconnect(src);
  }

  private maybeCloseIdleContext(): void {
    if (this.disposed) return;
    if (this.status.state !== 'idle') return;
    if (this.referenceGroup) return;
    if (this.highpass || this.sink || this.activeRunId !== 0) return;
    const ctx = this.ctx;
    this.ctx = null;
    this.closeContextIfCurrent(ctx);
  }

  // ──────────────────────────────────────────────────────────────────────
  // Lock chime — opt-in, low level
  // ──────────────────────────────────────────────────────────────────────

  playLockChime(): void {
    if (this.disposed) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.status.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      // Two soft sine notes (A5 → E6) with short cosine-ish ramps; ~0.45 s total.
      const notes: { freq: number; start: number; duration: number; gain: number }[] = [
        { freq: 880, start: 0, duration: 0.3, gain: 0.05 },
        { freq: 1318.51, start: 0.13, duration: 0.36, gain: 0.04 },
      ];
      const nodes: AudioNode[] = [];
      let lastOsc: OscillatorNode | null = null;

      for (const note of notes) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = note.freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now + note.start);
        g.gain.linearRampToValueAtTime(note.gain, now + note.start + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + note.duration + 0.03);
        nodes.push(osc, g);
        lastOsc = osc;
      }
      if (lastOsc) {
        lastOsc.onended = () => {
          for (const node of nodes) safeDisconnect(node);
        };
      }
    } catch {
      /* Chime is a nicety; never let it break tuning. */
    }
  }
}

/** A neutral reading for idle/error UI states. */
export function idleReading(): TrackerReading {
  return createEmptyReading(0);
}
