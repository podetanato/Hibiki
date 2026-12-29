import { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ExternalLink,
  Heart,
  Pause,
  Play,
  Plus,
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
import { ArtworkImage } from './ArtworkImage';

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
  onPlayTrack: (track: Track) => void;
  onRemoveQueueItem: (index: number) => void;
  onMoveQueueItem: (from: number, to: number) => void;
  onShuffleQueue: () => void;
  onClearQueue: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onSleepTimerChange: (minutes: number | null) => void;
  onRetryLyrics: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'オフ' },
  { value: 15, label: '15分' },
  { value: 30, label: '30分' },
  { value: 60, label: '60分' },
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
  const activeLyricIndex = findActiveLyricIndex(lyricsLines, currentTimeSec);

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
  const ytWatchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="再生中のプレイヤー"
      className="fixed inset-0 z-40 flex flex-col bg-[#09090B] text-white"
      style={{
        backgroundImage: `radial-gradient(ellipse 75% 55% at 24% 28%, ${track.accentColor}30, transparent 70%), linear-gradient(180deg, #0D0D11 0%, #09090B 100%)`,
      }}
    >
      {/* Overlay Header */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-1.5 border-b border-white/[0.07] px-3 sm:gap-4 sm:px-4 lg:px-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="プレイヤーを閉じる"
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-1.5 text-sm text-[#D4D4D8] transition-colors hover:bg-white/[0.08] hover:text-white sm:px-2.5"
        >
          <ChevronDown size={18} />
          <span className="hidden sm:inline">閉じる</span>
        </button>

        <div className="hidden text-xs font-medium tracking-wide text-[#A1A1AA] sm:block">
          Hibiki オーディオプレーヤー
        </div>

        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <a
            href={ytWatchUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="YouTubeで開く"
            className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-xs text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white sm:px-2.5"
          >
            <span className="hidden sm:inline">YouTubeで開く</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>

      {/* Main Split Stage */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto px-5 py-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)] lg:gap-12 lg:overflow-hidden lg:px-12 lg:py-8">
        {/* Left: Artwork Stage + Controls */}
        <div className="flex flex-col items-center justify-center">
          <div className="w-full max-w-[520px]">
            <div className="mx-auto aspect-square w-full max-w-[380px] overflow-hidden rounded-xl shadow-2xl shadow-black/60 lg:max-w-[410px]">
              <ArtworkImage
                src={track.thumbnail}
                alt={track.title}
                accentColor={track.accentColor}
                className="h-full w-full"
                iconSize={56}
              />
            </div>

            {playerError && (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-4 py-3 text-xs text-[#D4D4D8]"
              >
                <span className="min-w-0 flex-1">{playerError}</span>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a
                    href={ytWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="whitespace-nowrap font-medium text-[#F25F5F] hover:underline"
                  >
                    YouTubeで開く
                  </a>
                </div>
              </div>
            )}

            {/* Track Meta & Controls */}
            <div className="mt-6 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold tracking-tight text-white lg:text-2xl">
                  {track.title}
                </h2>
                <p className="mt-1 flex items-center gap-2 truncate text-sm text-[#A1A1AA]">
                  <span className="truncate">{track.artist}</span>
                  {track.album && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate text-[#71717A]">{track.album}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label={isLiked ? `${track.title} の高評価を解除` : `${track.title} を高評価`}
                  className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${
                    isLiked ? 'text-[#E83B3B]' : 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Heart size={19} className={isLiked ? 'fill-[#E83B3B]' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`${track.title} をプレイリストに追加`}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <Plus size={20} />
                </button>
              </div>
            </div>

            {/* Seek Slider with YouTube-style buffered ranges */}
            <div className="mt-5">
              <div className="group relative flex h-5 items-center">
                <div className="relative h-[4px] w-full overflow-hidden rounded-full bg-white/[0.14] transition-[height] group-hover:h-[6px]">
                  {!track.isLive &&
                    effectiveDuration > 0 &&
                    bufferedRanges.map((range, i) => {
                      const leftPct = Math.min(100, Math.max(0, (range.start / effectiveDuration) * 100));
                      const rightPct = Math.min(100, Math.max(leftPct, (range.end / effectiveDuration) * 100));
                      return (
                        <div
                          key={`${i}-${Math.round(range.start)}`}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 bg-white/[0.3] transition-[width] duration-200"
                          style={{ left: `${leftPct}%`, width: `${rightPct - leftPct}%` }}
                        />
                      );
                    })}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 bg-[#E83B3B] transition-[width] duration-150"
                    style={{
                      width: `${
                        track.isLive
                          ? 100
                          : effectiveDuration > 0
                            ? Math.min(100, Math.max(0, (currentTimeSec / effectiveDuration) * 100))
                            : 0
                      }%`,
                    }}
                  />
                </div>
                {!track.isLive && effectiveDuration > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-white shadow transition-transform group-hover:scale-110"
                    style={{
                      left: `${Math.min(100, Math.max(0, (currentTimeSec / effectiveDuration) * 100))}%`,
                    }}
                  />
                )}
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration > 0 ? effectiveDuration : 100}
                  step={1}
                  disabled={Boolean(track.isLive) || effectiveDuration <= 0}
                  value={effectiveDuration > 0 ? Math.min(currentTimeSec, effectiveDuration) : 0}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="詳細プレイヤーのシークバー"
                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-xs text-[#8E8E98] tabular">
                <span>{formatDuration(currentTimeSec)}</span>
                <span>{track.isLive ? 'ライブ配信' : formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            {/* Secondary Controls: Speed, Transport + Shuffle/Loop, Sleep + EQ + 144p */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <label htmlFor="playback-speed" className="text-xs text-[#8E8E98]">
                  速度
                </label>
                <select
                  id="playback-speed"
                  value={playbackRate}
                  onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
                  className="h-8 rounded-md border border-white/[0.1] bg-[#16161B] px-2 font-mono text-xs text-white focus:border-white/[0.25] focus:outline-none"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}x
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="シャッフル切替"
                  aria-pressed={shuffle}
                  title="シャッフル"
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                    shuffle ? 'text-[#E83B3B]' : 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Shuffle size={16} />
                </button>
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="前の曲"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/[0.08]"
                >
                  <SkipBack size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? '一時停止' : '再生'}
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#0A0A0B] transition-transform hover:scale-105"
                >
                  {buffering ? (
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#0A0A0B]/25 border-t-[#0A0A0B]" />
                  ) : isPlaying ? (
                    <Pause size={21} className="fill-current" />
                  ) : (
                    <Play size={21} className="translate-x-[1px] fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="次の曲"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/[0.08]"
                >
                  <SkipForward size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={`ループ切替 (現在: ${repeatMode === 'off' ? 'オフ' : repeatMode === 'all' ? '全曲' : '1曲'})`}
                  title={repeatMode === 'off' ? 'ループ: オフ' : repeatMode === 'all' ? '全曲ループ' : '1曲ループ'}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                    repeatMode !== 'off'
                      ? 'text-[#E83B3B]'
                      : 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {repeatMode === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleLowQuality}
                  aria-pressed={lowQualityMode}
                  aria-label="省通信モード切替"
                  title="省通信モード (48kbps AAC)"
                  className={`h-8 whitespace-nowrap rounded-md border px-2 font-mono text-[11px] font-medium transition-colors ${
                    lowQualityMode
                      ? 'border-[#E83B3B]/70 bg-[#E83B3B]/20 text-white'
                      : 'border-white/[0.1] bg-[#16161B] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  48k
                </button>
                <button
                  type="button"
                  onClick={onOpenEqualizer}
                  aria-label="カスタムイコライザを開く"
                  title="カスタムイコライザ"
                  className={`flex h-8 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-medium transition-colors ${
                    eqEnabled
                      ? 'border-[#E83B3B]/50 bg-white/[0.06] text-white'
                      : 'border-white/[0.1] bg-[#16161B] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Sliders size={13} />
                  <span>EQ</span>
                </button>
                <div className="flex items-center gap-1">
                  <Timer size={14} className="text-[#8E8E98]" aria-hidden="true" />
                  <label htmlFor="sleep-timer" className="sr-only">
                    スリープタイマー
                  </label>
                  <select
                    id="sleep-timer"
                    value={sleepTimerMin ?? ''}
                    onChange={(e) => onSleepTimerChange(e.target.value ? Number(e.target.value) : null)}
                    className="h-8 rounded-md border border-white/[0.1] bg-[#16161B] px-2 text-xs text-white focus:border-white/[0.25] focus:outline-none"
                  >
                    {SLEEP_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value ?? ''}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Queue / Lyrics / Related Tabs */}
        <div className="flex min-h-[360px] flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025] lg:min-h-0">
          <div role="tablist" aria-label="プレイヤーパネル" className="flex shrink-0 border-b border-white/[0.07]">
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
                  className={`relative h-12 flex-1 whitespace-nowrap text-xs font-semibold transition-colors ${
                    selected ? 'text-white' : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {tab.label}
                  {selected && (
                    <span className="absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-[#E83B3B]" />
                  )}
                </button>
              );
            })}
          </div>

          <div ref={lyricsContainerRef} className="flex-1 overflow-y-auto p-4">
            {activeTab === 'queue' && (
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E8E98]">
                  <span className="tabular">{queue.length}曲</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onToggleAutoPlayNext}
                      aria-pressed={autoPlayNext}
                      className={`whitespace-nowrap rounded border px-2 py-1 text-xs font-medium transition-colors ${
                        autoPlayNext
                          ? 'border-[#E83B3B]/60 bg-[#E83B3B]/15 text-white'
                          : 'border-white/[0.1] text-[#8E8E98] hover:text-white'
                      }`}
                    >
                      自動再生 {autoPlayNext ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onShuffleQueue}
                      disabled={queue.length < 2}
                      className="flex items-center gap-1 rounded px-2 py-1 text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                    >
                      <Shuffle size={12} />
                      <span>並び替え</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClearQueue}
                      disabled={queue.length === 0}
                      className="flex items-center gap-1 rounded px-2 py-1 text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                      <span>消去</span>
                    </button>
                  </div>
                </div>

                {queue.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#71717A]">
                    再生キューは空です。楽曲を選んで追加してください。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {queue.map((item, idx) => {
                      const current = item.id === track.id;
                      return (
                        <div
                          key={`${item.id}-${idx}`}
                          className={`group flex items-center gap-3 rounded-lg px-2 py-2 ${
                            current ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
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
                              className="h-10 w-10 shrink-0 rounded"
                              iconSize={15}
                            />
                            <div className="min-w-0">
                              <div
                                className={`truncate text-sm font-medium ${
                                  current ? 'text-[#F25F5F]' : 'text-white'
                                }`}
                              >
                                {item.title}
                              </div>
                              <div className="truncate text-xs text-[#8E8E98]">{item.artist}</div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label={`${item.title} を上へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx + 1)}
                              disabled={idx === queue.length - 1}
                              aria-label={`${item.title} を下へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveQueueItem(idx)}
                              aria-label={`${item.title} をキューから削除`}
                              className="flex h-7 w-7 items-center justify-center rounded text-[#A1A1AA] hover:bg-[#E83B3B]/15 hover:text-[#F87171]"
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
              <div className="h-full">
                {lyricsLoading ? (
                  <div className="space-y-4 py-6">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-5 animate-pulse rounded bg-white/[0.07]"
                        style={{ width: `${55 + ((i * 17) % 35)}%` }}
                      />
                    ))}
                  </div>
                ) : lyricsLines.length > 0 ? (
                  <div className="space-y-3 py-4">
                    {lyricsLines.map((line, i) => {
                      const active = i === activeLyricIndex;
                      return (
                        <button
                          key={`${line.timeSec}-${i}`}
                          ref={active ? activeLyricRef : null}
                          type="button"
                          onClick={() => onSeek(line.timeSec)}
                          className={`block w-full rounded-md px-2 py-1 text-left transition-colors ${
                            active
                              ? 'text-lg font-bold text-white'
                              : 'text-base text-[#8E8E98] hover:bg-white/[0.04] hover:text-[#D4D4D8]'
                          }`}
                        >
                          {line.text}
                        </button>
                      );
                    })}
                  </div>
                ) : plainLyrics ? (
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-8 text-[#D4D4D8]">
                    {plainLyrics}
                  </pre>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                    <p className="text-sm text-[#A1A1AA]">
                      {lyricsNotFound
                        ? 'この楽曲の歌詞は見つかりませんでした。'
                        : '歌詞を取得しています...'}
                    </p>
                    <button
                      type="button"
                      onClick={onRetryLyrics}
                      className="rounded-lg border border-white/[0.12] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.06]"
                    >
                      再取得する
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'related' && (
              <div className="space-y-1">
                {relatedTracks.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#71717A]">
                    関連楽曲が見つかりませんでした。
                  </p>
                ) : (
                  relatedTracks.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onPlayTrack(rel)}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.05]"
                    >
                      <ArtworkImage
                        src={rel.thumbnail}
                        alt={rel.title}
                        accentColor={rel.accentColor}
                        className="h-10 w-10 shrink-0 rounded"
                        iconSize={15}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-white">{rel.title}</div>
                        <div className="truncate text-xs text-[#8E8E98]">
                          {rel.artist} · {rel.genre}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-[#71717A] tabular">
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
