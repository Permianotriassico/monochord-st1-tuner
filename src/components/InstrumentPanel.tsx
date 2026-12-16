import { memo } from 'react';
import { midiToFrequency, midiToLabel } from '../dsp/notes';
import {
  FAMILIES,
  getFamilyInfo,
  presetsByFamily,
  type TuningFamily,
  type TuningPreset,
} from '../tuning/presets';
import { WaveIcon } from './Icons';
import { ModuleHeader } from './ModuleHeader';
import { Toggle } from './Toggle';

interface InstrumentPanelProps {
  preset: TuningPreset;
  detectedMidi: number | null;
  a4: number;
  referenceToneEnabled: boolean;
  playingStringId: string | null;
  onSelectFamily: (family: TuningFamily) => void;
  onSelectPreset: (presetId: string) => void;
  onToggleReferenceTone: (next: boolean) => void;
  onPlayString: (stringId: string) => void;
}

export const InstrumentPanel = memo(function InstrumentPanel({
  preset,
  detectedMidi,
  a4,
  referenceToneEnabled,
  playingStringId,
  onSelectFamily,
  onSelectPreset,
  onToggleReferenceTone,
  onPlayString,
}: InstrumentPanelProps) {
  const family = getFamilyInfo(preset.family);
  const presets = presetsByFamily(preset.family);
  const strings = preset.strings ?? [];
  const hasStrings = strings.length > 0;

  const detectedString =
    detectedMidi !== null ? (strings.find((item) => item.midi === detectedMidi) ?? null) : null;

  let hintText: string;
  let hintKind: 'idle' | 'target' | 'other';
  if (detectedMidi === null) {
    hintKind = 'idle';
    hintText = referenceToneEnabled ? '拨弦后自动高亮对应弦' : '参考音已关闭 · 仍可正常检测音高';
  } else if (detectedString) {
    hintKind = 'target';
    hintText = `检测到 ${detectedString.label} · 目标弦已高亮`;
  } else {
    hintKind = 'other';
    hintText = `检测到 ${midiToLabel(detectedMidi)} · 不在当前调弦`;
  }

  return (
    <section className="module instrument-module" aria-label="调弦模式">
      <ModuleHeader index="01" title="调弦模式" en="TUNING BANK" />

      <div className="family-tabs" role="group" aria-label="乐器类型">
        {FAMILIES.map((item) => {
          const active = item.id === preset.family;
          return (
            <button
              key={item.id}
              type="button"
              className="family-tab"
              data-active={active ? 'true' : 'false'}
              aria-pressed={active}
              onClick={() => onSelectFamily(item.id)}
            >
              <strong>{item.name}</strong>
              <span>{item.en}</span>
            </button>
          );
        })}
      </div>

      {presets.length > 1 && (
        <div className="chip-row" role="group" aria-label={`${family.name}调弦预设`}>
          {presets.map((item) => {
            const active = item.id === preset.id;
            return (
              <button
                key={item.id}
                type="button"
                className="chip"
                data-active={active ? 'true' : 'false'}
                aria-pressed={active}
                onClick={() => onSelectPreset(item.id)}
              >
                {item.chipLabel}
              </button>
            );
          })}
        </div>
      )}

      <div className="spec-row" aria-label="DSP 参数">
        <span className="spec-pill">
          WINDOW <b>{preset.windowSize}</b>
        </span>
        <span className="spec-pill">
          LOW-PASS <b>{preset.lowpassHz} Hz</b>
        </span>
        <span className="spec-pill">
          {hasStrings ? (
            <>
              STRINGS <b>{strings.length}</b>
            </>
          ) : (
            <>
              RANGE <b>A0–C8</b>
            </>
          )}
        </span>
      </div>

      {!hasStrings && (
        <div className="info-ribbon">
          <WaveIcon width={18} height={18} />
          <div>
            <strong>{preset.name} · 全音域自动识别</strong>
            <span>
              {preset.description}；{preset.windowSize} tap · LP {preset.lowpassHz} Hz
              自适应低通，适合任意乐器快速校音。
            </span>
          </div>
        </div>
      )}

      {hasStrings && (
        <>
          <div className="ref-row">
            <div className="ref-copy">
              <span className="ref-title">弦音参考 · 点击发声</span>
              <span className="ref-sub">TRIANGLE + HARMONICS · SOFT ADSR</span>
            </div>
            <Toggle
              checked={referenceToneEnabled}
              onChange={onToggleReferenceTone}
              label="启用弦音参考音"
            />
          </div>

          <div
            className="string-grid"
            style={{ gridTemplateColumns: `repeat(${strings.length}, minmax(0, 1fr))` }}
          >
            {strings.map((item) => {
              const frequency = midiToFrequency(item.midi, a4);
              const isTarget = detectedMidi === item.midi;
              const isPlaying = playingStringId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="string-pad"
                  disabled={!referenceToneEnabled}
                  data-target={isTarget ? 'true' : undefined}
                  data-playing={isPlaying ? 'true' : undefined}
                  aria-pressed={isPlaying}
                  aria-label={`${item.label} 参考音 ${frequency.toFixed(2)} 赫兹`}
                  onClick={() => onPlayString(item.id)}
                >
                  <span className="pad-note">{item.label}</span>
                  <span className="pad-freq">
                    {frequency.toFixed(2)}
                    <span>Hz</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="panel-hint">
            <span className="hint-left" data-kind={hintKind}>
              <span className="hint-dot" aria-hidden="true" />
              <span>{hintText}</span>
            </span>
            <span className="hint-right">
              {referenceToneEnabled ? '点击弦钮试听 · 1.8s 自动停止' : '开启弦音参考后可试听'}
            </span>
          </div>
        </>
      )}
    </section>
  );
});
