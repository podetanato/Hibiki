import { type CSSProperties } from 'react';
import { Check, Play } from 'lucide-react';
import type { Playlist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistCardProps {
  playlist: Playlist;
  trackCount: number;
  staggerIndex?: number;
  featured?: boolean;
  isOfflineCached?: boolean;
  onOpen: (playlist: Playlist) => void;
  onPlayAll: (playlist: Playlist) => void;
}

/**
 * Circular Anodized Aluminum Playlist Medallion.
 * Evokes machined audio dials & Spotify/YT Music familiarity with vivid accent halo.
 */
export function PlaylistCard({
  playlist,
  trackCount,
  staggerIndex = 0,
  isOfflineCached = false,
  onOpen,
  onPlayAll,
}: PlaylistCardProps) {
  const accent = playlist.accentColor || 'var(--hibiki-accent)';

  return (
    <div
      style={{ '--stagger-i': staggerIndex } as CSSProperties}
      className="alu-stagger-in group flex flex-col items-center text-center"
    >
      <div className="relative mb-3 aspect-square w-full max-w-[184px] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-1.5">
        {/* Soft accent aura on hover */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 rounded-full opacity-0 blur-lg transition-opacity duration-400 group-hover:opacity-45"
          style={{ backgroundColor: accent }}
        />

        {/* Machined Aluminum Bezel Ring */}
        <div className="alu-panel alu-plate-shadow relative h-full w-full rounded-full p-1.5">
          <button
            type="button"
            onClick={() => onOpen(playlist)}
            aria-label={`${playlist.title} を開く`}
            className="alu-sheen relative block h-full w-full overflow-hidden rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)]"
          >
            <ArtworkImage
              src={playlist.cover}
              alt={playlist.title}
              accentColor={playlist.accentColor}
              className="h-full w-full"
              imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.08]"
              iconSize={28}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/25"
            />
          </button>
        </div>

        {/* Offline Cached Indicator */}
        {isOfflineCached && (
          <span
            title="オフライン保存済み (48k)"
            aria-label="オフライン保存済み"
            className="alu-accent-btn pointer-events-none absolute top-1 left-1 flex h-6 w-6 items-center justify-center rounded-full shadow-md"
          >
            <Check size={12} strokeWidth={2.6} />
          </span>
        )}

        {/* Circular Floating Accent Play Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlayAll(playlist);
          }}
          aria-label={`${playlist.title} をすべて再生`}
          className="alu-accent-btn absolute right-1 bottom-1 flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-110 active:scale-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:translate-y-1 sm:scale-90 sm:opacity-0 sm:focus-visible:translate-y-0 sm:focus-visible:scale-100 sm:focus-visible:opacity-100 sm:group-hover:translate-y-0 sm:group-hover:scale-100 sm:group-hover:opacity-100"
        >
          <Play size={15} className="translate-x-[1px] fill-current" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onOpen(playlist)}
        className="w-full max-w-[184px] text-center focus-visible:outline-none"
      >
        <div className="font-display truncate text-[14px] font-semibold tracking-[-0.015em] text-[#101216] transition-opacity duration-150 group-hover:opacity-80 dark:text-[#F4F6F9]">
          {playlist.title}
        </div>
        <div className="font-gothic mt-0.5 flex items-center justify-center gap-1.5 text-[11px] font-normal text-[#6C7380] dark:text-[#7C8494]">
          <span className="truncate">{playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 font-mono tabular">{trackCount}曲</span>
        </div>
      </button>
    </div>
  );
}
