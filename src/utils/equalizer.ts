import type { EqSettings } from '../types/music';

export interface EqBandMeta {
  index: number;
  freq: number;
  label: string;
  type: BiquadFilterType;
  q: number;
}

export const EQ_BANDS: EqBandMeta[] = [
  { index: 0, freq: 60, label: '60Hz', type: 'lowshelf', q: 0.7 },
  { index: 1, freq: 230, label: '230Hz', type: 'peaking', q: 1.0 },
  { index: 2, freq: 910, label: '910Hz', type: 'peaking', q: 1.0 },
  { index: 3, freq: 3600, label: '3.6kHz', type: 'peaking', q: 1.0 },
  { index: 4, freq: 14000, label: '14kHz', type: 'highshelf', q: 0.7 },
];

export interface EqPreset {
  id: string;
  name: string;
  preampDb: number;
  bands: [number, number, number, number, number];
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'フラット', preampDb: 0, bands: [0, 0, 0, 0, 0] },
  { id: 'bass', name: 'ベース強化', preampDb: -1, bands: [6, 4, 0, 1, 2] },
  { id: 'vocal', name: 'ボーカル強調', preampDb: 0, bands: [-2, 1, 4, 3, 1] },
  { id: 'citypop', name: 'シティ・ポップ', preampDb: -1, bands: [3, 2, 1, 3, 4] },
  { id: 'jazz', name: 'ジャズ・ラウンジ', preampDb: 0, bands: [3, 2, -1, 2, 3] },
  { id: 'night', name: '深夜リラックス', preampDb: -2, bands: [2, 1, 0, -2, -3] },
  { id: 'custom', name: 'カスタム', preampDb: 0, bands: [0, 0, 0, 0, 0] },
];

export const DEFAULT_EQ_SETTINGS: EqSettings = {
  enabled: true,
  presetId: 'flat',
  preampDb: 0,
  bands: [0, 0, 0, 0, 0],
};

export function clampEqDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-12, Math.min(12, Math.round(value * 2) / 2));
}

/**
 * Returns true only when EQ is enabled and has non-flat gain or preamp adjustment.
 */
export function hasActiveEqAdjustment(settings: EqSettings): boolean {
  if (!settings.enabled) return false;
  if (clampEqDb(settings.preampDb) !== 0) return true;
  return settings.bands.some((b) => clampEqDb(b) !== 0);
}

/**
 * Normalizes possibly stale or partial EQ settings from localStorage.
 */
export function normalizeEqSettings(raw: Partial<EqSettings> | null | undefined): EqSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EQ_SETTINGS, bands: [...DEFAULT_EQ_SETTINGS.bands] as [number, number, number, number, number] };
  }
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true;
  const presetId = typeof raw.presetId === 'string' && raw.presetId.trim() ? raw.presetId : 'custom';
  const preampDb = clampEqDb(Number(raw.preampDb ?? 0));
  const rawBands = Array.isArray(raw.bands) ? raw.bands : [];
  const bands = [0, 1, 2, 3, 4].map((idx) => clampEqDb(Number(rawBands[idx] ?? 0))) as [
    number,
    number,
    number,
    number,
    number,
  ];
  return { enabled, presetId, preampDb, bands };
}

/**
 * Computes summed frequency response (in dB) for a 5-band graphic EQ at given Hz points.
 */
export function computeEqCurveDb(settings: EqSettings, frequencies: number[]): number[] {
  if (!settings.enabled) {
    return frequencies.map(() => 0);
  }
  return frequencies.map((f) => {
    const safeF = Math.max(20, f);
    let total = settings.preampDb;

    for (let i = 0; i < EQ_BANDS.length; i += 1) {
      const band = EQ_BANDS[i];
      const gain = clampEqDb(settings.bands[i] ?? 0);
      if (gain === 0) continue;
      const ratio = safeF / band.freq;
      const octaves = Math.log2(ratio);

      if (band.type === 'lowshelf') {
        const w = 1 / (1 + Math.exp(octaves * 2.4));
        total += gain * w;
      } else if (band.type === 'highshelf') {
        const w = 1 / (1 + Math.exp(-octaves * 2.4));
        total += gain * w;
      } else {
        const w = Math.exp(-(octaves * octaves) / 0.85);
        total += gain * w;
      }
    }

    return Math.max(-18, Math.min(18, Number(total.toFixed(2))));
  });
}

/**
 * Converts a normalized vertical pointer ratio [0 = bottom (-12dB), 1 = top (+12dB)]
 * into a 0.5dB-quantized equalizer gain in [-12, +12].
 */
export function faderPositionToEqDb(ratioFromBottom: number): number {
  if (!Number.isFinite(ratioFromBottom)) return 0;
  const clamped = Math.max(0, Math.min(1, ratioFromBottom));
  return clampEqDb((clamped - 0.5) * 24);
}

/**
 * Converts an equalizer gain in [-12, +12] to a bottom-up percentage [0, 100].
 */
export function eqDbToFaderPercent(db: number): number {
  const clamped = clampEqDb(db);
  return ((clamped + 12) / 24) * 100;
}

/**
 * Apple WebKit (iOS Safari, iPadOS Safari, macOS Safari, and all iOS in-app browsers)
 * routes MediaSource / ManagedMediaSource playback out-of-process, causing
 * MediaElementAudioSourceNode to output silence or bypass Web Audio EQ filters.
 */
export function shouldPreferWebAudioEqEngine(params: {
  userAgent: string;
  vendor: string;
  platform: string;
  maxTouchPoints: number;
  hasMediaSource: boolean;
  hasManagedMediaSource: boolean;
}): boolean {
  const { userAgent, vendor, platform, maxTouchPoints, hasMediaSource, hasManagedMediaSource } = params;
  if (hasManagedMediaSource && !hasMediaSource) {
    return true;
  }
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
  if (isIosDevice) {
    return true;
  }
  const isMacSafari =
    /AppleWebKit/i.test(userAgent) &&
    /Safari/i.test(userAgent) &&
    (/Apple Computer/i.test(vendor) || vendor === '') &&
    !/Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|Firefox|FxiOS|Android/i.test(userAgent);
  return isMacSafari;
}

export function isAppleWebKitEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const win = window as Window & { ManagedMediaSource?: unknown };
  return shouldPreferWebAudioEqEngine({
    userAgent: navigator.userAgent || '',
    vendor: navigator.vendor || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasMediaSource: typeof window.MediaSource === 'function',
    hasManagedMediaSource: typeof win.ManagedMediaSource === 'function',
  });
}

