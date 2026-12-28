import { useEffect, useRef, useState, useCallback } from 'react';
import type { EqSettings } from '../types/music';
import { hasActiveEqAdjustment } from '../utils/equalizer';
import {
  ensureLiveEqGraph,
  getLiveEqState,
  resumeLiveEqContext,
  setLiveEqPlayingIntent,
  updateLiveEqSettings,
} from '../utils/webAudioEq';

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

  const requestSeqRef = useRef(0);
  const loadedVideoRef = useRef<string | null>(null);
  const activeAudioKindRef = useRef<'audio' | 'audiolow'>('audio');
  const shouldAutoPlayRef = useRef(false);
  const lastPositionRef = useRef(0);
  const pendingSeekSecRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);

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
    audio.preload = 'auto';
    audio.style.display = 'none';
    audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
    audio.playbackRate = rateRef.current;

    const handleLoadedMetadata = () => {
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
      onTimeUpdateRef.current(audio.currentTime || 0, dur || 0);
    };

    const handleTimeUpdate = () => {
      const cur = audio.currentTime || 0;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : trackDurationRef.current;
      lastPositionRef.current = cur;
      onTimeUpdateRef.current(cur, dur || 0);
    };

    const handleWaiting = () => {
      if (!audio.getAttribute('src')) return;
      setBuffering(true);
    };

    const handlePlaying = () => {
      retryCountRef.current = 0;
      setBuffering(false);
      setIsDirectAudioActive(true);
      onPlayingChangeRef.current(true);
      onErrorMessageRef.current(null);
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
    };

    const handlePause = () => {
      if (audio.ended) return;
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
    };

    const handleEnded = () => {
      setBuffering(false);
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
      onEndedRef.current();
    };

    const handleError = () => {
      const vid = loadedVideoRef.current;
      if (!vid || !audio.getAttribute('src')) return;

      // Single silent retry in case upstream refreshed URL
      if (retryCountRef.current < 1) {
        retryCountRef.current += 1;
        const desiredKind = lowQualityRef.current ? 'audiolow' : 'audio';
        const resumeAt = Math.floor(lastPositionRef.current);
        pendingSeekSecRef.current = resumeAt > 0 ? resumeAt : null;
        audio.src = `/api/stream?videoId=${encodeURIComponent(vid)}&kind=${desiredKind}&retry=1`;
        audio.load();
        if (shouldAutoPlayRef.current) {
          audio.play().catch(() => {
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
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.pause();
      audio.removeAttribute('src');
      audio.remove();
      audioElRef.current = null;
    };
  }, []);

  // Sync live Web Audio 5-band EQ settings
  useEffect(() => {
    const audio = audioElRef.current;
    if (audio && isDirectAudioActive && hasActiveEqAdjustment(eqSettings)) {
      ensureLiveEqGraph(audio, eqSettings);
    }
    updateLiveEqSettings(eqSettings);
  }, [eqSettings, isDirectAudioActive]);

  // Sync volume & mute
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.volume = muted ? 0 : Math.max(0, Math.min(1, volume / 100));
    }
  }, [volume, muted]);

  // Sync playback rate
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const loadAndPlay = useCallback(
    (nextVideoId: string, autoPlay = true, startSec = 0) => {
      const audio = audioElRef.current;
      if (!audio) return;

      requestSeqRef.current += 1;
      const mySeq = requestSeqRef.current;

      const isNewTrack = loadedVideoRef.current !== nextVideoId;
      loadedVideoRef.current = nextVideoId;
      shouldAutoPlayRef.current = autoPlay;
      retryCountRef.current = 0;

      if (isNewTrack) {
        lastPositionRef.current = startSec;
      }

      if (isLiveRef.current) {
        setBuffering(false);
        setIsDirectAudioActive(false);
        onPlayingChangeRef.current(false);
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        onErrorMessageRef.current(
          'ライブ配信はDirect音声専用モードでは非対応です。通常楽曲を選択してください。'
        );
        return;
      }

      onErrorMessageRef.current(null);
      setIsDirectAudioActive(true);

      const desiredKind = lowQualityRef.current ? 'audiolow' : 'audio';
      const targetStreamUrl = `/api/stream?videoId=${encodeURIComponent(nextVideoId)}&kind=${desiredKind}`;
      const sameSourceLoaded =
        activeAudioKindRef.current === desiredKind &&
        audio.getAttribute('src') === targetStreamUrl;

      activeAudioKindRef.current = desiredKind;

      if (hasActiveEqAdjustment(eqSettingsRef.current) || getLiveEqState().attached) {
        ensureLiveEqGraph(audio, eqSettingsRef.current);
      }

      if (!sameSourceLoaded) {
        setBuffering(true);
        pendingSeekSecRef.current = startSec > 0 ? startSec : null;
        lastPositionRef.current = startSec;
        audio.src = targetStreamUrl;
        audio.load();
      } else if (
        startSec > 0 &&
        Math.abs(audio.currentTime - startSec) > 1.5 &&
        audio.readyState >= 1
      ) {
        audio.currentTime = startSec;
      }

      audio.volume = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current / 100));
      audio.playbackRate = rateRef.current;

      if (autoPlay) {
        if (getLiveEqState().attached) {
          setLiveEqPlayingIntent(true);
          void resumeLiveEqContext();
        }
        audio.play().catch((err: unknown) => {
          setBuffering(false);
          if (err && typeof err === 'object' && (err as { name?: string }).name === 'NotAllowedError') {
            onPlayingChangeRef.current(false);
          }
        });
      } else {
        setBuffering(false);
        setLiveEqPlayingIntent(false);
        audio.pause();
      }

      // Hydrate accurate duration from /api/track-info if trackDuration is missing
      if (trackDurationRef.current <= 0) {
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
    []
  );

  // Switch audio quality cleanly when 144p / low-bitrate mode toggles on an already-loaded track
  const prevLowQualityRef = useRef(lowQualityMode);
  useEffect(() => {
    const changed = prevLowQualityRef.current !== lowQualityMode;
    prevLowQualityRef.current = lowQualityMode;
    if (!changed || !videoId || loadedVideoRef.current !== videoId) return;
    loadAndPlay(videoId, shouldAutoPlayRef.current, Math.floor(lastPositionRef.current));
  }, [lowQualityMode, videoId, loadAndPlay]);

  const play = useCallback(() => {
    const audio = audioElRef.current;
    if (!audio) return;
    shouldAutoPlayRef.current = true;
    if (hasActiveEqAdjustment(eqSettingsRef.current) || getLiveEqState().attached) {
      ensureLiveEqGraph(audio, eqSettingsRef.current);
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
    }
    audio.play().catch((err: unknown) => {
      if (err && typeof err === 'object' && (err as { name?: string }).name === 'NotAllowedError') {
        onPlayingChangeRef.current(false);
      }
    });
    onPlayingChangeRef.current(true);
  }, []);

  const pause = useCallback(() => {
    const audio = audioElRef.current;
    shouldAutoPlayRef.current = false;
    setLiveEqPlayingIntent(false);
    if (audio) {
      audio.pause();
    }
    onPlayingChangeRef.current(false);
  }, []);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioElRef.current;
    if (!audio) return;
    const dur = trackDurationRef.current;
    const rawTarget = Math.max(0, seconds);
    const target = dur > 0 ? Math.min(dur, rawTarget) : rawTarget;
    lastPositionRef.current = target;

    const audioDur =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : dur;
    if (audio.readyState >= 1) {
      audio.currentTime = target;
    } else {
      pendingSeekSecRef.current = target;
    }
    onTimeUpdateRef.current(target, audioDur || 0);
  }, []);

  return {
    ready: true,
    buffering,
    activeEmbedUrl: null as string | null,
    isDirectAudioActive,
    loadAndPlay,
    play,
    pause,
    seekTo,
  };
}
