import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CURATED_PLAYLISTS, CURATED_TRACKS } from './data/catalog';
import { useLocalStorage } from './hooks/useLocalStorage';
import { fetchEducationParameterText, useYouTubePlayer } from './hooks/useYouTubePlayer';
import {
  AddToPlaylistModal,
  CreatePlaylistModal,
  PlaybackSettingsModal,
  ShortcutsModal,
} from './components/Modals';
import { EqualizerModal } from './components/EqualizerModal';
import { MobileNav } from './components/MobileNav';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ExploreView, HomeView, LibraryView, PlaylistDetailView, SearchView } from './components/Views';
import { useBackgroundMediaSession } from './hooks/useBackgroundMediaSession';
import type {
  EmbedMode,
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
import { DEFAULT_EQ_SETTINGS } from './utils/equalizer';
import {
  buildLibraryBackup,
  extractYouTubeVideoId,
  filterTracks,
  getNextTrackIndex,
  getPrevTrackIndex,
  moveArrayItem,
  parseLibraryBackup,
  parseLrcLyrics,
  pickAutoPlayNextTrack,
  pickNextRelatedTrack,
} from './utils/musicUtils';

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
  const [embedMode, setEmbedMode] = useLocalStorage<EmbedMode>('hibiki_embed_mode', 'education');
  const [gasProxyUrl, setGasProxyUrl] = useLocalStorage<string>('hibiki_gas_proxy', '');
  const [autoPlayNext, setAutoPlayNext] = useLocalStorage<boolean>('hibiki_autoplay_next', true);
  const [lowQualityMode, setLowQualityMode] = useLocalStorage<boolean>('hibiki_low_quality', false);
  const [preventEduFullscreen, setPreventEduFullscreen] = useLocalStorage<boolean>('hibiki_prevent_edu_fs', true);
  const [backgroundPlay, setBackgroundPlay] = useLocalStorage<boolean>('hibiki_background_play', true);
  const [musicOnlySearch, setMusicOnlySearch] = useLocalStorage<boolean>('hibiki_music_only_search', true);
  const [eqSettings, setEqSettings] = useLocalStorage<EqSettings>('hibiki_eq_settings', DEFAULT_EQ_SETTINGS);

  // Live Playback State
  const [queue, setQueue] = useState<Track[]>(CURATED_PLAYLISTS[0].trackIds
    .map((id) => CURATED_TRACKS.find((t) => t.id === id))
    .filter((t): t is Track => Boolean(t)));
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

  // Toast Feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Refs for persistent YouTube player & search
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);

  const allPlaylists = useMemo(() => [...userPlaylists, ...CURATED_PLAYLISTS], [userPlaylists]);

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of CURATED_TRACKS) map.set(t.id, t);
    for (const t of savedTracks) map.set(t.id, t);
    for (const t of historyTracks) map.set(t.id, t);
    for (const t of searchResults) map.set(t.id, t);
    for (const t of queue) map.set(t.id, t);
    return map;
  }, [savedTracks, historyTracks, searchResults, queue]);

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

  useEffect(() => {
    if (!currentTrack) {
      setLiveRelatedTracks([]);
      liveRelatedForRef.current = null;
      return;
    }
    let cancelled = false;
    const vid = currentTrack.videoId;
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
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  // Handlers for Next / Ended referenced by YouTube player hook
  const playTrackRef = useRef<(track: Track, contextTracks?: Track[]) => void>(() => {});
  const endedRef = useRef<() => void>(() => {});

  const ytPlayer = useYouTubePlayer({
    containerRef: ytContainerRef,
    videoId: currentTrack?.videoId || null,
    trackDurationSec: currentTrack?.durationSec || durationSec || 0,
    isLive: currentTrack?.isLive,
    embedMode,
    gasProxyUrl,
    lowQualityMode,
    preventEduFullscreen,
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

  // Keep persistent YouTube iframe hidden in viewport for cross-origin audio playback
  useEffect(() => {
    const el = ytContainerRef.current;
    if (!el) return;

    el.style.position = 'fixed';
    if (currentTrack && !ytPlayer.isDirectAudioActive) {
      // Keep active iframe players inside the viewport at real dimensions behind the opaque shell
      // so browser autoplay and IntersectionObserver do not suspend audio/fallback playback.
      el.style.left = '0px';
      el.style.top = '0px';
      el.style.width = '320px';
      el.style.height = '180px';
      el.style.opacity = '0.01';
    } else {
      el.style.left = '-9999px';
      el.style.top = '0px';
      el.style.width = '1px';
      el.style.height = '1px';
      el.style.opacity = '0';
    }
    el.style.pointerEvents = 'none';
    el.style.zIndex = '-1';
    el.style.borderRadius = '0px';
  }, [currentTrack, ytPlayer.isDirectAudioActive]);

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

      setHistoryTracks((prev) => [track, ...prev.filter((h) => h.id !== track.id)].slice(0, 50));
      ytPlayer.loadAndPlay(track.videoId, true);
    },
    [currentTrack, isPlaying, ytPlayer, rememberTrack, setHistoryTracks]
  );

  playTrackRef.current = handlePlayTrack;

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) {
      const first = queue[0] || CURATED_TRACKS[0];
      if (first) handlePlayTrack(first, queue.length > 0 ? queue : CURATED_TRACKS);
      return;
    }
    if (isPlaying) {
      ytPlayer.pause();
      setIsPlaying(false);
    } else {
      ytPlayer.play();
      setIsPlaying(true);
    }
  }, [currentTrack, isPlaying, queue, handlePlayTrack, ytPlayer]);

  const startAutoPlayTrack = useCallback(
    (nextAuto: Track) => {
      rememberTrack(nextAuto);
      setQueue((prev) => (prev.some((t) => t.id === nextAuto.id || t.videoId === nextAuto.videoId) ? prev : [...prev, nextAuto]));
      setCurrentTrack(nextAuto);
      setCurrentTimeSec(0);
      setDurationSec(nextAuto.durationSec || 0);
      setPlayerError(null);
      setIsPlaying(true);
      setHistoryTracks((prev) => [nextAuto, ...prev.filter((h) => h.id !== nextAuto.id)].slice(0, 50));
      ytPlayer.loadAndPlay(nextAuto.videoId, true);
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
            const picked = pickNextRelatedTrack(currentTrack, queue, liveRelatedTracks, CURATED_TRACKS);
            if (picked) {
              startAutoPlayTrack(picked);
              return;
            }
          }

          if (currentTrack && !autoPlayPendingRef.current) {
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
                const picked = pickNextRelatedTrack(snapshotTrack, snapshotQueue, fetched, CURATED_TRACKS);
                if (picked) {
                  startAutoPlayTrack(picked);
                } else {
                  setIsPlaying(false);
                }
              })
              .catch(() => {
                const fallback = pickAutoPlayNextTrack(snapshotTrack, snapshotQueue, CURATED_TRACKS);
                if (fallback) startAutoPlayTrack(fallback);
                else setIsPlaying(false);
              })
              .finally(() => {
                autoPlayPendingRef.current = false;
              });
            return;
          }

          const nextAuto = pickAutoPlayNextTrack(currentTrack, queue, CURATED_TRACKS);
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
      setHistoryTracks((prev) => [nextTrack, ...prev.filter((h) => h.id !== nextTrack.id)].slice(0, 50));
      ytPlayer.loadAndPlay(nextTrack.videoId, true);
    },
    [
      queue,
      currentTrack,
      shuffle,
      repeatMode,
      autoPlayNext,
      liveRelatedTracks,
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
    ytPlayer.loadAndPlay(prevTrack.videoId, true);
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
    isDirectAudioActive: ytPlayer.isDirectAudioActive,
    currentTimeSec,
    durationSec: currentTrack?.durationSec || durationSec || 0,
    playbackRate,
    backgroundPlay,
    onPlay: () => {
      if (!currentTrack) {
        const first = queue[0] || CURATED_TRACKS[0];
        if (first) handlePlayTrack(first, queue.length > 0 ? queue : CURATED_TRACKS);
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

  const handleEmbedModeChange = useCallback(
    (mode: EmbedMode) => {
      setEmbedMode(mode);
      setPlayerError(null);
      const label =
        mode === 'direct'
          ? 'Hibiki Direct'
          : mode === 'education'
            ? 'YouTube Education'
            : mode === 'nocookie'
              ? 'YouTube No-Cookie'
              : '通常埋め込み';
      showToast(`再生エンジンを ${label} に切り替えました`);
    },
    [setEmbedMode, showToast]
  );

  const handleRefreshEducationParams = useCallback(async () => {
    try {
      await fetchEducationParameterText(true);
      showToast('Educationパラメータを更新しました');
      return { ok: true, message: 'Spreadsheet A1パラメータを再取得しました。' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'パラメータの再取得に失敗しました。',
      };
    }
  }, [showToast]);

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
        accentColor: '#E83B3B',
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

  const handleToggleTrackInPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      rememberTrack(track);
      setUserPlaylists((prev) =>
        prev.map((p) => {
          if (p.id !== playlistId) return p;
          const exists = p.trackIds.includes(track.id);
          showToast(
            exists
              ? `「${p.title}」から削除しました`
              : `「${p.title}」に追加しました`
          );
          return {
            ...p,
            trackIds: exists ? p.trackIds.filter((id) => id !== track.id) : [...p.trackIds, track.id],
            updatedAt: Date.now(),
          };
        })
      );
    },
    [rememberTrack, setUserPlaylists, showToast]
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

      // Direct YouTube URL detection
      const directVideoId = extractYouTubeVideoId(q);
      if (directVideoId) {
        let title = `YouTube動画 (${directVideoId})`;
        let artist = 'YouTube';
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
          accentColor: '#E83B3B',
          source: 'direct',
        };
        setSearchResults([directTrack]);
        setSearchNote('YouTube URLを検出しました。再生ボタンからすぐ視聴できます。');
        setSearchLoading(false);
        return;
      }

      // Live YouTube / YouTube Music search proxy
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(q)}&musicOnly=${useMusicOnly ? '1' : '0'}`
        );
        if (res.ok) {
          const data = (await res.json()) as { results?: Track[]; source?: string };
          if (Array.isArray(data.results) && data.results.length > 0) {
            setSearchResults(data.results);
            if (data.source === 'youtube_music') {
              setSearchNote('YouTube Musicの楽曲のみを表示しています（通常の動画は除外）');
            }
            setSearchLoading(false);
            return;
          }
        }
      } catch {
        // Fallback smoothly below
      }

      // Fallback to local curated catalog filter
      setSearchResults([]);
      const localHits = filterTracks(CURATED_TRACKS, q);
      if (localHits.length > 0) {
        setSearchNote('外部検索に接続できないため、収録カタログから一致する楽曲を表示しています。');
      }
      setSearchLoading(false);
    },
    [musicOnlySearch, setRecentSearches]
  );

  // Synced Lyrics Fetching
  useEffect(() => {
    if (!currentTrack || (!nowPlayingOpen || nowPlayingTab !== 'lyrics')) return;
    let cancelled = false;
    setLyricsLoading(true);
    setLyricsNotFound(false);
    setLyricsLines([]);
    setPlainLyrics(null);

    fetch(
      `/api/lyrics?title=${encodeURIComponent(currentTrack.title)}&artist=${encodeURIComponent(currentTrack.artist)}`
    )
      .then((res) => res.json())
      .then((data: LyricsResult) => {
        if (cancelled) return;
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
      })
      .catch(() => {
        if (!cancelled) setLyricsNotFound(true);
      })
      .finally(() => {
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
        if (equalizerOpen) setEqualizerOpen(false);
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
  const likedTracks = useMemo(
    () => likedIds.map((id) => trackMap.get(id)).filter((t): t is Track => Boolean(t)),
    [likedIds, trackMap]
  );

  const localSearchMatches = useMemo(
    () => filterTracks(CURATED_TRACKS, submittedQuery),
    [submittedQuery]
  );

  const exploreTracks = useMemo(
    () => filterTracks(CURATED_TRACKS, '', selectedGenre),
    [selectedGenre]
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
    for (const t of CURATED_TRACKS) {
      if (
        !seen.has(t.videoId) &&
        (t.genre === currentTrack.genre || t.artist === currentTrack.artist)
      ) {
        seen.add(t.videoId);
        combined.push(t);
      }
    }
    return combined.slice(0, 12);
  }, [currentTrack, liveRelatedTracks]);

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

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0A0A0B] text-[#F4F4F5]">
      {/* Persistent Single YouTube IFrame Mount */}
      <div ref={ytContainerRef} aria-hidden="true" />

      {/* Left Sidebar (Desktop) */}
      <Sidebar
        activeView={activeView}
        activePlaylistId={activePlaylistId}
        playlists={allPlaylists}
        likedCount={likedIds.length}
        onNavigate={(view) => {
          setActiveView(view);
          setPendingDeletePlaylistId(null);
        }}
        onOpenPlaylist={(plId) => {
          setActivePlaylistId(plId);
          setActiveView('playlist');
          setPendingDeletePlaylistId(null);
        }}
        onOpenLiked={() => {
          setLibraryTab('liked');
          setActiveView('library');
        }}
        onCreatePlaylist={() => {
          setEditingPlaylist(null);
          setPlaylistTargetTrack(null);
          setCreatePlaylistOpen(true);
        }}
        embedMode={embedMode}
        eqEnabled={eqSettings.enabled}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onSubmitSearch={executeSearch}
          onCreatePlaylist={() => {
            setEditingPlaylist(null);
            setPlaylistTargetTrack(null);
            setCreatePlaylistOpen(true);
          }}
          onGoHome={() => setActiveView('home')}
        />

        <main className="flex-1 overflow-y-auto px-4 pt-6 pb-[136px] lg:px-8 lg:pt-8 lg:pb-[104px]">
          <div className="mx-auto w-full max-w-[1320px]">
            {activeView === 'home' && (
              <HomeView
                featuredPlaylist={CURATED_PLAYLISTS[0]}
                curatedPlaylists={CURATED_PLAYLISTS}
                quickPicks={CURATED_TRACKS}
                historyTracks={historyTracks}
                trackMap={trackMap}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                onOpenPlaylist={(pl) => {
                  setActivePlaylistId(pl.id);
                  setActiveView('playlist');
                }}
                onPlayPlaylist={handlePlayPlaylist}
                onSeeAllTracks={() => setActiveView('explore')}
              />
            )}

            {activeView === 'explore' && (
              <ExploreView
                selectedGenre={selectedGenre}
                onSelectGenre={setSelectedGenre}
                filteredTracks={exploreTracks}
                curatedPlaylists={CURATED_PLAYLISTS}
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
                currentTrackId={currentTrack?.id || null}
                isPlaying={isPlaying}
                likedIds={likedIds}
                onPlayTrack={handlePlayTrack}
                onToggleLike={handleToggleLike}
                onAddToQueue={handleAddToQueue}
                onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
              />
            )}

            {activeView === 'playlist' && activePlaylist && (
              <div>
                {pendingDeletePlaylistId === activePlaylist.id && (
                  <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E83B3B]/35 bg-[#E83B3B]/10 px-4 py-3 text-sm">
                    <span>「{activePlaylist.title}」を削除しますか？</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingDeletePlaylistId(null)}
                        className="rounded-md px-3 py-1.5 text-xs text-[#D4D4D8] hover:bg-white/[0.08]"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePlaylist(activePlaylist.id)}
                        className="rounded-md bg-[#E83B3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#F24C4C]"
                      >
                        削除する
                      </button>
                    </div>
                  </div>
                )}
                <PlaylistDetailView
                  playlist={activePlaylist}
                  tracks={activePlaylistTracks}
                  currentTrackId={currentTrack?.id || null}
                  isPlaying={isPlaying}
                  likedIds={likedIds}
                  onPlayTrack={handlePlayTrack}
                  onToggleLike={handleToggleLike}
                  onAddToQueue={handleAddToQueue}
                  onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                  onPlayAll={(shouldShuffle) => handlePlayPlaylist(activePlaylist, shouldShuffle)}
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
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeatMode={repeatMode}
        embedMode={embedMode}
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
        onEmbedModeChange={handleEmbedModeChange}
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
        isLiked={currentTrack ? likedIds.includes(currentTrack.id) : false}
        currentTimeSec={currentTimeSec}
        durationSec={durationSec}
        embedMode={embedMode}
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
        onEmbedModeChange={handleEmbedModeChange}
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
            showToast(next ? '強制最低画質モード (144p) をオンにしました' : '強制最低画質モードをオフにしました');
            return next;
          });
        }}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
        onClose={() => setPlaylistTargetTrack(null)}
        onToggleTrack={handleToggleTrackInPlaylist}
        onCreateNew={() => {
          setEditingPlaylist(null);
          setCreatePlaylistOpen(true);
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <PlaybackSettingsModal
        open={settingsOpen}
        embedMode={embedMode}
        gasProxyUrl={gasProxyUrl}
        autoPlayNext={autoPlayNext}
        lowQualityMode={lowQualityMode}
        preventEduFullscreen={preventEduFullscreen}
        backgroundPlay={backgroundPlay}
        musicOnlySearch={musicOnlySearch}
        eqEnabled={eqSettings.enabled}
        onClose={() => setSettingsOpen(false)}
        onEmbedModeChange={handleEmbedModeChange}
        onGasProxyUrlChange={setGasProxyUrl}
        onAutoPlayNextChange={setAutoPlayNext}
        onLowQualityModeChange={setLowQualityMode}
        onPreventEduFullscreenChange={setPreventEduFullscreen}
        onBackgroundPlayChange={setBackgroundPlay}
        onMusicOnlySearchChange={setMusicOnlySearch}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onRefreshEducationParams={handleRefreshEducationParams}
      />

      <EqualizerModal
        open={equalizerOpen}
        settings={eqSettings}
        isLiveAudioActive={ytPlayer.isDirectAudioActive}
        onClose={() => setEqualizerOpen(false)}
        onChange={setEqSettings}
      />

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[124px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#1C1C22] px-4 py-2 text-xs font-medium text-white shadow-xl lg:bottom-[94px]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
