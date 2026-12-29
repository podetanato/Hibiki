import { type ChangeEvent, useRef } from 'react';
import {
  Download,
  Heart,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Sliders,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { GENRES, HERO_BANNER_IMAGE, SEARCH_SUGGESTIONS } from '../data/catalog';
import type { LibraryTab, Playlist, Track } from '../types/music';
import { formatTotalDurationJa, getTotalDurationSec } from '../utils/musicUtils';
import { ArtworkImage } from './ArtworkImage';
import { PlaylistCard } from './PlaylistCard';
import { TrackRow } from './TrackRow';

interface SharedTrackHandlers {
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: string[];
  onPlayTrack: (track: Track, contextTracks?: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

/* ---------------- HOME VIEW ---------------- */

interface HomeViewProps extends SharedTrackHandlers {
  featuredPlaylist: Playlist | null;
  curatedPlaylists: Playlist[];
  quickPicks: Track[];
  historyTracks: Track[];
  trackMap: Map<string, Track>;
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist, shuffle?: boolean) => void;
  onSeeAllTracks: () => void;
  onOpenSearch: () => void;
}

export function HomeView({
  featuredPlaylist,
  curatedPlaylists,
  quickPicks,
  historyTracks,
  trackMap,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onOpenPlaylist,
  onPlayPlaylist,
  onSeeAllTracks,
  onOpenSearch,
}: HomeViewProps) {
  const featuredTracks = featuredPlaylist
    ? featuredPlaylist.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t))
    : [];
  const featuredHeroImage =
    featuredPlaylist?.cover || featuredTracks[0]?.thumbnail || HERO_BANNER_IMAGE;

  return (
    <div className="space-y-10 pb-10">
      {/* Editorial Hero Spotlight */}
      {featuredPlaylist && (
        <section className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#121216]">
          <div className="relative aspect-[4/3] min-h-[260px] w-full sm:aspect-[21/9] lg:aspect-[24/8]">
            <ArtworkImage
              src={featuredHeroImage}
              alt={featuredPlaylist.title}
              accentColor={featuredPlaylist.accentColor}
              className="h-full w-full"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A0B]/92 via-[#0A0A0B]/68 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B]/85 via-transparent to-transparent" />

            <div className="absolute inset-0 flex flex-col justify-end p-5 sm:justify-center sm:p-8 lg:max-w-2xl lg:p-10">
              <div className="mb-2 flex items-center gap-2 text-xs text-[#D4D4D8]/85">
                <span>エディトリアル・セレクション</span>
                <span aria-hidden="true">·</span>
                <span>{featuredPlaylist.isCurated ? 'プリセット' : 'マイプレイリスト'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular">{featuredTracks.length}曲</span>
              </div>
              <h1
                className="text-[22px] font-bold leading-tight tracking-tight text-white sm:text-4xl"
                style={{ textWrap: 'balance', fontFamily: 'var(--font-display)' }}
              >
                {featuredPlaylist.title}
              </h1>
              <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-[#D4D4D8]">
                {featuredPlaylist.description ||
                  `${featuredTracks.length}曲を収録した${featuredPlaylist.isCurated ? 'プリセット' : 'マイ'}プレイリスト。`}
              </p>
              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  disabled={featuredTracks.length === 0}
                  onClick={() => onPlayPlaylist(featuredPlaylist)}
                  className="flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-[#E83B3B] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#F24C4C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-45"
                >
                  <Play size={16} className="translate-x-[1px] fill-white" />
                  <span>今すぐ再生</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPlaylist(featuredPlaylist)}
                  className="flex h-10 items-center whitespace-nowrap rounded-lg border border-white/[0.18] bg-black/35 px-4 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/[0.1]"
                >
                  詳細を見る
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Quick Picks */}
      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-lg font-bold tracking-tight text-white lg:text-xl">
            クイックピック
          </h2>
          {quickPicks.length > 0 && (
            <button
              type="button"
              onClick={onSeeAllTracks}
              className="text-xs font-medium text-[#A1A1AA] transition-colors hover:text-white"
            >
              すべて見る ({quickPicks.length}曲)
            </button>
          )}
        </div>
        {quickPicks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-10 text-center">
            <p className="text-sm font-medium text-white">
              ピックアップできる楽曲がまだありません
            </p>
            <p className="mt-1.5 text-xs text-[#8E8E98]">
              楽曲を再生・高評価するか、プレイリストに追加すると、ここからランダムに表示されます。
            </p>
            <button
              type="button"
              onClick={onOpenSearch}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#E4E4E7]"
            >
              <Search size={14} />
              <span>楽曲を検索する</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 xl:grid-cols-2">
            {quickPicks.slice(0, 8).map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                showAlbum={false}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                onPlay={(t) => onPlayTrack(t, quickPicks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        )}
      </section>

      {/* Preset Playlists Grid */}
      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-lg font-bold tracking-tight text-white lg:text-xl">
            プリセットプレイリスト
          </h2>
          <span className="text-xs text-[#71717A] tabular">{curatedPlaylists.length}件</span>
        </div>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {curatedPlaylists.map((pl) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              trackCount={pl.trackIds.length}
              onOpen={onOpenPlaylist}
              onPlayAll={(p) => onPlayPlaylist(p)}
            />
          ))}
        </div>
      </section>

      {/* Recently Played */}
      {historyTracks.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-bold tracking-tight text-white lg:text-xl">
            最近再生した曲
          </h2>
          <div className="space-y-1">
            {historyTracks.slice(0, 5).map((track, idx) => (
              <TrackRow
                key={`${track.id}-hist-${idx}`}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                onPlay={(t) => onPlayTrack(t, historyTracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------- EXPLORE VIEW ---------------- */

interface ExploreViewProps extends SharedTrackHandlers {
  selectedGenre: string;
  onSelectGenre: (genre: string) => void;
  filteredTracks: Track[];
  curatedPlaylists: Playlist[];
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
}

export function ExploreView({
  selectedGenre,
  onSelectGenre,
  filteredTracks,
  curatedPlaylists,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onOpenPlaylist,
  onPlayPlaylist,
}: ExploreViewProps) {
  return (
    <div className="space-y-8 pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white lg:text-3xl">見つける</h1>
        <p className="mt-1 text-sm text-[#8E8E98]">
          ジャンルやムードから、今の気分に合う楽曲を探せます。
        </p>
      </div>

      {/* Interactive Genre Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="ジャンルフィルター">
        {GENRES.map((genre) => {
          const active = selectedGenre === genre;
          return (
            <button
              key={genre}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectGenre(genre)}
              className={`h-9 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-colors ${
                active
                  ? 'bg-white text-[#0A0A0B]'
                  : 'border border-white/[0.08] bg-[#141418] text-[#A1A1AA] hover:border-white/[0.16] hover:text-white'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between border-b border-white/[0.07] pb-2">
          <span className="text-sm font-semibold text-white">{selectedGenre}</span>
          <span className="font-mono text-xs text-[#71717A] tabular">{filteredTracks.length}曲</span>
        </div>

        {filteredTracks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-12 text-center">
            <p className="text-sm font-medium text-white">
              条件に合う楽曲がまだありません
            </p>
            <p className="mt-1.5 text-xs text-[#8E8E98]">
              検索から楽曲を再生・高評価したり、マイプレイリストに追加するとここに表示されます。
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                onPlay={(t) => onPlayTrack(t, filteredTracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-4 text-lg font-bold tracking-tight text-white">セレクション一覧</h2>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {curatedPlaylists.map((pl) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              trackCount={pl.trackIds.length}
              onOpen={onOpenPlaylist}
              onPlayAll={(p) => onPlayPlaylist(p)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/* ---------------- SEARCH VIEW ---------------- */

interface SearchViewProps extends SharedTrackHandlers {
  query: string;
  results: Track[];
  localMatches: Track[];
  loading: boolean;
  sourceNote: string | null;
  recentSearches: string[];
  musicOnlySearch: boolean;
  onToggleMusicOnlySearch: (next: boolean) => void;
  onRunSearch: (q: string) => void;
  onClearRecent: () => void;
}

export function SearchView({
  query,
  results,
  localMatches,
  loading,
  sourceNote,
  recentSearches,
  musicOnlySearch,
  onToggleMusicOnlySearch,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onRunSearch,
  onClearRecent,
}: SearchViewProps) {
  const displayTracks = results.length > 0 ? results : localMatches;

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white lg:text-3xl">検索</h1>
          <p className="mt-1 text-sm text-[#8E8E98]">
            曲名やアーティストで検索、またはYouTube / YouTube MusicのURLをそのまま貼り付けて再生できます。
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={musicOnlySearch}
          onClick={() => onToggleMusicOnlySearch(!musicOnlySearch)}
          className={`flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
            musicOnlySearch
              ? 'border-[#E83B3B]/60 bg-[#E83B3B]/15 text-white'
              : 'border-white/[0.1] bg-[#141418] text-[#A1A1AA] hover:text-white'
          }`}
        >
          <span>音楽のみ取得 (YouTube Music)</span>
          <span className="font-mono text-[11px]">{musicOnlySearch ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* Suggestions & Recent Searches */}
      {!query.trim() && (
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-sm font-semibold text-[#D4D4D8]">人気の検索キーワード</h2>
            <div className="flex flex-wrap gap-2">
              {SEARCH_SUGGESTIONS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onRunSearch(term)}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#141418] px-3.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-white/[0.2] hover:text-white"
                >
                  <Search size={13} className="text-[#71717A]" />
                  <span>{term}</span>
                </button>
              ))}
            </div>
          </section>

          {recentSearches.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#D4D4D8]">最近の検索</h2>
                <button
                  type="button"
                  onClick={onClearRecent}
                  className="text-xs text-[#71717A] hover:text-white"
                >
                  履歴を消去
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => onRunSearch(term)}
                    className="h-9 rounded-lg border border-white/[0.08] px-3 text-xs text-[#A1A1AA] hover:border-white/[0.18] hover:text-white"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Search Results */}
      {query.trim() && (
        <section>
          <div className="mb-3 flex items-baseline justify-between border-b border-white/[0.07] pb-2">
            <h2 className="text-sm font-semibold text-white">
              「{query.trim()}」の検索結果
            </h2>
            <span className="font-mono text-xs text-[#71717A] tabular">
              {loading ? '検索中...' : `${displayTracks.length}件`}
            </span>
          </div>

          {sourceNote && !loading && (
            <p className="mb-4 text-xs text-[#8E8E98]">{sourceNote}</p>
          )}

          {loading ? (
            <div className="space-y-2 py-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex h-14 items-center gap-3 rounded-lg px-3">
                  <div className="h-11 w-11 animate-pulse rounded-md bg-white/[0.07]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/5 animate-pulse rounded bg-white/[0.08]" />
                    <div className="h-3 w-1/4 animate-pulse rounded bg-white/[0.05]" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayTracks.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-14 text-center">
              <p className="text-sm font-medium text-white">
                該当する楽曲が見つかりませんでした
              </p>
              <p className="mt-1.5 text-xs text-[#8E8E98]">
                別のキーワードを試すか、YouTubeの動画URLを直接貼り付けて再生してください。
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {displayTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.includes(track.id)}
                  onPlay={(t) => onPlayTrack(t, displayTracks)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onAddToPlaylist={onAddToPlaylist}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ---------------- LIBRARY VIEW ---------------- */

interface LibraryViewProps extends SharedTrackHandlers {
  activeTab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  likedTracks: Track[];
  userPlaylists: Playlist[];
  historyTracks: Track[];
  onCreatePlaylist: () => void;
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onClearHistory: () => void;
  onExportBackup: () => void;
  onImportBackup: (raw: string) => void;
  onOpenSettings: () => void;
  onOpenEqualizer: () => void;
}

export function LibraryView({
  activeTab,
  onTabChange,
  likedTracks,
  userPlaylists,
  historyTracks,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onCreatePlaylist,
  onOpenPlaylist,
  onPlayPlaylist,
  onClearHistory,
  onExportBackup,
  onImportBackup,
  onOpenSettings,
  onOpenEqualizer,
}: LibraryViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white lg:text-3xl">ライブラリ</h1>
          <p className="mt-1 flex items-center gap-2 text-xs text-[#8E8E98] tabular">
            <span>高評価 {likedTracks.length}曲</span>
            <span aria-hidden="true">·</span>
            <span>プレイリスト {userPlaylists.length}件</span>
            <span aria-hidden="true">·</span>
            <span>履歴 {historyTracks.length}曲</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenEqualizer}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/[0.06] hover:text-white"
          >
            <Sliders size={14} />
            <span>イコライザ</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/[0.06] hover:text-white"
          >
            <SlidersHorizontal size={14} />
            <span>再生設定</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/[0.06] hover:text-white"
          >
            <Upload size={14} />
            <span>インポート</span>
          </button>
          <button
            type="button"
            onClick={onExportBackup}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/[0.06] hover:text-white"
          >
            <Download size={14} />
            <span>バックアップ</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.07]"
        role="tablist"
        aria-label="ライブラリタブ"
      >
        {([
          { id: 'liked', label: `高評価の曲 (${likedTracks.length})` },
          { id: 'playlists', label: `プレイリスト (${userPlaylists.length})` },
          { id: 'history', label: `再生履歴 (${historyTracks.length})` },
        ] as const).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`relative shrink-0 whitespace-nowrap px-3 py-3 text-xs font-medium transition-colors sm:px-4 sm:text-sm ${
                active ? 'text-white' : 'text-[#8E8E98] hover:text-white'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#E83B3B]" />
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'liked' && (
        <div>
          {likedTracks.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-16 text-center">
              <Heart size={28} className="mx-auto mb-3 text-[#52525B]" />
              <p className="text-sm font-medium text-white">高評価した楽曲はまだありません</p>
              <p className="mt-1 text-xs text-[#8E8E98]">
                気に入った曲のハートボタンを押すと、ここに自動で保存されます。
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {likedTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={true}
                  onPlay={(t) => onPlayTrack(t, likedTracks)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onAddToPlaylist={onAddToPlaylist}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'playlists' && (
        <div>
          {userPlaylists.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-16 text-center">
              <p className="text-sm font-medium text-white">まだマイプレイリストがありません</p>
              <p className="mt-1 text-xs text-[#8E8E98]">
                お気に入りの楽曲をまとめて、自分だけのプレイリストを作成できます。
              </p>
              <button
                type="button"
                onClick={onCreatePlaylist}
                className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-[#0A0A0B] hover:bg-[#E4E4E7]"
              >
                <Plus size={14} />
                <span>最初のプレイリストを作成</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {userPlaylists.map((pl) => (
                <PlaylistCard
                  key={pl.id}
                  playlist={pl}
                  trackCount={pl.trackIds.length}
                  onOpen={onOpenPlaylist}
                  onPlayAll={(p) => onPlayPlaylist(p)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div>
          {historyTracks.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-16 text-center">
              <p className="text-sm font-medium text-white">再生履歴はまだありません</p>
              <p className="mt-1 text-xs text-[#8E8E98]">再生した楽曲がここに記録されます。</p>
            </div>
          ) : (
            <div>
              <div className="mb-3 flex justify-end">
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="text-xs text-[#8E8E98] hover:text-white"
                >
                  履歴をすべて消去
                </button>
              </div>
              <div className="space-y-0.5">
                {historyTracks.map((track, idx) => (
                  <TrackRow
                    key={`${track.id}-lib-hist-${idx}`}
                    track={track}
                    index={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.includes(track.id)}
                    onPlay={(t) => onPlayTrack(t, historyTracks)}
                    onToggleLike={onToggleLike}
                    onAddToQueue={onAddToQueue}
                    onAddToPlaylist={onAddToPlaylist}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- PLAYLIST DETAIL VIEW ---------------- */

interface PlaylistDetailViewProps extends SharedTrackHandlers {
  playlist: Playlist;
  tracks: Track[];
  onPlayAll: (shuffle?: boolean) => void;
  onEditPlaylist?: () => void;
  onDeletePlaylist?: () => void;
  onRemoveTrack?: (track: Track) => void;
}

export function PlaylistDetailView({
  playlist,
  tracks,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onPlayAll,
  onEditPlaylist,
  onDeletePlaylist,
  onRemoveTrack,
}: PlaylistDetailViewProps) {
  const totalSec = getTotalDurationSec(tracks);

  return (
    <div className="space-y-8 pb-10">
      <section className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="h-44 w-44 shrink-0 overflow-hidden rounded-xl shadow-2xl shadow-black/50 sm:h-48 sm:w-48">
          <ArtworkImage
            src={playlist.cover || tracks[0]?.thumbnail}
            alt={playlist.title}
            accentColor={playlist.accentColor}
            className="h-full w-full"
            iconSize={44}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-xs text-[#A1A1AA]">
            {playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}
          </div>
          <h1
            className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-4xl"
            style={{ textWrap: 'balance', fontFamily: 'var(--font-display)' }}
          >
            {playlist.title}
          </h1>
          {playlist.description && (
            <p className="mt-2 max-w-2xl text-sm text-[#A1A1AA]">{playlist.description}</p>
          )}
          <div className="mt-3 flex items-center gap-2 text-xs text-[#8E8E98] tabular">
            <span>{tracks.length}曲</span>
            {totalSec > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>約{formatTotalDurationJa(totalSec)}</span>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(false)}
              className="flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-[#E83B3B] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#F24C4C] disabled:opacity-40"
            >
              <Play size={16} className="translate-x-[1px] fill-white" />
              <span>すべて再生</span>
            </button>
            <button
              type="button"
              disabled={tracks.length < 2}
              onClick={() => onPlayAll(true)}
              className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.14] px-4 text-sm font-medium text-white hover:bg-white/[0.06] disabled:opacity-40"
            >
              <Shuffle size={15} />
              <span>シャッフル</span>
            </button>

            {!playlist.isCurated && onEditPlaylist && (
              <button
                type="button"
                onClick={onEditPlaylist}
                aria-label="プレイリストを編集"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.12] text-[#A1A1AA] hover:bg-white/[0.06] hover:text-white"
              >
                <Pencil size={15} />
              </button>
            )}
            {!playlist.isCurated && onDeletePlaylist && (
              <button
                type="button"
                onClick={onDeletePlaylist}
                aria-label="プレイリストを削除"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.12] text-[#A1A1AA] hover:border-[#E83B3B]/40 hover:bg-[#E83B3B]/10 hover:text-[#F87171]"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
      </section>

      <section>
        {tracks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#121216] px-6 py-16 text-center">
            <p className="text-sm font-medium text-white">まだ曲が追加されていません</p>
            <p className="mt-1 text-xs text-[#8E8E98]">
              ホームや検索から、各楽曲の「+」ボタンでこのプレイリストに追加できます。
            </p>
          </div>
        ) : (
          <div className="space-y-0.5 border-t border-white/[0.07] pt-3">
            {tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                onPlay={(t) => onPlayTrack(t, tracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onRemoveFromPlaylist={!playlist.isCurated ? onRemoveTrack : undefined}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
