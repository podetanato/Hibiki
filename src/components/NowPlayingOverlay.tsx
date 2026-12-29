import { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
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
import { AcousticWaveRibbon } from './AcousticWaveRibbon';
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="再生中のプレイヤー"
      className="hibiki-overlay-enter fixed inset-0 z-40 flex flex-col overflow-x-hidden overflow-y-hidden bg-[#050507] text-white"
    >
      {/* Dynamic Ambient Stage Layer */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {track.thumbnail && (
          <img
            src={track.thumbnail}
            alt=""
            className="h-full w-full scale-125 object-cover opacity-20 blur-3xl saturate-150"
          />
        )}
        <div
          className="hibiki-ambient-drift absolute -left-32 top-8 h-[480px] w-[480px] rounded-full opacity-38 blur-[135px]"
          style={{ backgroundColor: track.accentColor }}
        />
        <div
          className="hibiki-ambient-drift absolute -right-24 bottom-0 h-[400px] w-[400px] rounded-full opacity-22 blur-[135px]"
          style={{ backgroundColor: '#E83B3B', animationDelay: '-6s' }}
        />
        <div className="hibiki-grid-bg absolute inset-0 opacity-65" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#050507]/55 via-[#050507]/82 to-[#050507]/96" />
      </div>

      {/* Overlay Header */}
      <div className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-2 px-4 sm:px-6 lg:px-10">
        <button
          type="button"
          onClick={onClose}
          aria-label="プレイヤーを閉じる"
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-[#D4D4DC] backdrop-blur-md transition-all duration-150 hover:border-white/[0.22] hover:bg-white/[0.1] hover:text-white active:scale-95"
        >
          <ChevronDown size={16} />
          <span>閉じる</span>
        </button>

        <div
          className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#A4A4B0]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {isPlaying && <AudioEqualizerBars playing={true} className="h-3 w-3.5" />}
          <span>Hibiki</span>
        </div>

        <button
          type="button"
          onClick={onOpenEqualizer}
          aria-label="カスタムイコライザを開く"
          className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium backdrop-blur-md transition-all duration-150 active:scale-95 ${
            eqEnabled
              ? 'border-[#E83B3B]/60 bg-[#E83B3B]/18 text-white'
              : 'border-white/[0.1] bg-white/[0.04] text-[#A4A4B0] hover:text-white'
          }`}
        >
          <Sliders size={13} />
          <span>EQ</span>
        </button>
      </div>

      {/* Main Spatial Listening Stage */}
      <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1.18fr)_minmax(360px,0.82fr)] lg:gap-12 lg:overflow-hidden lg:px-12 lg:py-6">
        {/* Left: Kinetic Turntable + Tonearm Stage + Controls */}
        <div className="flex flex-col items-center justify-center">
          <div className="w-full max-w-[540px]">
            {/* Kinetic Vinyl, Sleeve & Articulated Tonearm */}
            <div className="relative mx-auto flex w-full max-w-[270px] items-center justify-center sm:max-w-[380px] lg:max-w-[440px]">
              {/* Protruding Vinyl Record */}
              <div
                aria-hidden="true"
                className={`hibiki-vinyl-disc absolute right-0 aspect-square w-[74%] rounded-full transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  isPlaying
                    ? 'hibiki-spin-disc opacity-100'
                    : 'hibiki-spin-disc-paused opacity-85'
                }`}
              >
                <div
                  className="absolute left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25"
                  style={{ backgroundColor: track.accentColor }}
                />
              </div>

              {/* Minimalist Articulated Metallic Tonearm */}
              <svg
                aria-hidden="true"
                viewBox="0 0 120 180"
                className={`pointer-events-none absolute -right-4 -top-4 z-20 hidden h-36 w-24 origin-[82%_14%] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] sm:block ${
                  isPlaying ? 'rotate-0' : '-rotate-[22deg]'
                }`}
              >
                <circle cx="98" cy="24" r="14" fill="#1D1D26" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
                <circle cx="98" cy="24" r="5" fill="#E83B3B" />
                <path
                  d="M98,28 L76,120 L58,148"
                  fill="none"
                  stroke="rgba(255,255,255,0.72)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <rect x="49" y="144" width="14" height="22" rx="3" transform="rotate(28 56 155)" fill="#E4E4EC" />
              </svg>

              {/* Sleeve Cover */}
              <div
                className={`hibiki-stage-3d relative z-10 mr-6 aspect-square w-[80%] overflow-hidden rounded-2xl border border-white/[0.18] shadow-[0_32px_68px_rgba(0,0,0,0.82)] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] sm:mr-10 ${
                  isPlaying ? 'scale-100' : 'scale-[0.97]'
                }`}
              >
                <ArtworkImage
                  src={track.thumbnail}
                  alt={track.title}
                  accentColor={track.accentColor}
                  className="h-full w-full"
                  iconSize={56}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/20 via-transparent to-white/[0.15]"
                />
              </div>
            </div>

            {playerError && (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-4 py-3 text-xs text-[#D4D4DC] backdrop-blur-md"
              >
                <span className="min-w-0 flex-1">{playerError}</span>
              </div>
            )}

            {/* Track Meta & Controls */}
            <div className="mt-7 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2
                  className="truncate text-2xl font-bold tracking-tight text-white lg:text-3xl"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {track.title}
                </h2>
                <p className="mt-1 flex items-center gap-2 truncate text-sm text-[#A4A4B0]">
                  <span className="truncate">{track.artist}</span>
                  {track.album && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate text-[#72727E]">{track.album}</span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label={isLiked ? `${track.title} の高評価を解除` : `${track.title} を高評価`}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 active:scale-90 ${
                    isLiked
                      ? 'bg-[#E83B3B]/15 text-[#E83B3B]'
                      : 'text-[#A4A4B0] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Heart size={19} className={isLiked ? 'hibiki-like-pop fill-[#E83B3B]' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`${track.title} をプレイリストに追加`}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#A4A4B0] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90"
                >
                  <Plus size={20} />
                </button>
              </div>
            </div>

            {/* Acoustic Waveform + Seek Slider */}
            <div className="mt-4">
              <AcousticWaveRibbon
                playing={isPlaying}
                accentColor={track.accentColor}
                className="mb-1 h-7 w-full"
              />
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
                    className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-[#E83B3B] to-[#FF5A5A] shadow-[0_0_12px_rgba(232,59,59,0.75)] transition-[width] duration-150"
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
                    className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.65)] transition-transform group-hover:scale-120"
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
              <div className="mt-1.5 flex items-center justify-between font-mono text-xs text-[#8E8E9B] tabular">
                <span>{formatDuration(currentTimeSec)}</span>
                <span>{track.isLive ? 'ライブ' : formatDuration(effectiveDuration)}</span>
              </div>
            </div>

            {/* Transport & Playback Parameters */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <label htmlFor="playback-speed" className="text-xs text-[#8E8E9B]">
                  速度
                </label>
                <select
                  id="playback-speed"
                  value={playbackRate}
                  onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
                  className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2 font-mono text-xs text-white backdrop-blur-md focus:border-white/[0.28] focus:outline-none"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s} className="bg-[#121216]">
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
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 active:scale-90 ${
                    shuffle
                      ? 'bg-[#E83B3B]/15 text-[#FF5A5A]'
                      : 'text-[#A4A4B0] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Shuffle size={16} />
                </button>
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="前の曲"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-all duration-150 hover:bg-white/[0.08] active:scale-90"
                >
                  <SkipBack size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? '一時停止' : '再生'}
                  className="flex h-13 w-13 items-center justify-center rounded-full bg-white text-[#050507] shadow-[0_0_32px_rgba(255,255,255,0.3)] transition-all duration-150 hover:scale-108 active:scale-92"
                >
                  {buffering ? (
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#050507]/25 border-t-[#050507]" />
                  ) : isPlaying ? (
                    <Pause size={22} className="fill-current" />
                  ) : (
                    <Play size={22} className="translate-x-[1px] fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="次の曲"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-all duration-150 hover:bg-white/[0.08] active:scale-90"
                >
                  <SkipForward size={20} className="fill-current" />
                </button>
                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={`ループ切替 (現在: ${repeatMode === 'off' ? 'オフ' : repeatMode === 'all' ? '全曲' : '1曲'})`}
                  title={repeatMode === 'off' ? 'ループ: オフ' : repeatMode === 'all' ? '全曲ループ' : '1曲ループ'}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 active:scale-90 ${
                    repeatMode !== 'off'
                      ? 'bg-[#E83B3B]/15 text-[#FF5A5A]'
                      : 'text-[#A4A4B0] hover:bg-white/[0.08] hover:text-white'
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
                  aria-label="省データ音質切替"
                  title="省データ音質 (48kbps)"
                  className={`h-8 whitespace-nowrap rounded-lg border px-2 font-mono text-[11px] font-medium transition-all duration-150 active:scale-95 ${
                    lowQualityMode
                      ? 'border-[#E83B3B]/70 bg-[#E83B3B]/20 text-white'
                      : 'border-white/[0.12] bg-white/[0.04] text-[#A4A4B0] hover:text-white'
                  }`}
                >
                  48k
                </button>
                <div className="flex items-center gap-1">
                  <Timer size={14} className="text-[#8E8E9B]" aria-hidden="true" />
                  <label htmlFor="sleep-timer" className="sr-only">
                    スリープタイマー
                  </label>
                  <select
                    id="sleep-timer"
                    value={sleepTimerMin ?? ''}
                    onChange={(e) => onSleepTimerChange(e.target.value ? Number(e.target.value) : null)}
                    className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2 text-xs text-white backdrop-blur-md focus:border-white/[0.28] focus:outline-none"
                  >
                    {SLEEP_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value ?? ''} className="bg-[#121216]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Smoked-Glass Queue / Lyrics / Related Tabs */}
        <div className="hibiki-glass flex min-h-[360px] flex-col overflow-hidden rounded-3xl border border-white/[0.1] lg:min-h-0">
          <div role="tablist" aria-label="プレイヤーパネル" className="flex shrink-0 border-b border-white/[0.08]">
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
                    selected ? 'text-white' : 'text-[#8E8E9B] hover:text-white'
                  }`}
                >
                  {tab.label}
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-6 bottom-0 h-[2px] rounded-full bg-[#E83B3B] transition-all duration-200 ${
                      selected ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div ref={lyricsContainerRef} className="flex-1 overflow-y-auto p-4">
            {activeTab === 'queue' && (
              <div key="np-queue" className="hibiki-view-enter">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8E8E9B]">
                  <span className="font-mono tabular">{queue.length}曲</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onToggleAutoPlayNext}
                      aria-pressed={autoPlayNext}
                      className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        autoPlayNext
                          ? 'border-[#E83B3B]/60 bg-[#E83B3B]/15 text-white'
                          : 'border-white/[0.1] text-[#8E8E9B] hover:text-white'
                      }`}
                    >
                      自動再生 {autoPlayNext ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onShuffleQueue}
                      disabled={queue.length < 2}
                      className="flex items-center gap-1 rounded-lg px-2 py-1 text-[#A4A4B0] hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                    >
                      <Shuffle size={12} />
                      <span>並び替え</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClearQueue}
                      disabled={queue.length === 0}
                      className="flex items-center gap-1 rounded-lg px-2 py-1 text-[#A4A4B0] hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                    >
                      <Trash2 size={12} />
                      <span>消去</span>
                    </button>
                  </div>
                </div>

                {queue.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#72727E]">
                    再生キューは空です。楽曲を選んで追加してください。
                  </p>
                ) : (
                  <div className="space-y-1">
                    {queue.map((item, idx) => {
                      const current = item.id === track.id;
                      return (
                        <div
                          key={`${item.id}-${idx}`}
                          className={`group flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors ${
                            current
                              ? 'border border-white/[0.09] bg-white/[0.08]'
                              : 'border border-transparent hover:bg-white/[0.045]'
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
                              iconSize={15}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {current && (
                                  <AudioEqualizerBars playing={isPlaying} className="h-2.5 w-3 shrink-0" />
                                )}
                                <span
                                  className={`truncate text-sm font-medium ${
                                    current ? 'text-[#FF5A5A]' : 'text-white'
                                  }`}
                                >
                                  {item.title}
                                </span>
                              </div>
                              <div className="truncate text-xs text-[#8E8E9B]">{item.artist}</div>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label={`${item.title} を上へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-[#A4A4B0] hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onMoveQueueItem(idx, idx + 1)}
                              disabled={idx === queue.length - 1}
                              aria-label={`${item.title} を下へ移動`}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-[#A4A4B0] hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveQueueItem(idx)}
                              aria-label={`${item.title} をキューから削除`}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-[#A4A4B0] hover:bg-[#E83B3B]/15 hover:text-[#F87171]"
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
              <div key="np-lyrics" className="hibiki-view-enter h-full">
                {lyricsLoading ? (
                  <div className="space-y-4 py-6">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-5 animate-pulse rounded-md bg-white/[0.07]"
                        style={{ width: `${55 + ((i * 17) % 35)}%` }}
                      />
                    ))}
                  </div>
                ) : lyricsLines.length > 0 ? (
                  <div className="space-y-3 py-4">
                    {lyricsLines.map((line, i) => {
                      const active = i === activeLyricIndex;
                      const distance = activeLyricIndex >= 0 ? Math.abs(i - activeLyricIndex) : 2;
                      return (
                        <button
                          key={`${line.timeSec}-${i}`}
                          ref={active ? activeLyricRef : null}
                          type="button"
                          onClick={() => onSeek(line.timeSec)}
                          className={`block w-full origin-left rounded-lg px-2.5 py-1.5 text-left transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                            active
                              ? 'scale-[1.03] bg-white/[0.07] text-lg font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                              : distance === 1
                                ? 'text-base text-[#B4B4C2] opacity-75 hover:bg-white/[0.04] hover:opacity-100'
                                : 'text-base text-[#8E8E9B] opacity-40 hover:bg-white/[0.04] hover:text-white hover:opacity-90'
                          }`}
                        >
                          {line.text}
                        </button>
                      );
                    })}
                  </div>
                ) : plainLyrics ? (
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-8 text-[#D4D4DC]">
                    {plainLyrics}
                  </pre>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                    <p className="text-sm text-[#A4A4B0]">
                      {lyricsNotFound
                        ? 'この楽曲の歌詞は見つかりませんでした。'
                        : '歌詞を取得しています...'}
                    </p>
                    <button
                      type="button"
                      onClick={onRetryLyrics}
                      className="rounded-xl border border-white/[0.14] bg-white/[0.04] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.08]"
                    >
                      再取得する
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'related' && (
              <div key="np-related" className="hibiki-view-enter space-y-1">
                {relatedTracks.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#72727E]">
                    関連楽曲が見つかりませんでした。
                  </p>
                ) : (
                  relatedTracks.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onPlayTrack(rel)}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
                    >
                      <ArtworkImage
                        src={rel.thumbnail}
                        alt={rel.title}
                        accentColor={rel.accentColor}
                        className="h-10 w-10 shrink-0 rounded-lg"
                        iconSize={15}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-white">{rel.title}</div>
                        <div className="truncate text-xs text-[#8E8E9B]">
                          {rel.artist} · {rel.genre}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-[#72727E] tabular">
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
