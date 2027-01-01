import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CURATED_PLAYLISTS, PRESET_PLAYLIST_TRACKS } from './data/catalog';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useYouTubePlayer } from './hooks/useYouTubePlayer';
import {
  AddToPlaylistModal,
  CreatePlaylistModal,
  PlaybackSettingsModal,
  ShortcutsModal,
} from './components/Modals';
import {
  AirShareModal,
  AirShareReceiveModal,
  type AirShareMode,
} from './components/AirShareModal';
import { EqualizerModal } from './components/EqualizerModal';
import { MobileNav } from './components/MobileNav';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { PlayerBar } from './components/PlayerBar';
import { TopBar } from './components/TopBar';
import { ExploreView, HomeView, LibraryView, PlaylistDetailView, SearchView } from './components/Views';
import { useArtworkAccent } from './hooks/useArtworkAccent';
import { useBackgroundMediaSession } from './hooks/useBackgroundMediaSession';
import type {
  EqSettings,
  LibraryTab,
  LyricsLine,
  LyricsResult,
  NowPlayingTab,
  Playlist,
  RepeatMode,
  Track,
  ViewId,
} from './types/music';
import { DEFAULT_EQ_SETTINGS, normalizeEqSettings } from './utils/equalizer';
import {
  buildLibraryBackup,
  buildQuickPicksTracks,
  extractYouTubeVideoId,
  filterTracks,
  getNextTrackIndex,
  getPrevTrackIndex,
  moveArrayItem,
  parseLibraryBackup,
  parseLrcLyrics,
  pickAutoPlayNextTrack,
  pickNextRelatedTrack,
  pickRandomEditorialPlaylist,
} from './utils/musicUtils';
import { cancelBackgroundPrefetches, prefetchStream } from './utils/streamPrefetch';
import { getAccentContrastInk, parseHexRgb } from './utils/swipeGestures';
import { getArtworkCacheCount } from './utils/artworkCache';
import {
  cancelPlaylistDownload,
  clearAllOfflineCache,
  downloadPlaylistOffline,
  getCachedLyrics,
  removePlaylistOffline,
  saveCachedLyrics,
  useOfflineCacheState,
} from './utils/offlineCache';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  AIR_SHARE_QUERY_PARAM,
  type AirSharePayload,
  createImportedPlaylist,
  decodeAirSharePayload,
  isPlaceholderTrack,
} from './utils/airShare';
import { hydrateAirShareTracks } from './utils/airShareHydrate';

export default function App() {
  // Navigation & Views
  const [activeView, setActiveView] = useState<ViewId>('home');
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('liked');
  const [selectedGenre, setSelectedGenre] = useState<string>('すべて');

  // Persisted Library State
  const [likedIds, setLikedIds] = useLocalStorage<string[]>('hibiki_liked_ids', []);
  const [userPlaylists, setUserPlaylists] = useLocalStorage<Playlist[]>('hibiki_user_playlists', []);
  const [savedTracks, setSavedTracks] = useLocalStorage<Track[]>('hibiki_saved_tracks', []);
  const [historyTracks, setHistoryTracks] = useLocalStorage<Track[]>('hibiki_history_tracks', []);
  const [recentSearches, setRecentSearches] = useLocalStorage<string[]>('hibiki_recent_searches', []);

  // Persisted Playback Preferences
  const [volume, setVolume] = useLocalStorage<number>('hibiki_volume', 80);
  const [shuffle, setShuffle] = useLocalStorage<boolean>('hibiki_shuffle', false);
  const [repeatMode, setRepeatMode] = useLocalStorage<RepeatMode>('hibiki_repeat', 'off');
  const [gasProxyUrl, setGasProxyUrl] = useLocalStorage<string>('hibiki_gas_proxy', '');
  const [autoPlayNext, setAutoPlayNext] = useLocalStorage<boolean>('hibiki_autoplay_next', true);
  const [lowQualityMode, setLowQualityMode] = useLocalStorage<boolean>('hibiki_low_quality', false);
  const [backgroundPlay, setBackgroundPlay] = useLocalStorage<boolean>('hibiki_background_play', true);
  const [musicOnlySearch, setMusicOnlySearch] = useLocalStorage<boolean>('hibiki_music_only_search', true);
  const [rawEqSettings, setEqSettings] = useLocalStorage<EqSettings>('hibiki_eq_settings', DEFAULT_EQ_SETTINGS);
  const eqSettings = useMemo(() => normalizeEqSettings(rawEqSettings), [rawEqSettings]);
  const [theme, setTheme] = useLocalStorage<'light' | 'dark'>('hibiki_theme', 'dark');

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const meta = document.getElementById('hibiki-theme-color');
    if (meta) {
      meta.setAttribute('content', isDark ? '#0E0F12' : '#E9ECEF');
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, [setTheme]);

  // Live Playback State
  const [queue, setQueue] = useState<Track[]>([]);
  const [homeRandomSeed] = useState<number>(() => Math.random());
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [sleepTimerMin, setSleepTimerMin] = useState<number | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);

  // Overlays & Modals
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTab>('queue');
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [equalizerOpen, setEqualizerOpen] = useState(false);
  const [pendingDeletePlaylistId, setPendingDeletePlaylistId] = useState<string | null>(null);
  const [airShareOpen, setAirShareOpen] = useState(false);
  const [airShareMode, setAirShareMode] = useState<AirShareMode>('scan');
  const [airShareTarget, setAirShareTarget] = useState<AirSharePayload | null>(null);
  const [incomingAirShare, setIncomingAirShare] = useState<AirSharePayload | null>(null);

  // Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchNote, setSearchNote] = useState<string | null>(null);

  // Lyrics State
  const [lyricsLines, setLyricsLines] = useState<LyricsLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsNotFound, setLyricsNotFound] = useState(false);
  const [lyricsNonce, setLyricsNonce] = useState(0);

  // Toast Feedback (optional one-click action for incremental offline saves)
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const offlineCache = useOfflineCacheState();
  const [artworkCacheCount, setArtworkCacheCount] = useState(0);

  const showToast = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setToast({
        message,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), action ? 6000 : 2600);
    },
    []
  );

  const trackMapRef = useRef(new Map<string, Track>());
  const airShareAbortRef = useRef<AbortController | null>(null);

  const receiveAirSharePayload = useCallback(
    (rawPayload: AirSharePayload) => {
      // Cancel any previous hydration batch
      airShareAbortRef.current?.abort();
      const abort = new AbortController();
      airShareAbortRef.current = abort;

      // Build lookup by videoId from receiver's existing library for instant zero-network hits
      const byVideoId = new Map<string, Track>();
      for (const t of trackMapRef.current.values()) {
        if (!isPlaceholderTrack(t)) byVideoId.set(t.videoId, t);
      }

      const preResolved: AirSharePayload =
        rawPayload.kind === 'track'
          ? {
              ...rawPayload,
              track: byVideoId.get(rawPayload.track.videoId) || rawPayload.track,
            }
          : {
              ...rawPayload,
              tracks: rawPayload.tracks.map((t) => byVideoId.get(t.videoId) || t),
            };

      setIncomingAirShare(preResolved);

      const candidates =
        preResolved.kind === 'track' ? [preResolved.track] : preResolved.tracks;
      if (!candidates.some(isPlaceholderTrack)) return;

      void hydrateAirShareTracks(
        candidates,
        (resolved) => {
          setIncomingAirShare((prev) => {
            if (!prev) return prev;
            if (prev.kind === 'track') {
              return prev.track.videoId === resolved.videoId
                ? { ...prev, track: resolved }
                : prev;
            }
            return {
              ...prev,
              tracks: prev.tracks.map((t) => (t.videoId === resolved.videoId ? resolved : t)),
            };
          });

          setSavedTracks((prev) => {
            if (!prev.some((t) => t.id === resolved.id && isPlaceholderTrack(t))) return prev;
            return prev.map((t) => (t.id === resolved.id ? resolved : t));
          });

          setQueue((prev) => {
            if (!prev.some((t) => t.id === resolved.id && isPlaceholderTrack(t))) return prev;
            return prev.map((t) => (t.id === resolved.id ? resolved : t));
          });

          setCurrentTrack((prev) =>
            prev && prev.id === resolved.id && isPlaceholderTrack(prev) ? resolved : prev
          );
        },
        { concurrency: 4, signal: abort.signal }
      );
    },
    [setSavedTracks]
  );

  // Detect incoming Air share QR link on page load and strip query param cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const decoded = decodeAirSharePayload(window.location.href);
    if (!decoded) return;
    receiveAirSharePayload(decoded);
    try {
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete(AIR_SHARE_QUERY_PARAM);
      if (cleaned.hash.includes(`${AIR_SHARE_QUERY_PARAM}=`)) {
        cleaned.hash = '';
      }
      window.history.replaceState({}, document.title, cleaned.pathname + cleaned.search + cleaned.hash);
    } catch {
      // Ignore history API restrictions
    }
  }, [receiveAirSharePayload]);

  const openAirShareTrack = useCallback((track: Track) => {
    setAirShareTarget({ kind: 'track', track });
    setAirShareMode('share');
    setAirShareOpen(true);
  }, []);

  const openAirSharePlaylist = useCallback((playlist: Playlist, tracks: Track[]) => {
    setAirShareTarget({
      kind: 'playlist',
      playlist: {
        title: playlist.title,
        description: playlist.description,
        accentColor: playlist.accentColor,
      },
      tracks,
    });
    setAirShareMode('share');
    setAirShareOpen(true);
  }, []);

  const openAirShareFromTopBar = useCallback(() => {
    if (currentTrack) {
      setAirShareTarget({ kind: 'track', track: currentTrack });
      setAirShareMode('share');
    } else {
      setAirShareTarget(null);
      setAirShareMode('scan');
    }
    setAirShareOpen(true);
  }, [currentTrack]);

  const handleSaveAirSharePlaylist = useCallback(
    (shared: Extract<AirSharePayload, { kind: 'playlist' }>) => {
      setSavedTracks((prev) => {
        const existing = new Set(prev.map((t) => t.id));
        const additions = shared.tracks.filter((t) => !existing.has(t.id));
        return additions.length > 0 ? [...additions, ...prev].slice(0, 320) : prev;
      });
      const existingIds = new Set(userPlaylists.map((p) => p.id));
      const imported = createImportedPlaylist(shared, existingIds);
      setUserPlaylists((prev) => [imported, ...prev]);
      setActivePlaylistId(imported.id);
      setActiveView('playlist');
      showToast(`Air share「${imported.title}」(${shared.tracks.length}曲) を保存しました`);
    },
    [setSavedTracks, userPlaylists, setUserPlaylists, showToast]
  );

  useEffect(() => {
    if (!settingsOpen) return;
    void getArtworkCacheCount().then(setArtworkCacheCount);
  }, [settingsOpen, offlineCache.cachedPlaylists, offlineCache.totalAudioBytes]);

  // Ref for search focus
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const allPlaylists = useMemo(() => [...userPlaylists, ...CURATED_PLAYLISTS], [userPlaylists]);

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of PRESET_PLAYLIST_TRACKS) map.set(t.id, t);
    for (const t of savedTracks) map.set(t.id, t);
    for (const t of historyTracks) map.set(t.id, t);
    for (const t of searchResults) map.set(t.id, t);
    for (const t of queue) map.set(t.id, t);
    return map;
  }, [savedTracks, historyTracks, searchResults, queue]);

  trackMapRef.current = trackMap;

  const likedTracks = useMemo(
    () => likedIds.map((id) => trackMap.get(id)).filter((t): t is Track => Boolean(t)),
    [likedIds, trackMap]
  );

  const quickPicks = useMemo(
    () =>
      buildQuickPicksTracks({
        likedTracks,
        userPlaylists,
        historyTracks,
        trackMap,
        seed: homeRandomSeed,
        limit: 24,
      }),
    [likedTracks, userPlaylists, historyTracks, trackMap, homeRandomSeed]
  );

  const featuredPlaylist = useMemo(
    () => pickRandomEditorialPlaylist(userPlaylists, CURATED_PLAYLISTS, trackMap, homeRandomSeed),
    [userPlaylists, trackMap, homeRandomSeed]
  );

  const featuredPlaylistTracks = useMemo(
    () =>
      featuredPlaylist
        ? featuredPlaylist.trackIds
            .map((id) => trackMap.get(id))
            .filter((t): t is Track => Boolean(t))
        : [],
    [featuredPlaylist, trackMap]
  );

  const userLibraryTracks = useMemo(
    () =>
      buildQuickPicksTracks({
        likedTracks,
        userPlaylists,
        historyTracks,
        trackMap,
        seed: homeRandomSeed,
        limit: 500,
      }),
    [likedTracks, userPlaylists, historyTracks, trackMap, homeRandomSeed]
  );

  const rememberTrack = useCallback(
    (track: Track) => {
      if (track.source === 'curated') return;
      setSavedTracks((prev) => {
        if (prev.some((t) => t.id === track.id)) return prev;
        return [track, ...prev].slice(0, 200);
      });
    },
    [setSavedTracks]
  );

  const [liveRelatedTracks, setLiveRelatedTracks] = useState<Track[]>([]);
  const liveRelatedForRef = useRef<string | null>(null);
  const autoPlayPendingRef = useRef(false);

  // Handlers for Next / Ended referenced by YouTube player hook
  const playTrackRef = useRef<(track: Track, contextTracks?: Track[]) => void>(() => {});
  const endedRef = useRef<() => void>(() => {});

  const ytPlayer = useYouTubePlayer({
    videoId: currentTrack?.videoId || null,
    trackDurationSec: currentTrack?.durationSec || durationSec || 0,
    isLive: currentTrack?.isLive,
    lowQualityMode,
    volume,
    muted,
    playbackRate,
    eqSettings,
    onEnded: () => endedRef.current(),
    onPlayingChange: (playing) => setIsPlaying(playing),
    onTimeUpdate: (cur, dur) => {
      setCurrentTimeSec(cur);
      if (dur > 0) setDurationSec(dur);
    },
    onErrorMessage: (msg) => setPlayerError(msg),
  });

  // Defer /api/related until the current track has actually started playing so it never competes with audio startup
  useEffect(() => {
    if (!currentTrack) {
      setLiveRelatedTracks([]);
      liveRelatedForRef.current = null;
      return;
    }
    if (!isPlaying || ytPlayer.buffering) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (liveRelatedForRef.current === currentTrack.videoId) return;
    let cancelled = false;
    const vid = currentTrack.videoId;
    const timer = window.setTimeout(() => {
      fetch(
        `/api/related?videoId=${encodeURIComponent(vid)}&title=${encodeURIComponent(currentTrack.title)}&artist=${encodeURIComponent(currentTrack.artist)}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { results?: Track[] } | null) => {
          if (cancelled || !data || !Array.isArray(data.results)) return;
          liveRelatedForRef.current = vid;
          setLiveRelatedTracks(data.results);
        })
        .catch(() => {});
    }, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentTrack, isPlaying, ytPlayer.buffering]);

  // Automatically warm the next queued (or related autoplay) track ONLY after current track is playing smoothly
  useEffect(() => {
    if (!currentTrack || !isPlaying || ytPlayer.buffering || lowQualityMode) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const currentIndex = queue.findIndex((t) => t.id === currentTrack.id);
    const nextIdx =
      queue.length > 0 && !shuffle
        ? getNextTrackIndex(currentIndex, queue.length, false, repeatMode === 'one' ? 'all' : repeatMode)
        : null;
    const candidate =
      nextIdx !== null
        ? queue[nextIdx]
        : autoPlayNext && liveRelatedForRef.current === currentTrack.videoId && liveRelatedTracks.length > 0
          ? pickNextRelatedTrack(currentTrack, queue, liveRelatedTracks, userLibraryTracks)
          : null;
    if (!candidate || candidate.isLive || candidate.videoId === currentTrack.videoId) return;
    const timer = window.setTimeout(() => {
      prefetchStream(candidate.videoId, lowQualityMode);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [currentTrack, isPlaying, ytPlayer.buffering, queue, shuffle, repeatMode, autoPlayNext, liveRelatedTracks, userLibraryTracks, lowQualityMode]);

  // Sleep Timer
  useEffect(() => {
    if (!sleepTimerMin) return;
    const id = window.setTimeout(() => {
      ytPlayer.pause();
      setIsPlaying(false);
      setSleepTimerMin(null);
      showToast('スリープタイマーにより再生を停止しました');
    }, sleepTimerMin * 60 * 1000);
    return () => window.clearTimeout(id);
  }, [sleepTimerMin, ytPlayer, showToast]);

  // Core Play Track Action
  const handlePlayTrack = useCallback(
    (track: Track, contextTracks?: Track[]) => {
      if (currentTrack?.id === track.id) {
        if (isPlaying) {
          ytPlayer.pause();
          setIsPlaying(false);
        } else {
          ytPlayer.play();
          setIsPlaying(true);
        }
        return;
      }

      rememberTrack(track);
      setCurrentTrack(track);
      setCurrentTimeSec(0);
      setDurationSec(track.durationSec || 0);
      setPlayerError(null);
      setIsPlaying(true);

      if (contextTracks && contextTracks.length > 0) {
        setQueue(contextTracks);
      } else {
        setQueue((prev) => (prev.some((q) => q.id === track.id) ? prev : [track, ...prev]));
      }

      cancelBackgroundPrefetches(track.videoId);
      setHistoryTracks((prev) => [track, ...prev.filter((h) => h.id !== track.id)].slice(0, 50));
      ytPlayer.loadAndPlay(track.videoId, true, 0, track.durationSec || 0);
    },
    [currentTrack, isPlaying, ytPlayer, rememberTrack, setHistoryTracks]
  );

  playTrackRef.current = handlePlayTrack;

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) {
      const fallbackPool =
        queue.length > 0
          ? queue
          : quickPicks.length > 0
            ? quickPicks
            : featuredPlaylistTracks;
      const first = fallbackPool[0];
      if (first) {
        handlePlayTrack(first, fallbackPool);
      } else {
        setActiveView('search');
        showToast('再生する楽曲を検索してください');
      }
      return;
    }
    if (isPlaying) {
      ytPlayer.pause();
      setIsPlaying(false);
    } else {
      ytPlayer.play();
      setIsPlaying(true);
    }
  }, [currentTrack, isPlaying, queue, quickPicks, featuredPlaylistTracks, handlePlayTrack, ytPlayer, showToast]);

  const startAutoPlayTrack = useCallback(
    (nextAuto: Track) => {
      rememberTrack(nextAuto);
      setQueue((prev) => (prev.some((t) => t.id === nextAuto.id || t.videoId === nextAuto.videoId) ? prev : [...prev, nextAuto]));
      setCurrentTrack(nextAuto);
      setCurrentTimeSec(0);
      setDurationSec(nextAuto.durationSec || 0);
      setPlayerError(null);
      setIsPlaying(true);
      cancelBackgroundPrefetches(nextAuto.videoId);
      setHistoryTracks((prev) => [nextAuto, ...prev.filter((h) => h.id !== nextAuto.id)].slice(0, 50));
      ytPlayer.loadAndPlay(nextAuto.videoId, true, 0, nextAuto.durationSec || 0);
      showToast(`自動再生: ${nextAuto.title}`);
    },
    [rememberTrack, setHistoryTracks, ytPlayer, showToast]
  );

  const advancePlayback = useCallback(
    (fromEnded: boolean) => {
      if (fromEnded && repeatMode === 'one' && currentTrack) {
        ytPlayer.seekTo(0);
        ytPlayer.play();
        setCurrentTimeSec(0);
        setIsPlaying(true);
        return;
      }

      const currentIndex = currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
      const effectiveRepeat: RepeatMode = !fromEnded && repeatMode === 'one' ? 'all' : repeatMode;
      const nextIdx =
        queue.length > 0 ? getNextTrackIndex(currentIndex, queue.length, shuffle, effectiveRepeat) : null;

      if (nextIdx === null) {
        if (autoPlayNext) {
          if (currentTrack && liveRelatedForRef.current === currentTrack.videoId && liveRelatedTracks.length > 0) {
            const picked = pickNextRelatedTrack(currentTrack, queue, liveRelatedTracks, userLibraryTracks);
            if (picked) {
              startAutoPlayTrack(picked);
              return;
            }
          }

          if (currentTrack && !autoPlayPendingRef.current) {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
              const fallback = pickAutoPlayNextTrack(currentTrack, queue, userLibraryTracks);
              if (fallback) startAutoPlayTrack(fallback);
              else setIsPlaying(false);
              return;
            }
            autoPlayPendingRef.current = true;
            const snapshotTrack = currentTrack;
            const snapshotQueue = queue;
            fetch(
              `/api/related?videoId=${encodeURIComponent(snapshotTrack.videoId)}&title=${encodeURIComponent(snapshotTrack.title)}&artist=${encodeURIComponent(snapshotTrack.artist)}`
            )
              .then((r) => (r.ok ? r.json() : null))
              .then((data: { results?: Track[] } | null) => {
                const fetched = Array.isArray(data?.results) ? data.results : [];
                if (fetched.length > 0) {
                  liveRelatedForRef.current = snapshotTrack.videoId;
                  setLiveRelatedTracks(fetched);
                }
                const picked = pickNextRelatedTrack(snapshotTrack, snapshotQueue, fetched, userLibraryTracks);
                if (picked) {
                  startAutoPlayTrack(picked);
                } else {
                  setIsPlaying(false);
                }
              })
              .catch(() => {
                const fallback = pickAutoPlayNextTrack(snapshotTrack, snapshotQueue, userLibraryTracks);
                if (fallback) startAutoPlayTrack(fallback);
                else setIsPlaying(false);
              })
              .finally(() => {
                autoPlayPendingRef.current = false;
              });
            return;
          }

          const nextAuto = pickAutoPlayNextTrack(currentTrack, queue, userLibraryTracks);
          if (nextAuto) {
            startAutoPlayTrack(nextAuto);
            return;
          }
        }
        setIsPlaying(false);
        return;
      }

      const nextTrack = queue[nextIdx];
      if (nextTrack.id === currentTrack?.id) {
        ytPlayer.seekTo(0);
        ytPlayer.play();
        setCurrentTimeSec(0);
        setIsPlaying(true);
        return;
      }
      setCurrentTrack(nextTrack);
      setCurrentTimeSec(0);
      setDurationSec(nextTrack.durationSec || 0);
      setPlayerError(null);
      setIsPlaying(true);
      cancelBackgroundPrefetches(nextTrack.videoId);
      setHistoryTracks((prev) => [nextTrack, ...prev.filter((h) => h.id !== nextTrack.id)].slice(0, 50));
      ytPlayer.loadAndPlay(nextTrack.videoId, true, 0, nextTrack.durationSec || 0);
    },
    [
      queue,
      currentTrack,
      shuffle,
      repeatMode,
      autoPlayNext,
      liveRelatedTracks,
      userLibraryTracks,
      startAutoPlayTrack,
      ytPlayer,
      setHistoryTracks,
    ]
  );

  const handleNext = useCallback(() => advancePlayback(false), [advancePlayback]);
  const handleEnded = useCallback(() => advancePlayback(true), [advancePlayback]);

  endedRef.current = handleEnded;

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;
    const currentIndex = currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
    const prevIdx = getPrevTrackIndex(currentIndex, queue.length, currentTimeSec);
    if (prevIdx === null) return;
    const prevTrack = queue[prevIdx];
    if (prevTrack.id === currentTrack?.id) {
      ytPlayer.seekTo(0);
      setCurrentTimeSec(0);
      return;
    }
    setCurrentTrack(prevTrack);
    setCurrentTimeSec(0);
    setDurationSec(prevTrack.durationSec || 0);
    setPlayerError(null);
    setIsPlaying(true);
    cancelBackgroundPrefetches(prevTrack.videoId);
    ytPlayer.loadAndPlay(prevTrack.videoId, true, 0, prevTrack.durationSec || 0);
  }, [queue, currentTrack, currentTimeSec, ytPlayer]);

  const handleSeek = useCallback(
    (sec: number) => {
      setCurrentTimeSec(sec);
      ytPlayer.seekTo(sec);
    },
    [ytPlayer]
  );

  useBackgroundMediaSession({
    track: currentTrack,
    isPlaying,
    isDirectAudioActive: ytPlayer.isDirectAudioActive && !ytPlayer.usesWebAudioEngine,
    currentTimeSec,
    durationSec: currentTrack?.durationSec || durationSec || 0,
    playbackRate,
    backgroundPlay,
    onPlay: () => {
      if (!currentTrack) {
        const fallbackPool =
          queue.length > 0
            ? queue
            : quickPicks.length > 0
              ? quickPicks
              : featuredPlaylistTracks;
        const first = fallbackPool[0];
        if (first) handlePlayTrack(first, fallbackPool);
        return;
      }
      ytPlayer.play();
      setIsPlaying(true);
    },
    onPause: () => {
      if (!currentTrack) return;
      ytPlayer.pause();
      setIsPlaying(false);
    },
    onPrev: handlePrev,
    onNext: handleNext,
    onSeek: handleSeek,
  });

  const handleToggleLike = useCallback(
    (track: Track) => {
      rememberTrack(track);
      setLikedIds((prev) => {
        const exists = prev.includes(track.id);
        showToast(exists ? '高評価を解除しました' : '高評価の曲に追加しました');
        return exists ? prev.filter((id) => id !== track.id) : [track.id, ...prev];
      });
    },
    [rememberTrack, setLikedIds, showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      rememberTrack(track);
      setQueue((prev) => {
        if (prev.some((t) => t.id === track.id)) return prev;
        return [...prev, track];
      });
      showToast(`「${track.title}」をキューに追加しました`);
    },
    [rememberTrack, showToast]
  );

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, [setRepeatMode]);

  // Playlist Actions
  const handlePlayPlaylist = useCallback(
    (playlist: Playlist, shouldShuffle = false) => {
      const tracks = playlist.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t));
      if (tracks.length === 0) return;
      const ordered = shouldShuffle ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
      if (shouldShuffle) setShuffle(true);
      handlePlayTrack(ordered[0], ordered);
    },
    [trackMap, handlePlayTrack, setShuffle]
  );

  const handleSavePlaylist = useCallback(
    (title: string, description: string) => {
      if (editingPlaylist) {
        setUserPlaylists((prev) =>
          prev.map((p) =>
            p.id === editingPlaylist.id ? { ...p, title, description, updatedAt: Date.now() } : p
          )
        );
        setEditingPlaylist(null);
        showToast('プレイリストを更新しました');
        return;
      }

      const newPl: Playlist = {
        id: `pl-${Date.now()}`,
        title,
        description,
        accentColor: '#48749E',
        trackIds: playlistTargetTrack ? [playlistTargetTrack.id] : [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      if (playlistTargetTrack) rememberTrack(playlistTargetTrack);
      setUserPlaylists((prev) => [newPl, ...prev]);
      showToast(`「${title}」を作成しました`);
      if (!playlistTargetTrack) {
        setActivePlaylistId(newPl.id);
        setActiveView('playlist');
      }
    },
    [editingPlaylist, playlistTargetTrack, rememberTrack, setUserPlaylists, showToast]
  );

  const triggerOfflinePlaylistDownload = useCallback(
    (playlist: Playlist, tracks: Track[]) => {
      void downloadPlaylistOffline(playlist, tracks).then((res) => {
        if (res.cancelled) {
          showToast('オフライン保存を中止しました');
        } else if (res.ok) {
          if (res.newlyDownloadedTracks > 0 && res.newlyDownloadedTracks < res.savedTracks) {
            showToast(
              `「${playlist.title}」に${res.newlyDownloadedTracks}曲（48k）を追加保存しました`
            );
          } else {
            showToast(
              `「${playlist.title}」(${res.savedTracks}曲・48k) をオフライン保存しました`
            );
          }
        } else {
          showToast(res.error || 'オフライン保存に失敗しました');
        }
      });
    },
    [showToast]
  );

  const handleToggleTrackInPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      rememberTrack(track);
      const target = userPlaylists.find((p) => p.id === playlistId);
      if (!target) return;

      const exists = target.trackIds.includes(track.id);
      const nextPlaylist: Playlist = {
        ...target,
        trackIds: exists
          ? target.trackIds.filter((id) => id !== track.id)
          : [...target.trackIds, track.id],
        updatedAt: Date.now(),
      };

      setUserPlaylists((prev) => prev.map((p) => (p.id === playlistId ? nextPlaylist : p)));

      if (exists) {
        showToast(`「${target.title}」から削除しました`);
        return;
      }

      const isOfflineSaved = Boolean(offlineCache.cachedPlaylists[playlistId]);
      const isAlreadyCached = Boolean(track.videoId && offlineCache.cachedVideoIds.has(track.videoId));

      if (isOfflineSaved && !isAlreadyCached && !track.isLive) {
        const nextTracks = nextPlaylist.trackIds
          .map((id) => (id === track.id ? track : trackMap.get(id)))
          .filter((t): t is Track => Boolean(t));
        showToast(`「${target.title}」に追加しました`, {
          label: '48k保存',
          onClick: () => triggerOfflinePlaylistDownload(nextPlaylist, nextTracks),
        });
      } else {
        showToast(`「${target.title}」に追加しました`);
      }
    },
    [
      offlineCache.cachedPlaylists,
      offlineCache.cachedVideoIds,
      rememberTrack,
      setUserPlaylists,
      showToast,
      trackMap,
      triggerOfflinePlaylistDownload,
      userPlaylists,
    ]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      setUserPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId
            ? { ...p, trackIds: p.trackIds.filter((id) => id !== track.id), updatedAt: Date.now() }
            : p
        )
      );
      showToast('プレイリストから削除しました');
    },
    [setUserPlaylists, showToast]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      setUserPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      setPendingDeletePlaylistId(null);
      setActivePlaylistId(null);
      setActiveView('library');
      setLibraryTab('playlists');
      showToast('プレイリストを削除しました');
    },
    [setUserPlaylists, showToast]
  );

  // Search Execution (supports YouTube URL paste + YouTube Music songs-only proxy + curated fallback)
  const executeSearch = useCallback(
    async (rawQuery: string, overrideMusicOnly?: boolean) => {
      const q = rawQuery.trim();
      const useMusicOnly = overrideMusicOnly ?? musicOnlySearch;
      setSearchQuery(rawQuery);
      setSubmittedQuery(q);
      setActiveView('search');
      if (!q) {
        setSearchResults([]);
        setSearchNote(null);
        return;
      }

      setRecentSearches((prev) => [q, ...prev.filter((item) => item !== q)].slice(0, 8));
      setSearchLoading(true);
      setSearchNote(null);

      // Direct track URL detection
      const directVideoId = extractYouTubeVideoId(q);
      if (directVideoId) {
        let title = `トラック (${directVideoId})`;
        let artist = '外部トラック';
        let thumbnail = `https://i.ytimg.com/vi/${directVideoId}/hqdefault.jpg`;
        try {
          const res = await fetch(`/api/oembed?videoId=${encodeURIComponent(directVideoId)}`);
          if (res.ok) {
            const data = (await res.json()) as {
              found?: boolean;
              title?: string;
              artist?: string;
              thumbnail?: string;
            };
            if (data.found) {
              if (data.title) title = data.title;
              if (data.artist) artist = data.artist;
              if (data.thumbnail) thumbnail = data.thumbnail;
            }
          }
        } catch {
          // Keep default direct metadata
        }
        const directTrack: Track = {
          id: `yt-${directVideoId}`,
          videoId: directVideoId,
          title,
          artist,
          album: 'URLから追加',
          durationSec: 0,
          thumbnail,
          genre: 'ダイレクト再生',
          accentColor: '#48749E',
          source: 'direct',
        };
        setSearchResults([directTrack]);
        setSearchNote('楽曲URLを検出しました。再生ボタンからすぐ再生できます。');
        setSearchLoading(false);
        return;
      }

      // Live music search proxy
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(q)}&musicOnly=${useMusicOnly ? '1' : '0'}`
        );
        if (res.ok) {
          const data = (await res.json()) as { results?: Track[]; source?: string };
          if (Array.isArray(data.results) && data.results.length > 0) {
            setSearchResults(data.results);
            if (data.source === 'youtube_music') {
              setSearchNote('公式トラック・音楽リリースのみを表示しています');
            }
            setSearchLoading(false);
            return;
          }
        }
      } catch {
        // Fallback smoothly below
      }

      // Fallback to local user library filter
      setSearchResults([]);
      const localHits = filterTracks(userLibraryTracks, q);
      if (localHits.length > 0) {
        setSearchNote('外部検索に接続できないため、ライブラリから一致する楽曲を表示しています。');
      }
      setSearchLoading(false);
    },
    [musicOnlySearch, setRecentSearches, userLibraryTracks]
  );

  // Synced Lyrics Fetching (with IndexedDB offline cache support)
  useEffect(() => {
    if (!currentTrack || (!nowPlayingOpen || nowPlayingTab !== 'lyrics')) return;
    let cancelled = false;
    setLyricsLoading(true);
    setLyricsNotFound(false);
    setLyricsLines([]);
    setPlainLyrics(null);

    const applyLyricsResult = (data: LyricsResult) => {
      if (data.syncedLyrics) {
        const parsed = parseLrcLyrics(data.syncedLyrics);
        if (parsed.length > 0) {
          setLyricsLines(parsed);
        } else {
          setPlainLyrics(data.plainLyrics || data.syncedLyrics);
        }
      } else if (data.plainLyrics) {
        setPlainLyrics(data.plainLyrics);
      } else {
        setLyricsNotFound(true);
      }
    };

    const loadLyrics = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const cached = await getCachedLyrics(currentTrack.title, currentTrack.artist);
        if (cancelled) return;
        if (cached) applyLyricsResult(cached);
        else setLyricsNotFound(true);
        return;
      }

      try {
        const res = await fetch(
          `/api/lyrics?title=${encodeURIComponent(currentTrack.title)}&artist=${encodeURIComponent(currentTrack.artist)}`
        );
        const data = (await res.json()) as LyricsResult;
        if (cancelled) return;
        if (data.found) {
          void saveCachedLyrics(currentTrack.title, currentTrack.artist, data);
        }
        applyLyricsResult(data);
      } catch {
        const cached = await getCachedLyrics(currentTrack.title, currentTrack.artist);
        if (cancelled) return;
        if (cached) applyLyricsResult(cached);
        else setLyricsNotFound(true);
      }
    };

    void loadLyrics().finally(() => {
      if (!cancelled) setLyricsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [currentTrack, nowPlayingOpen, nowPlayingTab, lyricsNonce]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (incomingAirShare) setIncomingAirShare(null);
        else if (airShareOpen) setAirShareOpen(false);
        else if (equalizerOpen) setEqualizerOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (shortcutsOpen) setShortcutsOpen(false);
        else if (createPlaylistOpen) {
          setCreatePlaylistOpen(false);
          setEditingPlaylist(null);
        } else if (playlistTargetTrack) setPlaylistTargetTrack(null);
        else if (nowPlayingOpen) setNowPlayingOpen(false);
        return;
      }

      if (isFormField) return;

      if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === 'ArrowRight' && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        handleSeek(Math.min(durationSec || currentTrack.durationSec, currentTimeSec + 10));
      } else if (e.key === 'ArrowLeft' && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        handleSeek(Math.max(0, currentTimeSec - 10));
      } else if (e.shiftKey && (e.key === 'N' || e.key === 'n')) {
        e.preventDefault();
        handleNext();
      } else if (e.shiftKey && (e.key === 'P' || e.key === 'p')) {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'm' || e.key === 'M') {
        setMuted((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        handleCycleRepeat();
      } else if (e.key === 'e' || e.key === 'E') {
        setEqualizerOpen((prev) => !prev);
      } else if ((e.key === 'l' || e.key === 'L') && currentTrack) {
        handleToggleLike(currentTrack);
      } else if (e.key === 'q' || e.key === 'Q') {
        if (currentTrack) {
          setNowPlayingTab('queue');
          setNowPlayingOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    incomingAirShare,
    airShareOpen,
    equalizerOpen,
    settingsOpen,
    shortcutsOpen,
    createPlaylistOpen,
    playlistTargetTrack,
    nowPlayingOpen,
    handleTogglePlay,
    handleCycleRepeat,
    currentTrack,
    durationSec,
    currentTimeSec,
    handleSeek,
    handleNext,
    handlePrev,
    handleToggleLike,
  ]);

  // Derived lists
  const localSearchMatches = useMemo(
    () => filterTracks(userLibraryTracks, submittedQuery),
    [userLibraryTracks, submittedQuery]
  );

  const exploreTracks = useMemo(
    () => filterTracks(userLibraryTracks, '', selectedGenre),
    [userLibraryTracks, selectedGenre]
  );

  const activePlaylist = useMemo(
    () => allPlaylists.find((p) => p.id === activePlaylistId) || null,
    [allPlaylists, activePlaylistId]
  );

  const activePlaylistTracks = useMemo(
    () =>
      activePlaylist
        ? activePlaylist.trackIds.map((id) => trackMap.get(id)).filter((t): t is Track => Boolean(t))
        : [],
    [activePlaylist, trackMap]
  );

  const relatedTracks = useMemo(() => {
    if (!currentTrack) return [];
    const seen = new Set<string>([currentTrack.videoId]);
    const combined: Track[] = [];
    for (const t of liveRelatedTracks) {
      if (!seen.has(t.videoId)) {
        seen.add(t.videoId);
        combined.push(t);
      }
    }
    for (const t of userLibraryTracks) {
      if (
        !seen.has(t.videoId) &&
        (t.genre === currentTrack.genre || t.artist === currentTrack.artist)
      ) {
        seen.add(t.videoId);
        combined.push(t);
      }
    }
    return combined.slice(0, 12);
  }, [currentTrack, liveRelatedTracks, userLibraryTracks]);

  // Export / Import Library JSON
  const handleExportBackup = useCallback(() => {
    const snapshot = buildLibraryBackup(userPlaylists, likedIds, historyTracks, savedTracks);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hibiki-library-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ライブラリをJSON形式で保存しました');
  }, [userPlaylists, likedIds, historyTracks, savedTracks, showToast]);

  const handleImportBackup = useCallback(
    (raw: string) => {
      const parsed = parseLibraryBackup(raw);
      if (!parsed) {
        showToast('バックアップファイルの形式が正しくありません');
        return;
      }
      setUserPlaylists(parsed.playlists);
      setLikedIds(parsed.likedTrackIds);
      setHistoryTracks(parsed.historyTracks);
      setSavedTracks(parsed.savedTracks);
      showToast('ライブラリを復元しました');
    },
    [setUserPlaylists, setLikedIds, setHistoryTracks, setSavedTracks, showToast]
  );

  const featuredCover = useMemo(() => {
    if (!featuredPlaylist) return undefined;
    if (featuredPlaylist.cover) return featuredPlaylist.cover;
    const firstId = featuredPlaylist.trackIds[0];
    return firstId ? trackMap.get(firstId)?.thumbnail : undefined;
  }, [featuredPlaylist, trackMap]);

  const activeArtworkSrc = currentTrack?.thumbnail || featuredCover;
  const fallbackAccentHex = currentTrack?.accentColor || featuredPlaylist?.accentColor || '#48749E';
  const accentHex = useArtworkAccent(activeArtworkSrc, fallbackAccentHex);
  const [accentR, accentG, accentB] = parseHexRgb(accentHex);
  const accentInk = getAccentContrastInk(accentHex);
  const rootAccentStyle = {
    '--hibiki-accent': accentHex,
    '--hibiki-accent-rgb': `${accentR}, ${accentG}, ${accentB}`,
    '--hibiki-accent-ink': accentInk,
  } as CSSProperties;

  return (
    <div
      style={rootAccentStyle}
      className="relative flex h-screen w-full overflow-hidden bg-[#E9ECEF] text-[#101216] dark:bg-[#0E0F12] dark:text-[#F4F6F9]"
    >
      {/* Subtle static ambient accent wash on brushed aluminum canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(62% 52% at 86% 6%, rgba(var(--hibiki-accent-rgb), 0.16) 0%, transparent 72%), radial-gradient(48% 42% at 12% 96%, rgba(var(--hibiki-accent-rgb), 0.11) 0%, transparent 72%)',
        }}
      />

      {/* Full-Width Spatial Shell */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          activeView={activeView}
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          isPlaying={isPlaying}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onNavigate={(view) => {
            setActiveView(view);
            setPendingDeletePlaylistId(null);
          }}
          onSearchQueryChange={setSearchQuery}
          onSubmitSearch={executeSearch}
          onCreatePlaylist={() => {
            setEditingPlaylist(null);
            setPlaylistTargetTrack(null);
            setCreatePlaylistOpen(true);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAirShare={openAirShareFromTopBar}
          onGoHome={() => {
            setActiveView('home');
            setPendingDeletePlaylistId(null);
          }}
        />

        <main className="flex-1 overflow-x-hidden overflow-y-auto px-4 pt-3 pb-[154px] sm:px-8 lg:px-12 lg:pt-6 lg:pb-[118px]">
          <div
            key={`${activeView}-${activePlaylistId || 'root'}`}
            className="alu-view-in mx-auto w-full max-w-[1440px]"
          >
            {activeView === 'home' && (
              <HomeView
                featuredPlaylist={featuredPlaylist}
                curatedPlaylists={CURATED_PLAYLISTS}
                userPlaylists={userPlaylists}
                quickPicks={quickPicks}
                historyTracks={historyTracks}
                trackMap={trackMap}
                cachedPlaylists={offlineCache.cachedPlaylists}
                cachedVideoIds={offlineCache.cachedVideoIds}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                onAirShareTrack={openAirShareTrack}
                onOpenPlaylist={(pl) => {
                  setActivePlaylistId(pl.id);
                  setActiveView('playlist');
                }}
                onPlayPlaylist={handlePlayPlaylist}
                onSeeAllTracks={() => setActiveView('library')}
              />
            )}

            {activeView === 'explore' && (
              <ExploreView
                selectedGenre={selectedGenre}
                onSelectGenre={setSelectedGenre}
                filteredTracks={exploreTracks}
                curatedPlaylists={CURATED_PLAYLISTS}
                cachedPlaylists={offlineCache.cachedPlaylists}
                cachedVideoIds={offlineCache.cachedVideoIds}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                onAirShareTrack={openAirShareTrack}
                onOpenPlaylist={(pl) => {
                  setActivePlaylistId(pl.id);
                  setActiveView('playlist');
                }}
                onPlayPlaylist={handlePlayPlaylist}
              />
            )}

            {activeView === 'search' && (
              <SearchView
                query={submittedQuery}
                results={searchResults}
                localMatches={localSearchMatches}
                loading={searchLoading}
                sourceNote={searchNote}
                recentSearches={recentSearches}
                musicOnlySearch={musicOnlySearch}
                onToggleMusicOnlySearch={(next) => {
                  setMusicOnlySearch(next);
                  if (submittedQuery.trim()) {
                    void executeSearch(submittedQuery, next);
                  }
                }}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                onAirShareTrack={openAirShareTrack}
                onRunSearch={executeSearch}
                onClearRecent={() => setRecentSearches([])}
              />
            )}

            {activeView === 'library' && (
              <LibraryView
                activeTab={libraryTab}
                onTabChange={setLibraryTab}
                likedTracks={likedTracks}
                userPlaylists={userPlaylists}
                historyTracks={historyTracks}
                cachedPlaylists={offlineCache.cachedPlaylists}
                cachedVideoIds={offlineCache.cachedVideoIds}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                onAirShareTrack={openAirShareTrack}
                onCreatePlaylist={() => {
                  setEditingPlaylist(null);
                  setPlaylistTargetTrack(null);
                  setCreatePlaylistOpen(true);
                }}
                onOpenPlaylist={(pl) => {
                  setActivePlaylistId(pl.id);
                  setActiveView('playlist');
                }}
                onPlayPlaylist={handlePlayPlaylist}
                onClearHistory={() => {
                  setHistoryTracks([]);
                  showToast('再生履歴を消去しました');
                }}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onOpenEqualizer={() => setEqualizerOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenShortcuts={() => setShortcutsOpen(true)}
              />
            )}

            {activeView === 'playlist' && activePlaylist && (
              <div>
                {pendingDeletePlaylistId === activePlaylist.id && (
                  <div className="alu-panel mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-[13px] text-[#101216] dark:text-[#F4F6F9]">
                    <span>「{activePlaylist.title}」を削除しますか？</span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPendingDeletePlaylistId(null)}
                        className="alu-circle-btn rounded-full px-3.5 py-1.5 text-[11px] font-medium text-[#4E5460] transition-colors hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-[#F4F6F9]"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePlaylist(activePlaylist.id)}
                        className="alu-accent-btn rounded-full px-4 py-1.5 text-[11px] font-semibold transition-transform hover:scale-[1.03] active:scale-[0.97]"
                      >
                        削除する
                      </button>
                    </div>
                  </div>
                )}
                <PlaylistDetailView
                  playlist={activePlaylist}
                  tracks={activePlaylistTracks}
                  offlineRecord={offlineCache.cachedPlaylists[activePlaylist.id] || null}
                  downloadProgress={
                    offlineCache.activeDownload?.playlistId === activePlaylist.id
                      ? offlineCache.activeDownload
                      : null
                  }
                  anotherDownloadActive={Boolean(
                    offlineCache.activeDownload &&
                      offlineCache.activeDownload.playlistId !== activePlaylist.id
                  )}
                  cachedVideoIds={offlineCache.cachedVideoIds}
                  onDownloadOffline={() =>
                    triggerOfflinePlaylistDownload(activePlaylist, activePlaylistTracks)
                  }
                  onCancelDownload={() => cancelPlaylistDownload(activePlaylist.id)}
                  onRemoveOffline={() => {
                    void removePlaylistOffline(activePlaylist.id).then(() => {
                      showToast(`「${activePlaylist.title}」のオフラインキャッシュを削除しました`);
                    });
                  }}
                  currentTrackId={currentTrack?.id || null}
                  isPlaying={isPlaying}
                  likedIds={likedIds}
                  onPlayTrack={handlePlayTrack}
                  onToggleLike={handleToggleLike}
                  onAddToQueue={handleAddToQueue}
                  onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                  onAirShareTrack={openAirShareTrack}
                  onPlayAll={(shouldShuffle) => handlePlayPlaylist(activePlaylist, shouldShuffle)}
                  onAirSharePlaylist={() => openAirSharePlaylist(activePlaylist, activePlaylistTracks)}
                  onEditPlaylist={
                    activePlaylist.isCurated
                      ? undefined
                      : () => {
                          setEditingPlaylist(activePlaylist);
                          setCreatePlaylistOpen(true);
                        }
                  }
                  onDeletePlaylist={
                    activePlaylist.isCurated
                      ? undefined
                      : () => setPendingDeletePlaylistId(activePlaylist.id)
                  }
                  onRemoveTrack={
                    activePlaylist.isCurated
                      ? undefined
                      : (track) => handleRemoveTrackFromPlaylist(activePlaylist.id, track)
                  }
                />
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Persistent Bottom Player Bar */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        buffering={ytPlayer.buffering}
        bufferedRanges={ytPlayer.bufferedRanges}
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeatMode={repeatMode}
        eqEnabled={eqSettings.enabled}
        isLiked={currentTrack ? likedIds.includes(currentTrack.id) : false}
        nowPlayingOpen={nowPlayingOpen}
        activeTab={nowPlayingTab}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={handleSeek}
        onVolumeChange={(v) => {
          setVolume(v);
          if (v > 0 && muted) setMuted(false);
        }}
        onToggleMute={() => setMuted((prev) => !prev)}
        onToggleShuffle={() => setShuffle((prev) => !prev)}
        onCycleRepeat={handleCycleRepeat}
        onToggleLike={handleToggleLike}
        onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onOpenNowPlaying={(tab) => {
          if (tab) setNowPlayingTab(tab);
          if (currentTrack) setNowPlayingOpen(true);
        }}
      />

      {/* Mobile Bottom Nav */}
      <MobileNav
        activeView={activeView}
        onNavigate={(view) => {
          setActiveView(view);
          setPendingDeletePlaylistId(null);
        }}
      />

      {/* Expanded Now Playing Studio Overlay */}
      <NowPlayingOverlay
        open={nowPlayingOpen}
        track={currentTrack}
        queue={queue}
        relatedTracks={relatedTracks}
        isPlaying={isPlaying}
        buffering={ytPlayer.buffering}
        bufferedRanges={ytPlayer.bufferedRanges}
        isLiked={currentTrack ? likedIds.includes(currentTrack.id) : false}
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        shuffle={shuffle}
        repeatMode={repeatMode}
        autoPlayNext={autoPlayNext}
        lowQualityMode={lowQualityMode}
        eqEnabled={eqSettings.enabled}
        activeTab={nowPlayingTab}
        playbackRate={playbackRate}
        sleepTimerMin={sleepTimerMin}
        lyricsLines={lyricsLines}
        plainLyrics={plainLyrics}
        lyricsLoading={lyricsLoading}
        lyricsNotFound={lyricsNotFound}
        playerError={playerError}
        onClose={() => setNowPlayingOpen(false)}
        onTabChange={setNowPlayingTab}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={handleSeek}
        onToggleLike={handleToggleLike}
        onToggleShuffle={() => setShuffle((prev) => !prev)}
        onCycleRepeat={handleCycleRepeat}
        onToggleAutoPlayNext={() => {
          setAutoPlayNext((prev) => {
            const next = !prev;
            showToast(next ? '自動再生をオンにしました' : '自動再生をオフにしました');
            return next;
          });
        }}
        onToggleLowQuality={() => {
          setLowQualityMode((prev) => {
            const next = !prev;
            showToast(next ? '省データ音質 (48kbps) をオンにしました' : '標準音質 (128kbps) に戻しました');
            return next;
          });
        }}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
        onAirShareTrack={openAirShareTrack}
        onPlayTrack={(t) => handlePlayTrack(t, queue)}
        onRemoveQueueItem={(idx) => setQueue((prev) => prev.filter((_, i) => i !== idx))}
        onMoveQueueItem={(from, to) => setQueue((prev) => moveArrayItem(prev, from, to))}
        onShuffleQueue={() => {
          setQueue((prev) => {
            if (!currentTrack) return [...prev].sort(() => Math.random() - 0.5);
            const rest = prev.filter((t) => t.id !== currentTrack.id).sort(() => Math.random() - 0.5);
            return [currentTrack, ...rest];
          });
          showToast('キューをシャッフルしました');
        }}
        onClearQueue={() => {
          setQueue(currentTrack ? [currentTrack] : []);
          showToast('再生中の曲以外をキューから削除しました');
        }}
        onPlaybackRateChange={setPlaybackRate}
        onSleepTimerChange={(min) => {
          setSleepTimerMin(min);
          showToast(min ? `スリープタイマーを${min}分に設定しました` : 'スリープタイマーを解除しました');
        }}
        onRetryLyrics={() => setLyricsNonce((n) => n + 1)}
      />

      {/* Modals */}
      <CreatePlaylistModal
        open={createPlaylistOpen}
        mode={editingPlaylist ? 'edit' : 'create'}
        initialTitle={editingPlaylist?.title || ''}
        initialDescription={editingPlaylist?.description || ''}
        onClose={() => {
          setCreatePlaylistOpen(false);
          setEditingPlaylist(null);
        }}
        onSave={handleSavePlaylist}
      />

      <AddToPlaylistModal
        track={playlistTargetTrack}
        playlists={allPlaylists}
        offlineCachedPlaylists={offlineCache.cachedPlaylists}
        isTrackOfflineCached={Boolean(
          playlistTargetTrack?.videoId &&
            offlineCache.cachedVideoIds.has(playlistTargetTrack.videoId)
        )}
        downloadingPlaylistId={offlineCache.activeDownload?.playlistId || null}
        onClose={() => setPlaylistTargetTrack(null)}
        onToggleTrack={handleToggleTrackInPlaylist}
        onSaveTrackToOfflinePlaylist={(playlist, track) => {
          const tracks = playlist.trackIds
            .map((id) => (id === track.id ? track : trackMap.get(id)))
            .filter((t): t is Track => Boolean(t));
          triggerOfflinePlaylistDownload(playlist, tracks);
        }}
        onCreateNew={() => {
          setEditingPlaylist(null);
          setCreatePlaylistOpen(true);
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <AirShareModal
        open={airShareOpen}
        initialMode={airShareMode}
        target={airShareTarget}
        onClose={() => setAirShareOpen(false)}
        onDecoded={(payload) => {
          setAirShareOpen(false);
          receiveAirSharePayload(payload);
        }}
        onNotify={showToast}
      />

      <AirShareReceiveModal
        payload={incomingAirShare}
        onClose={() => setIncomingAirShare(null)}
        onPlayTrack={(track) => handlePlayTrack(track)}
        onAddTrackToQueue={handleAddToQueue}
        onAddTrackToPlaylist={(track) => setPlaylistTargetTrack(track)}
        onSavePlaylist={handleSaveAirSharePlaylist}
        onPlayPlaylist={(tracks) => {
          if (tracks.length > 0) handlePlayTrack(tracks[0], tracks);
        }}
      />

      <PlaybackSettingsModal
        open={settingsOpen}
        gasProxyUrl={gasProxyUrl}
        autoPlayNext={autoPlayNext}
        lowQualityMode={lowQualityMode}
        backgroundPlay={backgroundPlay}
        musicOnlySearch={musicOnlySearch}
        eqEnabled={eqSettings.enabled}
        theme={theme}
        cachedPlaylistCount={Object.keys(offlineCache.cachedPlaylists).length}
        cachedTrackCount={offlineCache.cachedVideoIds.size}
        cachedAudioBytes={offlineCache.totalAudioBytes}
        cachedArtworkCount={artworkCacheCount}
        onToggleTheme={handleToggleTheme}
        onClearOfflineCache={() => {
          void clearAllOfflineCache().then(() => {
            setArtworkCacheCount(0);
            showToast('オフラインキャッシュをすべて消去しました');
          });
        }}
        onClose={() => setSettingsOpen(false)}
        onGasProxyUrlChange={setGasProxyUrl}
        onAutoPlayNextChange={setAutoPlayNext}
        onLowQualityModeChange={setLowQualityMode}
        onBackgroundPlayChange={setBackgroundPlay}
        onMusicOnlySearchChange={setMusicOnlySearch}
        onOpenEqualizer={() => setEqualizerOpen(true)}
      />

      <EqualizerModal
        open={equalizerOpen}
        settings={eqSettings}
        isLiveAudioActive={ytPlayer.isDirectAudioActive}
        eqRuntimeState={ytPlayer.eqRuntimeState}
        onResumeEq={ytPlayer.resumeEq}
        onClose={() => setEqualizerOpen(false)}
        onChange={(next) => {
          setEqSettings(next);
          ytPlayer.applyEqSettings(next);
        }}
      />

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator />

      {/* Minimal Toast Notification with optional one-click action */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`mono-toast-enter alu-sheet fixed bottom-[144px] left-1/2 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-full px-5 py-2 text-center text-[12px] font-medium tracking-[0.02em] text-[#101216] dark:text-[#F4F6F9] lg:bottom-[104px] ${
            toast.actionLabel ? 'z-40' : 'z-30'
          }`}
        >
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onAction;
                setToast(null);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                fn?.();
              }}
              className="alu-accent-btn shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-transform hover:scale-[1.04] active:scale-95"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
