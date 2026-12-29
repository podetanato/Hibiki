import { type FormEvent, type RefObject } from 'react';
import { Disc3, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import type { ViewId } from '../types/music';

interface TopBarProps {
  activeView: ViewId;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  isPlaying?: boolean;
  onNavigate: (view: ViewId) => void;
  onSearchQueryChange: (q: string) => void;
  onSubmitSearch: (q: string) => void;
  onCreatePlaylist: () => void;
  onOpenSettings: () => void;
  onGoHome: () => void;
}

const NAV_ITEMS: Array<{ id: ViewId; label: string }> = [
  { id: 'home', label: 'ホーム' },
  { id: 'explore', label: '見つける' },
  { id: 'search', label: '検索' },
  { id: 'library', label: 'ライブラリ' },
];

export function TopBar({
  activeView,
  searchInputRef,
  searchQuery,
  isPlaying = false,
  onNavigate,
  onSearchQueryChange,
  onSubmitSearch,
  onCreatePlaylist,
  onOpenSettings,
  onGoHome,
}: TopBarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmitSearch(searchQuery);
  };

  return (
    <header className="relative z-20 shrink-0 px-3 pt-2.5 sm:px-5 lg:sticky lg:top-0 lg:px-8 lg:pt-3.5">
      <div className="hibiki-glass mx-auto flex h-13 max-w-[1380px] items-center justify-between gap-3 rounded-2xl border border-white/[0.09] px-3.5 sm:px-5 lg:h-15 lg:gap-6">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="group flex shrink-0 items-center gap-2.5 whitespace-nowrap text-base font-bold tracking-tight text-white transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] lg:text-[18px]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <span className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.12] bg-[#14141B] shadow-[0_0_16px_rgba(232,59,59,0.2)] transition-transform duration-300 group-hover:scale-105 lg:h-8 lg:w-8">
            <Disc3
              size={17}
              className={`text-[#E83B3B] ${isPlaying ? 'hibiki-spin-disc' : ''}`}
              strokeWidth={2}
            />
          </span>
          <span className="tracking-[-0.02em]">Hibiki</span>
        </button>

        {/* Zone 2: Clean Typographic Nav Links (Desktop) */}
        <nav aria-label="メインナビゲーション" className="hidden items-center gap-6 lg:flex">
          {NAV_ITEMS.map(({ id, label }) => {
            const isActive = activeView === id || (id === 'library' && activeView === 'playlist');
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] ${
                  isActive ? 'text-white' : 'text-[#9696A4] hover:text-white'
                }`}
              >
                {label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#E83B3B] transition-all duration-200 ${
                    isActive ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Search + Actions */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 lg:flex-initial lg:gap-2.5">
          <form onSubmit={handleSubmit} className="group relative flex w-full max-w-xs items-center sm:max-w-sm lg:w-64 xl:w-80" role="search">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 text-[#72727E] transition-colors duration-200 group-focus-within:text-white"
              aria-hidden="true"
            />
            <label htmlFor="hibiki-search" className="sr-only">
              曲名、アーティスト、または楽曲URLを検索
            </label>
            <input
              id="hibiki-search"
              ref={searchInputRef}
              type="text"
              inputMode="search"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="曲名・URLで検索"
              className="h-9 w-full rounded-xl border border-white/[0.08] bg-white/[0.04] pl-8.5 pr-8 text-xs text-white placeholder-[#72727E] transition-all duration-200 focus:border-white/[0.24] focus:bg-[#14141B] focus:shadow-[0_0_0_3px_rgba(232,59,59,0.12)] focus:outline-none sm:text-sm"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="検索語をクリア"
                className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-lg text-[#72727E] transition-all hover:bg-white/[0.1] hover:text-white active:scale-90"
              >
                <X size={13} />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 hidden rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-[#72727E] transition-opacity group-focus-within:opacity-0 lg:inline-block"
              >
                /
              </kbd>
            )}
          </form>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="再生設定"
            title="再生設定"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-[#A4A4B0] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] sm:flex"
          >
            <SlidersHorizontal size={15} />
          </button>

          <button
            type="button"
            onClick={onCreatePlaylist}
            className="hibiki-sheen flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3 text-xs font-semibold text-[#050507] shadow-[0_6px_20px_rgba(255,255,255,0.12)] transition-all duration-150 hover:-translate-y-[1px] hover:bg-[#F0F0F4] active:translate-y-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] sm:px-3.5"
          >
            <Plus size={14} strokeWidth={2.5} />
            <span className="hidden sm:inline">プレイリスト作成</span>
            <span className="sm:hidden">作成</span>
          </button>
        </div>
      </div>
    </header>
  );
}
