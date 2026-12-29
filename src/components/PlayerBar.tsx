import {
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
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
  Music2,
} from 'lucide-react';
import type { NowPlayingTab, RepeatMode, Track } from '../types/music';
import type { BufferedRange } from '../hooks/useYouTubePlayer';
import { formatDuration } from '../utils/musicUtils';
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

  return (
    <footer
      aria-label="再生プレイヤー"
      className="fixed inset-x-0 bottom-[52px] z-30 border-t border-white/[0.09] bg-[#0B0B10]/92 shadow-[0_-12px_40px_rgba(0,0,0,0.6)] backdrop-blur-2xl lg:bottom-4 lg:left-1/2 lg:right-auto lg:w-[min(1060px,calc(100%-3rem))] lg:-translate-x-1/2 lg:rounded-3xl lg:border lg:border-white/[0.12] lg:shadow-[0_24px_64px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.09)]"
    >
      {/* Top-edge Seek Bar with YouTube-style buffered progress */}
      <div className="group relative h-[3px] w-full bg-white/[0.1] lg:mx-auto lg:w-[calc(100%-40px)] lg:rounded-full">
        {!currentTrack?.isLive &&
          effectiveDuration > 0 &&
          bufferedRanges.map((range, i) => {
            const leftPct = Math.min(100, Math.max(0, (range.start / effectiveDuration) * 100));
            const rightPct = Math.min(100, Math.max(leftPct, (range.end / effectiveDuration) * 100));
            return (
              <div
                key={`${i}-${Math.round(range.start)}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 rounded-full bg-white/[0.26] transition-[width] duration-200"
                style={{ left: `${leftPct}%`, width: `${rightPct - leftPct}%` }}
              />
            );
          })}
        <div
          className="relative z-10 h-full rounded-full bg-gradient-to-r from-[#E83B3B] to-[#FF5A5A] shadow-[0_0_12px_rgba(232,59,59,0.65)] transition-[width] duration-150"
          style={{ width: `${currentTrack?.isLive ? 100 : progressPct}%` }}
        />
        {currentTrack && !currentTrack.isLive && effectiveDuration > 0 && (
          <input
            type="range"
            min={0}
            max={effectiveDuration}
            step={1}
            value={Math.min(currentTimeSec, effectiveDuration)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="再生位置シークバー"
            className="absolute -top-2 inset-x-0 z-20 h-4 w-full cursor-pointer opacity-0"
          />
        )}
      </div>

      <div className="grid h-[56px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 lg:h-[72px] lg:grid-cols-[minmax(0,1.15fr)_auto_minmax(0,1.15fr)] lg:px-5">
        {/* Left: Current Track Info */}
        <div className="flex min-w-0 items-center gap-3">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => onOpenNowPlaying()}
                aria-label="プレイヤーを展開"
                className="group relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] lg:-mt-2 lg:h-13 lg:w-13"
              >
                <span
                  aria-hidden="true"
                  className={`hibiki-vinyl-disc absolute -right-2 h-11 w-11 rounded-full opacity-0 transition-opacity duration-300 lg:opacity-95 ${
                    isPlaying ? 'hibiki-spin-disc' : 'hibiki-spin-disc-paused'
                  }`}
                />
                <div className="relative z-10 h-full w-full overflow-hidden rounded-xl border border-white/[0.16] shadow-lg shadow-black/60">
                  <ArtworkImage
                    src={currentTrack.thumbnail}
                    alt={currentTrack.title}
                    accentColor={currentTrack.accentColor}
                    className="h-full w-full"
                    iconSize={18}
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onOpenNowPlaying()}
                className="min-w-0 text-left focus-visible:outline-none lg:pl-2"
              >
                <div className="flex items-center gap-2">
                  {isPlaying && (
                    <AudioEqualizerBars playing={true} className="hidden h-2.5 w-3.5 shrink-0 sm:inline-flex" />
                  )}
                  <span className="truncate text-sm font-semibold text-white">
                    {currentTrack.title}
                  </span>
                </div>
                <div className="truncate text-xs text-[#A4A4B0]">{currentTrack.artist}</div>
              </button>

              <div className="hidden items-center gap-0.5 sm:flex">
                <button
                  type="button"
                  onClick={() => onToggleLike(currentTrack)}
                  aria-label={isLiked ? `${currentTrack.title} の高評価を解除` : `${currentTrack.title} を高評価`}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] ${
                    isLiked ? 'text-[#E83B3B]' : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Heart size={15} className={isLiked ? 'hibiki-like-pop fill-[#E83B3B]' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(currentTrack)}
                  aria-label={`${currentTrack.title} をプレイリストに追加`}
                  className="hidden h-8 w-8 items-center justify-center rounded-lg text-[#8E8E9B] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] lg:flex"
                >
                  <Plus size={16} />
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 text-xs text-[#72727E]">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.03]">
                <Music2 size={16} />
              </div>
              <span>再生する曲を選択してください</span>
            </div>
          )}
        </div>

        {/* Center: Transport Controls */}
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-1 lg:gap-2">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="シャッフル切替"
              aria-pressed={shuffle}
              title="シャッフル"
              className={`hidden h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 lg:flex ${
                shuffle
                  ? 'bg-[#E83B3B]/15 text-[#FF5A5A]'
                  : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Shuffle size={15} />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="前の曲"
              title="前の曲"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#D4D4DC] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 disabled:opacity-35"
            >
              <SkipBack size={18} className="fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? '一時停止' : '再生'}
              title={isPlaying ? '一時停止' : '再生'}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#050507] shadow-[0_0_24px_rgba(255,255,255,0.24)] transition-all duration-150 hover:scale-108 active:scale-92 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
            >
              {buffering ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#050507]/25 border-t-[#050507]" />
              ) : isPlaying ? (
                <Pause size={18} className="fill-current" />
              ) : (
                <Play size={18} className="translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="次の曲"
              title="次の曲"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#D4D4DC] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 disabled:opacity-35"
            >
              <SkipForward size={18} className="fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`リピート切替 (現在: ${repeatMode === 'off' ? 'オフ' : repeatMode === 'all' ? '全曲' : '1曲'})`}
              title="リピート"
              className={`hidden h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 lg:flex ${
                repeatMode !== 'off'
                  ? 'bg-[#E83B3B]/15 text-[#FF5A5A]'
                  : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
            </button>
          </div>

          <div className="hidden items-center gap-2 font-mono text-[11px] text-[#72727E] tabular lg:flex">
            <span>{formatDuration(currentTimeSec)}</span>
            <span>/</span>
            <span>{currentTrack?.isLive ? 'ライブ' : formatDuration(effectiveDuration)}</span>
          </div>
        </div>

        {/* Right: EQ, Lyrics, Queue, Volume, Expand */}
        <div className="hidden items-center justify-end gap-1.5 lg:flex">
          <button
            type="button"
            onClick={onOpenEqualizer}
            aria-label="イコライザを開く"
            title="イコライザ"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 ${
              eqEnabled
                ? 'bg-[#E83B3B]/15 text-[#FF5A5A] hover:bg-[#E83B3B]/25'
                : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Sliders size={15} />
          </button>

          <button
            type="button"
            onClick={() => onOpenNowPlaying('lyrics')}
            aria-label="歌詞を表示"
            title="歌詞"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 ${
              nowPlayingOpen && activeTab === 'lyrics'
                ? 'bg-white/[0.14] text-white'
                : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Mic2 size={15} />
          </button>

          <button
            type="button"
            onClick={() => onOpenNowPlaying('queue')}
            aria-label="再生キューを表示"
            title="再生キュー"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 ${
              nowPlayingOpen && activeTab === 'queue'
                ? 'bg-white/[0.14] text-white'
                : 'text-[#8E8E9B] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <ListMusic size={16} />
          </button>

          <div className="ml-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted || volume === 0 ? 'ミュート解除' : 'ミュート'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8E8E9B] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="音量"
              className="studio-slider w-20"
            />
          </div>

          <button
            type="button"
            onClick={() => onOpenNowPlaying()}
            disabled={!currentTrack}
            aria-label="プレイヤーを最大化"
            title="プレイヤーを展開"
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-[#8E8E9B] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 disabled:opacity-35"
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>
    </footer>
  );
}
