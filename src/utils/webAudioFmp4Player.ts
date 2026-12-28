import type { EqSettings } from '../types/music';
import {
  detectMp4AudioMime,
  findSegmentIndexForTime,
  parseFmp4Index,
  type Fmp4Index,
  type Fmp4Segment,
} from './fmp4Index';
import { ensureWebAudioEqTarget, resumeLiveEqContext, setLiveEqPlayingIntent } from './webAudioEq';

const INITIAL_PROBE_BYTES = 192 * 1024;
const TARGET_DECODED_AHEAD_SEC = 35;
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

export function computeTrimmedAudioSegmentSlice(
  decodedDurationSec: number,
  prevNominalDurationSec: number,
  sampleRate: number
): { trimOffsetSec: number; playDurationSec: number } {
  if (!Number.isFinite(decodedDurationSec) || decodedDurationSec <= 0) {
    return { trimOffsetSec: 0, playDurationSec: 0 };
  }
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  if (!Number.isFinite(prevNominalDurationSec) || prevNominalDurationSec <= 0) {
    return { trimOffsetSec: 0, playDurationSec: decodedDurationSec };
  }
  const trimSamples = Math.round(prevNominalDurationSec * safeRate);
  const trimOffsetSec = trimSamples / safeRate;
  if (trimOffsetSec >= decodedDurationSec - 0.01) {
    return { trimOffsetSec: 0, playDurationSec: decodedDurationSec };
  }
  return {
    trimOffsetSec,
    playDurationSec: decodedDurationSec - trimOffsetSec,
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

  const setBuffering = (next: boolean) => {
    if (isCurrentlyBuffering === next) return;
    isCurrentlyBuffering = next;
    onBufferingChange(next);
  };

  const getCurrentTime = (): number => {
    const dur = index?.totalDurationSec || 0;
    let raw = pausedAtSec;
    if (wantPlay && !isCurrentlyBuffering && !hasEnded && ctx.state === 'running' && activeSources.size > 0) {
      raw = anchorTrackSec + (ctx.currentTime - anchorCtxTime) * currentPlaybackRate;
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
      const isFinalSegment = segIdx === index.segments.length - 1;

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
          setBuffering(false);
          setLiveEqPlayingIntent(false);
          onTimeUpdate(pausedAtSec, pausedAtSec);
          onPlayingChange(false);
          onEnded();
          return;
        }
        // If playback stalled waiting for next chunk decode, enter buffering until pump decodes it
        if (wantPlay && activeSources.size === 0 && !decodedSegments.has(segIdx + 1)) {
          pausedAtSec = dec.endSec;
          setBuffering(true);
          void pumpNextBatch();
        }
      };

      src.start(startWhen, bufOffset, remainingSegSec);
      scheduledNextCtxTime = startWhen + wallDuration;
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
        const sliced = computeTrimmedAudioSegmentSlice(
          audioBuffer.duration,
          prevSeg.durationSec,
          audioBuffer.sampleRate
        );
        trimOffsetSec = sliced.trimOffsetSec;
        playDurationSec = sliced.playDurationSec;
      } else {
        const combined = concatUint8List([initBytes, segBytes]);
        audioBuffer = await ctx.decodeAudioData(toArrayBuffer(combined));
        trimOffsetSec = 0;
        playDurationSec = audioBuffer.duration;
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

  const fetchChunkBytes = async (
    start: number,
    end: number,
    signal: AbortSignal
  ): Promise<{ bytes: Uint8Array; contentType: string; totalLength: number }> => {
    const url = `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=${kind}&start=${start}&end=${end}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`chunk ${res.status}`);
    const contentType = res.headers.get('content-type') || 'audio/mp4';
    const totalLengthRaw = Number(res.headers.get('x-hibiki-total-length') || '0');
    const totalLength = Number.isFinite(totalLengthRaw) && totalLengthRaw > 0 ? totalLengthRaw : 0;
    const arr = await res.arrayBuffer();
    return { bytes: new Uint8Array(arr), contentType, totalLength };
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

    // Ensure next needed segment is downloaded (if segIdx > 0 and prev segment bytes are missing for priming, fetch [segIdx-1..segIdx])
    while (
      nextSegmentIdx < index.segments.length &&
      (decodedSegments.has(nextSegmentIdx) || rawSegments.has(nextSegmentIdx))
    ) {
      nextSegmentIdx += 1;
    }

    if (nextSegmentIdx >= index.segments.length) return;

    const targetIdx = nextSegmentIdx;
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
      const cur = getCurrentTime();
      if (wantPlay && !isCurrentlyBuffering && !hasEnded && activeSources.size > 0) {
        pausedAtSec = cur;
        onTimeUpdate(cur, index?.totalDurationSec || 0);
      }
      void pumpNextBatch();
    }, POLL_INTERVAL_MS);
  };

  const startInitialProbe = async () => {
    const controller = new AbortController();
    activeAbortController = controller;
    try {
      const url = `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=${kind}&start=0&end=${INITIAL_PROBE_BYTES - 1}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`initial chunk ${res.status}`);
      const contentType = res.headers.get('content-type') || 'audio/mp4';
      const totalLengthRaw = Number(res.headers.get('x-hibiki-total-length') || '0');
      const totalLength = Number.isFinite(totalLengthRaw) && totalLengthRaw > 0 ? totalLengthRaw : 0;

      const handleParsedProbe = async (snapshot: Uint8Array, doneStream: boolean) => {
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

      if (!res.body) {
        const buf = new Uint8Array(await res.arrayBuffer());
        const handled = await handleParsedProbe(buf, true);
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
            finishedProbe = await handleParsedProbe(snapshot, done);
            if (finishedProbe) {
              await reader.cancel().catch(() => {});
              break;
            }
          }
          if (done) {
            if (!finishedProbe && !destroyed) {
              const finalSnap = concatUint8List(chunks);
              const ok = await handleParsedProbe(finalSnap, true);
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
