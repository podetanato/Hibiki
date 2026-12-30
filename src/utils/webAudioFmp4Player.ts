import type { EqSettings } from '../types/music';
import {
  detectMp4AudioMime,
  findSegmentIndexForTime,
  parseFmp4Index,
  type Fmp4Index,
  type Fmp4Segment,
} from './fmp4Index';
import { ensureWebAudioEqTarget, resumeLiveEqContext, setLiveEqPlayingIntent } from './webAudioEq';
import { hasOfflineAudio, readOfflineAudioRange } from './offlineCache';

const INITIAL_PROBE_BYTES = 192 * 1024;
const TARGET_DECODED_AHEAD_SEC = 40;
const SCHEDULE_AHEAD_SEGMENTS = 2;
const POLL_INTERVAL_MS = 250;
const MAX_CONSECUTIVE_FAILURES = 3;
const RETRY_BACKOFF_MS = [800, 1800, 3500];

export interface BufferedRange {
  start: number;
  end: number;
}

export interface WebAudioFmp4Controller {
  destroy: () => void;
  play: () => void;
  pause: () => void;
  seekTo: (targetSec: number) => void;
  setVolume: (volume: number, muted: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDurationSec: () => number;
  getBufferedRanges: () => BufferedRange[];
  isPlaying: () => boolean;
}

export interface WebAudioFmp4Options {
  videoId: string;
  kind: 'audio' | 'audiolow';
  initialStartSec: number;
  autoPlay: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  eqSettings: EqSettings;
  onDurationKnown: (durationSec: number) => void;
  onBufferingChange: (buffering: boolean) => void;
  onPlayingChange: (playing: boolean) => void;
  onTimeUpdate: (currentSec: number, durationSec: number) => void;
  onBufferedChange: (ranges: BufferedRange[]) => void;
  onEnded: () => void;
  onError: () => void;
}

interface DecodedSegment {
  index: number;
  buffer: AudioBuffer;
  trimOffsetSec: number;
  playDurationSec: number;
  startSec: number;
  endSec: number;
}

export interface ScheduledTimelineEntry {
  segIdx: number;
  startCtxTime: number;
  endCtxTime: number;
  trackStartSec: number;
  trackEndSec: number;
  rate: number;
}

export function resolveAudibleTrackTimeSec(
  entries: readonly ScheduledTimelineEntry[],
  ctxCurrentTime: number,
  fallbackSec: number
): number {
  if (entries.length === 0) return fallbackSec;
  if (ctxCurrentTime < entries[0].startCtxTime) {
    return fallbackSec;
  }
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (ctxCurrentTime <= entry.endCtxTime) {
      const elapsed = Math.max(0, ctxCurrentTime - entry.startCtxTime);
      return Math.min(entry.trackEndSec, entry.trackStartSec + elapsed * entry.rate);
    }
  }
  const last = entries[entries.length - 1];
  return last.trackEndSec;
}

export function computeInitialSegmentSlice(
  samples: Float32Array | null,
  decodedDurationSec: number,
  nominalDurationSec: number,
  sampleRate: number
): { trimOffsetSec: number; playDurationSec: number } {
  if (!Number.isFinite(decodedDurationSec) || decodedDurationSec <= 0) {
    return { trimOffsetSec: 0, playDurationSec: 0 };
  }
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  if (
    !Number.isFinite(nominalDurationSec) ||
    nominalDurationSec <= 0 ||
    decodedDurationSec <= nominalDurationSec + 0.008
  ) {
    return { trimOffsetSec: 0, playDurationSec: decodedDurationSec };
  }

  const excessSamples = Math.min(
    samples ? samples.length : 0,
    Math.max(0, Math.round((decodedDurationSec - nominalDurationSec) * safeRate))
  );
  let leadingSilence = 0;
  if (samples && excessSamples > 0) {
    while (leadingSilence < excessSamples && Math.abs(samples[leadingSilence]) < 1e-4) {
      leadingSilence += 1;
    }
  }
  const trimOffsetSec = leadingSilence / safeRate;
  const playDurationSec = Math.min(nominalDurationSec, Math.max(0, decodedDurationSec - trimOffsetSec));
  return { trimOffsetSec, playDurationSec };
}

export function computeTrimmedAudioSegmentSlice(
  decodedDurationSec: number,
  prevNominalDurationSec: number,
  sampleRate: number,
  curNominalDurationSec = 0
): { trimOffsetSec: number; playDurationSec: number } {
  if (!Number.isFinite(decodedDurationSec) || decodedDurationSec <= 0) {
    return { trimOffsetSec: 0, playDurationSec: 0 };
  }
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  if (!Number.isFinite(prevNominalDurationSec) || prevNominalDurationSec <= 0) {
    return { trimOffsetSec: 0, playDurationSec: decodedDurationSec };
  }

  let trimOffsetSec = Math.round(prevNominalDurationSec * safeRate) / safeRate;
  // If CoreAudio trimmed priming samples from prev (making total shorter than prev+cur nominal),
  // align to the tail of pairBuffer so we do not skip into the start of cur.
  if (
    Number.isFinite(curNominalDurationSec) &&
    curNominalDurationSec > 0 &&
    decodedDurationSec < prevNominalDurationSec + curNominalDurationSec - 0.008 &&
    decodedDurationSec > curNominalDurationSec + 0.02
  ) {
    trimOffsetSec = Math.round((decodedDurationSec - curNominalDurationSec) * safeRate) / safeRate;
  }

  if (trimOffsetSec >= decodedDurationSec - 0.01) {
    return { trimOffsetSec: 0, playDurationSec: decodedDurationSec };
  }
  const remainingSec = decodedDurationSec - trimOffsetSec;
  const playDurationSec =
    Number.isFinite(curNominalDurationSec) && curNominalDurationSec > 0
      ? Math.min(remainingSec, curNominalDurationSec)
      : remainingSec;
  return {
    trimOffsetSec,
    playDurationSec,
  };
}

export function alignSegmentFromOverlapSamples(params: {
  prevSamples: Float32Array;
  prevTrimOffsetSamples: number;
  prevPlayDurationSamples: number;
  pairSamples: Float32Array;
  prevNominalSamples: number;
  curNominalSamples: number;
  sampleRate: number;
}): { trimOffsetSec: number; playDurationSec: number; alignedByOverlap: boolean } {
  const {
    prevSamples,
    prevTrimOffsetSamples,
    prevPlayDurationSamples,
    pairSamples,
    prevNominalSamples,
    curNominalSamples,
    sampleRate,
  } = params;
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const fallback = () => {
    const slice = computeTrimmedAudioSegmentSlice(
      pairSamples.length / safeRate,
      prevNominalSamples / safeRate,
      safeRate,
      curNominalSamples / safeRate
    );
    return { ...slice, alignedByOverlap: false };
  };

  const prevStart = Math.max(0, Math.min(prevSamples.length, Math.round(prevTrimOffsetSamples)));
  const prevEnd = Math.max(prevStart, Math.min(prevSamples.length, Math.round(prevTrimOffsetSamples + prevPlayDurationSamples)));
  const prevLen = prevEnd - prevStart;
  if (prevLen < 2048 || pairSamples.length < prevLen) {
    return fallback();
  }

  const winLen = Math.min(2048, Math.floor(prevLen * 0.2));
  if (winLen < 256) return fallback();

  // Pick the loudest interior anchor slice inside prev so quiet intros don't lose precision
  const anchorFractions = [0.7, 0.5, 0.3];
  let bestRefStart = -1;
  let bestRefEnergy = 0;
  for (const frac of anchorFractions) {
    const candidateStart = Math.min(
      prevEnd - winLen - 64,
      Math.max(prevStart + 64, Math.round(prevStart + prevLen * frac))
    );
    if (candidateStart + winLen > prevEnd) continue;
    let energy = 0;
    for (let i = 0; i < winLen; i += 1) {
      const v = prevSamples[candidateStart + i];
      energy += v * v;
    }
    if (energy > bestRefEnergy) {
      bestRefEnergy = energy;
      bestRefStart = candidateStart;
    }
  }

  const rms = bestRefStart >= 0 ? Math.sqrt(bestRefEnergy / winLen) : 0;
  if (bestRefStart < 0 || rms < 1e-4) {
    return fallback();
  }

  const expectedInPair = bestRefStart - prevStart;
  const searchRadius = Math.round(0.2 * safeRate);
  const searchMin = Math.max(0, expectedInPair - searchRadius);
  const searchMax = Math.min(pairSamples.length - winLen, expectedInPair + searchRadius);
  if (searchMax < searchMin) return fallback();

  const scoreAt = (pos: number, stride: number): number => {
    let dot = 0;
    let candEnergy = 0;
    let refSubEnergy = 0;
    for (let i = 0; i < winLen; i += stride) {
      const a = prevSamples[bestRefStart + i];
      const b = pairSamples[pos + i];
      dot += a * b;
      refSubEnergy += a * a;
      candEnergy += b * b;
    }
    if (candEnergy <= 1e-12 || refSubEnergy <= 1e-12) return -1;
    return dot / Math.sqrt(refSubEnergy * candEnergy);
  };

  let bestCoarsePos = expectedInPair;
  let bestCoarseScore = -2;
  for (let pos = searchMin; pos <= searchMax; pos += 4) {
    const s = scoreAt(pos, 4);
    if (s > bestCoarseScore) {
      bestCoarseScore = s;
      bestCoarsePos = pos;
    }
  }

  let bestPos = bestCoarsePos;
  let bestScore = -2;
  const fineMin = Math.max(searchMin, bestCoarsePos - 8);
  const fineMax = Math.min(searchMax, bestCoarsePos + 8);
  for (let pos = fineMin; pos <= fineMax; pos += 1) {
    const s = scoreAt(pos, 1);
    if (s > bestScore) {
      bestScore = s;
      bestPos = pos;
    }
  }

  if (bestScore < 0.85) {
    return fallback();
  }

  const distToPrevEnd = prevEnd - bestRefStart;
  const curStartSample = Math.max(0, Math.min(pairSamples.length, bestPos + distToPrevEnd));
  const availableCurSamples = Math.max(0, pairSamples.length - curStartSample);
  if (availableCurSamples < Math.round(0.02 * safeRate)) {
    return fallback();
  }
  const playSamples =
    curNominalSamples > 0 ? Math.min(availableCurSamples, Math.round(curNominalSamples)) : availableCurSamples;

  return {
    trimOffsetSec: curStartSample / safeRate,
    playDurationSec: playSamples / safeRate,
    alignedByOverlap: true,
  };
}

export function mergeSegmentBufferedRanges(
  segments: Fmp4Segment[],
  availableIndices: Iterable<number>
): BufferedRange[] {
  const sorted = Array.from(availableIndices).sort((a, b) => a - b);
  const ranges: BufferedRange[] = [];
  for (const idx of sorted) {
    const seg = segments[idx];
    if (!seg) continue;
    const start = seg.startSec;
    const end = seg.startSec + seg.durationSec;
    const last = ranges[ranges.length - 1];
    if (last && Math.abs(last.end - start) <= 0.15) {
      last.end = Math.max(last.end, end);
    } else {
      ranges.push({ start, end });
    }
  }
  return ranges;
}

function concatUint8List(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Progressive fMP4 audio streamer powered directly by Web Audio decodeAudioData +
 * AudioBufferSourceNode -> 5-band BiquadFilterNode EQ chain.
 *
 * Streams bounded /api/chunk HTTP 200 segments just like MSE (starting playback at ~163KB
 * without loading full tracks) while remaining 100% immune to Apple WebKit's
 * MediaSource / ManagedMediaSource + MediaElementAudioSourceNode EQ bypass bug.
 */
export function createWebAudioFmp4Controller(opts: WebAudioFmp4Options): WebAudioFmp4Controller {
  const {
    videoId,
    kind,
    initialStartSec,
    autoPlay,
    volume,
    muted,
    playbackRate,
    eqSettings,
    onDurationKnown,
    onBufferingChange,
    onPlayingChange,
    onTimeUpdate,
    onBufferedChange,
    onEnded,
    onError,
  } = opts;

  const target = ensureWebAudioEqTarget(eqSettings, autoPlay);
  if (!target) {
    queueMicrotask(onError);
    return {
      destroy: () => {},
      play: () => {},
      pause: () => {},
      seekTo: () => {},
      setVolume: () => {},
      setPlaybackRate: () => {},
      getCurrentTime: () => initialStartSec,
      getDurationSec: () => 0,
      getBufferedRanges: () => [],
      isPlaying: () => false,
    };
  }

  const { ctx, inputNode } = target;
  const volumeGain = ctx.createGain();
  volumeGain.gain.value = muted ? 0 : Math.max(0, Math.min(1, volume / 100));
  volumeGain.connect(inputNode);

  let destroyed = false;
  let index: Fmp4Index | null = null;
  let initBytes: Uint8Array | null = null;
  let nextSegmentIdx = 0;
  let fetching = false;
  let fetchGeneration = 0;
  let activeAbortController: AbortController | null = null;
  let consecutiveFailures = 0;
  let retryAfterTs = 0;

  let wantPlay = autoPlay;
  let isCurrentlyBuffering = true;
  let hasEnded = false;
  let pausedAtSec = Math.max(0, initialStartSec);
  let anchorTrackSec = pausedAtSec;
  let anchorCtxTime = ctx.currentTime;
  let currentPlaybackRate = Math.max(0.25, playbackRate || 1);
  let scheduledNextCtxTime = 0;
  let scheduledNextSegIdx = -1;
  let scheduleGeneration = 0;
  let pollTimer: number | null = null;

  let leftoverStart = -1;
  let leftoverBytes: Uint8Array | null = null;

  const rawSegments = new Map<number, Uint8Array>();
  const decodedSegments = new Map<number, DecodedSegment>();
  const decodingIndices = new Set<number>();
  const activeSources = new Set<AudioBufferSourceNode>();
  const scheduledTimeline: ScheduledTimelineEntry[] = [];

  const setBuffering = (next: boolean) => {
    if (isCurrentlyBuffering === next) return;
    isCurrentlyBuffering = next;
    onBufferingChange(next);
  };

  const getCurrentTime = (): number => {
    const dur = index?.totalDurationSec || 0;
    let raw = pausedAtSec;
    if (wantPlay && !isCurrentlyBuffering && !hasEnded && ctx.state === 'running' && activeSources.size > 0) {
      raw = resolveAudibleTrackTimeSec(
        scheduledTimeline,
        ctx.currentTime,
        pausedAtSec
      );
    }
    if (dur > 0) return Math.max(0, Math.min(dur, raw));
    return Math.max(0, raw);
  };

  const stopActiveSources = () => {
    scheduleGeneration += 1;
    for (const src of activeSources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    activeSources.clear();
    scheduledTimeline.length = 0;
    scheduledNextSegIdx = -1;
    scheduledNextCtxTime = 0;
  };

  const emitBuffered = () => {
    if (!index) return;
    onBufferedChange(mergeSegmentBufferedRanges(index.segments, decodedSegments.keys()));
  };

  const pruneOldBuffers = (currentSec: number) => {
    if (!index) return;
    for (const [idx, seg] of decodedSegments) {
      if (seg.endSec < currentSec - 35) {
        decodedSegments.delete(idx);
      }
    }
    const currentIdx = findSegmentIndexForTime(index.segments, currentSec);
    for (const idx of rawSegments.keys()) {
      if (idx < currentIdx - 2) {
        rawSegments.delete(idx);
      }
    }
  };

  const scheduleFromCurrentPosition = () => {
    if (destroyed || !index || !wantPlay || hasEnded) return;
    if (ctx.state !== 'running') {
      void resumeLiveEqContext().then(() => {
        if (!destroyed && wantPlay && ctx.state === 'running') {
          scheduleFromCurrentPosition();
        }
      });
      return;
    }

    const posSec = Math.max(0, pausedAtSec);
    const targetIdx = findSegmentIndexForTime(index.segments, posSec);
    const firstDec = decodedSegments.get(targetIdx);
    if (!firstDec) {
      stopActiveSources();
      setBuffering(true);
      return;
    }

    const wasAlreadyRunning = activeSources.size > 0;
    if (!wasAlreadyRunning) {
      const myGen = ++scheduleGeneration;
      const nowCtx = ctx.currentTime + 0.025;
      anchorTrackSec = posSec;
      anchorCtxTime = nowCtx;
      scheduledNextCtxTime = nowCtx;
      scheduledNextSegIdx = targetIdx;
      setBuffering(false);
      onPlayingChange(true);
      setLiveEqPlayingIntent(true);

      scheduleQueuedSegments(myGen);
      return;
    }

    scheduleQueuedSegments(scheduleGeneration);
  };

  const scheduleQueuedSegments = (expectedGen: number) => {
    if (destroyed || !index || !wantPlay || hasEnded || expectedGen !== scheduleGeneration) return;
    if (ctx.state !== 'running') return;

    while (
      scheduledNextSegIdx >= 0 &&
      scheduledNextSegIdx < index.segments.length &&
      scheduledNextCtxTime < ctx.currentTime + SCHEDULE_AHEAD_SEGMENTS * 12
    ) {
      const segIdx = scheduledNextSegIdx;
      const dec = decodedSegments.get(segIdx);
      if (!dec) break;

      const segmentStartTrackSec =
        segIdx === findSegmentIndexForTime(index.segments, anchorTrackSec) && scheduledNextCtxTime === anchorCtxTime
          ? anchorTrackSec
          : dec.startSec;
      const offsetIntoSegSec = Math.max(0, segmentStartTrackSec - dec.startSec);
      const remainingSegSec = Math.max(0, dec.playDurationSec - offsetIntoSegSec);

      if (remainingSegSec <= 0.005) {
        scheduledNextSegIdx = segIdx + 1;
        continue;
      }

      const bufOffset = dec.trimOffsetSec + offsetIntoSegSec;
      const src = ctx.createBufferSource();
      src.buffer = dec.buffer;
      src.playbackRate.value = currentPlaybackRate;
      src.connect(volumeGain);

      const wallDuration = remainingSegSec / currentPlaybackRate;
      const startWhen = Math.max(ctx.currentTime, scheduledNextCtxTime);
      const endWhen = startWhen + wallDuration;
      const isFinalSegment = segIdx === index.segments.length - 1;

      scheduledTimeline.push({
        segIdx,
        startCtxTime: startWhen,
        endCtxTime: endWhen,
        trackStartSec: segmentStartTrackSec,
        trackEndSec: segmentStartTrackSec + remainingSegSec,
        rate: currentPlaybackRate,
      });

      activeSources.add(src);
      src.onended = () => {
        activeSources.delete(src);
        try {
          src.disconnect();
        } catch {
          // ignore
        }
        if (destroyed || expectedGen !== scheduleGeneration) return;
        if (isFinalSegment && wantPlay) {
          hasEnded = true;
          pausedAtSec = index?.totalDurationSec || dec.endSec;
          scheduledTimeline.length = 0;
          setBuffering(false);
          setLiveEqPlayingIntent(false);
          onTimeUpdate(pausedAtSec, pausedAtSec);
          onPlayingChange(false);
          onEnded();
          return;
        }
        if (wantPlay && activeSources.size === 0) {
          pausedAtSec = dec.endSec;
          if (decodedSegments.has(segIdx + 1)) {
            scheduleFromCurrentPosition();
          } else {
            setBuffering(true);
            void pumpNextBatch();
          }
        }
      };

      src.start(startWhen, bufOffset, remainingSegSec);
      scheduledNextCtxTime = endWhen;
      scheduledNextSegIdx = segIdx + 1;
    }
  };

  const decodeSegment = async (segIdx: number): Promise<void> => {
    if (destroyed || !index || !initBytes) return;
    if (decodedSegments.has(segIdx) || decodingIndices.has(segIdx)) return;
    const seg = index.segments[segIdx];
    const segBytes = rawSegments.get(segIdx);
    if (!seg || !segBytes) return;

    decodingIndices.add(segIdx);
    try {
      const prevIdx = segIdx - 1;
      const prevSeg = prevIdx >= 0 ? index.segments[prevIdx] : null;
      const prevBytes = prevIdx >= 0 ? rawSegments.get(prevIdx) : null;

      let audioBuffer: AudioBuffer;
      let trimOffsetSec = 0;
      let playDurationSec = 0;

      if (prevSeg && prevBytes) {
        const combined = concatUint8List([initBytes, prevBytes, segBytes]);
        audioBuffer = await ctx.decodeAudioData(toArrayBuffer(combined));
        const prevDecoded = decodedSegments.get(prevIdx);
        if (prevDecoded && prevDecoded.buffer.sampleRate === audioBuffer.sampleRate) {
          const aligned = alignSegmentFromOverlapSamples({
            prevSamples: prevDecoded.buffer.getChannelData(0),
            prevTrimOffsetSamples: Math.round(prevDecoded.trimOffsetSec * prevDecoded.buffer.sampleRate),
            prevPlayDurationSamples: Math.round(prevDecoded.playDurationSec * prevDecoded.buffer.sampleRate),
            pairSamples: audioBuffer.getChannelData(0),
            prevNominalSamples: Math.round(prevSeg.durationSec * audioBuffer.sampleRate),
            curNominalSamples: Math.round(seg.durationSec * audioBuffer.sampleRate),
            sampleRate: audioBuffer.sampleRate,
          });
          trimOffsetSec = aligned.trimOffsetSec;
          playDurationSec = aligned.playDurationSec;
        } else {
          const sliced = computeTrimmedAudioSegmentSlice(
            audioBuffer.duration,
            prevSeg.durationSec,
            audioBuffer.sampleRate,
            seg.durationSec
          );
          trimOffsetSec = sliced.trimOffsetSec;
          playDurationSec = sliced.playDurationSec;
        }
      } else {
        const combined = concatUint8List([initBytes, segBytes]);
        audioBuffer = await ctx.decodeAudioData(toArrayBuffer(combined));
        const initial = computeInitialSegmentSlice(
          audioBuffer.numberOfChannels > 0 ? audioBuffer.getChannelData(0) : null,
          audioBuffer.duration,
          seg.durationSec,
          audioBuffer.sampleRate
        );
        trimOffsetSec = initial.trimOffsetSec;
        playDurationSec = initial.playDurationSec;
      }

      if (destroyed) return;
      decodedSegments.set(segIdx, {
        index: segIdx,
        buffer: audioBuffer,
        trimOffsetSec,
        playDurationSec,
        startSec: seg.startSec,
        endSec: seg.startSec + seg.durationSec,
      });
      emitBuffered();
      if (wantPlay) {
        scheduleFromCurrentPosition();
      }
    } finally {
      decodingIndices.delete(segIdx);
    }
  };

  const shouldPreferOfflineCache = () =>
    hasOfflineAudio(videoId) &&
    (kind === 'audiolow' || (typeof navigator !== 'undefined' && navigator.onLine === false));

  const fetchChunkBytes = async (
    start: number,
    end: number,
    signal: AbortSignal
  ): Promise<{ bytes: Uint8Array; contentType: string; totalLength: number }> => {
    if (shouldPreferOfflineCache()) {
      const offline = await readOfflineAudioRange(videoId, start, end);
      if (offline) return offline;
    }
    const url = `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=${kind}&start=${start}&end=${end}`;
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`chunk ${res.status}`);
      const contentType = res.headers.get('content-type') || 'audio/mp4';
      const totalLengthRaw = Number(res.headers.get('x-hibiki-total-length') || '0');
      const totalLength = Number.isFinite(totalLengthRaw) && totalLengthRaw > 0 ? totalLengthRaw : 0;
      const arr = await res.arrayBuffer();
      return { bytes: new Uint8Array(arr), contentType, totalLength };
    } catch (err: unknown) {
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name !== 'AbortError' && hasOfflineAudio(videoId)) {
        const offline = await readOfflineAudioRange(videoId, start, end);
        if (offline) return offline;
      }
      throw err;
    }
  };

  const pumpNextBatch = async () => {
    if (destroyed || fetching || !index || !initBytes) return;
    if (Date.now() < retryAfterTs) return;

    const currentSec = getCurrentTime();
    pruneOldBuffers(currentSec);

    const currentIdx = findSegmentIndexForTime(index.segments, currentSec);
    // Calculate how far ahead of currentSec is decoded contiguously
    let aheadEndSec = currentSec;
    for (let i = currentIdx; i < index.segments.length; i += 1) {
      if (!decodedSegments.has(i) && !rawSegments.has(i)) break;
      const seg = index.segments[i];
      aheadEndSec = Math.max(aheadEndSec, seg.startSec + seg.durationSec);
    }
    if (aheadEndSec - currentSec >= TARGET_DECODED_AHEAD_SEC && decodedSegments.has(currentIdx)) {
      return;
    }

    // Only skip segments that are already decoded (do not skip raw-only segments that still need decoding)
    while (
      nextSegmentIdx < index.segments.length &&
      decodedSegments.has(nextSegmentIdx)
    ) {
      nextSegmentIdx += 1;
    }

    if (nextSegmentIdx >= index.segments.length) return;

    const targetIdx = nextSegmentIdx;
    if (
      rawSegments.has(targetIdx) &&
      (targetIdx === 0 || rawSegments.has(targetIdx - 1))
    ) {
      nextSegmentIdx = targetIdx + 1;
      await decodeSegment(targetIdx);
      return;
    }

    const needPrimingPrev = targetIdx > 0 && !rawSegments.has(targetIdx - 1);
    const startIdx = needPrimingPrev ? targetIdx - 1 : targetIdx;
    const endIdx = targetIdx;
    const byteStart = index.segments[startIdx].offset;
    const byteEndExclusive = index.segments[endIdx].end;
    const byteEndInclusive = byteEndExclusive - 1;

    fetching = true;
    const myGen = fetchGeneration;
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      let batchBytes: Uint8Array;
      let consumedLeftover = false;
      if (
        leftoverBytes &&
        leftoverStart === byteStart &&
        leftoverBytes.length > 0 &&
        leftoverStart + leftoverBytes.length < byteEndExclusive
      ) {
        const prefix = leftoverBytes;
        const { bytes: tail } = await fetchChunkBytes(
          leftoverStart + prefix.length,
          byteEndInclusive,
          controller.signal
        );
        batchBytes = concatUint8List([prefix, tail]);
        consumedLeftover = true;
      } else if (
        leftoverBytes &&
        leftoverStart === byteStart &&
        leftoverStart + leftoverBytes.length >= byteEndExclusive
      ) {
        const needed = byteEndExclusive - byteStart;
        batchBytes = leftoverBytes.subarray(0, needed);
        const rest = leftoverBytes.subarray(needed);
        leftoverStart = rest.length > 0 ? byteEndExclusive : -1;
        leftoverBytes = rest.length > 0 ? rest : null;
      } else {
        const { bytes } = await fetchChunkBytes(byteStart, byteEndInclusive, controller.signal);
        batchBytes = bytes;
      }

      if (destroyed || myGen !== fetchGeneration) return;
      if (consumedLeftover) {
        leftoverBytes = null;
        leftoverStart = -1;
      }
      consecutiveFailures = 0;
      retryAfterTs = 0;

      for (let i = startIdx; i <= endIdx; i += 1) {
        const seg = index.segments[i];
        const relStart = seg.offset - byteStart;
        const relEnd = seg.end - byteStart;
        if (relStart >= 0 && relEnd <= batchBytes.length) {
          rawSegments.set(i, batchBytes.subarray(relStart, relEnd));
        }
      }
      nextSegmentIdx = endIdx + 1;
      await decodeSegment(targetIdx);
    } catch (err: unknown) {
      if (destroyed || myGen !== fetchGeneration) return;
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'AbortError') return;
      consecutiveFailures += 1;
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        onError();
        return;
      }
      const delay = RETRY_BACKOFF_MS[Math.min(consecutiveFailures - 1, RETRY_BACKOFF_MS.length - 1)];
      retryAfterTs = Date.now() + delay;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      if (myGen === fetchGeneration) {
        fetching = false;
      }
    }
  };

  const startTicker = () => {
    if (pollTimer !== null) return;
    pollTimer = window.setInterval(() => {
      if (destroyed) return;
      while (scheduledTimeline.length > 1 && scheduledTimeline[0].endCtxTime < ctx.currentTime - 2) {
        scheduledTimeline.shift();
      }
      const cur = getCurrentTime();
      if (wantPlay && !isCurrentlyBuffering && !hasEnded && activeSources.size > 0) {
        pausedAtSec = cur;
        onTimeUpdate(cur, index?.totalDurationSec || 0);
      } else if (wantPlay && !hasEnded && activeSources.size === 0 && ctx.state === 'running') {
        scheduleFromCurrentPosition();
      }
      void pumpNextBatch();
    }, POLL_INTERVAL_MS);
  };

  const startInitialProbe = async () => {
    const controller = new AbortController();
    activeAbortController = controller;

    const handleParsedProbe = async (
      snapshot: Uint8Array,
      doneStream: boolean,
      contentType: string,
      totalLength: number
    ) => {
      if (destroyed) return true;
      const candidate = parseFmp4Index(snapshot, totalLength);
      if (!candidate || candidate.segments.length === 0) return false;

      if (!index) {
        const mime = detectMp4AudioMime(contentType, kind, snapshot);
        if (!mime) {
          onError();
          return true;
        }
        index = candidate;
        initBytes = snapshot.slice(0, candidate.initEnd);
        onDurationKnown(candidate.totalDurationSec);
      }

      const targetStartIdx =
        initialStartSec > 0.5 ? findSegmentIndexForTime(candidate.segments, initialStartSec) : 0;
      if (targetStartIdx > 0) {
        nextSegmentIdx = targetStartIdx;
        return true;
      }

      const seg0 = candidate.segments[0];
      if (snapshot.length >= seg0.end) {
        rawSegments.set(0, snapshot.slice(seg0.offset, seg0.end));
        nextSegmentIdx = 1;
        if (snapshot.length > seg0.end) {
          leftoverStart = seg0.end;
          leftoverBytes = snapshot.slice(seg0.end);
        }
        await decodeSegment(0);
        return true;
      }

      if (doneStream) {
        onError();
        return true;
      }
      return false;
    };

    try {
      if (shouldPreferOfflineCache()) {
        const offline = await readOfflineAudioRange(videoId, 0, INITIAL_PROBE_BYTES - 1);
        if (offline) {
          const handled = await handleParsedProbe(
            offline.bytes,
            true,
            offline.contentType,
            offline.totalLength
          );
          if (handled && !destroyed) {
            startTicker();
            void pumpNextBatch();
            return;
          }
        }
      }

      const url = `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=${kind}&start=0&end=${INITIAL_PROBE_BYTES - 1}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`initial chunk ${res.status}`);
      const contentType = res.headers.get('content-type') || 'audio/mp4';
      const totalLengthRaw = Number(res.headers.get('x-hibiki-total-length') || '0');
      const totalLength = Number.isFinite(totalLengthRaw) && totalLengthRaw > 0 ? totalLengthRaw : 0;

      if (!res.body) {
        const buf = new Uint8Array(await res.arrayBuffer());
        const handled = await handleParsedProbe(buf, true, contentType, totalLength);
        if (!handled && !destroyed) onError();
      } else {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalReceived = 0;
        let finishedProbe = false;

        while (true) {
          const { done, value } = await reader.read();
          if (destroyed) {
            await reader.cancel().catch(() => {});
            return;
          }
          if (value && value.length > 0) {
            chunks.push(value);
            totalReceived += value.length;
          }
          if (totalReceived >= 1024) {
            const snapshot = concatUint8List(chunks);
            finishedProbe = await handleParsedProbe(snapshot, done, contentType, totalLength);
            if (finishedProbe) {
              await reader.cancel().catch(() => {});
              break;
            }
          }
          if (done) {
            if (!finishedProbe && !destroyed) {
              const finalSnap = concatUint8List(chunks);
              const ok = await handleParsedProbe(finalSnap, true, contentType, totalLength);
              if (!ok && !destroyed) onError();
            }
            break;
          }
        }
      }

      if (destroyed) return;
      if (activeAbortController === controller) activeAbortController = null;
      startTicker();
      void pumpNextBatch();
    } catch (err: unknown) {
      if (destroyed) return;
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'AbortError' && index) {
        startTicker();
        void pumpNextBatch();
        return;
      }
      if (name === 'AbortError') return;
      if (hasOfflineAudio(videoId)) {
        const offline = await readOfflineAudioRange(videoId, 0, INITIAL_PROBE_BYTES - 1);
        if (offline) {
          const handled = await handleParsedProbe(
            offline.bytes,
            true,
            offline.contentType,
            offline.totalLength
          );
          if (handled && !destroyed) {
            startTicker();
            void pumpNextBatch();
            return;
          }
        }
      }
      onError();
    }
  };

  void startInitialProbe();

  return {
    destroy: () => {
      destroyed = true;
      fetchGeneration += 1;
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      stopActiveSources();
      try {
        volumeGain.disconnect();
      } catch {
        // ignore
      }
      rawSegments.clear();
      decodedSegments.clear();
      decodingIndices.clear();
      setLiveEqPlayingIntent(false);
    },
    play: () => {
      if (destroyed) return;
      if (hasEnded) {
        hasEnded = false;
        pausedAtSec = 0;
      }
      wantPlay = true;
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext().then(() => {
        if (!destroyed && wantPlay) {
          scheduleFromCurrentPosition();
        }
      });
      if (ctx.state === 'running') {
        scheduleFromCurrentPosition();
      }
    },
    pause: () => {
      if (destroyed) return;
      pausedAtSec = getCurrentTime();
      wantPlay = false;
      stopActiveSources();
      setBuffering(false);
      setLiveEqPlayingIntent(false);
      onPlayingChange(false);
    },
    seekTo: (targetSec: number) => {
      if (destroyed) return;
      const dur = index?.totalDurationSec || 0;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur, targetSec)) : Math.max(0, targetSec);
      hasEnded = false;
      pausedAtSec = clamped;
      anchorTrackSec = clamped;
      stopActiveSources();
      onTimeUpdate(clamped, dur);

      if (!index) {
        return;
      }
      const targetIdx = findSegmentIndexForTime(index.segments, clamped);
      if (decodedSegments.has(targetIdx)) {
        if (wantPlay) {
          scheduleFromCurrentPosition();
        }
        return;
      }

      fetchGeneration += 1;
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      fetching = false;
      consecutiveFailures = 0;
      retryAfterTs = 0;
      nextSegmentIdx = targetIdx;
      if (wantPlay) setBuffering(true);
      void pumpNextBatch();
    },
    setVolume: (nextVol: number, nextMuted: boolean) => {
      const targetGain = nextMuted ? 0 : Math.max(0, Math.min(1, nextVol / 100));
      try {
        const now = ctx.currentTime;
        volumeGain.gain.cancelScheduledValues(now);
        volumeGain.gain.setValueAtTime(volumeGain.gain.value, now);
        volumeGain.gain.setTargetAtTime(targetGain, now, 0.015);
      } catch {
        volumeGain.gain.value = targetGain;
      }
    },
    setPlaybackRate: (nextRate: number) => {
      const safeRate = Math.max(0.25, Math.min(2.5, nextRate || 1));
      if (Math.abs(safeRate - currentPlaybackRate) < 0.001) return;
      const nowPos = getCurrentTime();
      currentPlaybackRate = safeRate;
      pausedAtSec = nowPos;
      if (wantPlay && !isCurrentlyBuffering && !hasEnded) {
        stopActiveSources();
        scheduleFromCurrentPosition();
      }
    },
    getCurrentTime,
    getDurationSec: () => index?.totalDurationSec || 0,
    getBufferedRanges: () =>
      index ? mergeSegmentBufferedRanges(index.segments, decodedSegments.keys()) : [],
    isPlaying: () => wantPlay && !isCurrentlyBuffering && !hasEnded && activeSources.size > 0,
  };
}
