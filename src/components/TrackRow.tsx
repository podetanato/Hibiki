import { type CSSProperties, useEffect, useRef } from 'react';
import { Heart, ListPlus, Play, Pause, Plus, Trash2 } from 'lucide-react';
import type { Track } from '../types/music';
import { formatDuration } from '../utils/musicUtils';
import { isLowQualityDataSaverActive, prefetchStream } from '../utils/streamPrefetch';
import { ArtworkImage } from './ArtworkImage';
import { AudioEqualizerBars } from './AudioEqualizerBars';

interface TrackRowProps {
  track: Track;
  index?: number;
  staggerIndex?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  showAlbum?: boolean;
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
}

export function TrackRow({
  track,
  index,
  staggerIndex,
  isCurrent,
  isPlaying,
  isLiked,
  showAlbum = true,
  onPlay,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onRemoveFromPlaylist,
}: TrackRowProps) {
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const handleMouseEnter = () => {
    if (track.isLive || isCurrent || isLowQualityDataSaverActive()) return;
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      prefetchStream(track.videoId);
    }, 150);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const handlePointerDown = () => {
    if (track.isLive || isCurrent) return;
    prefetchStream(track.videoId);
  };

  const rowOrder = typeof staggerIndex === 'number' ? staggerIndex : index ?? 0;

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onPointerDown={handlePointerDown}
      style={{ '--stagger-i': rowOrder } as CSSProperties}
      className={`hibiki-stagger-item group relative grid items-center gap-3 rounded-xl border px-3 py-2 transition-all duration-200 ${
        showAlbum
          ? 'grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,2fr)_minmax(0,1.1fr)_auto_auto]'
          : 'grid-cols-[auto_minmax(0,1fr)_auto_auto]'
      } ${
        isCurrent
          ? 'border-white/[0.11] bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_24px_rgba(0,0,0,0.35)]'
          : 'border-transparent text-[#E4E4E7] hover:border-white/[0.06] hover:bg-white/[0.045]'
      }`}
    >
      {/* Index / Cover with Play Toggle */}
      <div className="flex items-center gap-3">
        {typeof index === 'number' && (
          <span className="hidden w-6 items-center justify-end font-mono text-xs text-[#72727E] tabular sm:flex">
            {isCurrent ? (
              <AudioEqualizerBars playing={isPlaying} className="h-3 w-3.5" />
            ) : (
              String(index + 1).padStart(2, '0')
            )}
          </span>
        )}
        <button
          type="button"
          onClick={() => onPlay(track)}
          aria-label={isCurrent && isPlaying ? `${track.title} を一時停止` : `${track.title} を再生`}
          className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg shadow-md shadow-black/40 transition-transform duration-200 group-hover:scale-[1.03] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <ArtworkImage
            src={track.thumbnail}
            alt={track.title}
            accentColor={track.accentColor}
            className="h-full w-full"
            iconSize={18}
          />
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[1px] transition-opacity duration-150 ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause size={16} className="fill-white text-white" />
            ) : (
              <Play size={16} className="translate-x-[1px] fill-white text-white" />
            )}
          </span>
        </button>
      </div>

      {/* Title & Artist */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        className="min-w-0 text-left focus-visible:outline-none"
      >
        <div className="flex items-center gap-2">
          {typeof index !== 'number' && isCurrent && (
            <AudioEqualizerBars playing={isPlaying} className="h-3 w-3.5 shrink-0" />
          )}
          <span
            className={`truncate text-sm font-medium leading-snug transition-colors ${
              isCurrent ? 'text-[#FF5A5A]' : 'text-[#F5F5F7] group-hover:text-white'
            }`}
          >
            {track.title}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-[#A4A4B0]">
          <span className="truncate">{track.artist}</span>
          {!showAlbum && track.album && (
            <>
              <span aria-hidden="true" className="text-[#52525E]">·</span>
              <span className="truncate text-[#72727E]">{track.album}</span>
            </>
          )}
        </div>
      </button>

      {/* Album (desktop) */}
      {showAlbum && (
        <div className="hidden min-w-0 truncate text-xs text-[#8E8E9B] md:block">
          {track.album || track.genre}
        </div>
      )}

      {/* Duration */}
      <div className="hidden w-14 text-right font-mono text-xs text-[#72727E] tabular sm:block">
        {formatDuration(track.durationSec, track.isLive)}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? `${track.title} の高評価を解除` : `${track.title} を高評価`}
          title={isLiked ? '高評価を解除' : '高評価'}
          className={`flex h-9 w-9 items-center justify-center rounded-lg transition-all duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] ${
            isLiked
              ? 'text-[#E83B3B] hover:bg-[#E83B3B]/10'
              : 'text-[#72727E] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <Heart size={15} className={isLiked ? 'hibiki-like-pop fill-[#E83B3B]' : ''} />
        </button>

        <button
          type="button"
          onClick={() => onAddToQueue(track)}
          aria-label={`${track.title} を再生キューに追加`}
          title="次に再生キューへ追加"
          className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#72727E] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] sm:flex"
        >
          <ListPlus size={16} />
        </button>

        <button
          type="button"
          onClick={() => onAddToPlaylist(track)}
          aria-label={`${track.title} をプレイリストに追加`}
          title="プレイリストに追加"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#72727E] transition-all duration-150 hover:bg-white/[0.08] hover:text-white active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <Plus size={16} />
        </button>

        {onRemoveFromPlaylist && (
          <button
            type="button"
            onClick={() => onRemoveFromPlaylist(track)}
            aria-label={`${track.title} をこのプレイリストから削除`}
            title="プレイリストから削除"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#72727E] transition-all duration-150 hover:bg-[#E83B3B]/15 hover:text-[#F87171] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
