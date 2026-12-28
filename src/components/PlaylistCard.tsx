import { Play } from 'lucide-react';
import type { Playlist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistCardProps {
  playlist: Playlist;
  trackCount: number;
  onOpen: (playlist: Playlist) => void;
  onPlayAll: (playlist: Playlist) => void;
}

export function PlaylistCard({ playlist, trackCount, onOpen, onPlayAll }: PlaylistCardProps) {
  return (
    <div className="group flex flex-col">
      <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-lg bg-[#141418]">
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
            imgClassName="transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            iconSize={32}
          />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPlayAll(playlist);
          }}
          aria-label={`${playlist.title} をすべて再生`}
          className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#E83B3B] text-white opacity-0 shadow-lg shadow-black/40 transition-all duration-150 hover:scale-105 hover:bg-[#F24C4C] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white group-hover:opacity-100"
        >
          <Play size={17} className="translate-x-[1px] fill-white" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onOpen(playlist)}
        className="text-left focus-visible:outline-none"
      >
        <div className="truncate text-sm font-semibold text-[#F4F4F5] group-hover:text-white">
          {playlist.title}
        </div>
        <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-[#8E8E98]">
          <span>{playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular">{trackCount}曲</span>
        </div>
      </button>
    </div>
  );
}
