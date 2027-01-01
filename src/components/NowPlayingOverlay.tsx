import { type TouchEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Pause,
  Play,
  Plus,
  QrCode,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { LyricsLine, NowPlayingTab, RepeatMode, Track } from '../types/music';
import type { BufferedRange } from '../hooks/useYouTubePlayer';
import { findActiveLyricIndex, formatDuration } from '../utils/musicUtils';
import {
  lockSwipeAxis,
  resolveDismissSwipe,
  resolveHorizontalSwipe,
  rubberBandOffset,
  type SwipeAxis,
} from '../utils/swipeGestures';
import { useCachedArtworkSrc } from '../utils/artworkCache';
import { ArtworkImage } from './ArtworkImage';
import { AudioEqualizerBars } from './AudioEqualizerBars';

interface NowPlayingOverlayProps {
  open: boolean;
  track: Track | null;
  queue: Track[];
  relatedTracks: Track[];
  isPlaying: boolean;
  buffering?: boolean;
  bufferedRanges?: BufferedRange[];
  isLiked: boolean;
  currentTimeSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoPlayNext: boolean;
  lowQualityMode: boolean;
  eqEnabled: boolean;
  activeTab: NowPlayingTab;
  playbackRate: number;
  sleepTimerMin: number | null;
  lyricsLines: LyricsLine[];
  plainLyrics: string | null;
  lyricsLoading: boolean;
  lyricsNotFound: boolean;
  playerError: string | null;
  onClose: () => void;
  onTabChange: (tab: NowPlayingTab) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: (track: Track) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutoPlayNext: () => void;
  onToggleLowQuality: () => void;
  onOpenEqualizer: () => void;
  onAddToPlaylist: (track: Track) => void;
  onAirShareTrack?: (track: Track) => void;
  onPlayTrack: (track: Track) => void;
  onRemoveQueueItem: (index: number) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onShuffleQueue: () => void;
  onClearQueue: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onSleepTimerChange: (min: number | null) => void;
  onRetryLyrics: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: 'オフ', value: null },
  { label: '15分', value: 15 },
  { label: '30分', value: 30 },
  { label: '45分', value: 45 },
  { label: '60分', value: 60 },
];

export function NowPlayingOverlay({
  open,
  track,
  queue,
  relatedTracks,
  isPlaying,
  buffering = false,
  bufferedRanges = [],
  isLiked,
  currentTimeSec,
  durationSec,
  shuffle,
  repeatMode,
  autoPlayNext,
  lowQualityMode,
  eqEnabled,
  activeTab,
  playbackRate,
  sleepTimerMin,
  lyricsLines,
  plainLyrics,
  lyricsLoading,
  lyricsNotFound,
  playerError,
  onClose,
  onTabChange,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutoPlayNext,
  onToggleLowQuality,
  onOpenEqualizer,
  onAddToPlaylist,
  onAirShareTrack,
  onPlayTrack,
  onRemoveQueueItem,
  onMoveQueueItem,
  onShuffleQueue,
  onClearQueue,
  onPlaybackRateChange,
  onSleepTimerChange,
  onRetryLyrics,
}: NowPlayingOverlayProps) {
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const scrollStageRef = useRef<HTMLDivElement | null>(null);
  const cachedBgArtwork = useCachedArtworkSrc(track?.thumbnail);
  const activeLyricIndex = findActiveLyricIndex(lyricsLines, currentTimeSec);

  // Gesture state:
  // - dismissY: swipe DOWN on header/handle (or artwork stage when scrolled to top) closes overlay
  // - artDragX: swipe LEFT/RIGHT on artwork disc switches next/prev track
  const headerSwipeRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const stageSwipeRef = useRef<{ x: number; y: number; t: number; axis: SwipeAxis; allowDismiss: boolean } | null>(null);
  const [dismissY, setDismissY] = useState(0);
  const [isDismissing, setIsDismissing] = useState(false);
  const [artDragX, setArtDragX] = useState(0);
  const [isArtDragging, setIsArtDragging] = useState(false);

  useEffect(() => {
    if (!open) {
      setDismissY(0);
      setIsDismissing(false);
      setArtDragX(0);
      setIsArtDragging(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || activeTab !== 'lyrics') return;
    const container = lyricsContainerRef.current;
    const activeEl = activeLyricRef.current;
    if (!container || !activeEl) return;
    if (container.scrollHeight <= container.clientHeight + 4) return;
    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const targetTop =
      container.scrollTop +
      (activeRect.top - containerRect.top) -
      container.clientHeight / 2 +
      activeEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [open, activeTab, activeLyricIndex]);

  if (!open || !track) return null;

  const effectiveDuration = track.isLive ? 0 : durationSec > 0 ? durationSec : track.durationSec || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTimeSec / effectiveDuration) * 100)) : 0;

  /* --- Header Swipe DOWN to Close --- */
  const onHeaderTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    headerSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  };

  const onHeaderTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const start = headerSwipeRef.current;
    if (!start || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - start.y;
    if (dy > 6) {
      setIsDismissing(true);
      setDismissY(rubberBandOffset(dy, 220));
    }
  };

  const onHeaderTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = headerSwipeRef.current;
    headerSwipeRef.current = null;
    setIsDismissing(false);
    if (!start) {
      setDismissY(0);
      return;
    }
    const touch = e.changedTouches[0];
    const shouldClose = resolveDismissSwipe({
      dx: touch.clientX - start.x,
      dy: touch.clientY - start.y,
      elapsedMs: Date.now() - start.t,
    });
    setDismissY(0);
    if (shouldClose) onClose();
  };

  /* --- Artwork Area Swipe LEFT/RIGHT (Next/Prev) & DOWN (Close) --- */
  const onStageTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, select, button')) return;
    const scrollTop = scrollStageRef.current?.scrollTop ?? 0;
    stageSwipeRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      t: Date.now(),
      axis: 'none',
      allowDismiss: scrollTop <= 2,
    };
  };

  const onStageTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const start = stageSwipeRef.current;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (start.axis === 'none') {
      const axis = lockSwipeAxis(dx, dy, 10);
      if (axis === 'none') return;
      start.axis = axis;
      if (axis === 'horizontal') setIsArtDragging(true);
      else if (axis === 'vertical' && dy > 0 && start.allowDismiss) setIsDismissing(true);
    }

    if (start.axis === 'horizontal') {
      setArtDragX(rubberBandOffset(dx, 130));
    } else if (start.axis === 'vertical' && dy > 0 && start.allowDismiss) {
      setDismissY(rubberBandOffset(dy, 220));
    }
  };

  const onStageTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = stageSwipeRef.current;
    stageSwipeRef.current = null;
    setIsArtDragging(false);
    setIsDismissing(false);
    setArtDragX(0);
    setDismissY(0);
    if (!start) return;

    const touch = e.changedTouches[0];
    const delta = {
      dx: touch.clientX - start.x,
      dy: touch.clientY - start.y,
      elapsedMs: Date.now() - start.t,
    };

    if (start.axis === 'horizontal') {
      const action = resolveHorizontalSwipe(delta, 62, 0.4);
      if (action === 'next') onNext();
      else if (action === 'prev') onPrev();
    } else if (start.axis === 'vertical' && start.allowDismiss) {
      if (resolveDismissSwipe(delta, 95, 0.5)) {
        onClose();
      }
    }
  };

  const onStageTouchCancel = () => {
    stageSwipeRef.current = null;
    setIsArtDragging(false);
    setIsDismissing(false);
    setArtDragX(0);
    setDismissY(0);
  };

  const overlayScale = dismissY > 0 ? Math.max(0.92, 1 - dismissY / 1800) : 1;
  const overlayOpacity = dismissY > 0 ? Math.max(0.55, 1 - dismissY / 620) : 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="再生中のプレイヤー"
      style={{
        transform: `translate3d(0, ${dismissY}px, 0) scale(${overlayScale})`,
        opacity: overlayOpacity,
        transition: isDismissing
          ? 'none'
          : 'transform 340ms cubic-bezier(0.32, 0.72, 0, 1), opacity 280ms ease-out',
      }}
      className="alu-overlay-in fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#E9ECEF] text-[#101216] dark:bg-[#0E0F12] dark:text-[#F4F6F9]"
    >
      {/* Subtle static ambient accent + artwork wash (zero fake visualizer animations) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {cachedBgArtwork && (
          <img
            src={cachedBgArtwork}
            alt=""
            className="h-full w-full scale-125 object-cover opacity-[0.09] blur-[120px] saturate-150 dark:opacity-[0.2]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(64% 48% at 32% 28%, rgba(var(--hibiki-accent-rgb), 0.24) 0%, transparent 72%)',
          }}
        />
      </div>

      {/* Swipeable Header with Centered Drag Handle Pill */}
      <div
        onTouchStart={onHeaderTouchStart}
        onTouchMove={onHeaderTouchMove}
        onTouchEnd={onHeaderTouchEnd}
        onTouchCancel={() => {
          headerSwipeRef.current = null;
          setIsDismissing(false);
          setDismissY(0);
        }}
        className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-2 px-4 sm:px-6 lg:px-10"
      >
        {/* Top Centered Pull-Down Indicator */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-black/20 dark:bg-white/25 lg:hidden"
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="プレイヤーを閉じる"
          className="alu-circle-btn flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-medium text-[#4E5460] transition-transform hover:text-[#101216] active:scale-95 dark:text-[#A6ADBB] dark:hover:text-white"
        >
          <ChevronDown size={16} strokeWidth={2} />
          <span>閉じる</span>
        </button>

        <div className="font-display flex items-center gap-2 text-[15px] font-bold tracking-[-0.02em] text-[#101216] dark:text-white">
          {isPlaying ? (
            <span
              className="alu-accent-btn flex h-6 w-6 items-center justify-center rounded-full"
              aria-hidden="true"
            >
              <AudioEqualizerBars playing={true} className="h-2.5 w-3 text-[var(--hibiki-accent-ink)]" />
            </span>
          ) : (
            <Disc3
              size={22}
              strokeWidth={1.85}
              aria-hidden="true"
              className="shrink-0 text-[var(--hibiki-accent)]"
            />
          )}
          <span className="font-brand text-[18px] font-extrabold italic tracking-[-0.02em] text-[var(--hibiki-accent)]">
            Hibiki<span className="text-[#101216] dark:text-white">.</span>
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenEqualizer}
          aria-label="カスタムイコライザを開く"
          className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-transform active:scale-95 ${
            eqEnabled
              ? 'alu-accent-btn'
              : 'alu-circle-btn text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
          }`}
        >
          <Sliders size={13} />
          <span>EQ</span>
        </button>
      </div>

      {/* Main Stage (zero horizontal overflow on iPhone SE 375x667) */}
      <div
        ref={scrollStageRef}
        className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-x-hidden overflow-y-auto px-4 pt-2 pb-8 sm:px-6 lg:grid-cols-[minmax(0,1.06fr)_minmax(380px,0.94fr)] lg:gap-0 lg:overflow-hidden lg:p-0"
      >
        {/* Left: Pure Circular Machined Aluminum Artwork + Swipe Track Control */}
        <div
          onTouchStart={onStageTouchStart}
          onTouchMove={onStageTouchMove}
          onTouchEnd={onStageTouchEnd}
          onTouchCancel={onStageTouchCancel}
          className="flex min-w-0 flex-col items-center justify-center lg:px-12 lg:py-8"
        >
          <div className="w-full max-w-[440px]">
            {/* Rounded-Square Artwork Sleeve with Machined Aluminum Frame */}
            <div className="relative mx-auto flex aspect-square w-full max-w-[236px] items-center justify-center sm:max-w-[330px] lg:max-w-[376px]">
              {/* Static Accent Glow Halo */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-2 rounded-[32px] opacity-38 blur-2xl"
                style={{ backgroundColor: 'var(--hibiki-accent)' }}
              />

              {/* Live Swipe Track Cue Badges */}
              {isArtDragging && Math.abs(artDragX) > 20 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                >
                  <span className="alu-accent-btn inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-semibold shadow-xl">
                    {artDragX < 0 ? (
                      <>
                        <span>次の曲</span>
                        <ChevronRight size={14} />
                      </>
                    ) : (
                      <>
                        <ChevronLeft size={14} />
                        <span>前の曲</span>
                      </>
                    )}
                  </span>
                </div>
              )}

              <div
                style={{
                  transform: `translate3d(${artDragX}px, 0, 0) rotate(${artDragX * 0.04}deg)`,
                  transition: isArtDragging ? 'none' : 'transform 340ms cubic-bezier(0.32, 0.72, 0, 1)',
                }}
                className="alu-panel alu-plate-shadow relative h-full w-full rounded-[30px] p-2 sm:p-2.5"
              >
                <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-[#DCE0E5] dark:bg-[#191C22]">
                  <ArtworkImage
                    key={track.id}
                    src={track.thumbnail}
                    alt={track.title}
                    accentColor={track.accentColor}
                    className="h-full w-full"
                    iconSize={48}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[22px] ring-1 ring-inset ring-white/25"
                  />
                  {buffering && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-[22px] bg-black/35 backdrop-blur-xs">
                      <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/25 border-t-white" />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <p className="font-gothic mt-2.5 text-center text-[11px] font-normal text-[#6C7380] dark:text-[#7C8494] lg:hidden">
              左右スワイプで曲送り · 下にスワイプで閉じる
            </p>

            {playerError && (
              <div
                role="alert"
                className="alu-panel font-gothic mt-3 rounded-2xl px-4 py-2.5 text-center text-[12px] font-normal text-[#101216] dark:text-white"
              >
                {playerError}
              </div>
            )}

            {/* Track Meta & Circular Quick Actions */}
            <div className="mt-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display truncate text-2xl font-bold tracking-[-0.02em] text-[#101216] dark:text-white lg:text-[28px]">
                  {track.title}
                </h2>
                <p className="mt-1 flex min-w-0 items-center gap-2 text-[13px] text-[#4E5460] dark:text-[#A6ADBB]">
                  <span className="font-display max-w-[60%] shrink-0 truncate font-medium text-[#101216]/90 dark:text-white/95">
                    {track.artist}
                  </span>
                  {track.album && (
                    <>
                      <span aria-hidden="true" className="font-gothic shrink-0 opacity-40">·</span>
                      <span className="font-gothic min-w-0 truncate font-normal text-[#6C7380] dark:text-[#7C8494]">{track.album}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label={isLiked ? `${track.title} の高評価を解除` : `${track.title} を高評価`}
                  className={`alu-circle-btn flex h-10 w-10 items-center justify-center rounded-full transition-transform active:scale-90 ${
                    isLiked
                      ? 'text-[var(--hibiki-accent)] ring-1 ring-[rgba(var(--hibiki-accent-rgb),0.4)]'
                      : 'text-[#6C7380] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
                  }`}
                >
                  <Heart size={18} strokeWidth={1.8} className={isLiked ? 'mono-like-pop fill-current' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`${track.title} をプレイリストに追加`}
                  className="alu-circle-btn flex h-10 w-10 items-center justify-center rounded-full text-[#6C7380] transition-transform hover:text-[#101216] active:scale-90 dark:text-[#A6ADBB] dark:hover:text-white"
                >
                  <Plus size={19} strokeWidth={1.8} />
                </button>
                {onAirShareTrack && (
                  <button
                    type="button"
                    onClick={() => onAirShareTrack(track)}
                    aria-label={`${track.title} をAir shareで共有`}
                    title="Air share（QRで共有）"
                    className="alu-circle-btn flex h-10 w-10 items-center justify-center rounded-full text-[#6C7380] transition-transform hover:text-[var(--hibiki-accent)] active:scale-90 dark:text-[#A6ADBB] dark:hover:text-[var(--hibiki-accent)]"
                  >
                    <QrCode size={17} strokeWidth={1.85} />
                  </button>
                )}
              </div>
            </div>

            {/* Precision Accent Seek Bar */}
            <div className="mt-4">
              <div className="relative flex h-5 items-center">
                <div className="relative h-[3.5px] w-full overflow-hidden rounded-full bg-black/[0.12] dark:bg-white/[0.15]">
                  {!track.isLive &&
                    effectiveDuration > 0 &&
                    bufferedRanges.map((range, i) => {
                      const leftPct = Math.min(100, Math.max(0, (range.start / effectiveDuration) * 100));
                      const rightPct = Math.min(
                        100,
                        Math.max(leftPct, (range.end / effectiveDuration) * 100)
                      );
                      return (
                        <div
                          key={`${i}-${Math.round(range.start)}`}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 bg-black/[0.18] dark:bg-white/[0.25]"
                          style={{ left: `${leftPct}%`, width: `${rightPct - leftPct}%` }}
                        />
                      );
                    })}
                  <div
                    className="relative z-10 h-full rounded-full bg-[var(--hibiki-accent)] transition-[width] duration-100"
                    style={{ width: `${track.isLive ? 100 : progressPct}%` }}
                  />
                </div>
                {!track.isLive && effectiveDuration > 0 && (
                  <input
                    type="range"
                    min={0}
                    max={effectiveDuration}
                    step={1}
                    value={Math.min(currentTimeSec, effectiveDuration)}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    aria-label="詳細プレイヤーのシークバー"
                    className="studio-slider studio-seek-slider absolute inset-x-0 z-20 h-5 w-full"
                  />
                )}
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-[#6C7380] dark:text-[#7C8494] tabular">
                <span>{formatDuration(currentTimeSec)}</span>
                <span>{track.isLive ? 'ライブ' : formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            {/* Circular Machined Transport Row */}
            <div className="mt-4 flex flex-col items-center gap-3.5 sm:mt-5">
              <div className="flex items-center justify-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="シャッフル切替"
                  aria-pressed={shuffle}
                  title="シャッフル"
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                    shuffle
                      ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)] ring-1 ring-[rgba(var(--hibiki-accent-rgb),0.35)]'
                      : 'alu-circle-btn text-[#6C7380] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
                  }`}
                >
                  <Shuffle size={15} />
                </button>
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="前の曲"
                  className="alu-circle-btn flex h-11 w-11 items-center justify-center rounded-full text-[#101216] transition-transform hover:scale-105 active:scale-92 dark:text-white"
                >
                  <SkipBack size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? '一時停止' : '再生'}
                  className="alu-accent-btn alu-sheen mx-1 flex h-15 w-15 items-center justify-center rounded-full shadow-xl transition-transform duration-150 hover:scale-[1.06] active:scale-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)]"
                >
                  {buffering ? (
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-current/25 border-t-current" />
                  ) : isPlaying ? (
                    <Pause size={22} className="fill-current" />
                  ) : (
                    <Play size={22} className="translate-x-[1.5px] fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="次の曲"
                  className="alu-circle-btn flex h-11 w-11 items-center justify-center rounded-full text-[#101216] transition-transform hover:scale-105 active:scale-92 dark:text-white"
                >
                  <SkipForward size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={`ループ切替 (現在: ${repeatMode === 'off' ? 'オフ' : repeatMode === 'all' ? '全曲' : '1曲'})`}
                  title={repeatMode === 'off' ? 'ループ: オフ' : repeatMode === 'all' ? '全曲ループ' : '1曲ループ'}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                    repeatMode !== 'off'
                      ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)] ring-1 ring-[rgba(var(--hibiki-accent-rgb),0.35)]'
                      : 'alu-circle-btn text-[#6C7380] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
                  }`}
                >
                  {repeatMode === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                </button>
              </div>

              {/* Rounded Secondary Utility Strip */}
              <div className="alu-panel inline-flex flex-wrap items-center justify-center gap-2 rounded-full px-3.5 py-1.5 text-[11px]">
                <div className="flex items-center gap-1">
                  <label htmlFor="playback-speed" className="text-[#6C7380] dark:text-[#7C8494]">
                    速度
                  </label>
                  <select
                    id="playback-speed"
                    value={playbackRate}
                    onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
                    className="h-6 rounded-full bg-transparent px-1 font-mono text-[11px] font-medium text-[#101216] focus:outline-none dark:text-white"
                  >
                    {SPEEDS.map((s) => (
                      <option key={s} value={s} className="bg-white text-[#101216] dark:bg-[#16181D] dark:text-white">
                        {s}x
                      </option>
                    ))}
                  </select>
                </div>

                <span aria-hidden="true" className="h-3 w-px bg-black/[0.12] dark:bg-white/[0.14]" />

                <button
                  type="button"
                  onClick={onToggleLowQuality}
                  aria-pressed={lowQualityMode}
                  aria-label="省データ音質切替"
                  title="省データ音質 (48kbps)"
                  className={`h-6 whitespace-nowrap rounded-full px-2.5 font-mono text-[10px] font-semibold transition-colors ${
                    lowQualityMode
                      ? 'alu-accent-btn'
                      : 'text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
                  }`}
                >
                  48k
                </button>

                <span aria-hidden="true" className="h-3 w-px bg-black/[0.12] dark:bg-white/[0.14]" />

                <div className="flex items-center gap-1">
                  <Timer size={12} className="text-[#6C7380] dark:text-[#7C8494]" aria-hidden="true" />
                  <label htmlFor="sleep-timer" className="sr-only">
                    スリープタイマー
                  </label>
                  <select
                    id="sleep-timer"
                    value={sleepTimerMin ?? ''}
                    onChange={(e) => onSleepTimerChange(e.target.value ? Number(e.target.value) : null)}
                    className="h-6 rounded-full bg-transparent px-1 text-[11px] font-medium text-[#101216] focus:outline-none dark:text-white"
                  >
                    {SLEEP_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value ?? ''} className="bg-white text-[#101216] dark:bg-[#16181D] dark:text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Brushed-Aluminum Lyrics / Queue / Related Stage */}
        <div className="alu-panel flex min-h-[340px] min-w-0 flex-col overflow-hidden rounded-[26px] lg:min-h-0 lg:rounded-none lg:border-0 lg:border-l lg:border-black/[0.08] lg:bg-transparent lg:shadow-none dark:lg:border-white/[0.08]">
          <div role="tablist" aria-label="プレイヤーパネル" className="flex shrink-0 gap-1 p-2 lg:border-b lg:border-black/[0.08] lg:px-8 lg:py-3 dark:lg:border-white/[0.08]">
            {([
              { id: 'queue', label: '再生キュー' },
              { id: 'lyrics', label: '歌詞' },
              { id: 'related', label: '関連' },
            ] as const).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onTabChange(tab.id)}
                  className={`h-10 flex-1 whitespace-nowrap rounded-full text-[12px] font-semibold transition-all duration-200 ${
                    selected
                      ? 'alu-accent-btn'
                      : 'text-[#4E5460] hover:bg-black/[0.05] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:bg-white/[0.07] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div ref={lyricsContainerRef} className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 lg:px-10 lg:py-6">
            {activeTab === 'queue' && (
              <div key="np-queue" className="alu-view-in">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6C7380] dark:text-[#7C8494]">
                  <span className="font-mono tabular">{queue.length}曲</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleAutoPlayNext}
                      aria-pressed={autoPlayNext}
                      className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                        autoPlayNext
                          ? 'alu-accent-btn'
                          : 'alu-circle-btn text-[#4E5460] dark:text-[#A6ADBB]'
                      }`}
                    >
                      自動再生 {autoPlayNext ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onShuffleQueue}
                      disabled={queue.length < 2}
                      className="alu-circle-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[#4E5460] hover:text-[#101216] disabled:opacity-30 dark:text-[#A6ADBB] dark:hover:text-white"
                    >
                      <Shuffle size={12} />
                      <span>並び替え</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClearQueue}
                      disabled={queue.length === 0}
                      className="alu-circle-btn flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[#4E5460] hover:text-[#101216] disabled:opacity-30 dark:text-[#A6ADBB] dark:hover:text-white"
                    >
                      <Trash2 size={12} />
                      <span>消去</span>
                    </button>
                  </div>
                </div>

                {queue.length === 0 ? (
                  <p className="py-16 text-center text-[13px] text-[#6C7380] dark:text-[#7C8494]">
                    再生キューは空です。楽曲を選んで追加してください。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {queue.map((item, idx) => {
                      const current = item.id === track.id;
                      return (
                        <div
                          key={`${item.id}-${idx}`}
                          className={`group flex items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors ${
                            current
                              ? 'bg-[rgba(var(--hibiki-accent-rgb),0.14)] ring-1 ring-[rgba(var(--hibiki-accent-rgb),0.3)]'
                              : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(item)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <ArtworkImage
                              src={item.thumbnail}
                              alt={item.title}
                              accentColor={item.accentColor}
                              className="h-10 w-10 shrink-0 rounded-lg"
                              iconSize={14}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {current && (
                                  <AudioEqualizerBars
                                    playing={isPlaying}
                                    className="h-2.5 w-3 shrink-0 text-[var(--hibiki-accent)]"
                                  />
                                )}
                                <span
                                  className={`font-display truncate text-[13px] ${
                                    current
                                      ? 'font-bold text-[var(--hibiki-accent)]'
                                      : 'font-semibold text-[#101216] dark:text-white/90'
                                  }`}
                                >
                                  {item.title}
                                </span>
                              </div>
                              <div className="font-display truncate text-[11px] font-medium text-[#6C7380] dark:text-[#8E96A8]">
                                {item.artist}
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-65 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label={`${item.title} を上へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#4E5460] hover:bg-black/[0.07] hover:text-[#101216] disabled:opacity-25 dark:text-[#A6ADBB] dark:hover:bg-white/[0.1] dark:hover:text-white"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx + 1)}
                              disabled={idx === queue.length - 1}
                              aria-label={`${item.title} を下へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#4E5460] hover:bg-black/[0.07] hover:text-[#101216] disabled:opacity-25 dark:text-[#A6ADBB] dark:hover:bg-white/[0.1] dark:hover:text-white"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveQueueItem(idx)}
                              aria-label={`${item.title} をキューから削除`}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#4E5460] hover:bg-black/[0.07] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:bg-white/[0.1] dark:hover:text-white"
                            >
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'lyrics' && (
              <div key="np-lyrics" className="alu-view-in h-full">
                {lyricsLoading ? (
                  <div className="space-y-5 py-8">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-6 animate-pulse rounded-full bg-black/[0.07] dark:bg-white/[0.08]"
                        style={{ width: `${52 + ((i * 19) % 36)}%` }}
                      />
                    ))}
                  </div>
                ) : lyricsLines.length > 0 ? (
                  <div className="space-y-5 py-6">
                    {lyricsLines.map((line, i) => {
                      const active = i === activeLyricIndex;
                      const distance = activeLyricIndex >= 0 ? Math.abs(i - activeLyricIndex) : 2;
                      return (
                        <button
                          key={`${line.timeSec}-${i}`}
                          ref={active ? activeLyricRef : null}
                          type="button"
                          onClick={() => onSeek(line.timeSec)}
                          className={`block w-full origin-left text-left transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            active
                              ? 'font-display translate-x-1.5 text-[22px] font-bold leading-[1.45] tracking-[-0.01em] text-[#101216] dark:text-white sm:text-[26px]'
                              : distance === 1
                                ? 'font-gothic text-[16px] font-normal leading-[1.6] text-[#4E5460] opacity-75 hover:opacity-100 dark:text-[#B4BBC9]'
                                : 'font-gothic text-[14px] font-normal leading-[1.6] text-[#5C6472] opacity-50 hover:opacity-85 dark:text-[#8E97A8]'
                          }`}
                        >
                          {active ? (
                            <span className="lyric-marker-underline">{line.text}</span>
                          ) : (
                            line.text
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : plainLyrics ? (
                  <pre className="font-gothic whitespace-pre-wrap text-[15px] font-normal leading-[1.95] text-[#101216] dark:text-[#EDF0F5]">
                    {plainLyrics}
                  </pre>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
                    <p className="font-gothic text-[14px] font-normal text-[#6C7380] dark:text-[#7C8494]">
                      {lyricsNotFound
                        ? 'この楽曲の歌詞は見つかりませんでした。'
                        : '歌詞を取得しています...'}
                    </p>
                    <button
                      type="button"
                      onClick={onRetryLyrics}
                      className="alu-accent-btn rounded-full px-5 py-2 text-[12px] font-semibold transition-transform hover:scale-[1.03] active:scale-95"
                    >
                      再取得する
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'related' && (
              <div key="np-related" className="alu-view-in space-y-1">
                {relatedTracks.length === 0 ? (
                  <p className="font-gothic py-16 text-center text-[13px] font-normal text-[#6C7380] dark:text-[#7C8494]">
                    関連楽曲が見つかりませんでした。
                  </p>
                ) : (
                  relatedTracks.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onPlayTrack(rel)}
                      className="flex w-full items-center gap-3.5 rounded-2xl px-2.5 py-2.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                    >
                      <ArtworkImage
                        src={rel.thumbnail}
                        alt={rel.title}
                        accentColor={rel.accentColor}
                        className="h-10 w-10 shrink-0 rounded-lg"
                        iconSize={14}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-display truncate text-[13px] font-semibold text-[#101216] dark:text-white">
                          {rel.title}
                        </div>
                        <div className="truncate text-[11px] text-[#6C7380] dark:text-[#7C8494]">
                          <span className="font-display font-medium">{rel.artist}</span>
                          <span className="font-gothic font-normal"> · {rel.genre}</span>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#6C7380] dark:text-[#7C8494] tabular">
                        {formatDuration(rel.durationSec, rel.isLive)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
