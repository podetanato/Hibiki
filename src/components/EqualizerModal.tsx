import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Sliders, Volume2, VolumeX, X } from 'lucide-react';
import type { EqSettings } from '../types/music';
import {
  clampEqDb,
  computeEqCurveDb,
  DEFAULT_EQ_SETTINGS,
  EQ_BANDS,
  EQ_PRESETS,
  eqDbToFaderPercent,
  faderPositionToEqDb,
} from '../utils/equalizer';
import type { LiveEqContextStatus } from '../utils/webAudioEq';

interface EqualizerModalProps {
  open: boolean;
  settings: EqSettings;
  isLiveAudioActive: boolean;
  eqRuntimeState?: LiveEqContextStatus;
  onResumeEq?: () => void;
  onClose: () => void;
  onChange: (next: EqSettings) => void;
}

interface VerticalEqFaderProps {
  label: string;
  value: number;
  enabled: boolean;
  onChange: (nextDb: number) => void;
  onInteract?: () => void;
}

function VerticalEqFader({
  label,
  value,
  enabled,
  onChange,
  onInteract,
}: VerticalEqFaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<number | null>(null);

  const pct = eqDbToFaderPercent(value);
  const fillBottom = Math.min(50, pct);
  const fillHeight = Math.abs(pct - 50);

  const commitFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratioFromBottom = (rect.bottom - clientY) / rect.height;
    const nextDb = faderPositionToEqDb(ratioFromBottom);
    onChange(nextDb);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={-12}
      aria-valuemax={12}
      aria-valuenow={value}
      aria-valuetext={`${value > 0 ? `+${value}` : value}dB`}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        onInteract?.();
        activePointerRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event lacks pointerId registration
        }
        commitFromClientY(e.clientY);
      }}
      onPointerMove={(e) => {
        if (activePointerRef.current !== e.pointerId) return;
        commitFromClientY(e.clientY);
      }}
      onPointerUp={(e) => {
        if (activePointerRef.current !== e.pointerId) return;
        activePointerRef.current = null;
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      }}
      onPointerCancel={() => {
        activePointerRef.current = null;
      }}
      onDoubleClick={() => {
        onInteract?.();
        onChange(0);
      }}
      onKeyDown={(e) => {
        let delta: number | null = null;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = 0.5;
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -0.5;
        else if (e.key === 'PageUp') delta = 2;
        else if (e.key === 'PageDown') delta = -2;
        else if (e.key === 'Home') {
          e.preventDefault();
          onInteract?.();
          onChange(-12);
          return;
        } else if (e.key === 'End') {
          e.preventDefault();
          onInteract?.();
          onChange(12);
          return;
        }
        if (delta !== null) {
          e.preventDefault();
          onInteract?.();
          onChange(clampEqDb(value + delta));
        }
      }}
      className="group relative flex h-28 w-full max-w-[44px] cursor-pointer touch-none select-none items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
    >
      {/* Track background */}
      <div className="pointer-events-none relative h-full w-[3px] rounded-full bg-white/[0.16]">
        {/* Center 0dB reference tick */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 -translate-y-1/2 bg-white/[0.24]"
        />
        {/* Active boost/cut fill extending from 0dB center */}
        {fillHeight > 0.5 && (
          <div
            aria-hidden="true"
            className={`absolute inset-x-0 rounded-full ${
              enabled ? 'bg-[#E83B3B]' : 'bg-[#71717A]'
            }`}
            style={{
              bottom: `${fillBottom}%`,
              height: `${fillHeight}%`,
            }}
          />
        )}
      </div>

      {/* Draggable thumb */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 h-3.5 w-3.5 -translate-x-1/2 translate-y-1/2 rounded-full border shadow-md transition-transform duration-100 group-hover:scale-115 ${
          enabled
            ? 'border-white/40 bg-[#F4F4F5]'
            : 'border-white/20 bg-[#A1A1AA]'
        }`}
        style={{ bottom: `${pct}%` }}
      />
    </div>
  );
}

const CURVE_FREQS = [
  24, 32, 45, 60, 85, 120, 170, 230, 340, 500, 700, 910, 1300, 1900, 2700, 3600, 5200, 7500, 10500, 14000, 18500,
];

export function EqualizerModal({
  open,
  settings,
  isLiveAudioActive,
  eqRuntimeState = 'uninitialized',
  onResumeEq,
  onClose,
  onChange,
}: EqualizerModalProps) {
  const [auditioning, setAuditioning] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const filterNodesRef = useRef<BiquadFilterNode[]>([]);
  const preampNodeRef = useRef<GainNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const oscNodesRef = useRef<OscillatorNode[]>([]);

  const stopAudition = () => {
    for (const osc of oscNodesRef.current) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // ignore
      }
    }
    oscNodesRef.current = [];
    filterNodesRef.current = [];
    preampNodeRef.current = null;
    masterGainRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAuditioning(false);
  };

  useEffect(() => {
    if (!open && auditioning) {
      stopAudition();
    }
  }, [open, auditioning]);

  useEffect(() => () => stopAudition(), []);

  // Update live BiquadFilterNode graph parameters whenever slider values change
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || !preampNodeRef.current) return;
    const now = ctx.currentTime;
    const preampGain = settings.enabled ? Math.pow(10, clampEqDb(settings.preampDb) / 20) : 1;
    try {
      preampNodeRef.current.gain.cancelScheduledValues(now);
      preampNodeRef.current.gain.setValueAtTime(preampNodeRef.current.gain.value, now);
      preampNodeRef.current.gain.setTargetAtTime(preampGain, now, 0.02);
    } catch {
      preampNodeRef.current.gain.value = preampGain;
    }

    filterNodesRef.current.forEach((node, idx) => {
      const db = settings.enabled ? clampEqDb(settings.bands[idx] ?? 0) : 0;
      try {
        node.gain.cancelScheduledValues(now);
        node.gain.setValueAtTime(node.gain.value, now);
        node.gain.setTargetAtTime(db, now, 0.02);
      } catch {
        node.gain.value = db;
      }
    });
  }, [settings]);

  const toggleAudition = () => {
    if (auditioning) {
      stopAudition();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if ((ctx.state as string) !== 'running') {
      ctx.resume().catch(() => {});
    }
    const preamp = ctx.createGain();
    preamp.gain.value = settings.enabled ? Math.pow(10, clampEqDb(settings.preampDb) / 20) : 1;

    const master = ctx.createGain();
    master.gain.value = 0.08;

    const filters = EQ_BANDS.map((band, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = band.freq;
      f.Q.value = band.q;
      f.gain.value = settings.enabled ? clampEqDb(settings.bands[idx] ?? 0) : 0;
      return f;
    });

    preamp.connect(filters[0]);
    for (let i = 0; i < filters.length - 1; i += 1) {
      filters[i].connect(filters[i + 1]);
    }
    filters[filters.length - 1].connect(master);
    master.connect(ctx.destination);

    // Warm studio triad chord (C3 + G3 + D4 + E4) to audit bass/mid/treble balance
    const chordFreqs = [130.81, 196.0, 293.66, 329.63];
    const oscs = chordFreqs.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      osc.connect(preamp);
      osc.start();
      return osc;
    });

    audioCtxRef.current = ctx;
    preampNodeRef.current = preamp;
    masterGainRef.current = master;
    filterNodesRef.current = filters;
    oscNodesRef.current = oscs;
    setAuditioning(true);
  };

  const curvePath = useMemo(() => {
    const dbValues = computeEqCurveDb(settings, CURVE_FREQS);
    const width = 420;
    const height = 104;
    const points = dbValues.map((db, idx) => {
      const x = (idx / (CURVE_FREQS.length - 1)) * width;
      const clamped = Math.max(-15, Math.min(15, db));
      const y = height / 2 - (clamped / 15) * (height / 2 - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      line: `M ${points.join(' L ')}`,
      area: `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`,
    };
  }, [settings]);

  if (!open) return null;

  const triggerResumeIfPlaying = () => {
    if (isLiveAudioActive) {
      onResumeEq?.();
    }
  };

  const handleBandChange = (idx: number, nextDb: number) => {
    const nextBands = [...settings.bands] as [number, number, number, number, number];
    nextBands[idx] = clampEqDb(nextDb);
    onChange({
      ...settings,
      enabled: true,
      presetId: 'custom',
      bands: nextBands,
    });
  };

  const handlePresetChange = (presetId: string) => {
    const preset = EQ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (preset.id === 'custom') {
      onChange({ ...settings, enabled: true, presetId: 'custom' });
      return;
    }
    onChange({
      enabled: true,
      presetId: preset.id,
      preampDb: preset.preampDb,
      bands: [...preset.bands] as [number, number, number, number, number],
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="equalizer-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/[0.1] bg-[#141418] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={triggerResumeIfPlaying}
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sliders size={18} className="text-[#E83B3B]" />
            <h2 id="equalizer-modal-title" className="text-lg font-bold text-white">
              カスタムイコライザ
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              aria-label="イコライザ有効切替"
              onClick={() => onChange({ ...settings, enabled: !settings.enabled })}
              className={`h-8 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors ${
                settings.enabled
                  ? 'border-[#E83B3B]/70 bg-[#E83B3B]/20 text-white'
                  : 'border-white/[0.12] bg-[#0D0D10] text-[#8E8E98]'
              }`}
            >
              {settings.enabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#8E8E98] hover:bg-white/[0.06] hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Presets & Test Tone */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor="eq-preset-select" className="text-xs text-[#A1A1AA]">
              プリセット
            </label>
            <select
              id="eq-preset-select"
              value={settings.presetId}
              onPointerDown={triggerResumeIfPlaying}
              onTouchStart={triggerResumeIfPlaying}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="h-8 rounded-md border border-white/[0.12] bg-[#0D0D10] px-2.5 text-xs text-white focus:border-white/[0.28] focus:outline-none"
            >
              {EQ_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleAudition}
              className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                auditioning
                  ? 'border-[#E83B3B]/70 bg-[#E83B3B]/20 text-white'
                  : 'border-white/[0.12] text-[#D4D4D8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {auditioning ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{auditioning ? 'テスト音停止' : 'テスト音で試聴'}</span>
            </button>
            <button
              type="button"
              onClick={() => onChange(DEFAULT_EQ_SETTINGS)}
              className="flex h-8 items-center gap-1 whitespace-nowrap rounded-md border border-white/[0.12] px-2.5 text-xs text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white"
            >
              <RotateCcw size={12} />
              <span>リセット</span>
            </button>
          </div>
        </div>

        {/* Live Acoustic Response Graph */}
        <div className="mb-5 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0C0C0F] p-3">
          <svg
            viewBox="0 0 420 104"
            className="h-24 w-full"
            role="img"
            aria-label="イコライザ周波数特性カーブ"
          >
            <defs>
              <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E83B3B" stopOpacity={settings.enabled ? '0.32' : '0.08'} />
                <stop offset="100%" stopColor="#E83B3B" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line x1="0" y1="20" x2="420" y2="20" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
            <line x1="0" y1="52" x2="420" y2="52" stroke="rgba(255,255,255,0.14)" />
            <line x1="0" y1="84" x2="420" y2="84" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
            <path d={curvePath.area} fill="url(#eqFill)" />
            <path
              d={curvePath.line}
              fill="none"
              stroke={settings.enabled ? '#E83B3B' : '#71717A'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* 5-Band Sliders + Preamp */}
        <div className="grid grid-cols-6 gap-1.5 rounded-lg border border-white/[0.07] bg-[#0D0D10] p-3 sm:gap-2 sm:p-4">
          {/* Preamp */}
          <div className="flex flex-col items-center gap-2 border-r border-white/[0.07] pr-1.5 sm:pr-2">
            <span className="font-mono text-[11px] text-[#D4D4D8] tabular">
              {settings.preampDb > 0 ? `+${settings.preampDb}` : settings.preampDb}dB
            </span>
            <div className="flex h-32 w-full items-center justify-center py-2">
              <VerticalEqFader
                label="プリアンプゲイン"
                value={settings.preampDb}
                enabled={settings.enabled}
                onInteract={triggerResumeIfPlaying}
                onChange={(nextDb) =>
                  onChange({
                    ...settings,
                    enabled: true,
                    presetId: 'custom',
                    preampDb: nextDb,
                  })
                }
              />
            </div>
            <span className="text-[11px] font-medium text-[#8E8E98]">Preamp</span>
          </div>

          {EQ_BANDS.map((band, idx) => {
            const val = settings.bands[idx] ?? 0;
            return (
              <div key={band.freq} className="flex flex-col items-center gap-2">
                <span className="font-mono text-[11px] text-white tabular">
                  {val > 0 ? `+${val}` : val}dB
                </span>
                <div className="flex h-32 w-full items-center justify-center py-2">
                  <VerticalEqFader
                    label={`${band.label} バンド`}
                    value={val}
                    enabled={settings.enabled}
                    onInteract={triggerResumeIfPlaying}
                    onChange={(nextDb) => handleBandChange(idx, nextDb)}
                  />
                </div>
                <span className="font-mono text-[11px] text-[#A1A1AA]">{band.label}</span>
              </div>
            );
          })}
        </div>

        {(eqRuntimeState === 'suspended' || eqRuntimeState === 'interrupted') && isLiveAudioActive && onResumeEq && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#E83B3B]/40 bg-[#E83B3B]/10 px-3 py-2">
            <span className="text-[11px] text-white">
              ブラウザの制限でイコライザが一時停止しています。
            </span>
            <button
              type="button"
              onClick={onResumeEq}
              className="shrink-0 rounded-md bg-[#E83B3B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#F24C4C]"
            >
              有効化
            </button>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-relaxed text-[#A1A1AA]">
          {eqRuntimeState === 'unavailable'
            ? 'このブラウザ環境では再生ストリームへのリアルタイムEQ接続を利用できませんでした。「テスト音で試聴」では特性を確認できます。'
            : isLiveAudioActive
              ? '再生中の音楽ストリームに5バンドWeb Audio EQがリアルタイムで直接適用されています。スライダー操作で即座に音質が変化します。'
              : '楽曲を再生すると、5バンドWeb Audio EQがダイレクト音声ストリームにリアルタイムで直接適用されます。再生前でも「テスト音で試聴」から効果を確認できます。'}
        </p>
      </div>
    </div>
  );
}
