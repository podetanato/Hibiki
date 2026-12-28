import type { EqSettings } from '../types/music';
import { clampEqDb, EQ_BANDS } from './equalizer';

interface LiveEqGraph {
  ctx: AudioContext;
  audioEl: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  preamp: GainNode;
  filters: BiquadFilterNode[];
  keepAliveWhilePlaying: boolean;
}

let activeGraph: LiveEqGraph | null = null;
const createdSources = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function applySettingsToGraph(graph: LiveEqGraph, settings: EqSettings): void {
  const now = graph.ctx.currentTime;
  const preampGain = settings.enabled ? Math.pow(10, clampEqDb(settings.preampDb) / 20) : 1;
  graph.preamp.gain.setTargetAtTime(preampGain, now, 0.015);

  graph.filters.forEach((filter, idx) => {
    const db = settings.enabled ? clampEqDb(settings.bands[idx] ?? 0) : 0;
    filter.gain.setTargetAtTime(db, now, 0.015);
  });
}

export function ensureLiveEqGraph(audioEl: HTMLAudioElement, settings: EqSettings): AudioContext | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  if (activeGraph && activeGraph.audioEl === audioEl) {
    applySettingsToGraph(activeGraph, settings);
    return activeGraph.ctx;
  }

  // Tear down stale graph bound to an old unmounted <audio>
  if (activeGraph && activeGraph.audioEl !== audioEl) {
    try {
      activeGraph.ctx.close().catch(() => {});
    } catch {
      // ignore
    }
    activeGraph = null;
  }

  try {
    const ctx = new AudioCtx({ latencyHint: 'playback' });
    const source = createdSources.get(audioEl) || ctx.createMediaElementSource(audioEl);
    createdSources.set(audioEl, source);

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
      keepAliveWhilePlaying: true,
    };

    ctx.onstatechange = () => {
      if (graph.keepAliveWhilePlaying && !audioEl.paused && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    };

    applySettingsToGraph(graph, settings);
    activeGraph = graph;
    return ctx;
  } catch {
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
  if (playing && activeGraph.ctx.state === 'suspended') {
    activeGraph.ctx.resume().catch(() => {});
  }
}

export async function resumeLiveEqContext(): Promise<AudioContextState | null> {
  if (!activeGraph) return null;
  if (activeGraph.ctx.state === 'suspended') {
    try {
      await activeGraph.ctx.resume();
    } catch {
      // Autoplay gesture policy before interaction
    }
  }
  return activeGraph.ctx.state;
}

export function getLiveEqState(): {
  attached: boolean;
  contextState: AudioContextState | 'uninitialized';
} {
  if (!activeGraph) {
    return { attached: false, contextState: 'uninitialized' };
  }
  return { attached: true, contextState: activeGraph.ctx.state };
}
