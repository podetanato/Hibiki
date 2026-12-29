import type { EmbedMode, LibrarySnapshot, LyricsLine, PlaybackMode, Playlist, RepeatMode, Track } from '../types/music';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts an 11-character YouTube video ID from YouTube / YouTube Music URLs or raw IDs.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate) && /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '').replace(/^music\./, '');

    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      return VIDEO_ID_REGEX.test(id) ? id : null;
    }

    if (host === 'youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && VIDEO_ID_REGEX.test(vParam)) {
        return vParam;
      }

      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length >= 2 && (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live')) {
        const id = segments[1];
        return VIDEO_ID_REGEX.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Formats seconds into M:SS or H:MM:SS, or returns "ライブ" for live streams.
 */
export function formatDuration(seconds: number, isLive = false): string {
  if (isLive) return 'ライブ';
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const sStr = String(s).padStart(2, '0');
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${sStr}`;
  }
  return `${m}:${sStr}`;
}

/**
 * Parses LRC formatted synced lyrics into sorted timestamped lines.
 */
export function parseLrcLyrics(lrc: string): LyricsLine[] {
  if (!lrc.trim()) return [];
  const lineRegex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;
  const lines: LyricsLine[] = [];

  for (const rawLine of lrc.split(/\r?\n/)) {
    const match = rawLine.trim().match(lineRegex);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const fracRaw = match[3] || '0';
    const frac = fracRaw.length === 3 ? Number(fracRaw) / 1000 : fracRaw.length === 2 ? Number(fracRaw) / 100 : Number(fracRaw) / 10;
    const text = match[4].trim();
    if (!text) continue;
    lines.push({
      timeSec: min * 60 + sec + frac,
      text,
    });
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

/**
 * Finds the active lyric line index for the current playback time.
 */
export function findActiveLyricIndex(lines: LyricsLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeSec <= currentTimeSec + 0.25) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Computes the next track index in the queue respecting shuffle and repeat settings.
 */
export function getNextTrackIndex(
  currentIndex: number,
  queueLength: number,
  shuffle: boolean,
  repeatMode: RepeatMode,
  rng: () => number = Math.random
): number | null {
  if (queueLength <= 0) return null;
  if (repeatMode === 'one') return currentIndex >= 0 && currentIndex < queueLength ? currentIndex : 0;

  if (shuffle && queueLength > 1) {
    let next = Math.floor(rng() * queueLength);
    if (next === currentIndex) {
      next = (next + 1) % queueLength;
    }
    return next;
  }

  const candidate = currentIndex + 1;
  if (candidate < queueLength) return candidate;
  if (repeatMode === 'all') return 0;
  return null;
}

/**
 * Computes previous track index (returns current index if > 3s played to restart track).
 */
export function getPrevTrackIndex(currentIndex: number, queueLength: number, currentTimeSec: number): number | null {
  if (queueLength <= 0) return null;
  if (currentTimeSec > 3) return currentIndex >= 0 ? currentIndex : 0;
  if (currentIndex <= 0) return queueLength - 1;
  return currentIndex - 1;
}

/**
 * Pure immutable array reorder helper for queue and playlist track lists.
 */
export function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Filters tracks by text query (title/artist/album/genre) and optional genre tab.
 */
export function filterTracks(tracks: Track[], query: string, genre = 'すべて'): Track[] {
  const q = query.trim().toLowerCase();
  return tracks.filter((track) => {
    const genreMatch = !genre || genre === 'すべて' || track.genre === genre;
    if (!genreMatch) return false;
    if (!q) return true;
    return (
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      track.album.toLowerCase().includes(q) ||
      track.genre.toLowerCase().includes(q)
    );
  });
}

/**
 * Builds a serializable backup snapshot of user library state.
 */
export function buildLibraryBackup(
  playlists: Playlist[],
  likedTrackIds: string[],
  historyTracks: Track[],
  savedTracks: Track[]
): LibrarySnapshot {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    playlists: playlists.filter((p) => !p.isCurated),
    likedTrackIds: [...likedTrackIds],
    historyTracks: historyTracks.slice(0, 50),
    savedTracks: savedTracks.slice(0, 200),
  };
}

/**
 * Validates and parses an imported JSON library backup file safely.
 */
export function parseLibraryBackup(raw: string): LibrarySnapshot | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1 || !Array.isArray(obj.playlists) || !Array.isArray(obj.likedTrackIds)) {
      return null;
    }

    const playlists: Playlist[] = obj.playlists
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p) => ({
        id: typeof p.id === 'string' && p.id ? p.id : `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 80) : '名称未設定のプレイリスト',
        description: typeof p.description === 'string' ? p.description.slice(0, 240) : '',
        cover: typeof p.cover === 'string' ? p.cover : undefined,
        accentColor: typeof p.accentColor === 'string' ? p.accentColor : '#E83B3B',
        trackIds: Array.isArray(p.trackIds) ? p.trackIds.filter((id): id is string => typeof id === 'string') : [],
        createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      }));

    const likedTrackIds = obj.likedTrackIds.filter((id): id is string => typeof id === 'string');

    const sanitizeTrack = (t: unknown): Track | null => {
      if (!t || typeof t !== 'object') return null;
      const item = t as Record<string, unknown>;
      if (typeof item.id !== 'string' || typeof item.videoId !== 'string' || !VIDEO_ID_REGEX.test(item.videoId)) {
        return null;
      }
      if (typeof item.title !== 'string' || !item.title.trim()) return null;
      return {
        id: item.id,
        videoId: item.videoId,
        title: item.title.slice(0, 160),
        artist: typeof item.artist === 'string' ? item.artist.slice(0, 120) : '不明なアーティスト',
        album: typeof item.album === 'string' ? item.album.slice(0, 120) : '',
        durationSec: typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) ? item.durationSec : 0,
        isLive: Boolean(item.isLive),
        thumbnail: typeof item.thumbnail === 'string' ? item.thumbnail : '',
        genre: typeof item.genre === 'string' ? item.genre : 'インポート',
        accentColor: typeof item.accentColor === 'string' ? item.accentColor : '#3A3A44',
        source:
          item.source === 'curated' ||
          item.source === 'youtube' ||
          item.source === 'youtube_music' ||
          item.source === 'direct'
            ? item.source
            : 'youtube',
      };
    };

    const historyTracks = Array.isArray(obj.historyTracks)
      ? obj.historyTracks.map(sanitizeTrack).filter((t): t is Track => t !== null)
      : [];

    const savedTracks = Array.isArray(obj.savedTracks)
      ? obj.savedTracks.map(sanitizeTrack).filter((t): t is Track => t !== null)
      : [];

    return {
      version: 1,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      playlists,
      likedTrackIds,
      historyTracks,
      savedTracks,
    };
  } catch {
    return null;
  }
}

/**
 * Computes total duration of a list of tracks in seconds (ignoring live streams).
 */
export function getTotalDurationSec(tracks: Track[]): number {
  return tracks.reduce((sum, t) => sum + (t.isLive ? 0 : Math.max(0, t.durationSec)), 0);
}

/**
 * Formats total duration in natural Japanese (e.g., "1時間12分" or "24分").
 */
export function formatTotalDurationJa(seconds: number): string {
  const totalMin = Math.round(Math.max(0, seconds) / 60);
  if (totalMin < 1) return '1分未満';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}時間`;
  return `${h}時間${m}分`;
}

export const EDUCATION_SHEET_ID = '1dily2wiik92TAyK3zyIsu8TDuyYNoF20IM1iMk_X-pg';
export const EDUCATION_SHEET_NAME = 'Youtube-education-parameter';

/**
 * Extracts JSON payload from Google Visualization gviz/tq response wrapper.
 */
export function parseGoogleVisualizationResponse(text: string): {
  status?: string;
  table?: { rows?: Array<{ c?: Array<{ v?: unknown } | null> }> };
} {
  const marker = 'google.visualization.Query.setResponse(';
  const start = text.indexOf(marker);
  const end = text.lastIndexOf(');');
  if (start < 0 || end <= start) {
    throw new Error('Spreadsheetのレスポンス形式が不正です');
  }
  return JSON.parse(text.slice(start + marker.length, end));
}

/**
 * Normalizes HTML entity-encoded ampersands and leading '?' in Spreadsheet A1 parameter string
 * without rewriting signed values such as rct / embed_config / enc.
 */
export function normalizeEducationParameterText(parameterText: string): string {
  return String(parameterText || '')
    .trim()
    .replace(/&amp;/gi, '&')
    .replace(/&#0*38;/gi, '&')
    .replace(/&#x0*26;/gi, '&')
    .replace(/^\?/, '');
}

/**
 * Builds the YouTube Education embed URL strictly preserving signed A1 parameters.
 */
export function createYoutubeEducationEmbedUrl(videoId: string, parameterText: string): string {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('有効なYouTube動画IDではありません');
  }
  const normalized = normalizeEducationParameterText(parameterText);
  if (!normalized) {
    throw new Error('Educationパラメータが空です');
  }
  return `https://www.youtubeeducation.com/embed/${encodeURIComponent(videoId)}?${normalized}`;
}

/**
 * Updates the start=<seconds> parameter on a YouTube Education embed URL while leaving
 * signed origin, forigin, widgetid, rct, and embed_config parameters untouched.
 */
export function buildEducationUrlAtTime(eduUrl: string, startSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(startSeconds) ? startSeconds : 0));
  if (/([?&])start=\d+/.test(eduUrl)) {
    return eduUrl.replace(/([?&])start=\d+/, `$1start=${sec}`);
  }
  return eduUrl.includes('?') ? `${eduUrl}&start=${sec}` : `${eduUrl}?start=${sec}`;
}

/**
 * Builds a YouTube No-Cookie (youtube-nocookie.com) embed URL with JS API enabled.
 */
export function createYoutubeNocookieEmbedUrl(
  videoId: string,
  origin?: string,
  href?: string,
  autoPlay = true,
  lowQuality = false
): string {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('有効なYouTube動画IDではありません');
  }
  const url = new URL(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`);
  url.searchParams.set('autoplay', autoPlay ? '1' : '0');
  url.searchParams.set('controls', '1');
  url.searchParams.set('rel', '0');
  url.searchParams.set('modestbranding', '1');
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('cc_load_policy', '0');
  url.searchParams.set('iv_load_policy', '3');
  url.searchParams.set('hl', 'ja');
  url.searchParams.set('enablejsapi', '1');
  if (lowQuality) {
    url.searchParams.set('vq', 'tiny');
  }
  if (origin) {
    url.searchParams.set('origin', origin);
  }
  if (href) {
    url.searchParams.set('forigin', href);
  }
  return url.toString();
}

/**
 * Picks a recommended follow-up track when autoplay reaches the end of the queue.
 */
export function pickAutoPlayNextTrack(
  currentTrack: Track | null,
  queue: Track[],
  catalog: Track[]
): Track | null {
  if (catalog.length === 0) return null;
  const queueIds = new Set(queue.map((t) => t.id));
  const candidates = catalog.filter(
    (t) => !t.isLive && t.id !== currentTrack?.id && !queueIds.has(t.id)
  );
  const pool =
    candidates.length > 0
      ? candidates
      : catalog.filter((t) => !t.isLive && t.id !== currentTrack?.id);
  if (pool.length === 0) return null;
  if (currentTrack) {
    const sameGenre = pool.find((t) => t.genre === currentTrack.genre);
    if (sameGenre) return sameGenre;
    const sameArtist = pool.find((t) => t.artist === currentTrack.artist);
    if (sameArtist) return sameArtist;
  }
  return pool[0];
}

/**
 * Validates that an embed URL uses https and belongs to an expected YouTube embed host.
 */
export function validateSafeEmbedUrl(
  rawUrl: string,
  expectedHost: 'www.youtubeeducation.com' | 'www.youtube-nocookie.com' | 'www.youtube.com'
): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== expectedHost) return null;
    if (!parsed.pathname.startsWith('/embed/')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates an optional Google Apps Script Web App URL for Education URL fallback.
 */
export function validateGasProxyUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'script.google.com' && host !== 'script.googleusercontent.com') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Determines whether playback should use the same-origin Hibiki media stream
 * (which enables live 5-band Web Audio EQ, true 144p video, and iOS background playback).
 */
export function shouldUseNativeStream(
  embedMode: EmbedMode,
  playbackMode: PlaybackMode = 'audio',
  lowQualityMode = false,
  isLive = false
): boolean {
  if (isLive) return false;
  if (embedMode === 'direct') return true;
  if (playbackMode === 'audio') return true;
  if (playbackMode === 'video' && lowQualityMode) return true;
  return false;
}

/**
 * Returns the HTML5 iframe sandbox attribute for YouTube Education embeds
 * when auto-fullscreen prevention is enabled (omits allow-fullscreen & allow-popups).
 */
export function buildEducationSandboxPolicy(preventFullscreen: boolean): string | null {
  if (!preventFullscreen) return null;
  return 'allow-scripts allow-same-origin allow-forms allow-presentation';
}

/**
 * Picks the next related track for queue-end Autoplay, preferring live server recommendations
 * outside the current queue before falling back to the curated catalog.
 */
export function pickNextRelatedTrack(
  currentTrack: Track | null,
  queue: Track[],
  fetchedRelated: Track[],
  catalog: Track[]
): Track | null {
  const seenVideoIds = new Set(queue.map((t) => t.videoId));
  if (currentTrack?.videoId) {
    seenVideoIds.add(currentTrack.videoId);
  }
  const freshRelated = fetchedRelated.find((t) => !t.isLive && !seenVideoIds.has(t.videoId));
  if (freshRelated) return freshRelated;

  const unseenCatalog = catalog.filter((t) => !t.isLive && !seenVideoIds.has(t.videoId));
  if (unseenCatalog.length > 0) {
    return pickAutoPlayNextTrack(currentTrack, queue, unseenCatalog);
  }

  const anyRelated = fetchedRelated.find((t) => !t.isLive && t.videoId !== currentTrack?.videoId);
  if (anyRelated) return anyRelated;
  return pickAutoPlayNextTrack(currentTrack, queue, catalog);
}

function seededScore(seed: number, key: string): number {
  let h = (Math.floor(seed * 0x7fffffff) ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 0x100000000;
}

/**
 * Picks Editorial Selection playlist: if playable user playlists exist, picks randomly among them;
 * otherwise defaults to "深夜の東京ハイウェイ" (first preset playlist).
 */
export function pickRandomEditorialPlaylist(
  userPlaylists: Playlist[],
  presetPlaylists: Playlist[],
  trackMap: ReadonlyMap<string, Track>,
  seed: number
): Playlist | null {
  const playableUser = userPlaylists.filter(
    (p) => !p.isCurated && p.trackIds.some((id) => trackMap.has(id))
  );
  if (playableUser.length > 0) {
    let best = playableUser[0];
    let bestScore = -1;
    for (const pl of playableUser) {
      const score = seededScore(seed, `editorial:${pl.id}`);
      if (score > bestScore) {
        bestScore = score;
        best = pl;
      }
    }
    return best;
  }

  const defaultPreset =
    presetPlaylists.find((p) => p.id === 'mix-tokyo-night') || presetPlaylists[0] || null;
  return defaultPreset;
}

/**
 * Builds randomized, duplicate-free Quick Picks exclusively from liked tracks,
 * user playlists, and play history (never pre-installed catalog tracks).
 */
export function buildQuickPicksTracks(params: {
  likedTracks: Track[];
  userPlaylists: Playlist[];
  historyTracks: Track[];
  trackMap: ReadonlyMap<string, Track>;
  seed: number;
  limit?: number;
}): Track[] {
  const { likedTracks, userPlaylists, historyTracks, trackMap, seed, limit = 16 } = params;
  const seenIds = new Set<string>();
  const seenVideoIds = new Set<string>();
  const unique: Track[] = [];

  const addIfUnique = (track: Track | undefined) => {
    if (!track) return;
    if (seenIds.has(track.id) || (track.videoId && seenVideoIds.has(track.videoId))) {
      return;
    }
    seenIds.add(track.id);
    if (track.videoId) seenVideoIds.add(track.videoId);
    unique.push(track);
  };

  for (const track of likedTracks) addIfUnique(track);
  for (const pl of userPlaylists) {
    if (pl.isCurated) continue;
    for (const id of pl.trackIds) {
      addIfUnique(trackMap.get(id));
    }
  }
  for (const track of historyTracks) addIfUnique(track);

  return unique
    .map((track) => ({
      track,
      score: seededScore(seed, `quick:${track.videoId || track.id}`),
    }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((entry) => entry.track);
}
