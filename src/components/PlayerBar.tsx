import { type TouchEvent, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
  Music2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { NowPlayingTab, RepeatMode, Track } from '../types/music';
import type { BufferedRange } from '../hooks/useYouTubePlayer';
import { formatDuration } from '../utils/musicUtils';
import {
  lockSwipeAxis,
  resolveHorizontalSwipe,
  resolveOpenSwipe,
  rubberBandOffset,
  type SwipeAxis,
} from '../utils/swipeGestures';
import { ArtworkImage } from './ArtworkImage';
import { AudioEqualizerBars } from './AudioEqualizerBars';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  buffering: boolean;
  bufferedRanges?: BufferedRange[];
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  eqEnabled: boolean;
  isLiked: boolean;
  nowPlayingOpen: boolean;
  activeTab: NowPlayingTab;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onOpenEqualizer: () => void;
  onOpenNowPlaying: (tab?: NowPlayingTab) => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  buffering,
  bufferedRanges = [],
  currentTimeSec,
  durationSec,
  volume,
  muted,
  shuffle,
  repeatMode,
  eqEnabled,
  isLiked,
  nowPlayingOpen,
  activeTab,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onAddToPlaylist,
  onOpenEqualizer,
  onOpenNowPlaying,
}: PlayerBarProps) {
  const effectiveDuration = currentTrack?.isLive
    ? 0
    : durationSec > 0
      ? durationSec
      : currentTrack?.durationSec || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTimeSec / effectiveDuration) * 100)) : 0;

  // Touch swipe state: swipe UP opens NowPlayingOverlay, LEFT=next, RIGHT=prev
  const swipeStartRef = useRef<{ x: number; y: number; t: number; axis: SwipeAxis } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!currentTrack || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"]')) return;
    const touch = e.touches[0];
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now(), axis: 'none' };
    suppressClickRef.current = false;
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (start.axis === 'none') {
      const nextAxis = lockSwipeAxis(dx, dy, 10);
      if (nextAxis === 'none') return;
      start.axis = nextAxis;
      setIsDragging(true);
    }

    if (start.axis === 'horizontal') {
      setDragOffset({ x: rubberBandOffset(dx, 90), y: 0 });
      suppressClickRef.current = true;
    } else if (start.axis === 'vertical' && dy < 0) {
      setDragOffset({ x: 0, y: rubberBandOffset(dy, 64) });
      suppressClickRef.current = true;
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
    if (!start || !currentTrack) return;

    const touch = e.changedTouches[0];
    const delta = {
      dx: touch.clientX - start.x,
      dy: touch.clientY - start.y,
      elapsedMs: Date.now() - start.t,
    };

    if (start.axis === 'horizontal') {
      const action = resolveHorizontalSwipe(delta, 56, 0.38);
      if (action === 'next') onNext();
      else if (action === 'prev') onPrev();
    } else if (start.axis === 'vertical') {
      if (resolveOpenSwipe(delta, 36, 0.3)) {
        onOpenNowPlaying();
      }
    }

    if (suppressClickRef.current) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 260);
    }
  };

  const handleTouchCancel = () => {
    swipeStartRef.current = null;
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
  };

  const handleOpenGuarded = (tab?: NowPlayingTab) => {
    if (suppressClickRef.current) return;
    onOpenNowPlaying(tab);
  };

  const showSwipeHint = isDragging && (Math.abs(dragOffset.x) > 16 || dragOffset.y < -14);

  return (
    <footer
      aria-label="再生プレイヤー"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      style={{
        marginBottom: 'env(safe-area-inset-bottom)',
        transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
        transition: isDragging ? 'none' : 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)',
      }}
      className="alu-dock fixed inset-x-3 bottom-[68px] z-30 overflow-hidden rounded-full lg:inset-x-auto lg:bottom-5 lg:left-[344px] lg:right-8 lg:mb-0"
    >
      {/* Floating Swipe Feedback Pill (Mobile touch feedback) */}
      {showSwipeHint && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-full bg-[rgba(var(--hibiki-accent-rgb),0.16)] backdrop-blur-xs lg:hidden"
        >
          <span className="alu-accent-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold">
            {dragOffset.y < -14 ? (
              <>
                <ChevronUp size={13} />
                <span>プレイヤーを開く</span>
              </>
            ) : dragOffset.x < 0 ? (
              <>
                <span>次の曲</span>
                <ChevronRight size={13} />
              </>
            ) : (
              <>
                <ChevronLeft size={13} />
                <span>前の曲</span>
              </>
            )}
          </span>
        </div>
      )}

      {/* Subtle Bottom Accent Progress Line on Mobile (nested neatly inside flat capsule span) */}
      <div className="pointer-events-none absolute inset-x-7 bottom-[1.5px] h-[2px] overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1] lg:hidden">
        {!currentTrack?.isLive &&
          effectiveDuration > 0 &&
          bufferedRanges.map((range, i) => {
            const leftPct = Math.min(100, Math.max(0, (range.start / effectiveDuration) * 100));
            const rightPct = Math.min(100, Math.max(leftPct, (range.end / effectiveDuration) * 100));
            return (
              <div
                key={`${i}-${Math.round(range.start)}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 bg-black/[0.16] dark:bg-white/[0.22]"
                style={{ left: `${leftPct}%`, width: `${rightPct - leftPct}%` }}
              />
            );
          })}
        <div
          className="relative z-10 h-full rounded-full bg-[var(--hibiki-accent)] transition-[width] duration-150"
          style={{ width: `${currentTrack?.isLive ? 100 : progressPct}%` }}
        />
      </div>

      <div className="grid h-[56px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 px-2.5 lg:h-[60px] lg:grid-cols-[minmax(0,1fr)_minmax(240px,1.15fr)_minmax(0,1fr)] lg:gap-4 lg:px-3.5">
        {/* Left: Circular Cover + Track Info */}
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => handleOpenGuarded()}
                aria-label="プレイヤーを展開"
                className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl ring-2 ring-[rgba(var(--hibiki-accent-rgb),0.45)] transition-transform duration-200 hover:scale-[1.06] active:scale-95 focus-visible:outline-none"
              >
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  accentColor={currentTrack.accentColor}
                  className="h-full w-full"
                  iconSize={16}
                />
              </button>

              <button
                type="button"
                onClick={() => handleOpenGuarded()}
                className="min-w-0 flex-1 text-left focus-visible:outline-none"
              >
                <div className="flex items-center gap-1.5">
                  {isPlaying && (
                    <AudioEqualizerBars
                      playing={true}
                      className="hidden h-2.5 w-3 shrink-0 text-[var(--hibiki-accent)] sm:inline-flex"
                    />
                  )}
                  <span className="font-display truncate text-[13px] font-bold text-[#101216] dark:text-white lg:text-[14px]">
                    {currentTrack.title}
                  </span>
                </div>
                <div className="font-display truncate text-[11px] font-medium text-[#4E5460] dark:text-[#A6ADBB] lg:text-[12px]">
                  {currentTrack.artist}
                </div>
              </button>

              <div className="hidden items-center gap-0.5 sm:flex">
                <button
                  type="button"
                  onClick={() => onToggleLike(currentTrack)}
                  aria-label={isLiked ? `${currentTrack.title} の高評価を解除` : `${currentTrack.title} を高評価`}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
                    isLiked
                      ? 'text-[var(--hibiki-accent)]'
                      : 'text-[#6C7380] hover:bg-black/[0.06] hover:text-[#101216] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white'
                  }`}
                >
                  <Heart size={14} strokeWidth={1.8} className={isLiked ? 'mono-like-pop fill-current' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(currentTrack)}
                  aria-label={`${currentTrack.title} をプレイリストに追加`}
                  className="hidden h-8 w-8 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.06] hover:text-[#101216] active:scale-90 dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white xl:flex"
                >
                  <Plus size={15} strokeWidth={1.8} />
                </button>
              </div>
            </>
          ) : (
            <div className="font-gothic flex items-center gap-2.5 text-[12px] font-normal text-[#6C7380] dark:text-[#7C8494]">
              <div className="alu-circle-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
                <Music2 size={14} strokeWidth={1.6} />
              </div>
              <span className="truncate">再生する楽曲を選択</span>
            </div>
          )}
        </div>

        {/* Center: Circular Transport + Precision Accent Seek */}
        <div className="flex items-center justify-end gap-0.5 lg:flex-col lg:justify-center lg:gap-1">
          <div className="flex items-center gap-1 lg:gap-2.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="シャッフル切替"
              aria-pressed={shuffle}
              title="シャッフル"
              className={`hidden h-7 w-7 items-center justify-center rounded-full transition-colors active:scale-90 lg:flex ${
                shuffle
                  ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)]'
                  : 'text-[#6C7380] hover:text-[#101216] dark:text-[#7C8494] dark:hover:text-white'
              }`}
            >
              <Shuffle size={13} strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="前の曲"
              title="前の曲"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#101216] transition-opacity hover:opacity-70 active:scale-90 disabled:opacity-25 dark:text-white"
            >
              <SkipBack size={16} className="fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? '一時停止' : '再生'}
              title={isPlaying ? '一時停止' : '再生'}
              className="alu-accent-btn flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-150 hover:scale-[1.07] active:scale-92 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)] lg:h-9 lg:w-9"
            >
              {buffering ? (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current/25 border-t-current" />
              ) : isPlaying ? (
                <Pause size={15} className="fill-current" />
              ) : (
                <Play size={15} className="translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="次の曲"
              title="次の曲"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#101216] transition-opacity hover:opacity-70 active:scale-90 disabled:opacity-25 dark:text-white"
            >
              <SkipForward size={16} className="fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`リピート切替 (現在: ${repeatMode === 'off' ? 'オフ' : repeatMode === 'all' ? '全曲' : '1曲'})`}
              title="リピート"
              className={`hidden h-7 w-7 items-center justify-center rounded-full transition-colors active:scale-90 lg:flex ${
                repeatMode !== 'off'
                  ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)]'
                  : 'text-[#6C7380] hover:text-[#101216] dark:text-[#7C8494] dark:hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? <Repeat1 size={13} strokeWidth={1.9} /> : <Repeat size={13} strokeWidth={1.9} />}
            </button>
          </div>

          <div className="hidden w-full max-w-[460px] items-center gap-2.5 lg:flex">
            <span className="w-9 text-right font-mono text-[10px] text-[#6C7380] dark:text-[#7C8494] tabular">
              {formatDuration(currentTimeSec)}
            </span>
            <div className="relative flex h-4 min-w-[120px] flex-1 items-center">
              <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-black/[0.12] dark:bg-white/[0.14]">
                {!currentTrack?.isLive &&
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
                        className="pointer-events-none absolute inset-y-0 bg-black/[0.18] dark:bg-white/[0.24]"
                        style={{ left: `${leftPct}%`, width: `${rightPct - leftPct}%` }}
                      />
                    );
                  })}
                <div
                  className="relative z-10 h-full rounded-full bg-[var(--hibiki-accent)] transition-[width] duration-100"
                  style={{ width: `${currentTrack?.isLive ? 100 : progressPct}%` }}
                />
              </div>
              {currentTrack && !currentTrack.isLive && effectiveDuration > 0 && (
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  step={1}
                  value={Math.min(currentTimeSec, effectiveDuration)}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="再生位置シークバー"
                  className="studio-slider studio-seek-slider absolute inset-x-0 z-20 h-4 w-full"
                />
              )}
            </div>
            <span className="w-9 font-mono text-[10px] text-[#6C7380] dark:text-[#7C8494] tabular">
              {currentTrack?.isLive ? 'LIVE' : formatDuration(effectiveDuration)}
            </span>
          </div>
        </div>

        {/* Right: Circular Utility Controls (Desktop) */}
        <div className="hidden items-center justify-end gap-1 lg:flex">
          <button
            type="button"
            onClick={onOpenEqualizer}
            aria-label="イコライザを開く"
            title="イコライザ"
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
              eqEnabled
                ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)]'
                : 'text-[#6C7380] hover:bg-black/[0.06] hover:text-[#101216] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white'
            }`}
          >
            <Sliders size={14} strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={() => onOpenNowPlaying('lyrics')}
            aria-label="歌詞を表示"
            title="歌詞"
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
              nowPlayingOpen && activeTab === 'lyrics'
                ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)]'
                : 'text-[#6C7380] hover:bg-black/[0.06] hover:text-[#101216] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white'
            }`}
          >
            <Mic2 size={14} strokeWidth={1.8} />
          </button>

          <button
            type="button"
            onClick={() => onOpenNowPlaying('queue')}
            aria-label="再生キューを表示"
            title="再生キュー"
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors active:scale-90 ${
              nowPlayingOpen && activeTab === 'queue'
                ? 'bg-[rgba(var(--hibiki-accent-rgb),0.16)] text-[var(--hibiki-accent)]'
                : 'text-[#6C7380] hover:bg-black/[0.06] hover:text-[#101216] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white'
            }`}
          >
            <ListMusic size={15} strokeWidth={1.8} />
          </button>

          <div className="ml-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted || volume === 0 ? 'ミュート解除' : 'ミュート'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.06] hover:text-[#101216] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white"
            >
              {muted || volume === 0 ? <VolumeX size={15} strokeWidth={1.8} /> : <Volume2 size={15} strokeWidth={1.8} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="音量"
              className="studio-slider w-16"
            />
          </div>

          <button
            type="button"
            onClick={() => onOpenNowPlaying()}
            disabled={!currentTrack}
            aria-label="プレイヤーを最大化"
            title="プレイヤーを展開"
            className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.06] hover:text-[#101216] active:scale-90 disabled:opacity-25 dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white"
          >
            <Maximize2 size={14} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </footer>
  );
}
