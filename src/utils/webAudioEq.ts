import type { EqSettings } from '../types/music';
import { clampEqDb, EQ_BANDS, normalizeEqSettings } from './equalizer';

export type LiveEqContextStatus = 'uninitialized' | 'running' | 'suspended' | 'interrupted' | 'closed' | 'unavailable';

interface LiveEqGraph {
  ctx: AudioContext;
  audioEl: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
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

export function subscribeLiveEqStatus(listener: (status: LiveEqContextStatus) => void): () => void {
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
    param.cancelScheduledValues(now);
    if (ctx.state === 'running') {
      param.setTargetAtTime(target, now, 0.015);
    } else {
      // While suspended/interrupted currentTime is frozen at 0, so write value directly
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

  // Note: Per Web Audio spec, an HTMLMediaElement can only be bound to ONE MediaElementAudioSourceNode
  // in its entire lifetime. Reuse only when its AudioContext matches and is not closed.
  const previousBound = boundSources.get(audioEl);
  if (previousBound && previousBound.ctx.state === 'closed') {
    attachFailed = true;
    notifyStatusListeners();
    return null;
  }

  // Only tear down an old graph when switching to a different <audio> element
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

    const preamp = ctx.createGain();
    const filters = EQ_BANDS.map((band) => {
      const f = ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = band.freq;
      f.Q.value = band.q;
      return f;
    });

    source.connect(preamp);
    preamp.connect(filters[0]);
    for (let i = 0; i < filters.length - 1; i += 1) {
      filters[i].connect(filters[i + 1]);
    }
    filters[filters.length - 1].connect(ctx.destination);

    const graph: LiveEqGraph = {
      ctx,
      audioEl,
      source,
      preamp,
      filters,
      keepAliveWhilePlaying: !audioEl.paused,
    };

    ctx.onstatechange = () => {
      notifyStatusListeners();
      if (graph.keepAliveWhilePlaying && !audioEl.paused && isResumableState(ctx)) {
        ctx.resume().catch(() => {});
      }
    };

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
