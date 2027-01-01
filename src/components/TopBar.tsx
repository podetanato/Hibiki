import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { Disc3, Moon, Plus, QrCode, Search, Settings, Sun, X } from 'lucide-react';
import type { ViewId } from '../types/music';
import { AudioEqualizerBars } from './AudioEqualizerBars';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeView: ViewId;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  isPlaying: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNavigate: (view: ViewId) => void;
  onSearchQueryChange: (q: string) => void;
  onSubmitSearch: (q: string) => void;
  onCreatePlaylist: () => void;
  onOpenSettings: () => void;
  onOpenAirShare?: () => void;
  onGoHome: () => void;
}

const VIEW_LABELS: Record<ViewId, string> = {
  home: 'ホーム',
  explore: '見つける',
  search: '検索',
  library: 'ライブラリ',
  playlist: 'プレイリスト',
};

/**
 * Brushed-Aluminum Top Bar with circular machined utility buttons
 * and dynamic accent action pill.
 * On compact mobile screens (e.g. iPhone SE 320px/375px), redundant controls
 * (theme toggle & PWA install, both inside Settings) are hidden and search
 * expands cleanly across the full header width so it never collides with the logo.
 */
export function TopBar({
  activeView,
  searchInputRef,
  searchQuery,
  isPlaying,
  theme,
  onToggleTheme,
  onSearchQueryChange,
  onSubmitSearch,
  onCreatePlaylist,
  onOpenSettings,
  onOpenAirShare,
  onGoHome,
}: TopBarProps) {
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (searchQuery.trim() || searchFocused) {
      setSearchExpanded(true);
    }
  }, [searchQuery, searchFocused]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmitSearch(searchQuery);
  };

  const isSearchOpen = searchExpanded || searchFocused;

  const handleCollapseMobileSearch = () => {
    setSearchFocused(false);
    setSearchExpanded(false);
    searchInputRef.current?.blur();
  };

  return (
    <header className="relative z-30 flex min-h-[62px] shrink-0 items-center justify-between gap-2 px-4 pt-[env(safe-area-inset-top)] sm:gap-3 sm:px-8 lg:min-h-[70px] lg:px-12">
      {/* Top-Left: Wordmark with Circular Accent Status Disc */}
      <div
        className={`flex min-w-0 shrink-0 items-center gap-3 transition-opacity duration-200 ${
          isSearchOpen ? 'opacity-0 pointer-events-none sm:opacity-100 sm:pointer-events-auto' : 'opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={onGoHome}
          aria-label="Hibiki"
          className="group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)] sm:gap-2.5"
        >
          {isPlaying ? (
            <span
              className="alu-accent-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-transform duration-300 group-hover:scale-105"
              aria-hidden="true"
            >
              <AudioEqualizerBars playing={true} className="h-3 w-3.5 text-[var(--hibiki-accent-ink)]" />
            </span>
          ) : (
            <Disc3
              size={26}
              strokeWidth={1.85}
              aria-hidden="true"
              className="shrink-0 text-[var(--hibiki-accent)] drop-shadow-[0_2px_8px_rgba(var(--hibiki-accent-rgb),0.4)] transition-transform duration-300 group-hover:rotate-45 group-hover:scale-105 sm:h-[27px] sm:w-[27px]"
            />
          )}
          <span className="font-brand text-[20px] font-extrabold italic tracking-[-0.02em] text-[var(--hibiki-accent)] transition-opacity group-hover:opacity-80 sm:text-[21px]">
            Hibiki<span className="text-[#101216] dark:text-white">.</span>
          </span>
        </button>
        <span aria-hidden="true" className="hidden h-3.5 w-px bg-black/[0.12] dark:bg-white/[0.14] sm:block" />
        <span className="font-gothic hidden text-[12px] font-normal text-[#6C7380] dark:text-[#7C8494] sm:inline">
          {VIEW_LABELS[activeView]}
        </span>
      </div>

      {/* Top-Right: Circular Brushed-Aluminum Controls */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          role="search"
          className={`alu-circle-btn flex h-9 items-center overflow-hidden rounded-full transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
            isSearchOpen
              ? 'absolute inset-x-4 top-[calc(env(safe-area-inset-top)+13px)] z-40 w-auto px-2 ring-1 ring-[var(--hibiki-accent)]/50 sm:static sm:inset-auto sm:w-[252px] sm:px-2.5 lg:w-[290px]'
              : 'relative w-9 px-0'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setSearchExpanded(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            aria-label="曲名、アーティスト、または楽曲URLを検索"
            className="flex h-9 w-9 shrink-0 items-center justify-center text-[#4E5460] transition-colors hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white"
          >
            <Search size={14} strokeWidth={1.9} />
          </button>
          <label htmlFor="global-search-input" className="sr-only">
            曲名、アーティスト、または楽曲URLを検索
          </label>
          <input
            ref={searchInputRef}
            id="global-search-input"
            type="text"
            value={searchQuery}
            onFocus={() => {
              setSearchFocused(true);
              setSearchExpanded(true);
            }}
            onBlur={() => {
              setSearchFocused(false);
              if (!searchQuery.trim()) setSearchExpanded(false);
            }}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="検索・URLを貼り付け"
            className={`font-gothic min-w-0 flex-1 bg-transparent text-[13px] font-normal text-[#101216] placeholder-[#6C7380] focus:outline-none sm:text-[12px] dark:text-[#F4F6F9] dark:placeholder-[#7C8494] ${
              isSearchOpen ? 'w-full opacity-100' : 'w-0 opacity-0'
            }`}
          />
          {searchQuery ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onSearchQueryChange('');
                searchInputRef.current?.focus();
              }}
              aria-label="検索語をクリア"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6C7380] hover:text-[#101216] dark:text-[#7C8494] dark:hover:text-white"
            >
              <X size={14} />
            </button>
          ) : isSearchOpen ? (
            <>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleCollapseMobileSearch}
                aria-label="検索を閉じる"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6C7380] hover:text-[#101216] sm:hidden dark:text-[#7C8494] dark:hover:text-white"
              >
                <X size={14} />
              </button>
              <kbd
                aria-hidden="true"
                className="hidden shrink-0 rounded px-1 font-mono text-[10px] text-[#6C7380] sm:inline"
              >
                /
              </kbd>
            </>
          ) : null}
        </form>

        {/* Hide redundant PWA install & Theme toggle on narrow phones (<640px); both are accessible in Settings */}
        <span
          className={`hidden sm:inline-flex ${
            isSearchOpen ? 'pointer-events-none opacity-0 sm:pointer-events-auto sm:opacity-100' : ''
          }`}
        >
          <PWAInstallButton variant="topbar" />
        </span>

        {onOpenAirShare && (
          <button
            type="button"
            onClick={onOpenAirShare}
            aria-label="Air share（QRでシェア・読み取り）"
            title="Air share"
            className={`alu-circle-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#4E5460] transition-all duration-200 hover:scale-105 hover:text-[var(--hibiki-accent)] active:scale-92 dark:text-[#A6ADBB] dark:hover:text-[var(--hibiki-accent)] ${
              isSearchOpen ? 'pointer-events-none opacity-0 sm:pointer-events-auto sm:opacity-100' : ''
            }`}
          >
            <QrCode size={15} strokeWidth={1.85} />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'ライトモードに切替' : 'ダークモードに切替'}
          title={theme === 'dark' ? 'ライトモード' : 'ダークモード'}
          className="alu-circle-btn hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#4E5460] transition-transform duration-200 hover:scale-105 hover:text-[#101216] active:scale-92 sm:flex dark:text-[#A6ADBB] dark:hover:text-white"
        >
          {theme === 'dark' ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="再生設定"
          title="再生設定"
          className={`alu-circle-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#4E5460] transition-all duration-200 hover:scale-105 hover:text-[#101216] active:scale-92 dark:text-[#A6ADBB] dark:hover:text-white ${
            isSearchOpen ? 'pointer-events-none opacity-0 sm:pointer-events-auto sm:opacity-100' : ''
          }`}
        >
          <Settings size={15} strokeWidth={1.7} />
        </button>

        <button
          type="button"
          onClick={onCreatePlaylist}
          aria-label="新規プレイリスト"
          className={`alu-accent-btn alu-sheen flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-[12px] font-semibold transition-all duration-150 hover:scale-[1.04] active:scale-[0.95] sm:w-auto sm:px-3.5 ${
            isSearchOpen ? 'pointer-events-none opacity-0 sm:pointer-events-auto sm:opacity-100' : ''
          }`}
        >
          <Plus size={15} strokeWidth={2.4} />
          <span className="hidden sm:inline">新規</span>
        </button>
      </div>
    </header>
  );
}
