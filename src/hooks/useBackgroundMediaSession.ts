import { useEffect, useRef } from 'react';
import type { Track } from '../types/music';

interface UseBackgroundMediaSessionOptions {
  track: Track | null;
  isPlaying: boolean;
  isDirectAudioActive: boolean;
  currentTimeSec: number;
  durationSec: number;
  playbackRate: number;
  backgroundPlay: boolean;
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
}

/**
 * Generates a tiny valid silent PCM WAV Blob URL (0.5s, 8kHz mono) so iOS Safari
 * keeps an active audio session & displays Lock Screen / Control Center controls.
 */
function createSilentWavBlobUrl(): string {
  const sampleRate = 8000;
  const numSamples = 4000;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

export function useBackgroundMediaSession({
  track,
  isPlaying,
  isDirectAudioActive,
  currentTimeSec,
  durationSec,
  playbackRate,
  backgroundPlay,
  onPlay,
  onPause,
  onPrev,
  onNext,
  onSeek,
}: UseBackgroundMediaSessionOptions) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const wavUrlRef = useRef<string | null>(null);

  const handlersRef = useRef({ onPlay, onPause, onPrev, onNext, onSeek });
  handlersRef.current = { onPlay, onPause, onPrev, onNext, onSeek };

  const stateRef = useRef({ currentTimeSec, durationSec, isPlaying, backgroundPlay, isDirectAudioActive });
  stateRef.current = { currentTimeSec, durationSec, isPlaying, backgroundPlay, isDirectAudioActive };

  // Initialize hidden playsInline silent audio anchor for iPhone/iOS background audio session
  useEffect(() => {
    const audio = document.createElement('audio');
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0.01;
    audio.style.display = 'none';

    const wavUrl = createSilentWavBlobUrl();
    wavUrlRef.current = wavUrl;
    audio.src = wavUrl;
    document.body.appendChild(audio);
    audioElRef.current = audio;

    return () => {
      audio.pause();
      audio.src = '';
      audio.remove();
      audioElRef.current = null;
      if (wavUrlRef.current) {
        URL.revokeObjectURL(wavUrlRef.current);
        wavUrlRef.current = null;
      }
    };
  }, []);

  // Sync silent anchor ONLY when using cross-origin iframe playback without direct <audio>
  useEffect(() => {
    const audio = audioElRef.current;
    if (!audio) return;
    if (backgroundPlay && isPlaying && track && !isDirectAudioActive) {
      audio.play().catch(() => {
        // Autoplay policy may reject before first gesture; safe to ignore
      });
    } else {
      audio.pause();
    }
  }, [backgroundPlay, isPlaying, track, isDirectAudioActive]);

  // Keep Media Session metadata & controls updated for iOS Lock Screen / Android / Desktop
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    if (!track) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const artworkUrl = track.thumbnail
      ? track.thumbnail.startsWith('http')
        ? track.thumbnail
        : `${window.location.origin}${track.thumbnail}`
      : undefined;

    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Hibiki',
      artwork: artworkUrl
        ? [
            { src: artworkUrl, sizes: '256x256', type: 'image/jpeg' },
            { src: artworkUrl, sizes: '512x512', type: 'image/jpeg' },
          ]
        : [],
    });
  }, [track]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = track ? (isPlaying ? 'playing' : 'paused') : 'none';
  }, [track, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const actions: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => handlersRef.current.onPlay()],
      ['pause', () => handlersRef.current.onPause()],
      ['previoustrack', () => handlersRef.current.onPrev()],
      ['nexttrack', () => handlersRef.current.onNext()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') {
            handlersRef.current.onSeek(details.seekTime);
          }
        },
      ],
      [
        'seekbackward',
        (details) => {
          const offset = details.seekOffset || 10;
          handlersRef.current.onSeek(Math.max(0, stateRef.current.currentTimeSec - offset));
        },
      ],
      [
        'seekforward',
        (details) => {
          const offset = details.seekOffset || 10;
          const max = stateRef.current.durationSec || stateRef.current.currentTimeSec + offset;
          handlersRef.current.onSeek(Math.min(max, stateRef.current.currentTimeSec + offset));
        },
      ],
    ];

    for (const [action, handler] of actions) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported actions
      }
    }

    return () => {
      for (const [action] of actions) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const lastPositionSyncRef = useRef<{
    trackId: string | null;
    isPlaying: boolean;
    duration: number;
    playbackRate: number;
    position: number;
    syncedAtMs: number;
  }>({
    trackId: null,
    isPlaying: false,
    duration: 0,
    playbackRate: 1,
    position: 0,
    syncedAtMs: 0,
  });

  // Update Lock Screen scrubber position only on discrete state changes or drift > 2s
  // (avoids 4Hz MediaSession IPC spam on iOS Safari alongside the silent WAV anchor)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!track || track.isLive || typeof ms.setPositionState !== 'function') return;
    const effectiveDur = durationSec > 0 ? durationSec : track.durationSec || 0;
    if (effectiveDur <= 0) return;

    const clampedPos = Math.min(effectiveDur, Math.max(0, currentTimeSec));
    const safeRate = Math.max(0.25, playbackRate);
    const prev = lastPositionSyncRef.current;
    const now = Date.now();
    const elapsedSec = prev.isPlaying ? ((now - prev.syncedAtMs) / 1000) * prev.playbackRate : 0;
    const expectedPos = prev.position + elapsedSec;
    const drift = Math.abs(clampedPos - expectedPos);

    const needsSync =
      prev.trackId !== track.id ||
      prev.isPlaying !== isPlaying ||
      Math.abs(prev.duration - effectiveDur) > 0.5 ||
      Math.abs(prev.playbackRate - safeRate) > 0.01 ||
      drift > 2.0;

    if (!needsSync) return;

    try {
      ms.setPositionState({
        duration: effectiveDur,
        playbackRate: safeRate,
        position: clampedPos,
      });
      lastPositionSyncRef.current = {
        trackId: track.id,
        isPlaying,
        duration: effectiveDur,
        playbackRate: safeRate,
        position: clampedPos,
        syncedAtMs: now,
      };
    } catch {
      // Ignore position errors when switching tracks
    }
  }, [track, isPlaying, currentTimeSec, durationSec, playbackRate]);

  // Visibility guard: keep audio session alive / re-assert when iOS switches visibility
  useEffect(() => {
    if (!backgroundPlay) return;
    const handleVisibility = () => {
      const audio = audioElRef.current;
      if (stateRef.current.isPlaying) {
        if ('mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
        if (audio && !stateRef.current.isDirectAudioActive) {
          audio.play().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handleVisibility);
    };
  }, [backgroundPlay]);
}
