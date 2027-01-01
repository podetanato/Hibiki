import { type CSSProperties, useEffect, useRef } from 'react';
import { CheckCircle2, Heart, ListPlus, Pause, Play, Plus, QrCode, Trash2 } from 'lucide-react';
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
  isOfflineCached?: boolean;
  showAlbum?: boolean;
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onAirShare?: (track: Track) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
}

export function TrackRow({
  track,
  index,
  staggerIndex,
  isCurrent,
  isPlaying,
  isLiked,
  isOfflineCached = false,
  showAlbum = true,
  onPlay,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onAirShare,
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
      className={`alu-stagger-in group relative grid items-center gap-3 rounded-2xl px-2.5 py-2 transition-all duration-200 sm:gap-4 sm:px-3.5 ${
        showAlbum
          ? 'grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_minmax(0,2fr)_minmax(0,1.1fr)_auto_auto]'
          : 'grid-cols-[auto_minmax(0,1fr)_auto_auto]'
      } ${
        isCurrent
          ? 'bg-[rgba(var(--hibiki-accent-rgb),0.11)] text-[#101216] ring-1 ring-[rgba(var(--hibiki-accent-rgb),0.32)] dark:bg-[rgba(var(--hibiki-accent-rgb),0.16)] dark:text-white'
          : 'text-[#101216] hover:bg-black/[0.035] dark:text-[#F4F6F9] dark:hover:bg-white/[0.05]'
      }`}
    >
      {/* Index / Circular Cover */}
      <div className="flex items-center gap-3">
        {typeof index === 'number' && (
          <span
            className={`hidden w-6 items-center justify-end font-mono text-[11px] tabular sm:flex ${
              isCurrent ? 'text-[var(--hibiki-accent)]' : 'text-[#6C7380] dark:text-[#7C8494]'
            }`}
          >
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
          className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-xl ring-1 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06] active:scale-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)] ${
            isCurrent
              ? 'ring-2 ring-[var(--hibiki-accent)]'
              : 'ring-black/[0.08] dark:ring-white/[0.14]'
          }`}
        >
          <ArtworkImage
            src={track.thumbnail}
            alt={track.title}
            accentColor={track.accentColor}
            className="h-full w-full"
            iconSize={16}
          />
          <span
            className={`absolute inset-0 flex items-center justify-center rounded-xl bg-black/50 backdrop-blur-[1px] transition-opacity duration-150 ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause size={14} className="fill-white text-white" />
            ) : (
              <Play size={14} className="translate-x-[1px] fill-white text-white" />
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
            <AudioEqualizerBars playing={isPlaying} className="h-3 w-3.5 shrink-0 text-[var(--hibiki-accent)]" />
          )}
          <span
            className={`font-display truncate text-[14px] leading-snug ${
              isCurrent
                ? 'font-bold text-[var(--hibiki-accent)]'
                : 'font-semibold text-[#101216] dark:text-[#F4F6F9]'
            }`}
          >
            {track.title}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-[#6C7380] dark:text-[#7C8494]">
          <span className="font-display truncate font-medium text-[#4E5460] dark:text-[#C2C8D4]">{track.artist}</span>
          {!showAlbum && track.album && (
            <>
              <span aria-hidden="true" className="font-gothic">·</span>
              <span className="font-gothic truncate font-normal">{track.album}</span>
            </>
          )}
        </div>
      </button>

      {/* Album (desktop) */}
      {showAlbum && (
        <div className="font-gothic hidden min-w-0 truncate text-[12px] font-normal text-[#6C7380] dark:text-[#7C8494] md:block">
          {track.album || track.genre}
        </div>
      )}

      {/* Duration + Offline Cached Micro Badge */}
      <div className="hidden w-16 items-center justify-end gap-1.5 font-mono text-[11px] text-[#6C7380] dark:text-[#7C8494] tabular sm:flex">
        {isOfflineCached && (
          <span
            title="オフライン保存済み (48k)"
            aria-label="オフライン保存済み"
            className="text-[var(--hibiki-accent)]"
          >
            <CheckCircle2 size={12} strokeWidth={2.2} />
          </span>
        )}
        <span>{formatDuration(track.durationSec, track.isLive)}</span>
      </div>

      {/* Circular Actions */}
      <div className="flex items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? `${track.title} の高評価を解除` : `${track.title} を高評価`}
          title={isLiked ? '高評価を解除' : '高評価'}
          className={`flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 active:scale-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hibiki-accent)] ${
            isLiked
              ? 'text-[var(--hibiki-accent)]'
              : 'text-[#6C7380] hover:bg-black/[0.06] hover:text-[#101216] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white'
          }`}
        >
          <Heart size={15} strokeWidth={1.8} className={isLiked ? 'mono-like-pop fill-current' : ''} />
        </button>

        <button
          type="button"
          onClick={() => onAddToQueue(track)}
          aria-label={`${track.title} を再生キューに追加`}
          title="次に再生キューへ追加"
          className="hidden h-9 w-9 items-center justify-center rounded-full text-[#6C7380] transition-all duration-150 hover:bg-black/[0.06] hover:text-[#101216] active:scale-90 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hibiki-accent)] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white sm:flex"
        >
          <ListPlus size={15} strokeWidth={1.7} />
        </button>

        <button
          type="button"
          onClick={() => onAddToPlaylist(track)}
          aria-label={`${track.title} をプレイリストに追加`}
          title="プレイリストに追加"
          className="flex h-9 w-9 items-center justify-center rounded-full text-[#6C7380] transition-all duration-150 hover:bg-black/[0.06] hover:text-[#101216] active:scale-90 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hibiki-accent)] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          <Plus size={15} strokeWidth={1.7} />
        </button>

        {onAirShare && (
          <button
            type="button"
            onClick={() => onAirShare(track)}
            aria-label={`${track.title} をAir shareで共有`}
            title="Air share（QRで共有）"
            className="hidden h-9 w-9 items-center justify-center rounded-full text-[#6C7380] transition-all duration-150 hover:bg-black/[0.06] hover:text-[var(--hibiki-accent)] active:scale-90 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hibiki-accent)] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-[var(--hibiki-accent)] sm:flex"
          >
            <QrCode size={14} strokeWidth={1.8} />
          </button>
        )}

        {onRemoveFromPlaylist && (
          <button
            type="button"
            onClick={() => onRemoveFromPlaylist(track)}
            aria-label={`${track.title} をこのプレイリストから削除`}
            title="プレイリストから削除"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#6C7380] transition-all duration-150 hover:bg-black/[0.06] hover:text-[#101216] active:scale-90 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hibiki-accent)] dark:text-[#7C8494] dark:hover:bg-white/[0.1] dark:hover:text-white"
          >
            <Trash2 size={14} strokeWidth={1.7} />
          </button>
        )}
      </div>
    </div>
  );
}
