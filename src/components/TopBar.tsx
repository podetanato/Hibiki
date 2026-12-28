import { type FormEvent, type RefObject } from 'react';
import { Disc3, Plus, Search, X } from 'lucide-react';

interface TopBarProps {
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSubmitSearch: (q: string) => void;
  onCreatePlaylist: () => void;
  onGoHome: () => void;
}

export function TopBar({
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  onSubmitSearch,
  onCreatePlaylist,
  onGoHome,
}: TopBarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmitSearch(searchQuery);
  };

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0A0A0B]/90 px-4 backdrop-blur-md lg:sticky lg:top-0 lg:h-16 lg:gap-8 lg:px-8">
      {/* Mobile brand wordmark */}
      <button
        type="button"
        onClick={onGoHome}
        className="flex items-center gap-2 whitespace-nowrap shrink-0 text-base font-bold tracking-tight text-white lg:hidden"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        <Disc3 size={18} className="text-[#E83B3B]" />
        <span>Hibiki</span>
      </button>

      {/* Search Form */}
      <form onSubmit={handleSubmit} className="relative flex max-w-xl flex-1 items-center" role="search">
        <Search
          size={16}
          className="pointer-events-none absolute left-3.5 text-[#71717A]"
          aria-hidden="true"
        />
        <label htmlFor="hibiki-search" className="sr-only">
          曲名、アーティスト、またはYouTubeのURLを検索
        </label>
        <input
          id="hibiki-search"
          ref={searchInputRef}
          type="text"
          inputMode="search"
          autoComplete="off"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          placeholder="曲名・アーティスト・YouTube URL"
          className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#141418] pl-10 pr-9 text-sm text-white placeholder-[#71717A] transition-colors focus:border-white/[0.22] focus:bg-[#19191E] focus:outline-none lg:h-10"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchQueryChange('')}
            aria-label="検索語をクリア"
            className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:bg-white/[0.08] hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </form>

      {/* Single Primary Action */}
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onCreatePlaylist}
          className="flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-white px-3.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#E4E4E7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] lg:px-4"
        >
          <Plus size={14} strokeWidth={2.5} />
          <span className="hidden sm:inline">プレイリスト作成</span>
          <span className="sm:hidden">作成</span>
        </button>
      </div>
    </header>
  );
}
