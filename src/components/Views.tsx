import { type ChangeEvent, type CSSProperties, useRef } from 'react';
import {
  Download,
  Heart,
  Keyboard,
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
import { AcousticWaveRibbon } from './AcousticWaveRibbon';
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
  userPlaylists: Playlist[];
  quickPicks: Track[];
  historyTracks: Track[];
  trackMap: Map<string, Track>;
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
}: HomeViewProps) {
  const featuredTracks = featuredPlaylist
    ? featuredPlaylist.trackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t))
    : [];
  const featuredHeroImage =
    featuredPlaylist?.cover || featuredTracks[0]?.thumbnail || HERO_BANNER_IMAGE;
  const heroAccent = featuredPlaylist?.accentColor || '#E83B3B';

  const marqueeTitles = curatedPlaylists.map((p) => p.title);

  return (
    <div className="space-y-9 pb-10 sm:space-y-11">
      {/* Avant-Garde Spatial Exhibition Stage (Borderless Open Canvas) */}
      {featuredPlaylist && (
        <section
          aria-label="エディトリアル・セレクション"
          className="group relative overflow-hidden rounded-3xl px-2 pt-4 pb-9 sm:px-6 sm:py-10 lg:px-10 lg:py-12"
        >
          {/* Ambient Blurred Backdrop & Kinetic Harmonic Wave */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
            <img
              src={featuredHeroImage}
              alt=""
              aria-hidden="true"
              className="h-full w-full scale-110 object-cover opacity-26 blur-3xl saturate-150 transition-transform duration-1000 ease-out group-hover:scale-125"
            />
            <div
              aria-hidden="true"
              className="hibiki-ambient-drift absolute -left-24 -top-24 h-80 w-80 rounded-full opacity-45 blur-[110px]"
              style={{ backgroundColor: heroAccent }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#050507]/95 via-[#08080D]/80 to-[#050507]/45"
            />
            <div className="absolute inset-x-0 bottom-0 opacity-85">
              <AcousticWaveRibbon playing={isPlaying} accentColor={heroAccent} className="h-14 w-full" />
            </div>
          </div>

          <div className="relative z-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)] lg:gap-12">
            {/* Left Exhibition Typography & Controls */}
            <div className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-[#B4B4C2]">
                <span className="text-[#FF5A5A]">エディトリアル・セレクション</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span>{featuredPlaylist.isCurated ? 'プリセット' : 'マイプレイリスト'}</span>
                <span aria-hidden="true" className="text-white/25">·</span>
                <span className="font-mono tabular">{featuredTracks.length}曲</span>
              </div>

              <h1
                className="text-3xl font-bold leading-[1.06] tracking-tight text-white sm:text-5xl lg:text-[54px]"
                style={{ textWrap: 'balance', fontFamily: 'var(--font-display)' }}
              >
                {featuredPlaylist.title}
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#C4C4CE] sm:text-base">
                {featuredPlaylist.description ||
                  `${featuredTracks.length}曲を収録した${featuredPlaylist.isCurated ? 'プリセット' : 'マイ'}プレイリスト。`}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  disabled={featuredTracks.length === 0}
                  onClick={() => onPlayPlaylist(featuredPlaylist)}
                  className="hibiki-sheen flex h-12 items-center gap-2.5 whitespace-nowrap rounded-full bg-[#E83B3B] px-7 text-sm font-semibold text-white shadow-[0_12px_32px_rgba(232,59,59,0.42)] transition-all duration-200 hover:-translate-y-[1.5px] hover:bg-[#FF4D4D] active:translate-y-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-45"
                >
                  <Play size={17} className="translate-x-[1px] fill-white" />
                  <span>今すぐ再生</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPlaylist(featuredPlaylist)}
                  className="flex h-12 items-center whitespace-nowrap rounded-full border border-white/[0.18] bg-white/[0.06] px-6 text-sm font-medium text-white backdrop-blur-md transition-all duration-200 hover:border-white/[0.32] hover:bg-white/[0.12] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  詳細を見る
                </button>
              </div>
            </div>

            {/* Right Sculptural 3D Vinyl + Sleeve Installation */}
            <div className="hibiki-float-gentle relative mx-auto flex w-full max-w-[260px] items-center justify-center sm:max-w-[310px] lg:ml-auto lg:mr-4 lg:max-w-[340px]">
              {/* Protruding rotating vinyl disc */}
              <div
                aria-hidden="true"
                className={`hibiki-vinyl-disc absolute right-0 aspect-square w-[76%] rounded-full transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-3 ${
                  isPlaying ? 'hibiki-spin-disc' : ''
                }`}
              />
              {/* 3D Perspective Cover Sleeve */}
              <button
                type="button"
                onClick={() => onOpenPlaylist(featuredPlaylist)}
                aria-label={`${featuredPlaylist.title} を開く`}
                className="hibiki-stage-3d relative z-10 mr-7 aspect-square w-[80%] overflow-hidden rounded-2xl border border-white/[0.18] shadow-[0_32px_64px_rgba(0,0,0,0.82)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E83B3B] sm:mr-10"
              >
                <ArtworkImage
                  src={featuredHeroImage}
                  alt={featuredPlaylist.title}
                  accentColor={heroAccent}
                  className="h-full w-full"
                  iconSize={52}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/[0.16]"
                />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Editorial Kinetic Marquee Divider */}
      <div
        aria-hidden="true"
        className="hibiki-marquee-wrapper !mt-4 overflow-hidden border-y border-white/[0.06] py-2.5 select-none sm:!mt-6 sm:py-3"
      >
        <div className="hibiki-marquee-track items-center gap-8 text-[11px] font-medium tracking-[0.2em] text-white/40">
          {[...marqueeTitles, ...marqueeTitles].map((title, idx) => (
            <span key={`${title}-${idx}`} className="flex shrink-0 items-center gap-8 whitespace-nowrap">
              <span>{title}</span>
              <span className="text-[#E83B3B]/70">·</span>
            </span>
          ))}
        </div>
      </div>

      {/* Quick Picks (Rendered dynamically when user has tracks in likes / playlists / history) */}
      {quickPicks.length > 0 && (
        <section>
          <div className="mb-4 flex items-baseline justify-between border-b border-white/[0.06] pb-3">
            <h2
              className="text-lg font-bold tracking-tight text-white lg:text-xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              クイックピック
            </h2>
            <button
              type="button"
              onClick={onSeeAllTracks}
              className="text-xs font-medium text-[#A4A4B0] transition-colors hover:text-white"
            >
              すべて見る ({quickPicks.length}曲)
            </button>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 xl:grid-cols-2">
            {quickPicks.slice(0, 8).map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                staggerIndex={idx}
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
        </section>
      )}

      {/* User Playlists Strip (Visible when user has created playlists) */}
      {userPlaylists.length > 0 && (
        <section>
          <div className="mb-5 flex items-baseline justify-between border-b border-white/[0.06] pb-3">
            <h2
              className="text-lg font-bold tracking-tight text-white lg:text-xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              マイプレイリスト
            </h2>
            <span className="font-mono text-xs text-[#72727E] tabular">{userPlaylists.length}件</span>
          </div>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
            {userPlaylists.map((pl, idx) => (
              <PlaylistCard
                key={pl.id}
                playlist={pl}
                staggerIndex={idx}
                trackCount={pl.trackIds.length}
                onOpen={onOpenPlaylist}
                onPlayAll={(p) => onPlayPlaylist(p)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Asymmetric Bento Exhibition: Preset Collections */}
      <section>
        <div className="mb-5 flex items-baseline justify-between border-b border-white/[0.06] pb-3">
          <h2
            className="text-lg font-bold tracking-tight text-white lg:text-xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            プリセットプレイリスト
          </h2>
          <span className="font-mono text-xs text-[#72727E] tabular">{curatedPlaylists.length}件</span>
        </div>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-3 lg:gap-6">
          {curatedPlaylists.map((pl, idx) => {
            const isHeroBento = idx === 0;
            return (
              <div
                key={pl.id}
                className={isHeroBento ? 'col-span-2 sm:col-span-2 lg:col-span-2 lg:row-span-2' : ''}
              >
                <PlaylistCard
                  playlist={pl}
                  staggerIndex={idx}
                  featured={isHeroBento}
                  trackCount={pl.trackIds.length}
                  onOpen={onOpenPlaylist}
                  onPlayAll={(p) => onPlayPlaylist(p)}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Recently Played */}
      {historyTracks.length > 0 && (
        <section>
          <div className="mb-4 border-b border-white/[0.06] pb-3">
            <h2
              className="text-lg font-bold tracking-tight text-white lg:text-xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              最近再生した曲
            </h2>
          </div>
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
    <div className="space-y-10 pb-10">
      <div>
        <h1
          className="text-2xl font-bold tracking-tight text-white lg:text-4xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          見つける
        </h1>
        <p className="mt-1.5 text-sm text-[#8E8E9B]">
          ジャンルやムードから、今の気分に合う楽曲を探せます。
        </p>
      </div>

      {/* Interactive Genre Filter Bar */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="ジャンルフィルター">
        {GENRES.map((genre) => {
          const active = selectedGenre === genre;
          return (
            <button
              key={genre}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectGenre(genre)}
              className={`h-9 whitespace-nowrap rounded-xl px-4 text-xs font-medium transition-all duration-150 active:scale-95 ${
                active
                  ? 'bg-white text-[#050507] shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
                  : 'border border-white/[0.08] bg-white/[0.03] text-[#A4A4B0] hover:border-white/[0.2] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {filteredTracks.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between border-b border-white/[0.07] pb-2.5">
            <span className="text-sm font-semibold text-white">{selectedGenre}</span>
            <span className="font-mono text-xs text-[#72727E] tabular">{filteredTracks.length}曲</span>
          </div>
          <div className="space-y-1">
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
        </section>
      )}

      <section>
        <h2
          className="mb-5 border-b border-white/[0.06] pb-3 text-lg font-bold tracking-tight text-white"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          セレクション一覧
        </h2>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {curatedPlaylists.map((pl, idx) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              staggerIndex={idx}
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
          <h1
            className="text-2xl font-bold tracking-tight text-white lg:text-4xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            検索
          </h1>
          <p className="mt-1.5 text-sm text-[#8E8E9B]">
            曲名やアーティストで検索、または楽曲URLを貼り付けてすぐ再生できます。
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={musicOnlySearch}
          onClick={() => onToggleMusicOnlySearch(!musicOnlySearch)}
          className={`flex h-9 items-center gap-2.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-medium transition-all duration-150 active:scale-95 ${
            musicOnlySearch
              ? 'border-[#E83B3B]/65 bg-[#E83B3B]/15 text-white shadow-[0_0_20px_rgba(232,59,59,0.16)]'
              : 'border-white/[0.1] bg-white/[0.03] text-[#A4A4B0] hover:border-white/[0.2] hover:text-white'
          }`}
        >
          <span>公式トラックのみ</span>
          <span className="font-mono text-[11px]">{musicOnlySearch ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* Suggestions & Recent Searches */}
      {!query.trim() && (
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-sm font-semibold text-[#D4D4DC]">人気の検索キーワード</h2>
            <div className="flex flex-wrap gap-2">
              {SEARCH_SUGGESTIONS.map((term, idx) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onRunSearch(term)}
                  style={{ '--stagger-i': idx } as CSSProperties}
                  className="hibiki-stagger-item flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.09] bg-white/[0.035] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:-translate-y-[1px] hover:border-white/[0.22] hover:bg-white/[0.07] hover:text-white active:scale-95"
                >
                  <Search size={13} className="text-[#E83B3B]" />
                  <span>{term}</span>
                </button>
              ))}
            </div>
          </section>

          {recentSearches.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#D4D4DC]">最近の検索</h2>
                <button
                  type="button"
                  onClick={onClearRecent}
                  className="text-xs text-[#72727E] transition-colors hover:text-white"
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
                    className="h-9 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3.5 text-xs text-[#A4A4B0] transition-all duration-150 hover:border-white/[0.2] hover:text-white active:scale-95"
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
          <div className="mb-3 flex items-baseline justify-between border-b border-white/[0.07] pb-2.5">
            <h2 className="text-sm font-semibold text-white">
              「{query.trim()}」の検索結果
            </h2>
            <span className="font-mono text-xs text-[#72727E] tabular">
              {loading ? '検索中...' : `${displayTracks.length}件`}
            </span>
          </div>

          {sourceNote && !loading && (
            <p className="mb-4 text-xs text-[#8E8E9B]">{sourceNote}</p>
          )}

          {loading ? (
            <div className="space-y-2 py-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex h-14 items-center gap-3 rounded-xl border border-white/[0.04] bg-white/[0.02] px-3">
                  <div className="h-11 w-11 animate-pulse rounded-lg bg-white/[0.08]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/5 animate-pulse rounded bg-white/[0.09]" />
                    <div className="h-3 w-1/4 animate-pulse rounded bg-white/[0.05]" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayTracks.length === 0 ? (
            <div className="hibiki-glass rounded-2xl border border-white/[0.08] px-6 py-14 text-center">
              <p className="text-sm font-medium text-white">
                該当する楽曲が見つかりませんでした
              </p>
              <p className="mt-1.5 text-xs text-[#8E8E9B]">
                別のキーワードを試すか、楽曲URLを直接貼り付けて再生してください。
              </p>
            </div>
          ) : (
            <div className="space-y-1">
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
  onOpenShortcuts: () => void;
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

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-bold tracking-tight text-white lg:text-4xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ライブラリ
          </h1>
          <p className="mt-1.5 flex items-center gap-2 text-xs text-[#8E8E9B] tabular">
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
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <Sliders size={14} />
            <span>イコライザ</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <SlidersHorizontal size={14} />
            <span>再生設定</span>
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-white active:scale-95 sm:flex"
          >
            <Keyboard size={14} />
            <span>操作</span>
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
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <Upload size={14} />
            <span>インポート</span>
          </button>
          <button
            type="button"
            onClick={onExportBackup}
            className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.03] px-3.5 text-xs font-medium text-[#D4D4DC] transition-all duration-150 hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <Download size={14} />
            <span>バックアップ</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div
        className="flex items-center gap-2 overflow-x-auto border-b border-white/[0.07]"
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
              className={`relative shrink-0 whitespace-nowrap px-3.5 py-3 text-xs font-semibold transition-colors sm:px-4 sm:text-sm ${
                active ? 'text-white' : 'text-[#8E8E9B] hover:text-white'
              }`}
            >
              {tab.label}
              <span
                aria-hidden="true"
                className={`absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#E83B3B] transition-all duration-200 ${
                  active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                }`}
              />
            </button>
          );
        })}
      </div>

      {activeTab === 'liked' && (
        <div key="tab-liked" className="hibiki-view-enter">
          {likedTracks.length === 0 ? (
            <div className="hibiki-glass rounded-2xl border border-white/[0.08] px-6 py-16 text-center">
              <Heart size={28} className="mx-auto mb-3 text-[#52525E]" />
              <p className="text-sm font-medium text-white">高評価した楽曲はまだありません</p>
              <p className="mt-1 text-xs text-[#8E8E9B]">
                気に入った曲のハートボタンを押すと、ここに自動で保存されます。
              </p>
            </div>
          ) : (
            <div className="space-y-1">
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
        <div key="tab-playlists" className="hibiki-view-enter">
          {userPlaylists.length === 0 ? (
            <div className="hibiki-glass rounded-2xl border border-white/[0.08] px-6 py-16 text-center">
              <p className="text-sm font-medium text-white">まだマイプレイリストがありません</p>
              <p className="mt-1 text-xs text-[#8E8E9B]">
                お気に入りの楽曲をまとめて、自分だけのプレイリストを作成できます。
              </p>
              <button
                type="button"
                onClick={onCreatePlaylist}
                className="hibiki-sheen mt-5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#050507] transition-all hover:-translate-y-[1px] hover:bg-[#F0F0F4] active:scale-95"
              >
                <Plus size={14} />
                <span>最初のプレイリストを作成</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {userPlaylists.map((pl, idx) => (
                <PlaylistCard
                  key={pl.id}
                  playlist={pl}
                  staggerIndex={idx}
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
        <div key="tab-history" className="hibiki-view-enter">
          {historyTracks.length === 0 ? (
            <div className="hibiki-glass rounded-2xl border border-white/[0.08] px-6 py-16 text-center">
              <p className="text-sm font-medium text-white">再生履歴はまだありません</p>
              <p className="mt-1 text-xs text-[#8E8E9B]">再生した楽曲がここに記録されます。</p>
            </div>
          ) : (
            <div>
              <div className="mb-3 flex justify-end">
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="text-xs text-[#8E8E9B] transition-colors hover:text-white"
                >
                  履歴をすべて消去
                </button>
              </div>
              <div className="space-y-1">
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
  const coverSrc = playlist.cover || tracks[0]?.thumbnail;

  return (
    <div className="space-y-8 pb-10">
      <section className="hibiki-glass relative overflow-hidden rounded-3xl border border-white/[0.09] p-6 sm:p-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full opacity-25 blur-[90px]"
          style={{ backgroundColor: playlist.accentColor }}
        />

        <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-end">
          <div className="relative flex w-48 shrink-0 items-center sm:w-52">
            <div
              aria-hidden="true"
              className={`hibiki-vinyl-disc absolute right-0 aspect-square w-[82%] rounded-full ${
                isPlaying ? 'hibiki-spin-disc' : ''
              }`}
            />
            <div className="relative z-10 aspect-square w-[84%] overflow-hidden rounded-2xl border border-white/[0.16] shadow-[0_24px_48px_rgba(0,0,0,0.72)]">
              <ArtworkImage
                src={coverSrc}
                alt={playlist.title}
                accentColor={playlist.accentColor}
                className="h-full w-full"
                iconSize={44}
              />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-[#FF5A5A]">
              {playlist.isCurated ? 'セレクション' : 'マイプレイリスト'}
            </div>
            <h1
              className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-4xl"
              style={{ textWrap: 'balance', fontFamily: 'var(--font-display)' }}
            >
              {playlist.title}
            </h1>
            {playlist.description && (
              <p className="mt-2 max-w-2xl text-sm text-[#B4B4C2]">{playlist.description}</p>
            )}
            <div className="mt-3 flex items-center gap-2 text-xs text-[#8E8E9B] tabular">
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
                className="hibiki-sheen flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-[#E83B3B] px-6 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(232,59,59,0.35)] transition-all duration-150 hover:-translate-y-[1px] hover:bg-[#FF4D4D] active:scale-95 disabled:opacity-40"
              >
                <Play size={16} className="translate-x-[1px] fill-white" />
                <span>すべて再生</span>
              </button>
              <button
                type="button"
                disabled={tracks.length < 2}
                onClick={() => onPlayAll(true)}
                className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.14] bg-white/[0.04] px-5 text-sm font-medium text-white transition-all duration-150 hover:border-white/[0.25] hover:bg-white/[0.09] active:scale-95 disabled:opacity-40"
              >
                <Shuffle size={15} />
                <span>シャッフル</span>
              </button>

              {!playlist.isCurated && onEditPlaylist && (
                <button
                  type="button"
                  onClick={onEditPlaylist}
                  aria-label="プレイリストを編集"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.03] text-[#A4A4B0] transition-all hover:bg-white/[0.08] hover:text-white active:scale-95"
                >
                  <Pencil size={15} />
                </button>
              )}
              {!playlist.isCurated && onDeletePlaylist && (
                <button
                  type="button"
                  onClick={onDeletePlaylist}
                  aria-label="プレイリストを削除"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.03] text-[#A4A4B0] transition-all hover:border-[#E83B3B]/40 hover:bg-[#E83B3B]/15 hover:text-[#F87171] active:scale-95"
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
          <div className="hibiki-glass rounded-2xl border border-white/[0.08] px-6 py-16 text-center">
            <p className="text-sm font-medium text-white">まだ曲が追加されていません</p>
            <p className="mt-1 text-xs text-[#8E8E9B]">
              ホームや検索から、各楽曲の「+」ボタンでこのプレイリストに追加できます。
            </p>
          </div>
        ) : (
          <div className="space-y-1">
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
