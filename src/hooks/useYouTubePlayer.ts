import { useEffect, useRef, useState, useCallback } from 'react';
import type { EmbedMode, EqSettings, PlaybackMode } from '../types/music';
import {
  buildEducationSandboxPolicy,
  buildEducationUrlAtTime,
  createYoutubeEducationEmbedUrl,
  createYoutubeNocookieEmbedUrl,
  EDUCATION_SHEET_ID,
  EDUCATION_SHEET_NAME,
  parseGoogleVisualizationResponse,
  shouldUseNativeStream,
  validateGasProxyUrl,
  validateSafeEmbedUrl,
} from '../utils/musicUtils';
import { hasActiveEqAdjustment } from '../utils/equalizer';
import {
  ensureLiveEqGraph,
  getLiveEqState,
  resumeLiveEqContext,
  setLiveEqPlayingIntent,
  updateLiveEqSettings,
} from '../utils/webAudioEq';

interface YTPlayer {
  loadVideoById: (options: { videoId: string; startSeconds?: number } | string) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  setPlaybackQualityRange?: (min: string, max: string) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayer }) => void;
        onStateChange?: (event: { data: number; target: YTPlayer }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;
let clientEduParamCache: { parameterText: string; cachedAt: number } | null = null;
const EDU_CLIENT_CACHE_MS = 30 * 60 * 1000;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube API load timeout'));
    }, 8000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof prevReady === 'function') prevReady();
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube API missing Player constructor'));
      }
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('YouTube API script failed to load'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export async function fetchEducationParameterText(forceRefresh = false): Promise<{
  parameterText: string;
  cachedAt: number;
}> {
  const now = Date.now();
  if (!forceRefresh && clientEduParamCache && now - clientEduParamCache.cachedAt < EDU_CLIENT_CACHE_MS) {
    return clientEduParamCache;
  }

  try {
    const res = await fetch(`/api/education-params${forceRefresh ? '?refresh=1' : ''}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as { parameterText?: unknown; cachedAt?: number };
      if (typeof data.parameterText === 'string' && data.parameterText.trim()) {
        clientEduParamCache = {
          parameterText: data.parameterText,
          cachedAt: typeof data.cachedAt === 'number' ? data.cachedAt : now,
        };
        return clientEduParamCache;
      }
    }
  } catch {
    // Fall back to direct browser Spreadsheet fetch
  }

  const query = new URLSearchParams({
    tqx: 'out:json',
    sheet: EDUCATION_SHEET_NAME,
    range: 'A1:A2',
    headers: '0',
  });
  const directRes = await fetch(
    `https://docs.google.com/spreadsheets/d/${EDUCATION_SHEET_ID}/gviz/tq?${query.toString()}`,
    {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'text/plain' },
    }
  );
  if (!directRes.ok) {
    throw new Error(`Spreadsheetの取得に失敗しました (${directRes.status})`);
  }
  const parsed = parseGoogleVisualizationResponse(await directRes.text());
  const parameterText = parsed?.table?.rows?.[0]?.c?.[0]?.v;
  if (parsed?.status === 'error' || typeof parameterText !== 'string' || !parameterText.trim()) {
    throw new Error('SpreadsheetのA1にYouTube Educationパラメータが見つかりません');
  }
  clientEduParamCache = { parameterText, cachedAt: now };
  return clientEduParamCache;
}

async function resolveEducationEmbedUrl(videoId: string, gasProxyUrl: string): Promise<string> {
  try {
    const { parameterText } = await fetchEducationParameterText(false);
    const url = createYoutubeEducationEmbedUrl(videoId, parameterText);
    const safe = validateSafeEmbedUrl(url, 'www.youtubeeducation.com');
    if (!safe) throw new Error('生成されたEducation URLが無効です');
    return safe;
  } catch (sheetErr) {
    const safeGas = validateGasProxyUrl(gasProxyUrl);
    if (!safeGas) {
      throw sheetErr instanceof Error ? sheetErr : new Error('YouTube Education URLを生成できませんでした');
    }

    const gasUrl = new URL(safeGas);
    gasUrl.searchParams.set('action', 'education');
    gasUrl.searchParams.set('videoId', videoId);
    const res = await fetch(gasUrl.toString(), {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`GASプロキシからEducation URLを取得できませんでした (${res.status})`);
    }
    const raw = await res.text();
    let candidate = '';
    try {
      const json = JSON.parse(raw) as unknown;
      if (typeof json === 'string') candidate = json;
      else if (json && typeof json === 'object' && typeof (json as Record<string, unknown>).url === 'string') {
        candidate = String((json as Record<string, unknown>).url);
      }
    } catch {
      candidate = raw;
    }
    const safe = validateSafeEmbedUrl(candidate, 'www.youtubeeducation.com');
    if (!safe) {
      throw new Error('GASプロキシから有効なyoutubeeducation.com URLが返されませんでした');
    }
    return safe;
  }
}

export interface UseYouTubePlayerOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoId: string | null;
  trackDurationSec: number;
  isLive?: boolean;
  embedMode: EmbedMode;
  playbackMode?: PlaybackMode;
  gasProxyUrl: string;
  lowQualityMode: boolean;
  preventEduFullscreen: boolean;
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
  containerRef,
  videoId,
  trackDurationSec,
  isLive = false,
  embedMode,
  playbackMode = 'audio',
  gasProxyUrl,
  lowQualityMode,
  preventEduFullscreen,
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
  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const directIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [ytReady, setYtReady] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [activeEmbedUrl, setActiveEmbedUrl] = useState<string | null>(null);
  const [isDirectAudioActive, setIsDirectAudioActive] = useState(false);
  const [fallbackRevision, setFallbackRevision] = useState(0);

  const requestSeqRef = useRef(0);
  const loadedVideoRef = useRef<string | null>(null);
  const shouldAutoPlayRef = useRef(false);
  const lastPositionRef = useRef(0);
  const pendingSeekSecRef = useRef<number | null>(null);
  const nativeFallbackIdsRef = useRef<Set<string>>(new Set());
  const usingNativeRef = useRef(false);
  const activeNativeVideoIdRef = useRef<string | null>(null);
  const activeNativeAudioKindRef = useRef<'audio' | 'audiolow'>('audio');

  const eduSavedUrlRef = useRef<string | null>(null);
  const eduPlayingRef = useRef(false);
  const eduElapsedRef = useRef(0);
  const eduEndedTriggeredRef = useRef(false);
  const eduSeekTimerRef = useRef<number | null>(null);
  const nocookieReadyRef = useRef(false);
  const nocookieQueueRef = useRef<Array<{ func: string; args: unknown[] }>>([]);
  const pollTimerRef = useRef<number | null>(null);
  const timeoutTimerRef = useRef<number | null>(null);

  const onEndedRef = useRef(onEnded);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onErrorMessageRef = useRef(onErrorMessage);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const rateRef = useRef(playbackRate);
  const embedModeRef = useRef(embedMode);
  const playbackModeRef = useRef(playbackMode);
  const gasProxyRef = useRef(gasProxyUrl);
  const lowQualityRef = useRef(lowQualityMode);
  const preventEduFullscreenRef = useRef(preventEduFullscreen);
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
  embedModeRef.current = embedMode;
  playbackModeRef.current = playbackMode;
  gasProxyRef.current = gasProxyUrl;
  lowQualityRef.current = lowQualityMode;
  preventEduFullscreenRef.current = preventEduFullscreen;
  trackDurationRef.current = trackDurationSec;
  isLiveRef.current = isLive;
  eqSettingsRef.current = eqSettings;

  const isStreamFallbackBlocked = Boolean(videoId && nativeFallbackIdsRef.current.has(videoId));
  const preferNative =
    Boolean(videoId) &&
    !isStreamFallbackBlocked &&
    shouldUseNativeStream(embedMode, playbackMode, lowQualityMode, isLive);

  const effectiveIframeEngine: 'education' | 'nocookie' | 'youtube' =
    embedMode === 'direct' ? 'education' : embedMode;

  const applyEducationFullscreenPolicy = useCallback(
    (iframe: HTMLIFrameElement, blockFullscreen: boolean) => {
      const sandboxPolicy = buildEducationSandboxPolicy(blockFullscreen);
      if (sandboxPolicy) {
        iframe.setAttribute('sandbox', sandboxPolicy);
        iframe.allowFullscreen = false;
        iframe.removeAttribute('allowfullscreen');
        iframe.allow = 'autoplay; encrypted-media';
        iframe.setAttribute('playsinline', '1');
        iframe.setAttribute('webkit-playsinline', '1');
      } else {
        iframe.removeAttribute('sandbox');
        iframe.allowFullscreen = true;
        iframe.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
      }
    },
    []
  );

  const sendNocookieCommand = useCallback((func: string, args: unknown[] = []) => {
    const iframe = directIframeRef.current;
    if (!iframe || !iframe.contentWindow) return;
    if (!nocookieReadyRef.current) {
      nocookieQueueRef.current.push({ func, args });
      return;
    }
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args,
          id: 1,
          channel: 'widget',
        }),
        'https://www.youtube-nocookie.com'
      );
    } catch {
      // Ignore
    }
  }, []);

  const stopNativeAudioElement = useCallback(() => {
    const audio = audioElRef.current;
    usingNativeRef.current = false;
    activeNativeVideoIdRef.current = null;
    setLiveEqPlayingIntent(false);
    setIsDirectAudioActive(false);
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }, []);

  const cleanupIframeEngines = useCallback(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      window.clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (eduSeekTimerRef.current) {
      window.clearTimeout(eduSeekTimerRef.current);
      eduSeekTimerRef.current = null;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
    }
    if (directIframeRef.current) {
      directIframeRef.current.src = 'about:blank';
      directIframeRef.current.remove();
      directIframeRef.current = null;
    }
    setYtReady(false);
    nocookieReadyRef.current = false;
    nocookieQueueRef.current = [];
    eduSavedUrlRef.current = null;
    eduPlayingRef.current = false;
    eduEndedTriggeredRef.current = false;
    setActiveEmbedUrl(null);
  }, []);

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
      if (!usingNativeRef.current) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : trackDurationRef.current;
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
      if (!usingNativeRef.current) return;
      const cur = audio.currentTime || 0;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : trackDurationRef.current;
      lastPositionRef.current = cur;
      onTimeUpdateRef.current(cur, dur || 0);
    };

    const handleWaiting = () => {
      if (!usingNativeRef.current) return;
      setBuffering(true);
    };

    const handlePlaying = () => {
      if (!usingNativeRef.current) return;
      setBuffering(false);
      onPlayingChangeRef.current(true);
      onErrorMessageRef.current(null);
      setLiveEqPlayingIntent(true);
      void resumeLiveEqContext();
    };

    const handlePause = () => {
      if (!usingNativeRef.current || audio.ended) return;
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
    };

    const handleEnded = () => {
      if (!usingNativeRef.current) return;
      setBuffering(false);
      setLiveEqPlayingIntent(false);
      onPlayingChangeRef.current(false);
      onEndedRef.current();
    };

    const handleError = () => {
      if (!usingNativeRef.current || !audio.getAttribute('src')) return;
      const failedVid = activeNativeVideoIdRef.current;
      setBuffering(false);
      setLiveEqPlayingIntent(false);
      if (failedVid && !nativeFallbackIdsRef.current.has(failedVid)) {
        nativeFallbackIdsRef.current.add(failedVid);
        usingNativeRef.current = false;
        setIsDirectAudioActive(false);
        setFallbackRevision((r) => r + 1);
      } else {
        onPlayingChangeRef.current(false);
        onErrorMessageRef.current('音声ストリームの読み込みに失敗しました。EducationまたはNo-Cookieをお試しください。');
      }
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', () => {
      if (usingNativeRef.current) setBuffering(false);
    });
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

  // Keep Web Audio EQ parameters synchronized live while music plays (attach DSP lazily on non-flat EQ)
  useEffect(() => {
    if (
      hasActiveEqAdjustment(eqSettings) &&
      usingNativeRef.current &&
      audioElRef.current &&
      !getLiveEqState().attached
    ) {
      ensureLiveEqGraph(audioElRef.current, eqSettings);
      if (!audioElRef.current.paused) {
        setLiveEqPlayingIntent(true);
        void resumeLiveEqContext();
      }
    } else {
      updateLiveEqSettings(eqSettings);
    }
  }, [eqSettings]);

  const startEducationTicker = useCallback(() => {
    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    eduEndedTriggeredRef.current = false;
    pollTimerRef.current = window.setInterval(() => {
      if (!eduPlayingRef.current || preferNative || effectiveIframeEngine !== 'education') return;
      const dur = trackDurationRef.current;
      eduElapsedRef.current += 0.25 * rateRef.current;
      lastPositionRef.current = eduElapsedRef.current;
      if (dur > 0 && !isLiveRef.current && eduElapsedRef.current >= dur) {
        eduElapsedRef.current = dur;
        onTimeUpdateRef.current(dur, dur);
        if (!eduEndedTriggeredRef.current) {
          eduEndedTriggeredRef.current = true;
          eduPlayingRef.current = false;
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          onEndedRef.current();
        }
        return;
      }
      onTimeUpdateRef.current(eduElapsedRef.current, dur);
    }, 250);
  }, [preferNative, effectiveIframeEngine]);

  const startNativePlayback = useCallback(
    (vid: string, autoPlay: boolean, startSec: number) => {
      const audio = audioElRef.current;
      if (!audio) return;

      cleanupIframeEngines();
      usingNativeRef.current = true;
      setIsDirectAudioActive(true);
      onErrorMessageRef.current(null);

      const desiredKind = lowQualityRef.current ? 'audiolow' : 'audio';
      const targetStreamUrl = `/api/stream?videoId=${encodeURIComponent(vid)}&kind=${desiredKind}`;
      const sameSourceLoaded =
        activeNativeVideoIdRef.current === vid &&
        activeNativeAudioKindRef.current === desiredKind &&
        audio.getAttribute('src') === targetStreamUrl;

      activeNativeVideoIdRef.current = vid;
      activeNativeAudioKindRef.current = desiredKind;

      if (hasActiveEqAdjustment(eqSettingsRef.current) || getLiveEqState().attached) {
        ensureLiveEqGraph(audio, eqSettingsRef.current);
      }

      if (!sameSourceLoaded) {
        setBuffering(true);
        pendingSeekSecRef.current = startSec > 0 ? startSec : null;
        lastPositionRef.current = startSec;
        audio.src = targetStreamUrl;
        audio.load();
      } else if (startSec > 0 && Math.abs(audio.currentTime - startSec) > 1.5 && audio.readyState >= 1) {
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
    },
    [cleanupIframeEngines]
  );

  // Initialize YouTube IFrame API when active mode is 'youtube' iframe
  useEffect(() => {
    let cancelled = false;
    const host = containerRef.current;
    if (!host || preferNative || effectiveIframeEngine !== 'youtube') {
      return;
    }

    stopNativeAudioElement();
    cleanupIframeEngines();
    host.innerHTML = '';

    const mountNode = document.createElement('div');
    mountNode.style.width = '100%';
    mountNode.style.height = '100%';
    host.appendChild(mountNode);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || preferNative || effectiveIframeEngine !== 'youtube') return;
        const player = new YT.Player(mountNode, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            ...(lowQualityRef.current ? { vq: 'tiny' } : {}),
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              ytPlayerRef.current = ev.target;
              ev.target.setVolume(volumeRef.current);
              if (mutedRef.current) ev.target.mute();
              else ev.target.unMute();
              ev.target.setPlaybackRate(rateRef.current);
              if (lowQualityRef.current) {
                ev.target.setPlaybackQuality?.('tiny');
                ev.target.setPlaybackQualityRange?.('tiny', 'tiny');
              }
              setYtReady(true);
              onErrorMessageRef.current(null);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const state = ev.data;
              if (lowQualityRef.current && (state === 1 || state === 3)) {
                ev.target.setPlaybackQuality?.('tiny');
                ev.target.setPlaybackQualityRange?.('tiny', 'tiny');
              }
              if (state === 1) {
                setBuffering(false);
                onPlayingChangeRef.current(true);
                onErrorMessageRef.current(null);
              } else if (state === 2) {
                setBuffering(false);
                onPlayingChangeRef.current(false);
              } else if (state === 3) {
                setBuffering(true);
              } else if (state === 0) {
                setBuffering(false);
                onPlayingChangeRef.current(false);
                onEndedRef.current();
              } else if (state === 5) {
                setBuffering(false);
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setBuffering(false);
              onPlayingChangeRef.current(false);
              if (ev.data === 101 || ev.data === 150) {
                onErrorMessageRef.current('通常埋め込みでは再生が制限されている楽曲です。');
              } else if (ev.data === 100) {
                onErrorMessageRef.current('この動画は現在利用できません。');
              } else {
                onErrorMessageRef.current('動画ストリームを読み込めませんでした。');
              }
            },
          },
        });
        ytPlayerRef.current = player;
      })
      .catch(() => {
        if (cancelled) return;
        onErrorMessageRef.current('YouTubeプレイヤーに接続できませんでした。EducationまたはNo-Cookieをお試しください。');
      });

    return () => {
      cancelled = true;
      cleanupIframeEngines();
    };
  }, [containerRef, preferNative, effectiveIframeEngine, cleanupIframeEngines, stopNativeAudioElement]);

  // Listen to postMessage events for nocookie AND optional passive sync frames from youtubeeducation
  useEffect(() => {
    if (preferNative || (effectiveIframeEngine !== 'nocookie' && effectiveIframeEngine !== 'education')) return;

    const handleMessage = (event: MessageEvent) => {
      if (effectiveIframeEngine === 'nocookie' && event.origin !== 'https://www.youtube-nocookie.com') return;
      if (effectiveIframeEngine === 'education' && event.origin !== 'https://www.youtubeeducation.com') return;
      if (!directIframeRef.current || event.source !== directIframeRef.current.contentWindow) return;

      let data: Record<string, unknown>;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;

      if (effectiveIframeEngine === 'nocookie' && !nocookieReadyRef.current) {
        nocookieReadyRef.current = true;
        sendNocookieCommand('setVolume', [volumeRef.current]);
        if (mutedRef.current) sendNocookieCommand('mute');
        else sendNocookieCommand('unMute');
        sendNocookieCommand('setPlaybackRate', [rateRef.current]);
        if (lowQualityRef.current) {
          sendNocookieCommand('setPlaybackQuality', ['tiny']);
          sendNocookieCommand('setPlaybackQualityRange', ['tiny', 'tiny']);
        }
        const queued = [...nocookieQueueRef.current];
        nocookieQueueRef.current = [];
        for (const cmd of queued) {
          sendNocookieCommand(cmd.func, cmd.args);
        }
      }

      const evt = data.event;
      const info = data.info as Record<string, unknown> | number | undefined;

      if (evt === 'initialDelivery' || evt === 'infoDelivery') {
        if (info && typeof info === 'object') {
          const cur = typeof info.currentTime === 'number' ? info.currentTime : undefined;
          const dur = typeof info.duration === 'number' ? info.duration : undefined;
          if (effectiveIframeEngine === 'education') {
            if (typeof dur === 'number' && dur > 0) trackDurationRef.current = dur;
            if (cur !== undefined) {
              eduElapsedRef.current = cur;
              lastPositionRef.current = cur;
              onTimeUpdateRef.current(cur, trackDurationRef.current || dur || 0);
            }
          } else if (cur !== undefined) {
            lastPositionRef.current = cur;
            onTimeUpdateRef.current(cur, dur || 0);
          }

          if (typeof info.playerState === 'number') {
            if (info.playerState === 1) {
              setBuffering(false);
              if (effectiveIframeEngine === 'education') eduPlayingRef.current = true;
              onPlayingChangeRef.current(true);
              onErrorMessageRef.current(null);
            } else if (info.playerState === 2) {
              setBuffering(false);
              if (effectiveIframeEngine === 'education') eduPlayingRef.current = false;
              onPlayingChangeRef.current(false);
            } else if (info.playerState === 3) {
              setBuffering(true);
            } else if (info.playerState === 0) {
              setBuffering(false);
              if (effectiveIframeEngine === 'education') {
                eduPlayingRef.current = false;
                if (eduEndedTriggeredRef.current) return;
                eduEndedTriggeredRef.current = true;
              }
              onPlayingChangeRef.current(false);
              onEndedRef.current();
            }
          }
        }
      } else if (evt === 'onStateChange' && typeof info === 'number') {
        if (info === 1) {
          setBuffering(false);
          if (effectiveIframeEngine === 'education') eduPlayingRef.current = true;
          onPlayingChangeRef.current(true);
          onErrorMessageRef.current(null);
        } else if (info === 2) {
          setBuffering(false);
          if (effectiveIframeEngine === 'education') eduPlayingRef.current = false;
          onPlayingChangeRef.current(false);
        } else if (info === 3) {
          setBuffering(true);
        } else if (info === 0) {
          setBuffering(false);
          if (effectiveIframeEngine === 'education') {
            eduPlayingRef.current = false;
            if (eduEndedTriggeredRef.current) return;
            eduEndedTriggeredRef.current = true;
          }
          onPlayingChangeRef.current(false);
          onEndedRef.current();
        }
      } else if (evt === 'onError' && typeof info === 'number') {
        setBuffering(false);
        onPlayingChangeRef.current(false);
        if (info === 101 || info === 150) {
          onErrorMessageRef.current(
            effectiveIframeEngine === 'nocookie'
              ? 'No-Cookieモードでは埋め込みが制限されている楽曲です。Educationをお試しください。'
              : 'YouTube Educationで埋め込みエラーが発生しました。'
          );
        } else if (info === 100) {
          onErrorMessageRef.current('この動画は現在利用できません。');
        } else {
          onErrorMessageRef.current('埋め込みプレーヤーでの再生に失敗しました。');
        }
      } else if (evt === 'readyToListen' && effectiveIframeEngine === 'nocookie') {
        directIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
          'https://www.youtube-nocookie.com'
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [preferNative, effectiveIframeEngine, sendNocookieCommand]);

  // Guard against accidental fullscreen when preventEduFullscreen is enabled
  useEffect(() => {
    if (!preferNative && effectiveIframeEngine === 'education' && directIframeRef.current) {
      applyEducationFullscreenPolicy(directIframeRef.current, preventEduFullscreen);
    }

    if (preferNative || effectiveIframeEngine !== 'education' || !preventEduFullscreen) return;

    const handleFullscreenGuard = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      const doc = document as Document & { webkitExitFullscreen?: () => void; webkitFullscreenElement?: Element };
      if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
        try {
          doc.webkitExitFullscreen();
        } catch {
          // Ignore
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenGuard);
    document.addEventListener('webkitfullscreenchange', handleFullscreenGuard);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenGuard);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenGuard);
    };
  }, [preferNative, effectiveIframeEngine, preventEduFullscreen, applyEducationFullscreenPolicy]);

  // Sync volume & mute across engines
  useEffect(() => {
    if (preferNative && audioElRef.current) {
      audioElRef.current.volume = muted ? 0 : Math.max(0, Math.min(1, volume / 100));
    } else if (!preferNative && effectiveIframeEngine === 'youtube' && ytReady && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(volume);
        if (muted || volume === 0) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // Ignore
      }
    } else if (!preferNative && effectiveIframeEngine === 'nocookie') {
      sendNocookieCommand('setVolume', [volume]);
      if (muted || volume === 0) sendNocookieCommand('mute');
      else sendNocookieCommand('unMute');
    }
  }, [preferNative, effectiveIframeEngine, ytReady, volume, muted, sendNocookieCommand]);

  // Sync playback rate across engines
  useEffect(() => {
    if (preferNative && audioElRef.current) {
      audioElRef.current.playbackRate = playbackRate;
    } else if (!preferNative && effectiveIframeEngine === 'youtube' && ytReady && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate(playbackRate);
      } catch {
        // Ignore
      }
    } else if (!preferNative && effectiveIframeEngine === 'nocookie') {
      sendNocookieCommand('setPlaybackRate', [playbackRate]);
    }
  }, [preferNative, effectiveIframeEngine, ytReady, playbackRate, sendNocookieCommand]);

  // Apply low-quality mode dynamically when toggled
  useEffect(() => {
    if (!lowQualityMode || preferNative) return;
    if (effectiveIframeEngine === 'youtube' && ytReady && ytPlayerRef.current) {
      ytPlayerRef.current.setPlaybackQuality?.('tiny');
      ytPlayerRef.current.setPlaybackQualityRange?.('tiny', 'tiny');
    } else if (effectiveIframeEngine === 'nocookie') {
      sendNocookieCommand('setPlaybackQuality', ['tiny']);
      sendNocookieCommand('setPlaybackQualityRange', ['tiny', 'tiny']);
    }
  }, [preferNative, effectiveIframeEngine, ytReady, lowQualityMode, sendNocookieCommand]);

  // Poll time for YouTube IFrame API mode
  useEffect(() => {
    if (preferNative || effectiveIframeEngine !== 'youtube' || !ytReady) return;
    const id = window.setInterval(() => {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        const cur = p.getCurrentTime();
        const dur = p.getDuration();
        if (Number.isFinite(cur) && Number.isFinite(dur)) {
          lastPositionRef.current = cur;
          onTimeUpdateRef.current(cur, dur);
        }
      } catch {
        // Ignore
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [preferNative, effectiveIframeEngine, ytReady]);

  const mountNocookieIframe = useCallback(
    (nextVideoId: string, autoPlay: boolean, seq: number, startSec = 0) => {
      const host = containerRef.current;
      if (!host) return;
      stopNativeAudioElement();
      cleanupIframeEngines();
      host.innerHTML = '';

      const rawUrl = createYoutubeNocookieEmbedUrl(
        nextVideoId,
        window.location.origin,
        window.location.href,
        autoPlay,
        lowQualityRef.current
      );
      const safeUrl = validateSafeEmbedUrl(
        startSec > 0 ? `${rawUrl}&start=${Math.floor(startSec)}` : rawUrl,
        'www.youtube-nocookie.com'
      );
      if (!safeUrl) {
        onErrorMessageRef.current('YouTube No-Cookie URLの検証に失敗しました。');
        return;
      }

      setBuffering(true);
      onErrorMessageRef.current(null);
      setActiveEmbedUrl(safeUrl);

      const iframe = document.createElement('iframe');
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.border = '0';
      iframe.allowFullscreen = true;
      iframe.allow = 'autoplay; clipboard-write; encrypted-media; picture-in-picture';
      iframe.setAttribute('playsinline', '1');
      iframe.setAttribute('webkit-playsinline', '1');
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.title = 'YouTube No-Cookie プレーヤー';
      iframe.src = safeUrl;

      timeoutTimerRef.current = window.setTimeout(() => {
        if (seq !== requestSeqRef.current) return;
        setBuffering(false);
        onErrorMessageRef.current('youtube-nocookie.com からの応答がありません。DirectまたはEducationをお試しください。');
      }, 7000);

      iframe.onload = () => {
        if (seq !== requestSeqRef.current) return;
        if (timeoutTimerRef.current) {
          window.clearTimeout(timeoutTimerRef.current);
          timeoutTimerRef.current = null;
        }
        setBuffering(false);
        if (autoPlay) onPlayingChangeRef.current(true);

        const pingListening = () => {
          if (!iframe.contentWindow) return;
          iframe.contentWindow.postMessage(
            JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
            'https://www.youtube-nocookie.com'
          );
        };
        pingListening();
        pollTimerRef.current = window.setInterval(() => {
          if (nocookieReadyRef.current) {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            return;
          }
          pingListening();
        }, 400);
      };

      directIframeRef.current = iframe;
      host.appendChild(iframe);
    },
    [containerRef, stopNativeAudioElement, cleanupIframeEngines]
  );

  const mountEducationIframe = useCallback(
    async (nextVideoId: string, autoPlay: boolean, seq: number, startSec = 0) => {
      const host = containerRef.current;
      if (!host) return;
      stopNativeAudioElement();
      cleanupIframeEngines();
      host.innerHTML = '';

      setBuffering(true);
      onErrorMessageRef.current(null);
      eduElapsedRef.current = startSec;
      lastPositionRef.current = startSec;
      eduEndedTriggeredRef.current = false;
      eduPlayingRef.current = false;
      onTimeUpdateRef.current(startSec, trackDurationRef.current);

      // Hydrate accurate duration from /api/track-info if trackDuration is missing
      if (trackDurationRef.current <= 0 && !isLiveRef.current) {
        fetch(`/api/track-info?videoId=${encodeURIComponent(nextVideoId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((info: { durationSec?: number; isLive?: boolean } | null) => {
            if (!info || seq !== requestSeqRef.current) return;
            if (typeof info.durationSec === 'number' && info.durationSec > 0) {
              trackDurationRef.current = info.durationSec;
              onTimeUpdateRef.current(eduElapsedRef.current, info.durationSec);
            }
          })
          .catch(() => {});
      }

      let eduUrl = '';
      try {
        eduUrl = await resolveEducationEmbedUrl(nextVideoId, gasProxyRef.current);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setBuffering(false);
        onPlayingChangeRef.current(false);
        onErrorMessageRef.current(
          err instanceof Error ? err.message : 'YouTube Education URLを生成できませんでした。'
        );
        return;
      }

      if (seq !== requestSeqRef.current || preferNative || effectiveIframeEngine !== 'education') return;

      eduSavedUrlRef.current = eduUrl;
      const latestStart = Math.max(0, Math.floor(eduElapsedRef.current));
      const effectiveUrl = latestStart > 0 ? buildEducationUrlAtTime(eduUrl, latestStart) : eduUrl;
      setActiveEmbedUrl(effectiveUrl);

      if (!autoPlay) {
        setBuffering(false);
        return;
      }

      const iframe = document.createElement('iframe');
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.border = '0';
      applyEducationFullscreenPolicy(iframe, preventEduFullscreenRef.current);
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.title = 'YouTube Education プレーヤー';
      iframe.src = effectiveUrl;

      timeoutTimerRef.current = window.setTimeout(() => {
        if (seq !== requestSeqRef.current) return;
        setBuffering(false);
        onErrorMessageRef.current('YouTube Education からの応答がタイムアウトしました。');
      }, 15000);

      iframe.onload = () => {
        if (seq !== requestSeqRef.current) return;
        if (timeoutTimerRef.current) {
          window.clearTimeout(timeoutTimerRef.current);
          timeoutTimerRef.current = null;
        }
        setBuffering(false);
        eduPlayingRef.current = true;
        onPlayingChangeRef.current(true);
        startEducationTicker();
      };

      directIframeRef.current = iframe;
      host.appendChild(iframe);
    },
    [
      containerRef,
      stopNativeAudioElement,
      cleanupIframeEngines,
      preferNative,
      effectiveIframeEngine,
      applyEducationFullscreenPolicy,
      startEducationTicker,
    ]
  );

  const loadAndPlay = useCallback(
    (nextVideoId: string, autoPlay = true, startSec = 0) => {
      shouldAutoPlayRef.current = autoPlay;
      const isNewTrack = loadedVideoRef.current !== nextVideoId;
      loadedVideoRef.current = nextVideoId;
      if (isNewTrack && startSec === 0) {
        lastPositionRef.current = 0;
        pendingSeekSecRef.current = null;
      }
      const seq = ++requestSeqRef.current;

      const blocked = nativeFallbackIdsRef.current.has(nextVideoId);
      const useNativeNow =
        !blocked &&
        shouldUseNativeStream(
          embedModeRef.current,
          playbackModeRef.current,
          lowQualityRef.current,
          isLiveRef.current
        );

      if (useNativeNow) {
        startNativePlayback(nextVideoId, autoPlay, startSec);
        return;
      }

      const iframeEngine: 'education' | 'nocookie' | 'youtube' =
        embedModeRef.current === 'direct' ? 'education' : embedModeRef.current;

      if (iframeEngine === 'education') {
        void mountEducationIframe(nextVideoId, autoPlay, seq, startSec);
        return;
      }
      if (iframeEngine === 'nocookie') {
        mountNocookieIframe(nextVideoId, autoPlay, seq, startSec);
        return;
      }

      stopNativeAudioElement();
      const p = ytPlayerRef.current;
      if (!ytReady || !p) return;
      try {
        onErrorMessageRef.current(null);
        if (autoPlay) {
          setBuffering(true);
          p.loadVideoById({ videoId: nextVideoId, startSeconds: Math.floor(startSec) });
        } else {
          p.cueVideoById({ videoId: nextVideoId, startSeconds: Math.floor(startSec) });
        }
        if (lowQualityRef.current) {
          p.setPlaybackQuality?.('tiny');
          p.setPlaybackQualityRange?.('tiny', 'tiny');
        }
      } catch {
        onErrorMessageRef.current('再生を開始できませんでした。');
      }
    },
    [ytReady, startNativePlayback, mountEducationIframe, mountNocookieIframe, stopNativeAudioElement]
  );

  const prevReloadStateRef = useRef({
    videoId: null as string | null,
    preferNative,
    effectiveIframeEngine,
    playbackMode,
    ytReady,
    fallbackRevision,
    lowQualityMode,
  });

  // Switch cleanly when engine/playbackMode/144p/fallback changes on an already-loaded track
  useEffect(() => {
    const prev = prevReloadStateRef.current;
    const videoChanged = prev.videoId !== videoId;
    const modeChanged =
      prev.preferNative !== preferNative ||
      prev.effectiveIframeEngine !== effectiveIframeEngine ||
      prev.playbackMode !== playbackMode ||
      prev.ytReady !== ytReady ||
      prev.fallbackRevision !== fallbackRevision ||
      prev.lowQualityMode !== lowQualityMode;

    prevReloadStateRef.current = {
      videoId,
      preferNative,
      effectiveIframeEngine,
      playbackMode,
      ytReady,
      fallbackRevision,
      lowQualityMode,
    };

    if (!videoId || loadedVideoRef.current !== videoId) return;
    if (videoChanged && !modeChanged) return;

    // Reload stream if engine, fallback, or low-quality setting changed
    loadAndPlay(videoId, shouldAutoPlayRef.current, Math.floor(lastPositionRef.current));
  }, [
    preferNative,
    effectiveIframeEngine,
    playbackMode,
    ytReady,
    videoId,
    fallbackRevision,
    lowQualityMode,
    loadAndPlay,
  ]);

  const play = useCallback(() => {
    shouldAutoPlayRef.current = true;
    if (usingNativeRef.current && audioElRef.current) {
      if (hasActiveEqAdjustment(eqSettingsRef.current) || getLiveEqState().attached) {
        ensureLiveEqGraph(audioElRef.current, eqSettingsRef.current);
        setLiveEqPlayingIntent(true);
        void resumeLiveEqContext();
      }
      audioElRef.current.play().catch((err: unknown) => {
        if (err && typeof err === 'object' && (err as { name?: string }).name === 'NotAllowedError') {
          onPlayingChangeRef.current(false);
        }
      });
      onPlayingChangeRef.current(true);
      return;
    }

    if (effectiveIframeEngine === 'youtube') {
      try {
        ytPlayerRef.current?.playVideo();
      } catch {
        // Ignore
      }
    } else if (effectiveIframeEngine === 'nocookie') {
      sendNocookieCommand('playVideo');
      onPlayingChangeRef.current(true);
    } else if (effectiveIframeEngine === 'education') {
      const iframe = directIframeRef.current;
      const baseUrl = eduSavedUrlRef.current;
      if (iframe && baseUrl) {
        const resumeAt = Math.floor(eduElapsedRef.current);
        const resumeUrl = buildEducationUrlAtTime(baseUrl, resumeAt);
        if (!iframe.src || iframe.src === 'about:blank') {
          setBuffering(true);
          iframe.src = resumeUrl;
          setActiveEmbedUrl(resumeUrl);
        }
        eduPlayingRef.current = true;
        onPlayingChangeRef.current(true);
        startEducationTicker();
      } else if (loadedVideoRef.current) {
        loadAndPlay(loadedVideoRef.current, true, Math.floor(eduElapsedRef.current));
      }
    }
  }, [effectiveIframeEngine, sendNocookieCommand, loadAndPlay, startEducationTicker]);

  const pause = useCallback(() => {
    shouldAutoPlayRef.current = false;
    if (usingNativeRef.current && audioElRef.current) {
      setLiveEqPlayingIntent(false);
      audioElRef.current.pause();
      onPlayingChangeRef.current(false);
      return;
    }

    if (effectiveIframeEngine === 'youtube') {
      try {
        ytPlayerRef.current?.pauseVideo();
      } catch {
        // Ignore
      }
    } else if (effectiveIframeEngine === 'nocookie') {
      sendNocookieCommand('pauseVideo');
      onPlayingChangeRef.current(false);
    } else if (effectiveIframeEngine === 'education') {
      eduPlayingRef.current = false;
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      onPlayingChangeRef.current(false);
      if (directIframeRef.current) {
        directIframeRef.current.src = 'about:blank';
      }
    }
  }, [effectiveIframeEngine, sendNocookieCommand]);

  const seekTo = useCallback(
    (seconds: number) => {
      const dur = trackDurationRef.current;
      const rawTarget = Math.max(0, seconds);
      const target = dur > 0 ? Math.min(dur, rawTarget) : rawTarget;
      lastPositionRef.current = target;

      if (usingNativeRef.current && audioElRef.current) {
        const audio = audioElRef.current;
        const audioDur =
          Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : dur;
        if (audio.readyState >= 1) {
          audio.currentTime = target;
        } else {
          pendingSeekSecRef.current = target;
        }
        onTimeUpdateRef.current(target, audioDur || 0);
        return;
      }

      if (effectiveIframeEngine === 'youtube') {
        const p = ytPlayerRef.current;
        if (!ytReady || !p) return;
        try {
          p.seekTo(target, true);
          onTimeUpdateRef.current(target, p.getDuration() || 0);
        } catch {
          // Ignore
        }
      } else if (effectiveIframeEngine === 'nocookie') {
        sendNocookieCommand('seekTo', [target, true]);
        onTimeUpdateRef.current(target, 0);
      } else if (effectiveIframeEngine === 'education') {
        eduElapsedRef.current = target;
        eduEndedTriggeredRef.current = false;
        onTimeUpdateRef.current(target, dur);

        const iframe = directIframeRef.current;
        const baseUrl = eduSavedUrlRef.current;
        if (iframe?.contentWindow) {
          try {
            iframe.contentWindow.postMessage(
              JSON.stringify({
                event: 'command',
                func: 'seekTo',
                args: [target, true],
                id: 1,
                channel: 'widget',
              }),
              'https://www.youtubeeducation.com'
            );
          } catch {
            // Ignore cross-origin postMessage restrictions
          }
        }
        if (iframe && baseUrl && (shouldAutoPlayRef.current || eduPlayingRef.current)) {
          if (eduSeekTimerRef.current) window.clearTimeout(eduSeekTimerRef.current);
          eduSeekTimerRef.current = window.setTimeout(() => {
            if (preferNative || effectiveIframeEngine !== 'education' || !directIframeRef.current || !eduSavedUrlRef.current) return;
            const nextUrl = buildEducationUrlAtTime(eduSavedUrlRef.current, target);
            setBuffering(true);
            setActiveEmbedUrl(nextUrl);
            directIframeRef.current.src = nextUrl;
          }, 160);
        }
      }
    },
    [effectiveIframeEngine, ytReady, preferNative, sendNocookieCommand]
  );

  return {
    ready: preferNative || effectiveIframeEngine !== 'youtube' ? true : ytReady,
    buffering,
    activeEmbedUrl,
    isDirectAudioActive,
    loadAndPlay,
    play,
    pause,
    seekTo,
  };
}
