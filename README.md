# MONOCHORD ST-1 · 专业乐器调音器

Dark studio-hardware style web instrument tuner built with **React 19 + TypeScript + Vite + Tailwind CSS v4**, installable as an offline PWA and designed for desktop and mobile browsers (Android Chrome / iOS Safari).

- **DSP**: time-domain **YIN** (difference function + CMNDF + parabolic interpolation), not FFT peak picking.
- **Capture**: `navigator.mediaDevices.getUserMedia` with `echoCancellation:false`, `noiseSuppression:false`, `autoGainControl:false`; `AudioWorkletNode` ring buffer with `ScriptProcessorNode` fallback.
- **Inputs**: built-in mic, external audio interface / USB audio input (device selector via `enumerateDevices()`), or the built-in **Debug Tone** signal source (no microphone required).
- **Tunings**: Chromatic (A0–C8), Guitar standard / Drop D / Eb, 4 / 5 / 6-string Bass, Upright Bass standard & Low C extension.
- **Reference**: A4 430–450 Hz (1 Hz steps, quick 440 / 442 / 432), click-to-play string reference tones (triangle + subtle 2nd/3rd harmonics + soft ADSR, default on, can be disabled).
- **Feedback**: 60 fps canvas needle gauge (−50¢…+50¢), optical strobe bar, huge note name + octave, frequency (2 decimals), cents (1 decimal), input VU meter with noise-gate marker, "已锁定" highlight after staying within ±3¢ for 0.6 s, optional soft chime (default muted), Screen Wake Lock.

All audio processing happens locally in the browser. No audio is recorded, uploaded or sent to any server.

## 在线使用（iPhone / Android 推荐）

**https://permianotriassico.github.io/monochord-st1-tuner/**

- 由 GitHub Pages 通过 HTTPS 托管，使用 Safari（iPhone）或 Chrome（Android）直接打开即可，首次点“开始调音”时系统会弹出“允许使用麦克风”。
- 可“添加到主屏幕”，之后像 App 一样全屏运行；Service Worker 会预缓存全部资源，离线也能用。
- 微信 / QQ 等 App 内置浏览器不会弹出麦克风授权（也就不会留下申请记录）。如果是从聊天里点开的链接，请点右上角 `···` → “在浏览器中打开”，或使用输入模块里的“复制链接”按钮粘贴到 Safari / Chrome。
- 直接打开本地 `MONOCHORD-ST1.html` 文件（`file://`）或通过 `http://` 局域网地址访问时，浏览器同样不会弹出麦克风授权；页面现在会直接给出对应提示，而不是误报“权限被拒绝”，此时仍可使用内置测试信号源。
- 部署由 `.github/workflows/deploy-pages.yml` 完成：推送到 `main` 后自动执行 typecheck、单元测试、带 `VITE_BASE_PATH=/monochord-st1-tuner/` 的 PWA 构建并发布到 GitHub Pages。

---

## Quick start

Requirements: Node.js 20+ (tested on Node 26) and npm.

```bash
npm install
npm run dev        # Vite dev server on http://localhost:5173 (also exposed on LAN via host: true)
npm test           # Vitest: 83 DSP/tracker tests
npm run build      # tsc -b && vite build -> dist/ (includes service worker + manifest)
npm run preview    # serve the production build (http://localhost:4173)
npm run typecheck  # tsc -b

npm run build:single  # production build + single-file mobile page
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-release.ps1  # assemble release folder + zip
```

### Deliverable folder & single-file HTML

`npm run build:single` writes **`release/MONOCHORD-ST1/MONOCHORD-ST1.html`** — one self-contained file (~782 KiB) with the JS bundle, CSS, all 18 font files, icons and the AudioWorklet processor source embedded. It makes **zero network requests** and runs directly from `file://`, a phone's Downloads folder, or any HTTPS host.

- In this mode `scripts/build-single.mjs` sets `window.__ST1_SINGLE_FILE__ = true` and `window.__ST1_WORKLET_SOURCE__ = <processor source>`. `TunerEngine` loads the worklet from a Blob URL instead of a sibling `pitch-processor.js`, and `registerServiceWorker()` skips registration (no `sw.js` exists next to a standalone file).
- The header chip shows **离线运行** for a single-file / `file://` page.
- On a phone, opening the HTML from local storage works without any network, but mobile browsers only allow `getUserMedia` in a secure context, so **microphone tuning still needs HTTPS** (host the single file itself over HTTPS, or deploy the `web/` folder). The Debug Tone works everywhere.
- `scripts/package-release.ps1` assembles `release/MONOCHORD-ST1/` with:
  - `MONOCHORD-ST1.html` — single-file page for direct mobile opening;
  - `web/` — full PWA production build (deploy to HTTPS for mic + offline + install);
  - `source/` — complete source (no `node_modules` / `dist`);
  - `README.txt` — Chinese quick-start notes;
  and zips everything into `release/MONOCHORD-ST1.zip`.

### Using it on a phone

`getUserMedia`, `AudioWorklet`, the service worker and `navigator.wakeLock` all require a **secure context**. On phones that means **HTTPS** (or `localhost`). Options:

1. Deploy `dist/` to any HTTPS static host (Netlify, Vercel, Cloudflare Pages, nginx + TLS, GitHub Pages…).
2. On a LAN, serve the dev/preview server through an HTTPS tunnel or put a TLS reverse proxy in front of it.

Open the page over HTTPS, allow microphone access when prompted, and optionally use "Add to Home Screen" for standalone PWA mode. The build is precached (App Shell, fonts, icons, manifest and `pitch-processor.js`), so after the first successful load it keeps working with no network connection.

### Trying it without a microphone (Debug Tone)

1. Expand **内置测试信号源 (Debug Tone)** at the bottom of the left column and switch it on.
2. A sine wave is injected directly into the YIN chain (no mic permission needed) and the tuner starts automatically.
3. Try the B0 / E1 / E2 / A2 / A4 presets and the −15¢ / 0¢ / +15¢ detune shortcuts to watch the needle, strobe bar, readout, lock meter and the 0.6 s "已锁定" highlight.
4. The panel also exposes the YIN CMNDF threshold slider (0.08–0.20, default 0.15; 0.12–0.15 recommended).
5. Turning the debug source off while it is running switches back to microphone input (rebuilding the capture pipeline).

---

## Using the tuner

1. Tap **开始调音 / START TUNING**. The AudioContext is created and resumed only inside this user gesture, which satisfies iOS Safari / Android Chrome autoplay rules. While the browser shows the microphone permission prompt the button becomes **取消启动** and can be pressed to abort.
2. Choose an input under **INPUT SOURCE / 输入设备**. After mic permission is granted, device labels become available; external USB audio interfaces / instrument inputs appear in the list and can be selected on the fly.
3. Play a note. The big readout shows the note name + octave, the measured frequency and the deviation in cents.
   - Amber / **FLAT** (`偏低`): tighten the string.
   - Coral / **SHARP** (`偏高`): loosen the string.
   - Emerald / **IN TUNE**: within ±3¢; hold for 0.6 s to reach **LOCKED / 已锁定** (with 0.9¢ release hysteresis, released above ±4.5¢).
4. **Display modes** (top right of the OLED): 组合 (combined), 指针 (large needle), 频闪 (hero strobe bar). The strobe stripes scroll **left when flat**, **right when sharp**, slower near zero, and are stationary at 0¢ / locked.
5. **Instrument presets**: Bass and Upright modes automatically switch the YIN window to **8192** samples and the low-pass to **520 Hz**; Guitar and Chromatic use **4096** samples / **1400 Hz**. The active window / low-pass are shown as spec pills and in the OLED footer.
6. **String reference tones**: in Guitar/Bass/Upright modes click any string pad to play a reference tone (auto-stops after 1.8 s, or click again to stop). When the tuner detects a note that matches the selected tuning, its pad lights up emerald. Turning the reference-tone switch off disables playback.
   - `Eb 降半音` uses ASCII labels (`Eb2`, `Ab2`, `Db3`, `Gb3`, `Bb3`, `Eb4`) for consistent monospace rendering.
7. **A4 reference**: − / + buttons step 430–450 Hz in 1 Hz increments, with quick chips for 440 / 442 / 432 Hz. Changes apply immediately to cents calculation, detected note targets and all reference-tone frequencies.
8. **Noise gate**: the GATE slider sets the RMS threshold from −75 to −35 dBFS (default −55). Signals below the gate are ignored by the pitch detector; the gate is also drawn as a vertical marker on the VU meter.
9. **Screen Wake Lock**: requested automatically while tuning is active (running or starting), released when tuning stops and when the tab becomes hidden, and re-acquired when it becomes visible again. Browsers without the API show `N/A`.
10. **Lock chime**: off by default; enabling it plays a soft two-note chime on each new lock event. It is not played again while the lock is held.

Settings (preset, A4, display mode, gate, YIN threshold, toggles, debug tone values, selected input) are persisted in `localStorage` under the `st1:v1:` prefix.

---

## DSP architecture & accuracy

```
mic stream ─┐
            ├─► Biquad High-pass 25 Hz ─► Biquad Low-pass 520/1400 Hz ─► tap ─► YIN ─► PitchTracker ─► UI (rAF coalesced)
debug sine ─┘                                                       (worklet / script fallback)
```

- **No simple FFT peak picking.** `src/dsp/yin.ts` implements YIN:
  - window `W = N/2` with `N = 4096` (standard) or `8192` (bass / upright), hop 1024 / 2048;
  - raw difference function `d(τ)` for all lags up to `min(N/2, fs/24 Hz)` (memory: ~60 ms at 48 kHz for 8192 samples, which resolves B0 30.87 Hz, A0 27.5 Hz and contrabass C1 32.7 Hz with many periods);
  - cumulative mean normalized difference function (CMNDF), first dip below the threshold (default 0.15, adjustable 0.08–0.20), descending to its local minimum;
  - **parabolic interpolation** around the integer lag on the raw difference function for sub-sample precision, `f = fs / (τ + δ)`.
- **Pre-filtering**: high-pass ~25 Hz removes DC/rumble; adaptive low-pass suppresses upper harmonics (1400 Hz normal, 520 Hz bass). Both are standard Biquad filters (`Q = 0.7071`).
- **PitchTracker** (`src/dsp/tracker.ts`):
  - RMS noise gate (adjustable dBFS) + YIN confidence threshold;
  - 5-frame median filter followed by EMA smoothing (`α = 0.32`);
  - **anti-octave-jump logic**: octave-related candidates (12 / 24 semitones, ratio within ~8 % of a power of two) are rejected while RMS is decaying; when the level is steady or rising, 4 consecutive octave-related frames are required before accepting the switch (then the median/EMA state resets to the new pitch). Rejected frames hold the last stable reading and flag `octaveJumpRejected`;
  - lock state machine: ±3¢ entry tolerance, 4.5¢ release hysteresis, 0.6 s hold time, progress 0–1 for the UI lock meter;
  - valid frequency range A0 (27.50 Hz) – C8 (4186.01 Hz).
- **Capture**: `public/pitch-processor.js` is an `AudioWorkletProcessor` (`st1-pitch-tap`) that keeps a ring buffer of the configured window size and posts a chronological snapshot every hop. If `AudioWorklet` / `addModule` fails, `TunerEngine` falls back to a `ScriptProcessorNode(2048)` feeding the JS `RingWindow` with identical framing. The tap is connected to a zero-gain sink so the mic is never routed to the speakers.
- **Debug tone**: the test oscillator is injected *before* the high-pass/low-pass and goes through the same worklet and DSP path as microphone audio; its frequency is modulated in real time with `setTargetAtTime` and the tracker state is reset on each change.
- **Reference tone / lock chime**: synthesized with WebAudio oscillators and click-free envelopes; reference tones work even while the tuner is idle and do not start the tuner.

### Measured accuracy & tests

`npm test` runs **83 tests** across `src/dsp/notes.test.ts`, `src/dsp/yin.test.ts`, `src/dsp/tracker.test.ts`.

| Signal | Params | Requirement | Result |
| --- | --- | --- | --- |
| B0 30.87 Hz, E1 41.20 Hz, E2 82.41 Hz, A4 440.00 Hz | pure sine & harmonic-rich pluck (1st + 0.6×2nd + 0.35×3rd, phase offsets), 48 kHz & 44.1 kHz, 8192/4096 windows | error ≤ ±0.5¢, no octave jumps | **pass** for every combination |
| Same four notes detuned by +15¢ | sine, harmonic pluck, sine + noise | measured deviation 15.0¢ ± 0.5¢ | **pass** |
| A0 27.50 Hz | 8192 window | in range, ≤ ±0.5¢ | **pass** |
| C8 4186.01 Hz | 4096 window, pure sine | ≤ ±0.5¢ | **pass** |
| Silence / noise-only / threshold / range | `YinDetector` | no confident detection | **pass** |
| Tracker: median outlier, EMA lag, gate, lock timing & hysteresis, octave-jump guard, harmonic-only decay | deterministic frames | behaviours verified | **pass** |

Note on C8: a raw harmonic-rich pluck at 4186 Hz (2nd harmonic 8.4 kHz, 3rd harmonic 12.6 kHz) is intentionally not asserted at ±0.5¢ because those partials lie far above the algorithm's low-pass corner and bias the short-lag difference minimum by ~1–2¢. In the real pipeline the 1400 Hz low-pass attenuates them before YIN; C8 pure sine passes within ±0.5¢. For all bass / guitar fundamentals (the musically relevant low-frequency range), harmonic-rich signals pass within ±0.5¢ without relying on the low-pass.

The YIN CMNDF threshold is exposed in the Debug panel (0.08–0.20) so strictness can be tuned per instrument/environment.

---

## Project structure

```
public/
  pitch-processor.js        AudioWorklet ring-buffer tap ('st1-pitch-tap')
  favicon.svg, icons/       PWA icons (generated by scripts/generate-icons.ps1)
index.html                  zh-CN shell, viewport-fit=cover, theme-color, apple meta
vite.config.ts              React + Tailwind v4 + vite-plugin-pwa (generateSW, autoUpdate)
vitest.config.ts            node-environment unit tests
src/
  main.tsx                  Fonts, CSS, service-worker registration, React root
  App.tsx                   Controller: persistent settings, engine lifecycle, devices, wake lock, reference tone
  pwa.ts                    registerSW + offline-ready event/state
  dsp/
    notes.ts                MIDI/frequency/cents math, note labels, formatters
    yin.ts                  YinDetector (difference function, CMNDF, parabolic interpolation)
    tracker.ts              PitchTracker (gate, median + EMA, anti-octave, lock FSM)
    signal.ts               Test-signal generators (sine, harmonic pluck, noise, decay)
    *.test.ts               DSP tests
  audio/
    TunerEngine.ts          AudioContext, mic constraints, graph, worklet/fallback, tone source, ref tones, chime
    environment.ts          Mic environment diagnostics (file://, in-app browsers, insecure HTTP) + iOS/Android guidance
    ringBuffer.ts           RingWindow used by the ScriptProcessor fallback
  tuning/presets.ts         Families, tuning presets, window/low-pass helpers
  hooks/
    usePersistentState.ts   localStorage-backed state
    useWakeLock.ts          Screen Wake Lock lifecycle (visibility aware)
  components/               Header, OledDisplay, ArcGauge, StrobeBar, InputModule, DebugPanel,
                            InstrumentPanel, ReferencePanel, FeedbackPanel, Toggle, ModuleHeader, Icons
  ui/                       Shared types & color blending helpers
  index.css                 Tailwind v4 theme + full hardware/OLED design system
scripts/generate-icons.ps1  Regenerates PNG app icons with System.Drawing (Windows PowerShell)
```

## Browser support & limitations

- **Android Chrome / Edge / Firefox**: full support (AudioWorklet, Wake Lock, PWA install, offline).
- **iOS / iPadOS Safari 16.4+**: mic capture in secure contexts, AudioWorklet, Wake Lock, Add to Home Screen standalone PWA. iOS may suspend the AudioContext when the app goes to the background; return to the app to resume. Silent/mute switch does not affect WebAudio output, but media volume does.
- **Microphone**: requires HTTPS (or localhost) and explicit user permission. `src/audio/environment.ts` detects `file://`/`content://` pages, in-app WebViews (WeChat, QQ, Weibo, DingTalk, Alipay, LINE, Facebook, Instagram, TikTok, Telegram, …), plain HTTP pages and browsers without `getUserMedia` **before** calling the API, showing a contextual banner (with “复制链接” in in-app browsers) and a real explanation instead of a misleading "permission denied". Genuine `NotAllowedError` on HTTPS gives iPhone Safari / Android Chrome specific settings steps; the error banner also offers “改用测试源”.
- **Mobile audio interruptions**: the engine listens to `statechange` on the AudioContext and `visibilitychange` on the document; after an iOS/Android background suspension or call interruption it calls `resume()` again, resets the capture ring/tracker so stale frames are dropped, and keeps Wake Lock re-acquisition on visibility.
- `AudioContext({ sampleRate: 48000 })` is requested first and falls back to the device default rate; the DSP reads the actual `ctx.sampleRate` and adapts all YIN lag bounds to it.
- Shared link/Safari may require a second tap if the OS interrupts audio focus; press start again.
- If a browser rejects `AudioWorklet` or the module load, the footer chip shows **ScriptProcessor 降级** and tracking continues with the JS ring buffer.

## PWA / offline

- `vite-plugin-pwa` generates `dist/sw.js` (Workbox `generateSW`, `registerType: 'autoUpdate'`, `clientsClaim`, `skipWaiting`). Precache includes all JS/CSS/HTML, fonts, icons, `manifest.webmanifest` and `pitch-processor.js` (36 entries, ~784 KiB).
- The header chip shows `在线 · PWA`, `PWA 离线就绪` once the service worker is active, and `离线运行` when the browser goes offline.
- Verified: after a first online load of the production preview, reloading with the network disabled serves the app from cache, the header shows `离线运行`, and the Debug Tone still locks at 440 Hz through the precached worklet.

## Verified behaviour

- `npm test`: 3 files, 83 tests passed.
- `npm run build`: TypeScript project build + Vite production build + PWA service worker generation succeed.
- Browser self-check (Chrome):
  - no console errors or uncaught exceptions in dev or offline production;
  - desktop 1440×900 and mobile 390×844 layouts have no horizontal overflow (document `scrollWidth === clientWidth`);
  - Debug Tone 440 Hz → note `A4`, `440.00 Hz`, lock after ≈0.6 s (`data-state="locked"`, emerald OLED border, lock meter full), −15¢ / +15¢ → `FLAT` / `SHARP` with 15.0¢ deviation and needle / strobe direction correct;
  - bass 5-string preset → `8192` window, low-pass `520 Hz`, B0 pad `30.87 Hz` highlighted as target for injected B0 30.87 Hz, locked;
  - display modes combined / needle / strobe each render correctly; reference pad plays and auto-clears after 1.8 s; disabling reference tone disables pads; 442 Hz chip updates pad frequency to 31.01 Hz for B0;
  - mic startup with a pending permission prompt can be cancelled, and re-enabling Debug Tone recovers and locks again;
  - single-file build (`MONOCHORD-ST1.html`): zero subresource requests, bundled fonts loaded, AudioWorklet starts from the embedded Blob URL, Debug Tone 440 Hz locks, header shows `离线运行`, no console errors; `file://` boot verified in headless Chrome (root + OLED rendered, no errors).
