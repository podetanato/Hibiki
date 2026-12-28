import { Compass, Heart, Home, Keyboard, Library, Plus, Search, Disc3, Sliders, SlidersHorizontal } from 'lucide-react';
import type { EmbedMode, Playlist, ViewId } from '../types/music';

interface SidebarProps {
  activeView: ViewId;
  activePlaylistId: string | null;
  playlists: Playlist[];
  likedCount: number;
  embedMode: EmbedMode;
  eqEnabled: boolean;
  onNavigate: (view: ViewId) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onOpenLiked: () => void;
  onCreatePlaylist: () => void;
  onOpenEqualizer: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
}

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'explore', label: '見つける', icon: Compass },
  { id: 'search', label: '検索', icon: Search },
  { id: 'library', label: 'ライブラリ', icon: Library },
];

export function Sidebar({
  activeView,
  activePlaylistId,
  playlists,
  likedCount,
  embedMode,
  eqEnabled,
  onNavigate,
  onOpenPlaylist,
  onOpenLiked,
  onCreatePlaylist,
  onOpenEqualizer,
  onOpenSettings,
  onOpenShortcuts,
}: SidebarProps) {
  const userPlaylists = playlists.filter((p) => !p.isCurated);

  return (
    <aside className="hidden w-[240px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0D0D10] lg:flex lg:pb-[78px]">
      {/* Brand Wordmark */}
      <div className="flex h-16 items-center px-6">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 whitespace-nowrap text-[19px] font-bold tracking-tight text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] rounded-md"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <Disc3 size={20} className="text-[#E83B3B]" strokeWidth={2} />
          <span>Hibiki</span>
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="メインナビゲーション" className="space-y-0.5 px-3 pt-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] ${
                isActive
                  ? 'bg-white/[0.08] text-white'
                  : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mx-4 my-4 h-px bg-white/[0.07]" />

      {/* Library Shortcuts & Playlists */}
      <div className="flex min-h-0 flex-1 flex-col px-3">
        <div className="mb-2 flex items-center justify-between px-3">
          <span className="text-xs font-medium text-[#71717A]">プレイリスト</span>
          <button
            type="button"
            onClick={onCreatePlaylist}
            aria-label="新しいプレイリストを作成"
            title="新しいプレイリストを作成"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#A1A1AA] transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
          >
            <Plus size={15} />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenLiked}
          className="mb-1 flex h-10 w-full items-center justify-between rounded-lg px-3 text-sm text-[#D4D4D8] transition-colors hover:bg-white/[0.045] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <span className="flex items-center gap-3 truncate">
            <Heart size={16} className="shrink-0 text-[#E83B3B]" />
            <span className="truncate">高評価の曲</span>
          </span>
          <span className="font-mono text-xs text-[#71717A] tabular">{likedCount}</span>
        </button>

        <div className="mt-1 flex-1 space-y-0.5 overflow-y-auto pb-4">
          {userPlaylists.length === 0 ? (
            <button
              type="button"
              onClick={onCreatePlaylist}
              className="mt-2 flex w-full items-center gap-2 rounded-lg border border-dashed border-white/[0.1] px-3 py-2.5 text-left text-xs text-[#8E8E98] transition-colors hover:border-white/[0.2] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
            >
              <Plus size={14} className="shrink-0" />
              <span>最初のプレイリストを作る</span>
            </button>
          ) : (
            userPlaylists.map((pl) => {
              const isSelected = activeView === 'playlist' && activePlaylistId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onOpenPlaylist(pl.id)}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] ${
                    isSelected
                      ? 'bg-white/[0.08] font-medium text-white'
                      : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <span className="truncate pr-2">{pl.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[#71717A] tabular">
                    {pl.trackIds.length}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Footer utility */}
      <div className="space-y-0.5 border-t border-white/[0.07] p-3">
        <button
          type="button"
          onClick={onOpenEqualizer}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-xs text-[#A1A1AA] transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <Sliders size={15} />
          <span>イコライザ</span>
          <span className="ml-auto font-mono text-[11px] text-[#71717A]">
            {eqEnabled ? 'ON' : 'OFF'}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-xs text-[#A1A1AA] transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <SlidersHorizontal size={15} />
          <span>再生設定</span>
          <span className="ml-auto font-mono text-[11px] text-[#71717A]">
            {embedMode === 'direct'
              ? 'Direct'
              : embedMode === 'education'
                ? 'Edu'
                : embedMode === 'nocookie'
                  ? 'NoCookie'
                  : 'YT'}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-xs text-[#8E8E98] transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B]"
        >
          <Keyboard size={15} />
          <span>キーボード操作</span>
          <span className="ml-auto font-mono text-[11px] text-[#52525B]">?</span>
        </button>
      </div>
    </aside>
  );
}
