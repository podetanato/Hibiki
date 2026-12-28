import type { EqSettings } from '../types/music';
import { clampEqDb, EQ_BANDS, normalizeEqSettings } from './equalizer';

export type LiveEqContextStatus =
  | 'uninitialized'
  | 'running'
  | 'suspended'
  | 'interrupted'
  | 'closed'
  | 'unavailable';

interface LiveEqGraph {
  ctx: AudioContext;
  audioEl: HTMLAudioElement | null;
  source: MediaElementAudioSourceNode | null;
  inputGain: GainNode;
  preamp: GainNode;
  filters: BiquadFilterNode[];
  keepAliveWhilePlaying: boolean;
}

let activeGraph: LiveEqGraph | null = null;
let attachFailed = false;
const boundSources = new WeakMap<
  HTMLAudioElement,
  { ctx: AudioContext; source: MediaElementAudioSourceNode }
>();
const statusListeners = new Set<(status: LiveEqContextStatus) => void>();

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getContextStatus(ctx: AudioContext): LiveEqContextStatus {
  const s = ctx.state as string;
  if (s === 'running') return 'running';
  if (s === 'interrupted') return 'interrupted';
  if (s === 'closed') return 'closed';
  return 'suspended';
}

function notifyStatusListeners(): void {
  const next = getLiveEqState().contextState;
  for (const listener of statusListeners) {
    try {
      listener(next);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeLiveEqStatus(
  listener: (status: LiveEqContextStatus) => void
): () => void {
  statusListeners.add(listener);
  listener(getLiveEqState().contextState);
  return () => {
    statusListeners.delete(listener);
  };
}

function isResumableState(ctx: AudioContext): boolean {
  const s = ctx.state as string;
  // iOS Safari transitions backgrounded AudioContexts to "interrupted" instead of "suspended"
  return s === 'suspended' || s === 'interrupted';
}

function setParamSmoothly(ctx: AudioContext, param: AudioParam, target: number): void {
  const now = ctx.currentTime;
  try {
    if (ctx.state === 'running') {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        try {
          param.cancelAndHoldAtTime(now);
        } catch {
          param.cancelScheduledValues(now);
          param.setValueAtTime(param.value, now);
        }
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
      }
      param.setTargetAtTime(target, now, 0.015);
    } else {
      // While suspended/interrupted currentTime is frozen at 0, so write value directly
      param.cancelScheduledValues(now);
      param.value = target;
    }
  } catch {
    param.value = target;
  }
}

export function applySettingsToGraph(graph: LiveEqGraph, rawSettings: EqSettings): void {
  const settings = normalizeEqSettings(rawSettings);
  const preampGain = settings.enabled ? Math.pow(10, clampEqDb(settings.preampDb) / 20) : 1;
  setParamSmoothly(graph.ctx, graph.preamp.gain, preampGain);

  graph.filters.forEach((filter, idx) => {
    const db = settings.enabled ? clampEqDb(settings.bands[idx] ?? 0) : 0;
    setParamSmoothly(graph.ctx, filter.gain, db);
  });
}

function createAudioContextSafe(AudioCtx: typeof AudioContext): AudioContext {
  try {
    return new AudioCtx({ latencyHint: 'playback' });
  } catch {
    return new AudioCtx();
  }
}

function buildFilterGraph(ctx: AudioContext): {
  inputGain: GainNode;
  preamp: GainNode;
  filters: BiquadFilterNode[];
} {
  const inputGain = ctx.createGain();
  inputGain.gain.value = 1;
  const preamp = ctx.createGain();
  const filters = EQ_BANDS.map((band) => {
    const f = ctx.createBiquadFilter();
    f.type = band.type;
    f.frequency.value = band.freq;
    f.Q.value = band.q;
    return f;
  });

  inputGain.connect(preamp);
  preamp.connect(filters[0]);
  for (let i = 0; i < filters.length - 1; i += 1) {
    filters[i].connect(filters[i + 1]);
  }
  filters[filters.length - 1].connect(ctx.destination);

  return { inputGain, preamp, filters };
}

function wireStateChangeHandler(graph: LiveEqGraph): void {
  graph.ctx.onstatechange = () => {
    notifyStatusListeners();
    const audioPaused = graph.audioEl ? graph.audioEl.paused : false;
    if (graph.keepAliveWhilePlaying && !audioPaused && isResumableState(graph.ctx)) {
      graph.ctx.resume().catch(() => {});
    }
  };
}

/**
 * Ensures an AudioContext + 5-band EQ filter chain exists for Web Audio buffer playback
 * (does NOT call createMediaElementSource on an HTMLAudioElement).
 */
export function ensureWebAudioEqTarget(
  rawSettings: EqSettings,
  attemptResume = false
): { ctx: AudioContext; inputNode: GainNode } | null {
  const settings = normalizeEqSettings(rawSettings);
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }

  if (activeGraph && activeGraph.ctx.state !== 'closed') {
    applySettingsToGraph(activeGraph, settings);
    if (attemptResume && isResumableState(activeGraph.ctx)) {
      activeGraph.ctx.resume().catch(() => {}).finally(notifyStatusListeners);
    } else {
      notifyStatusListeners();
    }
    return { ctx: activeGraph.ctx, inputNode: activeGraph.inputGain };
  }

  try {
    const ctx = createAudioContextSafe(AudioCtx);
    const { inputGain, preamp, filters } = buildFilterGraph(ctx);
    const graph: LiveEqGraph = {
      ctx,
      audioEl: null,
      source: null,
      inputGain,
      preamp,
      filters,
      keepAliveWhilePlaying: attemptResume,
    };
    wireStateChangeHandler(graph);
    attachFailed = false;
    applySettingsToGraph(graph, settings);
    activeGraph = graph;
    if (attemptResume && isResumableState(ctx)) {
      ctx.resume().catch(() => {}).finally(notifyStatusListeners);
    } else {
      notifyStatusListeners();
    }
    return { ctx, inputNode: inputGain };
  } catch {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }
}

export function ensureLiveEqGraph(
  audioEl: HTMLAudioElement,
  rawSettings: EqSettings,
  attemptResume = false
): AudioContext | null {
  const settings = normalizeEqSettings(rawSettings);
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }

  if (activeGraph && activeGraph.audioEl === audioEl && activeGraph.ctx.state !== 'closed') {
    applySettingsToGraph(activeGraph, settings);
    if (attemptResume && isResumableState(activeGraph.ctx)) {
      activeGraph.ctx.resume().catch(() => {}).finally(notifyStatusListeners);
    }
    return activeGraph.ctx;
  }

  const previousBound = boundSources.get(audioEl);
  if (previousBound && previousBound.ctx.state === 'closed') {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }

  // If a standalone WebAudio graph (audioEl === null) already exists and no source is bound yet,
  // reuse that AudioContext so we never orphan an active EQ AudioContext.
  if (activeGraph && activeGraph.audioEl === null && activeGraph.ctx.state !== 'closed' && !previousBound) {
    try {
      const source = activeGraph.ctx.createMediaElementSource(audioEl);
      boundSources.set(audioEl, { ctx: activeGraph.ctx, source });
      source.connect(activeGraph.inputGain);
      activeGraph.audioEl = audioEl;
      activeGraph.source = source;
      activeGraph.keepAliveWhilePlaying = !audioEl.paused;
      wireStateChangeHandler(activeGraph);
      attachFailed = false;
      applySettingsToGraph(activeGraph, settings);
      if (attemptResume && isResumableState(activeGraph.ctx)) {
        activeGraph.ctx.resume().catch(() => {}).finally(notifyStatusListeners);
      } else {
        notifyStatusListeners();
      }
      return activeGraph.ctx;
    } catch {
      attachFailed = true;
      notifyStatusListeners();
      return null;
    }
  }

  if (activeGraph && activeGraph.audioEl !== audioEl) {
    try {
      activeGraph.keepAliveWhilePlaying = false;
      activeGraph.ctx.onstatechange = null;
      activeGraph.ctx.suspend().catch(() => {});
    } catch {
      // ignore
    }
    activeGraph = null;
  }

  try {
    const ctx = previousBound ? previousBound.ctx : createAudioContextSafe(AudioCtx);
    const source = previousBound ? previousBound.source : ctx.createMediaElementSource(audioEl);
    boundSources.set(audioEl, { ctx, source });

    const { inputGain, preamp, filters } = buildFilterGraph(ctx);
    source.connect(inputGain);

    const graph: LiveEqGraph = {
      ctx,
      audioEl,
      source,
      inputGain,
      preamp,
      filters,
      keepAliveWhilePlaying: !audioEl.paused,
    };

    wireStateChangeHandler(graph);

    attachFailed = false;
    applySettingsToGraph(graph, settings);
    activeGraph = graph;

    if (attemptResume && isResumableState(ctx)) {
      ctx.resume().catch(() => {}).finally(notifyStatusListeners);
    } else {
      notifyStatusListeners();
    }
    return ctx;
  } catch {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }
}

export function updateLiveEqSettings(settings: EqSettings): void {
  if (!activeGraph) return;
  applySettingsToGraph(activeGraph, settings);
}

export function setLiveEqPlayingIntent(playing: boolean): void {
  if (!activeGraph) return;
  activeGraph.keepAliveWhilePlaying = playing;
  if (playing && isResumableState(activeGraph.ctx)) {
    activeGraph.ctx.resume().catch(() => {}).finally(notifyStatusListeners);
  }
}

export async function resumeLiveEqContext(): Promise<AudioContextState | null> {
  if (!activeGraph) return null;
  if (isResumableState(activeGraph.ctx)) {
    try {
      await activeGraph.ctx.resume();
    } catch {
      // Autoplay gesture policy before interaction
    } finally {
      notifyStatusListeners();
    }
  }
  return activeGraph.ctx.state;
}

export function hasBoundMediaElement(audioEl: HTMLAudioElement | null): boolean {
  return Boolean(audioEl && boundSources.has(audioEl));
}

export function getLiveEqState(): {
  attached: boolean;
  contextState: LiveEqContextStatus;
} {
  if (attachFailed && !activeGraph) {
    return { attached: false, contextState: 'unavailable' };
  }
  if (!activeGraph) {
    return { attached: false, contextState: 'uninitialized' };
  }
  return { attached: true, contextState: getContextStatus(activeGraph.ctx) };
}
