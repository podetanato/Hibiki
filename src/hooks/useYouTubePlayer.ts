import { useEffect, useRef, useState, useCallback } from 'react';
import type { EqSettings } from '../types/music';
import { hasActiveEqAdjustment, isAppleWebKitEnvironment } from '../utils/equalizer';
import {
  ensureLiveEqGraph,
  getLiveEqState,
  resumeLiveEqContext,
  setLiveEqPlayingIntent,
  subscribeLiveEqStatus,
  updateLiveEqSettings,
  type LiveEqContextStatus,
} from '../utils/webAudioEq';
import { prefetchStream } from '../utils/streamPrefetch';
import {
  createMseAudioController,
  isMseAudioSupported,
  type MseController,
} from '../utils/mseAudioPlayer';
import {
  createWebAudioFmp4Controller,
  type WebAudioFmp4Controller,
} from '../utils/webAudioFmp4Player';
import {
  ensureOfflineIndexLoaded,
  getOfflineAudioRecord,
  hasOfflineAudio,
} from '../utils/offlineCache';

export interface BufferedRange {
  start: number;
  end: number;
}

export interface UseYouTubePlayerOptions {
  videoId: string | null;
  trackDurationSec: number;
  isLive?: boolean;
  lowQualityMode: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  eqSettings: EqSettings;
  onEnded: () => void;
  onPlayingChange: (playing: boolean) => void;
  onTimeUpdate: (currentSec: number, durationSec: number) => void;
  onErrorMessage: (message: string | null) => void;
}

function readBufferedRanges(audio: HTMLAudioElement): BufferedRange[] {
  const result: BufferedRange[] = [];
  const len = audio.buffered?.length || 0;
  for (let i = 0; i < len; i += 1) {
    const start = audio.buffered.start(i);
    const end = audio.buffered.end(i);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      result.push({ start, end });
    }
  }
  return result;
}

function isForcedWebAudioEqTestMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('eqEngine') === 'webaudio';
  } catch {
    return false;
  }
}

function shouldUseWebAudioFmp4(eq: EqSettings, forceUnavailableFallback = false): boolean {
  if (isForcedWebAudioEqTestMode()) return true;
  if (forceUnavailableFallback) return true;
  if (isAppleWebKitEnvironment() && hasActiveEqAdjustment(eq)) return true;
  return false;
}

export function useYouTubePlayer({
  videoId,
  trackDurationSec,
  isLive = false,
  lowQualityMode,
  volume,
  muted,
  playbackRate,
  eqSettings,
  onEnded,
  onPlayingChange,
  onTimeUpdate,
  onErrorMessage,
}: UseYouTubePlayerOptions) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const [buffering, setBuffering] = useState(false);
  const [isDirectAudioActive, setIsDirectAudioActive] = useState(false);
  const [usesWebAudioEngine, setUsesWebAudioEngine] = useState(false);
  const [bufferedRanges, setBufferedRanges] = useState<BufferedRange[]>([]);
  const [eqRuntimeState, setEqRuntimeState] = useState<LiveEqContextStatus>(
    () => getLiveEqState().contextState
  );

  const requestSeqRef = useRef(0);
  const loadedVideoRef = useRef<string | null>(null);
  const activeAudioKindRef = useRef<'audio' | 'audiolow'>('audio');
  const shouldAutoPlayRef = useRef(false);
  const lastPositionRef = useRef(0);
  const pendingSeekSecRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const lastBufferedSigRef = useRef('');
  const mseControllerRef = useRef<MseController | null>(null);
  const webAudioControllerRef = useRef<WebAudioFmp4Controller | null>(null);
  const usingMseRef = useRef(false);
  const offlineBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    ensureOfflineIndexLoaded();
  }, []);

  const onEndedRef = useRef(onEnded);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onErrorMessageRef = useRef(onErrorMessage);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const rateRef = useRef(playbackRate);
  const lowQualityRef = useRef(lowQualityMode);
  const trackDurationRef = useRef(trackDurationSec);
  const isLiveRef = useRef(isLive);
  const eqSettingsRef = useRef(eqSettings);

  onEndedRef.current = onEnded;
  onPlayingChangeRef.current = onPlayingChange;
  onTimeUpdateRef.current = onTimeUpdate;
  onErrorMessageRef.current = onErrorMessage;
  volumeRef.current = volume;
  mutedRef.current = muted;
  rateRef.current = playbackRate;
  lowQualityRef.current = lowQualityMode;
  trackDurationRef.current = trackDurationSec;
  isLiveRef.current = isLive;
  eqSettingsRef.current = eqSettings;

  // Create persistent top-level <audio id="hibiki-audio-player"> once
  useEffect(() => {
    const audio = document.createElement('audio');
    audio.id = 'hibiki-audio-player';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.preload = 'metadata';
    audio.style.display = 'none';
    audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
    audio.playbackRate = rateRef.current;

    const syncBuffered = () => {
      if (webAudioControllerRef.current) return;
      const next = readBufferedRanges(audio);
      const sig = next.map((r) => `${Math.floor(r.start * 2)}:${Math.floor(r.end * 2)}`).join('|');
      if (sig !== lastBufferedSigRef.current) {
        lastBufferedSigRef.current = sig;
        setBufferedRanges(next);
      }
    };

    const tryStartPlaybackIfWanted = () => {
      if (webAudioControllerRef.current) return;
      if (!shouldAutoPlayRef.current || !audio.paused || !audio.getAttribute('src')) return;
      audio.play().catch((err: unknown) => {
        if (err && typeof err === 'object') {
          const name = (err as { name?: string }).name;
          if (name === 'AbortError') return;
          if (name === 'NotAllowedError') {
            setBuffering(false);
            onPlayingChangeRef.current(false);
          }
        }
      });
    };

    const handleLoadedMetadata = () => {
      if (webAudioControllerRef.current) return;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : trackDurationRef.current;
      if (pendingSeekSecRef.current !== null) {
        const target = pendingSeekSecRef.current;
        pendingSeekSecRef.current = null;
        const clamped = dur > 0 ? Math.min(dur, Math.max(0, target)) : Math.max(0, target);
        try {
          audio.currentTime = clamped;
          lastPositionRef.current = clamped;
        } catch {
          // Ignore seek range errors before buffer ready
        }
      }
      syncBuffered();
      onTimeUpdateRef.current(audio.currentTime || 0, dur || 0);
    };

    const handleCanPlay = () => {
      if (webAudioControllerRef.current) return;
      syncBuffered();
      tryStartPlaybackIfWanted();
      if (!audio.paused) {
        setBuffering(false);
      }
    };

    const handleProgress = () => {
      syncBuffered();
    };

    const handleTimeUpdate = () => {
      if (webAudioControllerRef.current) return;
      const cur = audio.currentTime || 0;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : trackDurationRef.current;
      lastPositionRef.current = cur;
      syncBuffered();
      onTimeUpdateRef.current(cur, dur || 0);
    };

    const handleWaiting = () => {
      if (webAudioControllerRef.current) return;
      if (!audio.getAttribute('src')) return;
      setBuffering(true);
    };

    const handlePlaying = () => {
      if (webAudioControllerRef.current) return;
      retryCountRef.current = 0;
      setBuffering(false);
      setIsDirectAudioActive(true);
      syncBuffered();
      onPlayingChangeRef.current(true);
      onErrorMessageRef.current(null);
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
    };

    const handlePause = () => {
      if (webAudioControllerRef.current) return;
      if (audio.ended) return;
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
    };

    const handleEnded = () => {
      if (webAudioControllerRef.current) return;
      setBuffering(false);
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
      onEndedRef.current();
    };

    const handleError = () => {
      if (webAudioControllerRef.current) return;
      const vid = loadedVideoRef.current;
      if (!vid || !audio.getAttribute('src')) return;
      if (usingMseRef.current) return;

      if (retryCountRef.current < 1) {
        retryCountRef.current += 1;
        const desiredKind = lowQualityRef.current ? 'audiolow' : 'audio';
        const resumeAt = Math.floor(lastPositionRef.current);
        pendingSeekSecRef.current = resumeAt > 0 ? resumeAt : null;
        audio.src = `/api/stream?videoId=${encodeURIComponent(vid)}&kind=${desiredKind}&retry=1`;
        if (shouldAutoPlayRef.current) {
          audio.play().catch((err: unknown) => {
            if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
              return;
            }
            setBuffering(false);
            onPlayingChangeRef.current(false);
          });
        }
        return;
      }

      setBuffering(false);
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
      onErrorMessageRef.current(
        '音声ストリームを取得できませんでした。時間をおいて再度お試しください。'
      );
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('loadeddata', handleCanPlay);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('progress', handleProgress);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    document.body.appendChild(audio);
    audioElRef.current = audio;

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('loadeddata', handleCanPlay);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('progress', handleProgress);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      if (mseControllerRef.current) {
        mseControllerRef.current.destroy();
        mseControllerRef.current = null;
      }
      if (webAudioControllerRef.current) {
        webAudioControllerRef.current.destroy();
        webAudioControllerRef.current = null;
      }
      usingMseRef.current = false;
      audio.pause();
      audio.removeAttribute('src');
      audio.remove();
      audioElRef.current = null;
    };
  }, []);

  // Subscribe to live Web Audio EQ AudioContext state
  useEffect(() => {
    return subscribeLiveEqStatus((status) => {
      setEqRuntimeState(status);
    });
  }, []);

  // Automatically unlock a suspended/interrupted AudioContext on the next user gesture while playing
  useEffect(() => {
    const unlockOnGesture = () => {
      const audio = audioElRef.current;
      const webPlaying = Boolean(webAudioControllerRef.current && shouldAutoPlayRef.current);
      const htmlPlaying = Boolean(audio && !audio.paused && !webAudioControllerRef.current);
      if (!webPlaying && !htmlPlaying) return;
      const eqState = getLiveEqState();
      if (eqState.attached && (eqState.contextState === 'suspended' || eqState.contextState === 'interrupted')) {
        setLiveEqPlayingIntent(true);
        void resumeLiveEqContext();
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('touchend', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('touchend', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, []);

  // Sync volume & mute
  useEffect(() => {
    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.setVolume(volume, muted);
    }
    if (audioElRef.current) {
      audioElRef.current.volume = muted ? 0 : Math.max(0, Math.min(1, volume / 100));
    }
  }, [volume, muted]);

  // Sync playback rate
  useEffect(() => {
    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.setPlaybackRate(playbackRate);
    }
    if (audioElRef.current) {
      audioElRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Warm the server-side first audio chunk & resolved upstream URL (skip if already cached or offline)
  const prefetchTrack = useCallback((targetVideoId: string) => {
    if (hasOfflineAudio(targetVideoId) || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    prefetchStream(targetVideoId, lowQualityRef.current);
  }, []);

  const teardownControllers = useCallback((audio: HTMLAudioElement) => {
    if (mseControllerRef.current) {
      mseControllerRef.current.destroy();
      mseControllerRef.current = null;
    }
    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.destroy();
      webAudioControllerRef.current = null;
    }
    usingMseRef.current = false;
    setUsesWebAudioEngine(false);
    audio.pause();
    audio.removeAttribute('src');
    if (offlineBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(offlineBlobUrlRef.current);
      } catch {
        // ignore
      }
      offlineBlobUrlRef.current = null;
    }
    audio.load();
  }, []);

  const startWebAudioPlayer = useCallback(
    (
      audio: HTMLAudioElement,
      nextVideoId: string,
      desiredKind: 'audio' | 'audiolow',
      autoPlay: boolean,
      startSec: number,
      mySeq: number
    ) => {
      teardownControllers(audio);
      setBuffering(autoPlay);
      setUsesWebAudioEngine(true);
      setIsDirectAudioActive(true);
      lastBufferedSigRef.current = '';
      setBufferedRanges([]);

      const startNativeFallback = () => {
        if (mySeq !== requestSeqRef.current) return;
        if (webAudioControllerRef.current) {
          webAudioControllerRef.current.destroy();
          webAudioControllerRef.current = null;
        }
        setUsesWebAudioEngine(false);
        const resumeAt = Math.floor(lastPositionRef.current);
        pendingSeekSecRef.current = resumeAt > 0 ? resumeAt : null;
        const applySrc = (srcUrl: string) => {
          if (mySeq !== requestSeqRef.current) return;
          audio.src = srcUrl;
          audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
          audio.playbackRate = rateRef.current;
          if (shouldAutoPlayRef.current) {
            audio.play().catch(() => {});
          }
        };
        if (hasOfflineAudio(nextVideoId)) {
          void getOfflineAudioRecord(nextVideoId).then((rec) => {
            if (mySeq !== requestSeqRef.current) return;
            if (rec) {
              const objUrl = URL.createObjectURL(rec.blob);
              offlineBlobUrlRef.current = objUrl;
              applySrc(objUrl);
              return;
            }
            applySrc(`/api/stream?videoId=${encodeURIComponent(nextVideoId)}&kind=${desiredKind}`);
          });
          return;
        }
        applySrc(`/api/stream?videoId=${encodeURIComponent(nextVideoId)}&kind=${desiredKind}`);
      };

      webAudioControllerRef.current = createWebAudioFmp4Controller({
        videoId: nextVideoId,
        kind: desiredKind,
        initialStartSec: startSec,
        autoPlay,
        volume: volumeRef.current,
        muted: mutedRef.current,
        playbackRate: rateRef.current,
        eqSettings: eqSettingsRef.current,
        onDurationKnown: (dur) => {
          if (mySeq !== requestSeqRef.current) return;
          if (dur > 0 && Number.isFinite(dur)) {
            trackDurationRef.current = dur;
            onTimeUpdateRef.current(lastPositionRef.current, dur);
          }
        },
        onBufferingChange: (isBuf) => {
          if (mySeq !== requestSeqRef.current) return;
          setBuffering(isBuf);
        },
        onPlayingChange: (playing) => {
          if (mySeq !== requestSeqRef.current) return;
          onPlayingChangeRef.current(playing);
        },
        onTimeUpdate: (cur, dur) => {
          if (mySeq !== requestSeqRef.current) return;
          lastPositionRef.current = cur;
          onTimeUpdateRef.current(cur, dur);
        },
        onBufferedChange: (ranges) => {
          if (mySeq !== requestSeqRef.current) return;
          const sig = ranges
            .map((r) => `${Math.floor(r.start * 2)}:${Math.floor(r.end * 2)}`)
            .join('|');
          if (sig !== lastBufferedSigRef.current) {
            lastBufferedSigRef.current = sig;
            setBufferedRanges(ranges);
          }
        },
        onEnded: () => {
          if (mySeq !== requestSeqRef.current) return;
          setBuffering(false);
          onEndedRef.current();
        },
        onError: () => {
          if (mySeq !== requestSeqRef.current) return;
          startNativeFallback();
        },
      });
    },
    [teardownControllers]
  );

  // Sync live Web Audio 5-band EQ settings
  useEffect(() => {
    const audio = audioElRef.current;
    if (webAudioControllerRef.current) {
      updateLiveEqSettings(eqSettings);
      return;
    }
    const isPlayingNow = Boolean(audio && !audio.paused);
    if (audio && isDirectAudioActive && (hasActiveEqAdjustment(eqSettings) || getLiveEqState().attached)) {
      if (isAppleWebKitEnvironment() && hasActiveEqAdjustment(eqSettings) && loadedVideoRef.current) {
        const resumeAt = audio.currentTime || lastPositionRef.current;
        const vid = loadedVideoRef.current;
        const kind = activeAudioKindRef.current;
        requestSeqRef.current += 1;
        startWebAudioPlayer(
          audio,
          vid,
          kind,
          isPlayingNow || shouldAutoPlayRef.current,
          resumeAt,
          requestSeqRef.current
        );
        return;
      }
      ensureLiveEqGraph(audio, eqSettings, isPlayingNow || shouldAutoPlayRef.current);
      if (isPlayingNow || shouldAutoPlayRef.current) {
        setLiveEqPlayingIntent(true);
        void resumeLiveEqContext();
      }
    }
    updateLiveEqSettings(eqSettings);
  }, [eqSettings, isDirectAudioActive, startWebAudioPlayer]);

  const loadAndPlay = useCallback(
    (nextVideoId: string, autoPlay = true, startSec = 0, knownDurationSec?: number) => {
      const audio = audioElRef.current;
      if (!audio) return;

      requestSeqRef.current += 1;
      const mySeq = requestSeqRef.current;

      const isNewTrack = loadedVideoRef.current !== nextVideoId;
      loadedVideoRef.current = nextVideoId;
      shouldAutoPlayRef.current = autoPlay;
      retryCountRef.current = 0;

      if (typeof knownDurationSec === 'number' && knownDurationSec >= 0) {
        trackDurationRef.current = knownDurationSec;
      } else if (isNewTrack) {
        trackDurationRef.current = 0;
      }

      if (isNewTrack) {
        lastPositionRef.current = startSec;
        lastBufferedSigRef.current = '';
        setBufferedRanges([]);
      }

      if (isLiveRef.current) {
        teardownControllers(audio);
        setBuffering(false);
        setIsDirectAudioActive(false);
        onPlayingChangeRef.current(false);
        setBufferedRanges([]);
        onErrorMessageRef.current(
          'ライブ配信はDirect音声専用モードでは非対応です。通常楽曲を選択してください。'
        );
        return;
      }

      onErrorMessageRef.current(null);
      setIsDirectAudioActive(true);

      const desiredKind = lowQualityRef.current ? 'audiolow' : 'audio';
      const targetStreamUrl = `/api/stream?videoId=${encodeURIComponent(nextVideoId)}&kind=${desiredKind}`;
      const sameHtmlSourceLoaded =
        !isNewTrack &&
        !webAudioControllerRef.current &&
        activeAudioKindRef.current === desiredKind &&
        Boolean(audio.getAttribute('src'));

      activeAudioKindRef.current = desiredKind;

      const useWebAudio = shouldUseWebAudioFmp4(
        eqSettingsRef.current,
        getLiveEqState().contextState === 'unavailable'
      );

      if (useWebAudio) {
        startWebAudioPlayer(audio, nextVideoId, desiredKind, autoPlay, startSec, mySeq);
      } else {
        if (webAudioControllerRef.current) {
          webAudioControllerRef.current.destroy();
          webAudioControllerRef.current = null;
          setUsesWebAudioEngine(false);
        }

        // Pre-attach Web Audio EQ before audio.play() starts on non-WebKit browsers when EQ is enabled
        // (or already adjusted/attached) so hardware offload never bypasses the filter graph.
        const shouldAttachNow =
          !isAppleWebKitEnvironment() &&
          ((eqSettingsRef.current.enabled && autoPlay) ||
            hasActiveEqAdjustment(eqSettingsRef.current) ||
            getLiveEqState().attached);

        if (shouldAttachNow) {
          const ctx = ensureLiveEqGraph(audio, eqSettingsRef.current, autoPlay);
          if (!ctx && hasActiveEqAdjustment(eqSettingsRef.current)) {
            startWebAudioPlayer(audio, nextVideoId, desiredKind, autoPlay, startSec, mySeq);
            return;
          }
        }

        const startNativeFallback = (seekTarget: number) => {
          if (mySeq !== requestSeqRef.current) return;
          if (mseControllerRef.current) {
            mseControllerRef.current.destroy();
            mseControllerRef.current = null;
          }
          usingMseRef.current = false;
          audio.disableRemotePlayback = false;
          pendingSeekSecRef.current = seekTarget > 0 ? seekTarget : null;
          const applySrc = (srcUrl: string) => {
            if (mySeq !== requestSeqRef.current) return;
            audio.src = srcUrl;
            audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
            audio.playbackRate = rateRef.current;
            if (shouldAutoPlayRef.current) {
              audio.play().catch((err: unknown) => {
                if (err && typeof err === 'object') {
                  const name = (err as { name?: string }).name;
                  if (name === 'AbortError') return;
                  if (name === 'NotAllowedError') {
                    setBuffering(false);
                    onPlayingChangeRef.current(false);
                    return;
                  }
                }
                setBuffering(false);
              });
            }
          };
          if (hasOfflineAudio(nextVideoId)) {
            void getOfflineAudioRecord(nextVideoId).then((rec) => {
              if (mySeq !== requestSeqRef.current) return;
              if (rec) {
                const objUrl = URL.createObjectURL(rec.blob);
                offlineBlobUrlRef.current = objUrl;
                applySrc(objUrl);
                return;
              }
              applySrc(targetStreamUrl);
            });
            return;
          }
          applySrc(targetStreamUrl);
        };

        if (!sameHtmlSourceLoaded) {
          if (mseControllerRef.current) {
            mseControllerRef.current.destroy();
            mseControllerRef.current = null;
          }
          usingMseRef.current = false;
          setBuffering(true);
          pendingSeekSecRef.current = startSec > 0 ? startSec : null;
          lastPositionRef.current = startSec;

          if (isMseAudioSupported()) {
            usingMseRef.current = true;
            mseControllerRef.current = createMseAudioController({
              audio,
              videoId: nextVideoId,
              kind: desiredKind,
              initialStartSec: startSec,
              onDurationKnown: (dur) => {
                if (mySeq !== requestSeqRef.current) return;
                if (dur > 0 && Number.isFinite(dur)) {
                  trackDurationRef.current = dur;
                  onTimeUpdateRef.current(lastPositionRef.current, dur);
                }
              },
              onReadyToPlay: () => {
                if (mySeq !== requestSeqRef.current) return;
                if (shouldAutoPlayRef.current && audio.paused) {
                  audio.play().catch((err: unknown) => {
                    if (err && typeof err === 'object') {
                      const name = (err as { name?: string }).name;
                      if (name === 'AbortError') return;
                      if (name === 'NotAllowedError') {
                        setBuffering(false);
                        onPlayingChangeRef.current(false);
                      }
                    }
                  });
                }
              },
              onFallback: () => {
                startNativeFallback(lastPositionRef.current);
              },
              onError: () => {
                if (mySeq !== requestSeqRef.current) return;
                startNativeFallback(lastPositionRef.current);
              },
            });
          } else {
            startNativeFallback(startSec);
          }
        } else if (
          startSec > 0 &&
          Math.abs(audio.currentTime - startSec) > 1.5 &&
          audio.readyState >= 1
        ) {
          audio.currentTime = startSec;
          mseControllerRef.current?.notifySeek(startSec);
        }

        audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
        audio.playbackRate = rateRef.current;

        if (autoPlay) {
          if (getLiveEqState().attached) {
            setLiveEqPlayingIntent(true);
            void resumeLiveEqContext();
          }
          audio.play().catch((err: unknown) => {
            if (err && typeof err === 'object') {
              const name = (err as { name?: string }).name;
              if (name === 'AbortError' || (usingMseRef.current && name === 'NotSupportedError')) {
                return;
              }
              if (name === 'NotAllowedError') {
                setBuffering(false);
                onPlayingChangeRef.current(false);
                return;
              }
            }
            if (!usingMseRef.current) {
              setBuffering(false);
            }
          });
        } else {
          setBuffering(false);
          setLiveEqPlayingIntent(false);
          audio.pause();
        }
      }

      if (
        trackDurationRef.current <= 0 &&
        !hasOfflineAudio(nextVideoId) &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        fetch(`/api/track-info?videoId=${encodeURIComponent(nextVideoId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((info: { found?: boolean; durationSec?: number } | null) => {
            if (mySeq !== requestSeqRef.current) return;
            if (info?.found && info.durationSec && info.durationSec > 0) {
              trackDurationRef.current = info.durationSec;
              onTimeUpdateRef.current(lastPositionRef.current, info.durationSec);
            }
          })
          .catch(() => {
            // Non-fatal
          });
      }
    },
    [startWebAudioPlayer, teardownControllers]
  );

  // Switch audio quality cleanly when low-bitrate mode toggles on an already-loaded track
  const prevLowQualityRef = useRef(lowQualityMode);
  useEffect(() => {
    const changed = prevLowQualityRef.current !== lowQualityMode;
    prevLowQualityRef.current = lowQualityMode;
    if (!changed || !videoId || loadedVideoRef.current !== videoId) return;
    loadAndPlay(videoId, shouldAutoPlayRef.current, Math.floor(lastPositionRef.current));
  }, [lowQualityMode, videoId, loadAndPlay]);

  const play = useCallback(() => {
    shouldAutoPlayRef.current = true;
    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.play();
      onPlayingChangeRef.current(true);
      return;
    }
    const audio = audioElRef.current;
    if (!audio) return;
    if (hasActiveEqAdjustment(eqSettingsRef.current) || getLiveEqState().attached) {
      ensureLiveEqGraph(audio, eqSettingsRef.current, true);
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
    }
    audio.play().catch((err: unknown) => {
      if (err && typeof err === 'object') {
        const name = (err as { name?: string }).name;
        if (name === 'AbortError') return;
        if (name === 'NotAllowedError') {
          onPlayingChangeRef.current(false);
        }
      }
    });
    onPlayingChangeRef.current(true);
  }, []);

  const pause = useCallback(() => {
    shouldAutoPlayRef.current = false;
    setLiveEqPlayingIntent(false);
    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.pause();
      onPlayingChangeRef.current(false);
      return;
    }
    const audio = audioElRef.current;
    if (audio) {
      audio.pause();
    }
    onPlayingChangeRef.current(false);
  }, []);

  const seekTo = useCallback((seconds: number) => {
    const dur = trackDurationRef.current;
    const rawTarget = Math.max(0, seconds);
    const target = dur > 0 ? Math.min(dur, rawTarget) : rawTarget;
    lastPositionRef.current = target;

    if (webAudioControllerRef.current) {
      webAudioControllerRef.current.seekTo(target);
      return;
    }

    const audio = audioElRef.current;
    if (!audio) return;
    const audioDur =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : dur;
    if (audio.readyState >= 1) {
      audio.currentTime = target;
      mseControllerRef.current?.notifySeek(target);
    } else {
      pendingSeekSecRef.current = target;
    }
    onTimeUpdateRef.current(target, audioDur || 0);
  }, []);

  const applyEqSettings = useCallback(
    (nextSettings: EqSettings) => {
      eqSettingsRef.current = nextSettings;
      if (webAudioControllerRef.current) {
        updateLiveEqSettings(nextSettings);
        if (shouldAutoPlayRef.current) {
          setLiveEqPlayingIntent(true);
          void resumeLiveEqContext();
        }
        return;
      }

      const audio = audioElRef.current;
      if (
        audio &&
        isDirectAudioActive &&
        isAppleWebKitEnvironment() &&
        hasActiveEqAdjustment(nextSettings) &&
        loadedVideoRef.current
      ) {
        const resumeAt = audio.currentTime || lastPositionRef.current;
        const vid = loadedVideoRef.current;
        const kind = activeAudioKindRef.current;
        const wantPlay = !audio.paused || shouldAutoPlayRef.current;
        requestSeqRef.current += 1;
        startWebAudioPlayer(audio, vid, kind, wantPlay, resumeAt, requestSeqRef.current);
        return;
      }

      if (audio && (hasActiveEqAdjustment(nextSettings) || getLiveEqState().attached)) {
        const wantActive = !audio.paused || shouldAutoPlayRef.current;
        const ctx = ensureLiveEqGraph(audio, nextSettings, wantActive);
        if (!ctx && isDirectAudioActive && hasActiveEqAdjustment(nextSettings) && loadedVideoRef.current) {
          const resumeAt = audio.currentTime || lastPositionRef.current;
          requestSeqRef.current += 1;
          startWebAudioPlayer(
            audio,
            loadedVideoRef.current,
            activeAudioKindRef.current,
            wantActive,
            resumeAt,
            requestSeqRef.current
          );
          return;
        }
        if (wantActive) {
          setLiveEqPlayingIntent(true);
          void resumeLiveEqContext();
        }
      } else {
        updateLiveEqSettings(nextSettings);
      }
    },
    [isDirectAudioActive, startWebAudioPlayer]
  );

  const resumeEq = useCallback(() => {
    if (webAudioControllerRef.current) {
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
      return;
    }
    const audio = audioElRef.current;
    if (audio && !isAppleWebKitEnvironment()) {
      ensureLiveEqGraph(audio, eqSettingsRef.current, true);
    }
    setLiveEqPlayingIntent(true);
    void resumeLiveEqContext();
  }, []);

  const bufferedEndSec =
    bufferedRanges.length > 0 ? bufferedRanges[bufferedRanges.length - 1].end : 0;

  return {
    ready: true,
    buffering,
    bufferedRanges,
    bufferedEndSec,
    eqRuntimeState,
    activeEmbedUrl: null as string | null,
    isDirectAudioActive,
    usesWebAudioEngine,
    loadAndPlay,
    prefetchTrack,
    play,
    pause,
    seekTo,
    applyEqSettings,
    resumeEq,
  };
}
