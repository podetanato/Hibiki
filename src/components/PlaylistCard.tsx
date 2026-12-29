import { type CSSProperties } from 'react';
import { Play } from 'lucide-react';
import type { Playlist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistCardProps {
  playlist: Playlist;
  trackCount: number;
  staggerIndex?: number;
  featured?: boolean;
  onOpen: (playlist: Playlist) => void;
  onPlayAll: (playlist: Playlist) => void;
}

export function PlaylistCard({
  playlist,
  trackCount,
  staggerIndex = 0,
  featured = false,
  onOpen,
  onPlayAll,
}: PlaylistCardProps) {
  if (featured) {
    return (
      <div
        style={{ '--stagger-i': staggerIndex } as CSSProperties}
        className="hibiki-stagger-item group relative flex h-full min-h-[260px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0E0E13] shadow-[0_20px_48px_rgba(0,0,0,0.55)] transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:border-white/[0.22]"
      >
        <button
          type="button"
          onClick={() => onOpen(playlist)}
          aria-label={`${playlist.title} を開く`}
          className="relative flex-1 overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E83B3B]"
        >
          <ArtworkImage
            src={playlist.cover}
            alt={playlist.title}
            accentColor={playlist.accentColor}
            className="h-full w-full"
            imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]"
            iconSize={44}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050507]/96 via-[#050507]/30 to-black/25"
          />
          <div className="absolute left-5 top-5 font-mono text-[11px] tracking-[0.22em] text-white/60 sm:left-6 sm:top-6">
            01 · FEATURED
          </div>
          <div className="absolute inset-x-0 bottom-0 p-5 pr-20 sm:p-7 sm:pr-24">
            <div className="flex items-center gap-1.5 text-xs text-[#C4C4CE]">
              <span>{playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular">{trackCount}曲</span>
            </div>
            <div
              className="mt-1 truncate text-xl font-bold tracking-tight text-white sm:text-2xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {playlist.title}
            </div>
            {playlist.description && (
              <p className="mt-1.5 line-clamp-2 max-w-md text-xs leading-relaxed text-[#B4B4C2]">
                {playlist.description}
              </p>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlayAll(playlist);
          }}
          aria-label={`${playlist.title} をすべて再生`}
          className="absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center rounded-full bg-[#E83B3B] text-white shadow-[0_10px_28px_rgba(232,59,59,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-110 hover:bg-[#FF4D4D] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <Play size={19} className="translate-x-[1px] fill-white" />
        </button>
      </div>
    );
  }

  return (
    <div
      style={{ '--stagger-i': staggerIndex } as CSSProperties}
      className="hibiki-stagger-item group flex flex-col"
    >
      <div className="relative mb-3 pt-1 pr-2">
        {/* Protruding vinyl record peeking out on hover */}
        <div
          aria-hidden="true"
          className="hibiki-vinyl-disc pointer-events-none absolute right-0 top-2 aspect-square w-[82%] rounded-full opacity-0 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-2 group-hover:rotate-45 group-hover:opacity-100"
        />

        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/[0.09] bg-[#121218] shadow-[0_14px_32px_rgba(0,0,0,0.5)] transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-1.5 group-hover:border-white/[0.2] group-hover:shadow-[0_24px_44px_rgba(0,0,0,0.7)]">
          <button
            type="button"
            onClick={() => onOpen(playlist)}
            aria-label={`${playlist.title} を開く`}
            className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E83B3B]"
          >
            <ArtworkImage
              src={playlist.cover}
              alt={playlist.title}
              accentColor={playlist.accentColor}
              className="h-full w-full"
              imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]"
              iconSize={32}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-white/[0.06] opacity-75 transition-opacity duration-300 group-hover:opacity-100"
            />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlayAll(playlist);
            }}
            aria-label={`${playlist.title} をすべて再生`}
            className="absolute bottom-3 right-3 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-[#E83B3B] text-white opacity-0 shadow-[0_8px_24px_rgba(232,59,59,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-110 hover:bg-[#FF4D4D] active:scale-95 focus-visible:translate-y-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white group-hover:translate-y-0 group-hover:opacity-100"
          >
            <Play size={17} className="translate-x-[1px] fill-white" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpen(playlist)}
        className="text-left focus-visible:outline-none"
      >
        <div className="truncate text-sm font-semibold text-[#F5F5F7] transition-colors group-hover:text-white">
          {playlist.title}
        </div>
        <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-[#8E8E9B]">
          <span>{playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular">{trackCount}曲</span>
        </div>
      </button>
    </div>
  );
}
