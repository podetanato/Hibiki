import { useMemo, useRef } from 'react';
import type { ChangeEvent, CSSProperties } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  Download,
  Heart,
  Keyboard,
  Loader2,
  Pencil,
  Play,
  Plus,
  QrCode,
  Search,
  Shuffle,
  Sliders,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GENRES, SEARCH_SUGGESTIONS } from '../data/catalog';
import type { LibraryTab, Playlist, Track } from '../types/music';
import { formatTotalDurationJa, getTotalDurationSec } from '../utils/musicUtils';
import type { OfflinePlaylistRecord, PlaylistDownloadProgress } from '../utils/offlineCache';
import { computeDownloadProgress, formatBytesCompact, getMissingOfflineTracks } from '../utils/offlineMath';
import { useArtworkAccent } from '../hooks/useArtworkAccent';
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
  onAirShareTrack?: (track: Track) => void;
}

/* ---------------- HOME VIEW ---------------- */

interface HomeViewProps extends SharedTrackHandlers {
  featuredPlaylist: Playlist | null;
  curatedPlaylists: Playlist[];
  userPlaylists: Playlist[];
  quickPicks: Track[];
  historyTracks: Track[];
  trackMap: Map<string, Track>;
  cachedPlaylists?: Record<string, OfflinePlaylistRecord>;
  cachedVideoIds?: Set<string>;
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist, shuffle?: boolean) => void;
  onSeeAllTracks: () => void;
}

export function HomeView({
  featuredPlaylist,
  curatedPlaylists,
  userPlaylists,
  quickPicks,
  historyTracks,
  trackMap,
  cachedPlaylists,
  cachedVideoIds,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onAirShareTrack,
  onOpenPlaylist,
  onPlayPlaylist,
  onSeeAllTracks,
}: HomeViewProps) {
  const heroCover = useMemo(() => {
    if (!featuredPlaylist) return undefined;
    if (featuredPlaylist.cover) return featuredPlaylist.cover;
    const firstId = featuredPlaylist.trackIds[0];
    return firstId ? trackMap.get(firstId)?.thumbnail : undefined;
  }, [featuredPlaylist, trackMap]);

  const selectionPlaylists = useMemo(() => {
    if (!featuredPlaylist) return curatedPlaylists;
    const filtered = curatedPlaylists.filter((p) => p.id !== featuredPlaylist.id);
    return filtered.length > 0 ? filtered : curatedPlaylists;
  }, [featuredPlaylist, curatedPlaylists]);

  return (
    <div className="space-y-9 pb-14 sm:space-y-12">
      {/* Featured Brushed-Aluminum Showcase with Circular Disc */}
      {featuredPlaylist && (
        <section
          aria-label="おすすめのセレクション"
          className="alu-panel alu-brushed relative overflow-hidden rounded-[28px] p-5 sm:p-7 lg:rounded-[34px] lg:p-10"
        >
          {/* Ambient Accent Radial Wash — synced with active jacket artwork accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full opacity-28 blur-[80px] lg:h-96 lg:w-96 lg:opacity-34"
            style={{ backgroundColor: 'var(--hibiki-accent)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-16 h-60 w-60 rounded-full opacity-18 blur-[72px]"
            style={{ backgroundColor: 'var(--hibiki-accent)' }}
          />

          <div className="relative z-10 flex flex-col items-center gap-6 text-center sm:flex-row sm:items-center sm:gap-9 sm:text-left lg:gap-12">
            {/* Circular Anodized Aluminum Disc */}
            <button
              type="button"
              onClick={() => onOpenPlaylist(featuredPlaylist)}
              aria-label={`${featuredPlaylist.title} を開く`}
              className="group relative shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hibiki-accent)] rounded-full"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-2 rounded-full opacity-40 blur-xl transition-opacity duration-500 group-hover:opacity-65"
                style={{ backgroundColor: 'var(--hibiki-accent)' }}
              />
              <div className="alu-panel alu-plate-shadow relative h-44 w-44 rounded-full p-2 sm:h-48 sm:w-48 lg:h-56 lg:w-56 lg:p-2.5">
                <div className="alu-sheen relative h-full w-full overflow-hidden rounded-full">
                  <ArtworkImage
                    src={heroCover}
                    alt={featuredPlaylist.title}
                    accentColor={featuredPlaylist.accentColor}
                    className="h-full w-full"
                    imgClassName="transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
                    iconSize={40}
                  />
                  {/* Subtle inner metallic ring */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/30"
                  />
                </div>
              </div>
            </button>

            {/* Editorial Copy & Primary Actions */}
            <div className="flex min-w-0 flex-1 flex-col items-center sm:items-start">
              <div className="font-gothic inline-flex items-center gap-2 text-[11px] font-medium tracking-[0.08em] text-[#4E5460] uppercase dark:text-[#A6ADBB]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--hibiki-accent)]"
                />
                <span>
                  {featuredPlaylist.isCurated ? 'エディトリアル・セレクション' : 'あなたのプレイリスト'}
                </span>
              </div>

              <h1
                className="font-display mt-2.5 text-[28px] font-bold leading-[1.14] tracking-[-0.025em] text-[#101216] dark:text-[#F4F6F9] sm:text-4xl lg:text-[44px]"
                style={{ textWrap: 'balance' }}
              >
                {featuredPlaylist.title}
              </h1>

              {featuredPlaylist.description && (
                <p
                  className="font-gothic mt-2.5 max-w-xl text-[13px] font-normal leading-relaxed text-[#4E5460] dark:text-[#A6ADBB] sm:text-[14px]"
                  style={{ textWrap: 'balance' }}
                >
                  {featuredPlaylist.description}
                </p>
              )}

              <div className="mt-3 flex items-center gap-2 font-mono text-[11px] text-[#6C7380] tabular dark:text-[#7C8494]">
                <span>{featuredPlaylist.trackIds.length}曲</span>
                <span aria-hidden="true">·</span>
                <span>{featuredPlaylist.isCurated ? '厳選コレクション' : 'マイライブラリ'}</span>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 sm:mt-6 sm:justify-start sm:gap-3">
                <button
                  type="button"
                  disabled={featuredPlaylist.trackIds.length === 0}
                  onClick={() => onPlayPlaylist(featuredPlaylist)}
                  className="alu-accent-btn alu-sheen flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-6 text-[13px] font-semibold transition-transform duration-150 hover:scale-[1.04] active:scale-95 disabled:opacity-40 sm:px-7"
                >
                  <Play size={14} className="translate-x-[1px] fill-current" />
                  <span>再生する</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPlaylist(featuredPlaylist)}
                  className="alu-circle-btn flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-5 text-[13px] font-medium text-[#101216] transition-transform duration-150 hover:scale-[1.03] active:scale-95 dark:text-[#F4F6F9]"
                >
                  <span>詳細を開く</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Circular Playlist Medallions — Same Visual Rhythm on Mobile & PC */}
      <section aria-label="セレクション">
        <div className="mb-4 flex items-center justify-between px-1 sm:mb-5">
          <h2 className="font-display flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em] text-[#101216] dark:text-[#F4F6F9] lg:text-xl">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full bg-[var(--hibiki-accent)]"
            />
            <span>セレクション</span>
          </h2>
          <span className="font-mono text-[11px] text-[#6C7380] tabular dark:text-[#7C8494]">
            {selectionPlaylists.length}件
          </span>
        </div>

        {/* Mobile: Smooth horizontal circular carousel; Desktop: Clean grid */}
        <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-6 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4 xl:grid-cols-5">
          {selectionPlaylists.map((pl, idx) => (
            <div key={pl.id} className="w-[146px] shrink-0 snap-start sm:w-auto sm:shrink">
              <PlaylistCard
                playlist={pl}
                staggerIndex={idx}
                trackCount={pl.trackIds.length}
                isOfflineCached={Boolean(cachedPlaylists?.[pl.id])}
                onOpen={onOpenPlaylist}
                onPlayAll={(p) => onPlayPlaylist(p)}
              />
            </div>
          ))}
        </div>
      </section>

      {/* User Playlists (Circular Medallions, hidden when empty) */}
      {userPlaylists.length > 0 && (
        <section aria-label="マイプレイリスト">
          <div className="mb-4 flex items-center justify-between px-1 sm:mb-5">
            <h2 className="font-display flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em] text-[#101216] dark:text-[#F4F6F9] lg:text-xl">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[var(--hibiki-accent)]"
              />
              <span>マイプレイリスト</span>
            </h2>
            <button
              type="button"
              onClick={onSeeAllTracks}
              className="font-gothic text-[12px] font-medium text-[#4E5460] transition-colors hover:text-[var(--hibiki-accent)] dark:text-[#A6ADBB]"
            >
              すべて見る
            </button>
          </div>
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-6 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4 xl:grid-cols-5">
            {userPlaylists.map((pl, idx) => (
              <div key={pl.id} className="w-[146px] shrink-0 snap-start sm:w-auto sm:shrink">
                <PlaylistCard
                  playlist={pl}
                  staggerIndex={idx}
                  trackCount={pl.trackIds.length}
                  isOfflineCached={Boolean(cachedPlaylists?.[pl.id])}
                  onOpen={onOpenPlaylist}
                  onPlayAll={(p) => onPlayPlaylist(p)}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quick Picks (Dynamic — hidden when empty) */}
      {quickPicks.length > 0 && (
        <section aria-label="クイックピック">
          <div className="mb-4 flex items-center justify-between px-1">
            <h2 className="font-display flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em] text-[#101216] dark:text-[#F4F6F9] lg:text-xl">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[var(--hibiki-accent)]"
              />
              <span>クイックピック</span>
            </h2>
            <button
              type="button"
              onClick={onSeeAllTracks}
              className="font-gothic text-[12px] font-medium text-[#4E5460] transition-colors hover:text-[var(--hibiki-accent)] dark:text-[#A6ADBB]"
            >
              すべて見る
            </button>
          </div>
          <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
            <div className="grid grid-cols-1 gap-x-8 xl:grid-cols-2">
              {quickPicks.slice(0, 8).map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  staggerIndex={idx}
                  showAlbum={false}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.includes(track.id)}
                  isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                  onPlay={(t) => onPlayTrack(t, quickPicks)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onAddToPlaylist={onAddToPlaylist}
                  onAirShare={onAirShareTrack}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Recently Played */}
      {historyTracks.length > 0 && (
        <section aria-label="最近再生した曲">
          <div className="mb-4 flex items-center justify-between px-1">
            <h2 className="font-display flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em] text-[#101216] dark:text-[#F4F6F9] lg:text-xl">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[var(--hibiki-accent)]"
              />
              <span>最近再生した曲</span>
            </h2>
            <span className="font-mono text-[11px] text-[#6C7380] tabular dark:text-[#7C8494]">
              {Math.min(historyTracks.length, 6)}曲
            </span>
          </div>
          <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
            {historyTracks.slice(0, 6).map((track, idx) => (
              <TrackRow
                key={`${track.id}-hist-${idx}`}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                onPlay={(t) => onPlayTrack(t, historyTracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onAirShare={onAirShareTrack}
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
  cachedPlaylists?: Record<string, OfflinePlaylistRecord>;
  cachedVideoIds?: Set<string>;
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
}

export function ExploreView({
  selectedGenre,
  onSelectGenre,
  filteredTracks,
  curatedPlaylists,
  cachedPlaylists,
  cachedVideoIds,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onAirShareTrack,
  onOpenPlaylist,
  onPlayPlaylist,
}: ExploreViewProps) {
  return (
    <div className="space-y-9 pb-14">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#101216] dark:text-white lg:text-4xl">
          見つける
        </h1>
        <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#4E5460] dark:text-[#A6ADBB] sm:text-[14px]">
          ジャンルやムードから、今の時間に合う楽曲を探せます。
        </p>
      </div>

      {/* Rounded Circular Genre Selector */}
      <div
        className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        role="tablist"
        aria-label="ジャンルフィルター"
      >
        {GENRES.map((genre) => {
          const active = selectedGenre === genre;
          return (
            <button
              key={genre}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectGenre(genre)}
              className={`h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-[12px] font-semibold transition-all duration-200 active:scale-95 ${
                active
                  ? 'alu-accent-btn'
                  : 'alu-circle-btn text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {filteredTracks.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between px-1">
            <span className="font-display text-lg font-semibold text-[#101216] dark:text-white">
              {selectedGenre}
            </span>
            <span className="font-mono text-[11px] text-[#6C7380] tabular dark:text-[#7C8494]">
              {filteredTracks.length}曲
            </span>
          </div>
          <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
            {filteredTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                onPlay={(t) => onPlayTrack(t, filteredTracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onAirShare={onAirShareTrack}
              />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="font-display mb-5 flex items-center gap-2.5 px-1 text-xl font-semibold tracking-[-0.02em] text-[#101216] dark:text-white">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[var(--hibiki-accent)]" />
          <span>セレクション一覧</span>
        </h2>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-7 xl:grid-cols-6">
          {curatedPlaylists.map((pl, idx) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              staggerIndex={idx}
              trackCount={pl.trackIds.length}
              isOfflineCached={Boolean(cachedPlaylists?.[pl.id])}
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
  onAirShareTrack,
  onRunSearch,
  onClearRecent,
}: SearchViewProps) {
  const displayTracks = results.length > 0 ? results : localMatches;

  return (
    <div className="space-y-9 pb-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#101216] dark:text-white lg:text-4xl">
            検索
          </h1>
          <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#4E5460] dark:text-[#A6ADBB] sm:text-[14px]">
            曲名やアーティストで検索、または楽曲URLを貼り付けてそのまま再生できます。
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={musicOnlySearch}
          onClick={() => onToggleMusicOnlySearch(!musicOnlySearch)}
          className={`flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[12px] font-semibold transition-all active:scale-95 ${
            musicOnlySearch
              ? 'alu-accent-btn'
              : 'alu-circle-btn text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
          }`}
        >
          <span>公式トラックのみ</span>
          <span className="font-mono text-[10px]">{musicOnlySearch ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {!query.trim() && (
        <div className="space-y-8">
          <section className="alu-panel rounded-[26px] p-5 sm:p-6">
            <h2 className="mb-3.5 text-[13px] font-semibold text-[#101216] dark:text-[#F4F6F9]">
              人気のキーワード
            </h2>
            <div className="flex flex-wrap gap-2">
              {SEARCH_SUGGESTIONS.map((term, idx) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onRunSearch(term)}
                  style={{ '--stagger-i': idx } as CSSProperties}
                  className="alu-stagger-in alu-circle-btn flex h-9 items-center gap-1.5 rounded-full px-4 text-[12px] font-medium text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 dark:text-[#F4F6F9]"
                >
                  <Search size={12} strokeWidth={1.9} className="text-[var(--hibiki-accent)]" />
                  <span>{term}</span>
                </button>
              ))}
            </div>
          </section>

          {recentSearches.length > 0 && (
            <section className="alu-panel rounded-[26px] p-5 sm:p-6">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-[#101216] dark:text-[#F4F6F9]">
                  最近の検索
                </h2>
                <button
                  type="button"
                  onClick={onClearRecent}
                  className="text-[12px] text-[#6C7380] transition-colors hover:text-[var(--hibiki-accent)] dark:text-[#7C8494]"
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
                    className="alu-circle-btn h-9 rounded-full px-4 text-[12px] text-[#4E5460] transition-colors hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {query.trim() && (
        <section>
          <div className="mb-3 flex items-baseline justify-between px-1">
            <h2 className="font-display text-lg font-semibold text-[#101216] dark:text-white">
              「{query.trim()}」の検索結果
            </h2>
            <span className="font-mono text-[11px] text-[#6C7380] tabular dark:text-[#7C8494]">
              {loading ? '検索中...' : `${displayTracks.length}件`}
            </span>
          </div>

          {sourceNote && !loading && (
            <p className="font-gothic mb-3 px-1 text-[12px] font-normal text-[#4E5460] dark:text-[#A6ADBB]">{sourceNote}</p>
          )}

          {loading ? (
            <div className="alu-panel space-y-2 rounded-[26px] p-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex h-14 items-center gap-4 px-2">
                  <div className="h-11 w-11 animate-pulse rounded-xl bg-black/[0.08] dark:bg-white/[0.1]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-2/5 animate-pulse rounded-full bg-black/[0.08] dark:bg-white/[0.1]" />
                    <div className="h-2.5 w-1/4 animate-pulse rounded-full bg-black/[0.05] dark:bg-white/[0.06]" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayTracks.length === 0 ? (
            <div className="alu-panel rounded-[26px] px-6 py-16 text-center">
              <p className="font-display text-base font-semibold text-[#101216] dark:text-white">
                該当する楽曲が見つかりませんでした
              </p>
              <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#4E5460] dark:text-[#A6ADBB]">
                別のキーワードを試すか、楽曲URLを直接貼り付けて再生してください。
              </p>
            </div>
          ) : (
            <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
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
                  onAirShare={onAirShareTrack}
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
  cachedPlaylists?: Record<string, OfflinePlaylistRecord>;
  cachedVideoIds?: Set<string>;
  onCreatePlaylist: () => void;
  onOpenPlaylist: (playlist: Playlist) => void;
  onPlayPlaylist: (playlist: Playlist) => void;
  onClearHistory: () => void;
  onExportBackup: () => void;
  onImportBackup: (raw: string) => void;
  onOpenSettings: () => void;
  onOpenEqualizer: () => void;
  onOpenShortcuts: () => void;
}

export function LibraryView({
  activeTab,
  onTabChange,
  likedTracks,
  userPlaylists,
  historyTracks,
  cachedPlaylists,
  cachedVideoIds,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onAirShareTrack,
  onCreatePlaylist,
  onOpenPlaylist,
  onPlayPlaylist,
  onClearHistory,
  onExportBackup,
  onImportBackup,
  onOpenSettings,
  onOpenEqualizer,
  onOpenShortcuts,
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

  const utilityBtnClass =
    'alu-circle-btn flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12px] font-medium text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 dark:text-[#F4F6F9]';

  return (
    <div className="space-y-8 pb-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#101216] dark:text-white lg:text-4xl">
            ライブラリ
          </h1>
          <p className="font-gothic mt-1.5 flex items-center gap-2 text-[12px] font-normal text-[#6C7380] tabular dark:text-[#7C8494]">
            <span>高評価 {likedTracks.length}曲</span>
            <span aria-hidden="true">·</span>
            <span>プレイリスト {userPlaylists.length}件</span>
            <span aria-hidden="true">·</span>
            <span>履歴 {historyTracks.length}曲</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpenEqualizer} className={utilityBtnClass}>
            <Sliders size={13} className="text-[var(--hibiki-accent)]" />
            <span>イコライザ</span>
          </button>
          <button type="button" onClick={onOpenSettings} className={utilityBtnClass}>
            <SlidersHorizontal size={13} />
            <span>再生設定</span>
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            className={`hidden sm:flex ${utilityBtnClass}`}
          >
            <Keyboard size={13} />
            <span>操作</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button type="button" onClick={() => fileRef.current?.click()} className={utilityBtnClass}>
            <Upload size={13} />
            <span>インポート</span>
          </button>
          <button type="button" onClick={onExportBackup} className={utilityBtnClass}>
            <Download size={13} />
            <span>バックアップ</span>
          </button>
        </div>
      </div>

      {/* Rounded Segmented Aluminum Tabs */}
      <div
        className="alu-panel inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
        role="tablist"
        aria-label="ライブラリタブ"
      >
        {([
          { id: 'liked', label: '高評価の曲', count: likedTracks.length },
          { id: 'playlists', label: 'プレイリスト', count: userPlaylists.length },
          { id: 'history', label: '再生履歴', count: historyTracks.length },
        ] as const).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[12px] font-semibold transition-all duration-200 ${
                active
                  ? 'alu-accent-btn'
                  : 'text-[#4E5460] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[10px] opacity-80 tabular">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'liked' && (
        <div key="tab-liked" className="alu-view-in">
          {likedTracks.length === 0 ? (
            <div className="alu-panel rounded-[26px] px-6 py-16 text-center">
              <Heart size={26} strokeWidth={1.5} className="mx-auto mb-3 text-[var(--hibiki-accent)] opacity-80" />
              <p className="font-display text-base font-semibold text-[#101216] dark:text-white">
                高評価した楽曲はまだありません
              </p>
              <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#6C7380] dark:text-[#7C8494]">
                気に入った曲のハートボタンを押すと、ここに自動で保存されます。
              </p>
            </div>
          ) : (
            <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
              {likedTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.id}
                  isPlaying={isPlaying}
                  isLiked={true}
                  isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                  onPlay={(t) => onPlayTrack(t, likedTracks)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onAddToPlaylist={onAddToPlaylist}
                  onAirShare={onAirShareTrack}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'playlists' && (
        <div key="tab-playlists" className="alu-view-in">
          {userPlaylists.length === 0 ? (
            <div className="alu-panel rounded-[26px] px-6 py-16 text-center">
              <p className="font-display text-base font-semibold text-[#101216] dark:text-white">
                まだマイプレイリストがありません
              </p>
              <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#6C7380] dark:text-[#7C8494]">
                お気に入りの楽曲をまとめて、自分だけのプレイリストを作成できます。
              </p>
              <button
                type="button"
                onClick={onCreatePlaylist}
                className="alu-accent-btn alu-sheen mt-6 inline-flex h-10 items-center gap-2 rounded-full px-6 text-[13px] font-semibold transition-transform hover:scale-[1.04] active:scale-95"
              >
                <Plus size={14} strokeWidth={2.4} />
                <span>最初のプレイリストを作成</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-7 xl:grid-cols-5">
              {userPlaylists.map((pl, idx) => (
                <PlaylistCard
                  key={pl.id}
                  playlist={pl}
                  staggerIndex={idx}
                  trackCount={pl.trackIds.length}
                  isOfflineCached={Boolean(cachedPlaylists?.[pl.id])}
                  onOpen={onOpenPlaylist}
                  onPlayAll={(p) => onPlayPlaylist(p)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div key="tab-history" className="alu-view-in">
          {historyTracks.length === 0 ? (
            <div className="alu-panel rounded-[26px] px-6 py-16 text-center">
              <p className="font-display text-base font-semibold text-[#101216] dark:text-white">
                再生履歴はまだありません
              </p>
              <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#6C7380] dark:text-[#7C8494]">
                再生した楽曲がここに記録されます。
              </p>
            </div>
          ) : (
            <div>
              <div className="mb-3 flex justify-end px-1">
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="font-gothic text-[12px] font-normal text-[#6C7380] transition-colors hover:text-[var(--hibiki-accent)] dark:text-[#7C8494]"
                >
                  履歴をすべて消去
                </button>
              </div>
              <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
                {historyTracks.map((track, idx) => (
                  <TrackRow
                    key={`${track.id}-lib-hist-${idx}`}
                    track={track}
                    index={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.includes(track.id)}
                    isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                    onPlay={(t) => onPlayTrack(t, historyTracks)}
                    onToggleLike={onToggleLike}
                    onAddToQueue={onAddToQueue}
                    onAddToPlaylist={onAddToPlaylist}
                    onAirShare={onAirShareTrack}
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
  offlineRecord?: OfflinePlaylistRecord | null;
  downloadProgress?: PlaylistDownloadProgress | null;
  anotherDownloadActive?: boolean;
  cachedVideoIds?: Set<string>;
  onDownloadOffline?: () => void;
  onCancelDownload?: () => void;
  onRemoveOffline?: () => void;
  onPlayAll: (shuffle?: boolean) => void;
  onAirSharePlaylist?: () => void;
  onEditPlaylist?: () => void;
  onDeletePlaylist?: () => void;
  onRemoveTrack?: (track: Track) => void;
}

export function PlaylistDetailView({
  playlist,
  tracks,
  offlineRecord = null,
  downloadProgress = null,
  anotherDownloadActive = false,
  cachedVideoIds,
  onDownloadOffline,
  onCancelDownload,
  onRemoveOffline,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onAirShareTrack,
  onPlayAll,
  onAirSharePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  onRemoveTrack,
}: PlaylistDetailViewProps) {
  const totalSec = getTotalDurationSec(tracks);
  const coverSrc = playlist.cover || tracks[0]?.thumbnail;
  const coverAccent = useArtworkAccent(coverSrc, playlist.accentColor || '#48749E');
  const progressPct = downloadProgress
    ? computeDownloadProgress(downloadProgress.completedTracks, downloadProgress.totalTracks)
    : 0;
  const missingOfflineTracks = useMemo(
    () =>
      offlineRecord
        ? getMissingOfflineTracks(tracks, cachedVideoIds || new Set<string>())
        : [],
    [offlineRecord, tracks, cachedVideoIds]
  );

  return (
    <div className="space-y-8 pb-14">
      <section className="alu-panel alu-brushed relative overflow-hidden rounded-[28px] p-6 sm:p-8 lg:rounded-[34px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full opacity-28 blur-[80px]"
          style={{ backgroundColor: coverAccent }}
        />

        <div className="relative z-10 flex flex-col items-center gap-6 text-center sm:flex-row sm:items-center sm:gap-9 sm:text-left">
          <div className="alu-panel alu-plate-shadow relative h-44 w-44 shrink-0 rounded-full p-2 sm:h-52 sm:w-52">
            <div className="relative h-full w-full overflow-hidden rounded-full">
              <ArtworkImage
                src={coverSrc}
                alt={playlist.title}
                accentColor={coverAccent}
                className="h-full w-full"
                iconSize={40}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/25"
              />
            </div>
          </div>

          <div className="w-full min-w-0 flex-1 sm:w-auto">
            <div className="font-gothic inline-flex items-center gap-2 text-[11px] font-medium tracking-[0.06em] text-[#4E5460] dark:text-[#A6ADBB]">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: coverAccent }}
              />
              <span>{playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}</span>
            </div>
            <h1
              className="font-display mt-2 text-3xl font-bold leading-[1.14] tracking-[-0.025em] text-[#101216] dark:text-white sm:text-4xl lg:text-5xl"
              style={{ textWrap: 'balance' }}
            >
              {playlist.title}
            </h1>
            {playlist.description && (
              <p className="font-gothic mt-2.5 max-w-2xl text-[13px] font-normal leading-relaxed text-[#4E5460] dark:text-[#A6ADBB] sm:text-[14px]">
                {playlist.description}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 font-mono text-[12px] text-[#6C7380] tabular dark:text-[#7C8494] sm:justify-start">
              <span>{tracks.length}曲</span>
              {totalSec > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>約{formatTotalDurationJa(totalSec)}</span>
                </>
              )}
              {offlineRecord && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--hibiki-accent)]">
                    <Check size={12} strokeWidth={2.5} />
                    <span>
                      48k保存済 ({formatBytesCompact(offlineRecord.totalAudioBytes)})
                      {missingOfflineTracks.length > 0
                        ? ` · 未保存 ${missingOfflineTracks.length}曲`
                        : ''}
                    </span>
                  </span>
                </>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start sm:gap-3">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => onPlayAll(false)}
                className="alu-accent-btn alu-sheen flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-7 text-[13px] font-semibold transition-transform hover:scale-[1.04] active:scale-95 disabled:opacity-40"
              >
                <Play size={14} className="translate-x-[1px] fill-current" />
                <span>すべて再生</span>
              </button>
              <button
                type="button"
                disabled={tracks.length < 2}
                onClick={() => onPlayAll(true)}
                className="alu-circle-btn flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-6 text-[13px] font-medium text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-40 dark:text-white"
              >
                <Shuffle size={14} />
                <span>シャッフル</span>
              </button>

              {downloadProgress ? (
                <div className="alu-circle-btn flex h-11 items-center gap-2.5 rounded-full px-4 text-[12px] font-medium text-[#101216] dark:text-white">
                  <Loader2 size={14} className="animate-spin text-[var(--hibiki-accent)]" />
                  <span className="font-mono tabular">
                    48k保存中 {downloadProgress.completedTracks}/{downloadProgress.totalTracks} ({progressPct}%)
                  </span>
                  {onCancelDownload && (
                    <button
                      type="button"
                      onClick={onCancelDownload}
                      aria-label="オフライン保存を中止"
                      title="中止"
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.08] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:bg-white/[0.12] dark:hover:text-white"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ) : offlineRecord && missingOfflineTracks.length > 0 ? (
                <div className="inline-flex items-center gap-2">
                  {onDownloadOffline && (
                    <button
                      type="button"
                      disabled={anotherDownloadActive}
                      onClick={onDownloadOffline}
                      aria-label={`未保存の${missingOfflineTracks.length}曲を48kでオフライン保存`}
                      className="alu-circle-btn inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border border-[var(--hibiki-accent)]/55 px-5 text-[12px] font-semibold text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-40 dark:text-white"
                    >
                      <ArrowDownToLine size={14} className="text-[var(--hibiki-accent)]" />
                      <span>未保存の{missingOfflineTracks.length}曲を保存 (48k)</span>
                    </button>
                  )}
                  {onRemoveOffline && (
                    <button
                      type="button"
                      onClick={onRemoveOffline}
                      aria-label="このプレイリストのオフラインキャッシュを削除"
                      title="オフラインキャッシュを削除"
                      className="alu-circle-btn flex h-11 w-11 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.08] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:bg-white/[0.12] dark:hover:text-white"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ) : offlineRecord ? (
                <div className="alu-circle-btn inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[12px] font-semibold text-[var(--hibiki-accent)]">
                  <Check size={14} strokeWidth={2.5} />
                  <span>オフライン保存済 (48k)</span>
                  {onRemoveOffline && (
                    <button
                      type="button"
                      onClick={onRemoveOffline}
                      aria-label="このプレイリストのオフラインキャッシュを削除"
                      title="オフラインキャッシュを削除"
                      className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-[#6C7380] transition-colors hover:bg-black/[0.08] hover:text-[#101216] dark:text-[#A6ADBB] dark:hover:bg-white/[0.12] dark:hover:text-white"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ) : (
                onDownloadOffline && (
                  <button
                    type="button"
                    disabled={tracks.length === 0 || anotherDownloadActive}
                    onClick={onDownloadOffline}
                    aria-label="プレイリストを48k音質とジャケ写でオフライン保存"
                    className="alu-circle-btn flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-5 text-[12px] font-medium text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-40 dark:text-white"
                  >
                    <ArrowDownToLine size={14} className="text-[var(--hibiki-accent)]" />
                    <span>オフライン保存 (48k)</span>
                  </button>
                )
              )}

              {onAirSharePlaylist && (
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={onAirSharePlaylist}
                  aria-label="Air shareでプレイリストをQR共有"
                  className="alu-circle-btn flex h-11 items-center gap-2 whitespace-nowrap rounded-full px-5 text-[12px] font-semibold text-[#101216] transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-40 dark:text-white"
                >
                  <QrCode size={14} className="text-[var(--hibiki-accent)]" />
                  <span>Air share</span>
                </button>
              )}

              {!playlist.isCurated && onEditPlaylist && (
                <button
                  type="button"
                  onClick={onEditPlaylist}
                  aria-label="プレイリストを編集"
                  className="alu-circle-btn flex h-11 w-11 items-center justify-center rounded-full text-[#4E5460] transition-transform hover:scale-105 hover:text-[#101216] active:scale-95 dark:text-[#A6ADBB] dark:hover:text-white"
                >
                  <Pencil size={15} />
                </button>
              )}
              {!playlist.isCurated && onDeletePlaylist && (
                <button
                  type="button"
                  onClick={onDeletePlaylist}
                  aria-label="プレイリストを削除"
                  className="alu-circle-btn flex h-11 w-11 items-center justify-center rounded-full text-[#4E5460] transition-transform hover:scale-105 hover:text-[var(--hibiki-accent)] active:scale-95 dark:text-[#A6ADBB]"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <section>
        {tracks.length === 0 ? (
          <div className="alu-panel rounded-[26px] px-6 py-16 text-center">
            <p className="font-display text-base font-semibold text-[#101216] dark:text-white">
              まだ曲が追加されていません
            </p>
            <p className="font-gothic mt-1.5 text-[13px] font-normal text-[#6C7380] dark:text-[#7C8494]">
              ホームや検索から、各楽曲の「+」ボタンでこのプレイリストに追加できます。
            </p>
          </div>
        ) : (
          <div className="alu-panel rounded-[26px] p-2 sm:p-3.5">
            {tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.includes(track.id)}
                isOfflineCached={Boolean(cachedVideoIds?.has(track.videoId))}
                onPlay={(t) => onPlayTrack(t, tracks)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onAirShare={onAirShareTrack}
                onRemoveFromPlaylist={!playlist.isCurated ? onRemoveTrack : undefined}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
