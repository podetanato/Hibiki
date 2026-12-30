import {
  detectMp4AudioMime,
  findSegmentIndexForTime,
  parseFmp4Index,
  type Fmp4Index,
} from './fmp4Index';
import { hasOfflineAudio, readOfflineAudioRange } from './offlineCache';

const INITIAL_PROBE_BYTES = 192 * 1024; // 192 KB (~12s of 128kbps AAC; holds complete ftyp+moov+sidx+first ~163KB fragment)
const BATCH_SEGMENTS_PREFETCH = 2; // ~20s (~320 KB) during smooth background buffering
const BATCH_SEGMENTS_URGENT = 1; // ~10s (~160 KB) when seeking or unbuffered so audio resumes ~4x faster
const TARGET_BUFFER_AHEAD_SEC = 45;
const POLL_INTERVAL_MS = 1000;
const MAX_CONSECUTIVE_FAILURES = 3;
const RETRY_BACKOFF_MS = [800, 1800, 3500];

type MediaSourceCtor = typeof MediaSource;

interface MediaSourceWindow extends Window {
  MediaSource?: MediaSourceCtor;
  ManagedMediaSource?: MediaSourceCtor;
}

function getMediaSourceCtor(): { ctor: MediaSourceCtor; isManaged: boolean } | null {
  if (typeof window === 'undefined') return null;
  const win = window as MediaSourceWindow;
  if (typeof win.MediaSource === 'function') {
    return { ctor: win.MediaSource, isManaged: false };
  }
  // iOS / iPadOS Safari 17.1+ exposes ManagedMediaSource instead of MediaSource
  if (typeof win.ManagedMediaSource === 'function') {
    return { ctor: win.ManagedMediaSource, isManaged: true };
  }
  return null;
}

export interface MseController {
  destroy: () => void;
  notifySeek: (targetSec: number) => void;
  getDurationSec: () => number;
}

export interface MseControllerOptions {
  audio: HTMLAudioElement;
  videoId: string;
  kind: 'audio' | 'audiolow';
  initialStartSec: number;
  onDurationKnown: (durationSec: number) => void;
  onReadyToPlay: () => void;
  onFallback: () => void;
  onError: () => void;
}

export function isMseAudioSupported(): boolean {
  const resolved = getMediaSourceCtor();
  if (!resolved) return false;
  try {
    return resolved.ctor.isTypeSupported('audio/mp4; codecs="mp4a.40.2"');
  } catch {
    return false;
  }
}

function concatUint8(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function concatChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const out = new Uint8Array(totalBytes);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function isTimeBuffered(ranges: TimeRanges, timeSec: number): boolean {
  for (let i = 0; i < ranges.length; i += 1) {
    if (timeSec >= ranges.start(i) - 0.25 && timeSec <= ranges.end(i) + 0.25) {
      return true;
    }
  }
  return false;
}

function getBufferedAheadEnd(ranges: TimeRanges, timeSec: number): number {
  for (let i = 0; i < ranges.length; i += 1) {
    if (timeSec >= ranges.start(i) - 0.5 && timeSec <= ranges.end(i) + 0.5) {
      return ranges.end(i);
    }
  }
  return timeSec;
}

/**
 * Progressive fragment-by-fragment MSE / ManagedMediaSource streamer using /api/chunk
 * (HTTP 200 bounded responses).
 *
 * Streams the initial ~192KB probe off the wire and appends the first complete ~163KB (~10s)
 * fMP4 fragment the instant it arrives—even before the rest of the probe finishes—so
 * playback begins rapidly on long tracks and works on iOS Safari 17.1+ as well as desktop browsers.
 */
export function createMseAudioController(opts: MseControllerOptions): MseController {
  const { audio, videoId, kind, initialStartSec, onDurationKnown, onReadyToPlay, onFallback, onError } = opts;

  const resolvedMs = getMediaSourceCtor();
  if (!resolvedMs) {
    queueMicrotask(onFallback);
    return { destroy: () => {}, notifySeek: () => {}, getDurationSec: () => 0 };
  }
  const { ctor: MediaSourceClass, isManaged } = resolvedMs;

  let destroyed = false;
  let fellBack = false;
  let mediaSource: MediaSource | null = null;
  let sourceBuffer: SourceBuffer | null = null;
  let objectUrl: string | null = null;
  let index: Fmp4Index | null = null;
  let nextSegmentIdx = 0;
  let fetching = false;
  let inFlightRange: { startIdx: number; endIdx: number } | null = null;
  let endedCalled = false;
  let readyNotified = false;
  let pollTimer: number | null = null;
  let activeFetchController: AbortController | null = null;
  let fetchGeneration = 0;
  let consecutiveFailures = 0;
  let retryAfterTs = 0;
  let streamingPausedByUa = false;
  let sourceOpened = false;

  // Residual bytes downloaded in the initial probe past seg[0].end
  let leftoverStart = -1;
  let leftoverBytes: Uint8Array | null = null;

  const appendQueue: Array<{ data: Uint8Array }> = [];
  const appendedSegments = new Set<number>();

  const handleStartStreaming = () => {
    streamingPausedByUa = false;
    void pumpNextBatch();
  };

  const handleEndStreaming = () => {
    streamingPausedByUa = true;
  };

  const cleanupResources = () => {
    destroyed = true;
    fetchGeneration += 1;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (activeFetchController) {
      activeFetchController.abort();
      activeFetchController = null;
    }
    appendQueue.length = 0;
    audio.removeEventListener('seeking', handleSeeking);
    if (isManaged) {
      audio.disableRemotePlayback = false;
    }
    if (sourceBuffer) {
      sourceBuffer.removeEventListener('updateend', handleUpdateEnd);
      sourceBuffer.removeEventListener('error', handleBufferError);
      sourceBuffer = null;
    }
    if (mediaSource) {
      mediaSource.removeEventListener('sourceopen', handleSourceOpen);
      if (isManaged) {
        mediaSource.removeEventListener('startstreaming', handleStartStreaming);
        mediaSource.removeEventListener('endstreaming', handleEndStreaming);
      }
      mediaSource = null;
    }
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
      objectUrl = null;
    }
  };

  const triggerFallback = () => {
    if (destroyed || fellBack) return;
    fellBack = true;
    cleanupResources();
    onFallback();
  };

  const handleBufferError = () => {
    if (destroyed) return;
    if (!readyNotified) {
      triggerFallback();
    } else {
      cleanupResources();
      onError();
    }
  };

  const tryFinishStream = () => {
    if (
      destroyed ||
      !mediaSource ||
      !sourceBuffer ||
      !index ||
      endedCalled ||
      fetching ||
      sourceBuffer.updating ||
      appendQueue.length > 0 ||
      mediaSource.readyState !== 'open'
    ) {
      return;
    }
    if (nextSegmentIdx >= index.segments.length) {
      endedCalled = true;
      try {
        mediaSource.endOfStream();
      } catch {
        // ignore if already ended/closed
      }
    }
  };

  const flushAppendQueue = () => {
    if (destroyed || !sourceBuffer || !mediaSource || mediaSource.readyState !== 'open') return;
    if (sourceBuffer.updating || appendQueue.length === 0) {
      tryFinishStream();
      return;
    }
    const item = appendQueue.shift()!;
    try {
      const buf = item.data.buffer.slice(
        item.data.byteOffset,
        item.data.byteOffset + item.data.byteLength
      ) as ArrayBuffer;
      sourceBuffer.appendBuffer(buf);
    } catch (err: unknown) {
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'QuotaExceededError' && sourceBuffer && !sourceBuffer.updating) {
        const pruneEnd = Math.max(0, audio.currentTime - 45);
        if (pruneEnd > 1) {
          appendQueue.unshift(item);
          try {
            sourceBuffer.remove(0, pruneEnd);
            return;
          } catch {
            // fall through
          }
        }
      }
      if (!readyNotified) {
        triggerFallback();
      } else {
        cleanupResources();
        onError();
      }
    }
  };

  const handleUpdateEnd = () => {
    if (destroyed) return;
    if (!readyNotified && sourceBuffer && sourceBuffer.buffered.length > 0) {
      readyNotified = true;
      onReadyToPlay();
    }
    flushAppendQueue();
    void pumpNextBatch();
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
      if (!res.ok) {
        throw new Error(`chunk ${res.status}`);
      }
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

  const initSourceBuffer = (
    parsed: Fmp4Index,
    contentType: string,
    initSampleBytes: Uint8Array
  ): boolean => {
    if (destroyed || !mediaSource || mediaSource.readyState !== 'open') return false;
    const mime = detectMp4AudioMime(contentType, kind, initSampleBytes);
    if (!mime) {
      triggerFallback();
      return false;
    }
    let selectedMime = mime;
    if (!MediaSourceClass.isTypeSupported(selectedMime)) {
      const fallbackMime = 'audio/mp4; codecs="mp4a.40.2"';
      if (!MediaSourceClass.isTypeSupported(fallbackMime)) {
        triggerFallback();
        return false;
      }
      selectedMime = fallbackMime;
    }

    index = parsed;
    sourceBuffer = mediaSource.addSourceBuffer(selectedMime);
    sourceBuffer.mode = 'segments';
    sourceBuffer.addEventListener('updateend', handleUpdateEnd);
    sourceBuffer.addEventListener('error', handleBufferError);

    try {
      if (parsed.totalDurationSec > 0 && Number.isFinite(parsed.totalDurationSec)) {
        mediaSource.duration = parsed.totalDurationSec;
      }
    } catch {
      // non-fatal
    }
    onDurationKnown(parsed.totalDurationSec);
    return true;
  };

  const queueAppend = (data: Uint8Array, segStartIdx: number, segEndIdxInclusive: number) => {
    for (let i = segStartIdx; i <= segEndIdxInclusive; i += 1) {
      appendedSegments.add(i);
    }
    appendQueue.push({ data });
    flushAppendQueue();
  };

  const pumpNextBatch = async () => {
    if (destroyed || fetching || streamingPausedByUa || !index || !sourceBuffer || !mediaSource) return;
    if (mediaSource.readyState !== 'open') return;
    if (appendQueue.length >= 2) return;
    if (Date.now() < retryAfterTs) return;

    const currentSec = audio.currentTime || 0;
    const aheadEnd = getBufferedAheadEnd(sourceBuffer.buffered, currentSec);
    const bufferedAheadSec = aheadEnd - currentSec;

    if (
      readyNotified &&
      bufferedAheadSec >= TARGET_BUFFER_AHEAD_SEC &&
      isTimeBuffered(sourceBuffer.buffered, currentSec)
    ) {
      return;
    }

    while (nextSegmentIdx < index.segments.length && appendedSegments.has(nextSegmentIdx)) {
      nextSegmentIdx += 1;
    }

    if (nextSegmentIdx >= index.segments.length) {
      tryFinishStream();
      return;
    }

    const isUrgent = !readyNotified || !isTimeBuffered(sourceBuffer.buffered, currentSec);
    const batchCount = isUrgent ? BATCH_SEGMENTS_URGENT : BATCH_SEGMENTS_PREFETCH;
    const startIdx = nextSegmentIdx;
    const endIdx = Math.min(index.segments.length - 1, startIdx + batchCount - 1);
    const byteStart = index.segments[startIdx].offset;
    const byteEndExclusive = index.segments[endIdx].end;
    const byteEndInclusive = byteEndExclusive - 1;

    fetching = true;
    inFlightRange = { startIdx, endIdx };
    const myGen = fetchGeneration;
    const controller = new AbortController();
    activeFetchController = controller;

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
        const fetchFrom = leftoverStart + prefix.length;
        const { bytes: tail } = await fetchChunkBytes(fetchFrom, byteEndInclusive, controller.signal);
        batchBytes = concatUint8(prefix, tail);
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
      nextSegmentIdx = endIdx + 1;
      queueAppend(batchBytes, startIdx, endIdx);
    } catch (err: unknown) {
      if (destroyed || myGen !== fetchGeneration) return;
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'AbortError') return;
      if (!readyNotified) {
        triggerFallback();
        return;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        triggerFallback();
        return;
      }
      const delay = RETRY_BACKOFF_MS[Math.min(consecutiveFailures - 1, RETRY_BACKOFF_MS.length - 1)];
      retryAfterTs = Date.now() + delay;
    } finally {
      if (activeFetchController === controller) {
        activeFetchController = null;
      }
      if (myGen === fetchGeneration) {
        fetching = false;
        inFlightRange = null;
      }
    }
  };

  const seekToTime = (targetSec: number) => {
    if (destroyed || !index || !sourceBuffer || !mediaSource) return;
    if (isTimeBuffered(sourceBuffer.buffered, targetSec)) {
      return;
    }
    const targetIdx = findSegmentIndexForTime(index.segments, targetSec);
    if (appendedSegments.has(targetIdx)) return;
    if (fetching && inFlightRange && targetIdx >= inFlightRange.startIdx && targetIdx <= inFlightRange.endIdx) {
      return;
    }

    fetchGeneration += 1;
    if (activeFetchController) {
      activeFetchController.abort();
      activeFetchController = null;
    }
    fetching = false;
    inFlightRange = null;
    endedCalled = false;
    consecutiveFailures = 0;
    retryAfterTs = 0;
    nextSegmentIdx = targetIdx;
    void pumpNextBatch();
  };

  const handleSeeking = () => {
    seekToTime(audio.currentTime || 0);
  };

  // Stream the initial probe so seg[0] starts playing the instant ~163KB arrives off the wire (or from 48k offline cache)
  const startStreamingInitialProbe = async () => {
    const controller = new AbortController();
    activeFetchController = controller;
    const startPollingAndPump = () => {
      if (destroyed) return;
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => {
          void pumpNextBatch();
        }, POLL_INTERVAL_MS);
      }
      void pumpNextBatch();
    };

    const handleCompleteProbeBuffer = async (
      buf: Uint8Array,
      contentType: string,
      totalLength: number
    ) => {
      await sourceOpenPromise;
      if (destroyed || !mediaSource) return;
      const parsed = parseFmp4Index(buf, totalLength);
      if (!parsed || parsed.segments.length === 0) {
        triggerFallback();
        return;
      }
      if (!initSourceBuffer(parsed, contentType, buf)) return;
      const seg0 = parsed.segments[0];
      if (initialStartSec <= 0.5 && buf.length >= seg0.end) {
        appendedSegments.add(0);
        nextSegmentIdx = 1;
        if (buf.length > seg0.end) {
          leftoverStart = seg0.end;
          leftoverBytes = buf.subarray(seg0.end);
        }
        appendQueue.push({ data: buf.subarray(0, seg0.end) });
      } else {
        nextSegmentIdx = findSegmentIndexForTime(parsed.segments, initialStartSec);
        appendQueue.push({ data: buf.subarray(0, parsed.initEnd) });
      }
      flushAppendQueue();
      startPollingAndPump();
    };

    try {
      if (shouldPreferOfflineCache()) {
        const offline = await readOfflineAudioRange(videoId, 0, INITIAL_PROBE_BYTES - 1);
        if (offline) {
          await handleCompleteProbeBuffer(offline.bytes, offline.contentType, offline.totalLength);
          return;
        }
      }

      const url = `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=${kind}&start=0&end=${INITIAL_PROBE_BYTES - 1}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`initial chunk ${res.status}`);
      }
      const contentType = res.headers.get('content-type') || 'audio/mp4';
      const totalLengthRaw = Number(res.headers.get('x-hibiki-total-length') || '0');
      const totalLength = Number.isFinite(totalLengthRaw) && totalLengthRaw > 0 ? totalLengthRaw : 0;

      if (!res.body) {
        const buf = new Uint8Array(await res.arrayBuffer());
        await handleCompleteProbeBuffer(buf, contentType, totalLength);
        return;
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalReceived = 0;
      let parsed: Fmp4Index | null = null;
      let earlyStarted = false;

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

        // Wait until sourceopen fires before initializing SourceBuffer
        if (sourceOpened && !parsed && totalReceived >= 1024) {
          const snapshot = concatChunks(chunks, totalReceived);
          const candidate = parseFmp4Index(snapshot, totalLength);
          if (candidate && candidate.segments.length > 0) {
            parsed = candidate;
            if (!initSourceBuffer(parsed, contentType, snapshot)) {
              await reader.cancel().catch(() => {});
              return;
            }
            const targetStartIdx =
              initialStartSec > 0.5 ? findSegmentIndexForTime(parsed.segments, initialStartSec) : 0;
            if (targetStartIdx > 0) {
              // For mid-track starts past seg[0] (e.g. toggling 48k mode), append init immediately and jump straight to target segment
              earlyStarted = true;
              nextSegmentIdx = targetStartIdx;
              appendQueue.push({ data: snapshot.subarray(0, parsed.initEnd) });
              flushAppendQueue();
              await reader.cancel().catch(() => {});
              break;
            }
          }
        }

        // Early playback: the very instant init + complete seg[0] (~163KB = ~10s) arrive, append & start playing!
        if (parsed && !earlyStarted && totalReceived >= parsed.segments[0].end) {
          earlyStarted = true;
          const snapshot = concatChunks(chunks, totalReceived);
          const seg0End = parsed.segments[0].end;
          appendedSegments.add(0);
          nextSegmentIdx = 1;
          if (snapshot.length > seg0End) {
            leftoverStart = seg0End;
            leftoverBytes = snapshot.subarray(seg0End);
          }
          appendQueue.push({ data: snapshot.subarray(0, seg0End) });
          flushAppendQueue();
          await reader.cancel().catch(() => {});
          break;
        }

        if (done) break;
      }

      if (destroyed) return;
      if (activeFetchController === controller) {
        activeFetchController = null;
      }

      if (!earlyStarted) {
        await sourceOpenPromise;
        if (destroyed || !mediaSource) return;
        const finalBytes = concatChunks(chunks, totalReceived);
        if (!parsed) {
          const candidate = parseFmp4Index(finalBytes, totalLength);
          if (!candidate || candidate.segments.length === 0) {
            triggerFallback();
            return;
          }
          parsed = candidate;
          if (!initSourceBuffer(parsed, contentType, finalBytes)) return;
        }

        const seg0 = parsed.segments[0];
        const targetStartIdx =
          initialStartSec > 0.5 ? findSegmentIndexForTime(parsed.segments, initialStartSec) : 0;
        if (targetStartIdx === 0 && finalBytes.length >= seg0.end) {
          appendedSegments.add(0);
          nextSegmentIdx = 1;
          if (finalBytes.length > seg0.end) {
            leftoverStart = seg0.end;
            leftoverBytes = finalBytes.subarray(seg0.end);
          }
          appendQueue.push({ data: finalBytes.subarray(0, seg0.end) });
        } else {
          nextSegmentIdx = targetStartIdx;
          appendQueue.push({ data: finalBytes.subarray(0, parsed.initEnd) });
        }
        flushAppendQueue();
      }

      startPollingAndPump();
    } catch (err: unknown) {
      if (destroyed) return;
      const name = err && typeof err === 'object' ? (err as { name?: string }).name : '';
      if (name === 'AbortError') return;
      if (hasOfflineAudio(videoId)) {
        const offline = await readOfflineAudioRange(videoId, 0, INITIAL_PROBE_BYTES - 1);
        if (offline && !destroyed) {
          await handleCompleteProbeBuffer(offline.bytes, offline.contentType, offline.totalLength);
          return;
        }
      }
      triggerFallback();
    }
  };

  let resolveSourceOpen!: () => void;
  const sourceOpenPromise = new Promise<void>((resolve) => {
    resolveSourceOpen = resolve;
  });

  const handleSourceOpen = () => {
    sourceOpened = true;
    resolveSourceOpen();
  };

  mediaSource = new MediaSourceClass();
  mediaSource.addEventListener('sourceopen', handleSourceOpen, { once: true });
  if (isManaged) {
    // Apple ManagedMediaSource requires disableRemotePlayback = true
    audio.disableRemotePlayback = true;
    mediaSource.addEventListener('startstreaming', handleStartStreaming);
    mediaSource.addEventListener('endstreaming', handleEndStreaming);
  }
  audio.addEventListener('seeking', handleSeeking);
  objectUrl = URL.createObjectURL(mediaSource);
  audio.src = objectUrl;

  // Kick off probe immediately in parallel with sourceopen so network RTT overlaps!
  void startStreamingInitialProbe();

  return {
    destroy: cleanupResources,
    notifySeek: seekToTime,
    getDurationSec: () => index?.totalDurationSec || 0,
  };
}
