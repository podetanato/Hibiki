import LZString from 'lz-string';
import type { Playlist, Track } from '../types/music';

export const AIR_SHARE_QUERY_PARAM = 'airshare';
export const AIR_SHARE_PREFIX_V1 = 'as1.';
export const AIR_SHARE_PREFIX_V2 = 'as2.';
/** Keep backward-compat alias for legacy v1 codes. */
export const AIR_SHARE_PREFIX = AIR_SHARE_PREFIX_V2;
/** Safe QR code payload ceiling (comfortably scannable on phone cameras). */
export const AIR_SHARE_MAX_CODE_CHARS = 2400;
/** Hard cap on tracks inside a single videoId-only QR playlist payload. */
export const AIR_SHARE_MAX_PLAYLIST_TRACKS = 150;

type CompactTrackTupleV1 = [
  videoId: string,
  title: string,
  artist: string,
  album: string,
  durationSec: number,
  isLive: 0 | 1,
  genre: string,
  accentColor: string,
  customThumbnail: string,
];

interface CompactTrackWireV1 {
  v: 1;
  k: 't';
  t: CompactTrackTupleV1;
}

interface CompactPlaylistWireV1 {
  v: 1;
  k: 'p';
  n: string;
  d: string;
  c: string;
  i: CompactTrackTupleV1[];
}

export type AirSharePayload =
  | {
      kind: 'track';
      track: Track;
      needsHydration?: boolean;
    }
  | {
      kind: 'playlist';
      playlist: {
        title: string;
        description: string;
        accentColor: string;
      };
      tracks: Track[];
      truncatedCount?: number;
      needsHydration?: boolean;
    };

export interface EncodedAirShareResult {
  code: string;
  url: string;
  includedTrackCount: number;
  truncatedCount: number;
  exceedsRecommendedQrSize: boolean;
}

const DEFAULT_ACCENT = '#48749E';

export function defaultYtThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeVideoId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeAccentColor(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return DEFAULT_ACCENT;
}

function sanitizeThumbnail(value: unknown, videoId: string): string {
  if (typeof value !== 'string') return defaultYtThumb(videoId);
  const trimmed = value.trim();
  if (!trimmed) return defaultYtThumb(videoId);
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed.slice(0, 300);
  }
  return defaultYtThumb(videoId);
}

export function createPlaceholderTrack(videoId: string): Track {
  return {
    id: `yt-${videoId}`,
    videoId,
    title: `読み込み中... (${videoId})`,
    artist: '情報を取得中',
    album: '',
    durationSec: 0,
    thumbnail: defaultYtThumb(videoId),
    genre: 'Air share',
    accentColor: DEFAULT_ACCENT,
    source: 'direct',
  };
}

export function isPlaceholderTrack(track: Track): boolean {
  return track.title === `読み込み中... (${track.videoId})` && track.artist === '情報を取得中';
}

function fromCompactTrackV1(tuple: unknown): Track | null {
  if (!Array.isArray(tuple) || tuple.length < 3) return null;
  const videoId = sanitizeVideoId(tuple[0]);
  if (!videoId) return null;
  const title = sanitizeText(tuple[1], 140) || `トラック (${videoId})`;
  const artist = sanitizeText(tuple[2], 100) || '不明なアーティスト';
  const album = sanitizeText(tuple[3], 100);
  const rawDuration = Number(tuple[4]);
  const durationSec =
    Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(rawDuration, 86400) : 0;
  const isLive = tuple[5] === 1 || tuple[5] === true;
  const genre = sanitizeText(tuple[6], 50) || 'Air share';
  const accentColor = sanitizeAccentColor(tuple[7]);
  const thumbnail = sanitizeThumbnail(tuple[8], videoId);

  return {
    id: `yt-${videoId}`,
    videoId,
    title,
    artist,
    album,
    durationSec,
    isLive: isLive || undefined,
    thumbnail,
    genre,
    accentColor,
    source: 'direct',
  };
}

/**
 * Ultra-compact Air share v2 track code:
 * Contains ONLY the YouTube videoId (`as2.t.<videoId>`).
 */
export function buildAirShareTrackCode(track: Pick<Track, 'videoId'>): EncodedAirShareResult {
  const videoId = sanitizeVideoId(track.videoId);
  if (!videoId) {
    throw new Error('Invalid videoId for Air share');
  }
  const code = `${AIR_SHARE_PREFIX_V2}t.${videoId}`;
  return {
    code,
    url: code,
    includedTrackCount: 1,
    truncatedCount: 0,
    exceedsRecommendedQrSize: code.length > AIR_SHARE_MAX_CODE_CHARS,
  };
}

/**
 * Ultra-compact Air share v2 playlist code:
 * `as2.p.<vid1>,<vid2>,...~<LZString([title, description?])>`
 * Stores raw comma-separated videoIds (only ~12 chars per song — zero compression bloat)
 * while keeping playlist title & description compactly compressed.
 */
export function buildAirSharePlaylistCode(
  playlist: Pick<Playlist, 'title' | 'description' | 'accentColor'>,
  tracks: Array<Pick<Track, 'videoId'>>
): EncodedAirShareResult {
  const seen = new Set<string>();
  const validIds: string[] = [];
  for (const t of tracks) {
    const vid = sanitizeVideoId(t.videoId);
    if (vid && !seen.has(vid)) {
      seen.add(vid);
      validIds.push(vid);
    }
  }

  const title = sanitizeText(playlist.title, 80) || 'Air share プレイリスト';
  const description = sanitizeText(playlist.description, 180);
  const metaArray = description ? [title, description] : [title];
  const metaEncoded = LZString.compressToEncodedURIComponent(JSON.stringify(metaArray));

  const capped = validIds.slice(0, AIR_SHARE_MAX_PLAYLIST_TRACKS);
  let count = capped.length;
  let code = '';
  while (count >= 0) {
    const idsPart = capped.slice(0, count).join(',');
    code = `${AIR_SHARE_PREFIX_V2}p.${idsPart}~${metaEncoded}`;
    if (code.length <= AIR_SHARE_MAX_CODE_CHARS || count <= 1) {
      break;
    }
    count -= 1;
  }

  return {
    code,
    url: code,
    includedTrackCount: count,
    truncatedCount: Math.max(0, validIds.length - count),
    exceedsRecommendedQrSize: code.length > AIR_SHARE_MAX_CODE_CHARS,
  };
}

export function buildAirShareUrl(payload: AirSharePayload, baseUrl: string): EncodedAirShareResult {
  const encoded =
    payload.kind === 'track'
      ? buildAirShareTrackCode(payload.track)
      : buildAirSharePlaylistCode(payload.playlist, payload.tracks);

  const cleanBase = baseUrl.split('#')[0];
  let url = cleanBase;
  try {
    const parsed = new URL(cleanBase);
    parsed.searchParams.set(AIR_SHARE_QUERY_PARAM, encoded.code);
    url = parsed.toString();
  } catch {
    const sep = cleanBase.includes('?') ? '&' : '?';
    url = `${cleanBase}${sep}${AIR_SHARE_QUERY_PARAM}=${encodeURIComponent(encoded.code)}`;
  }

  return {
    ...encoded,
    url,
    exceedsRecommendedQrSize: url.length > AIR_SHARE_MAX_CODE_CHARS + 160,
  };
}

function isAirShareCode(value: string): boolean {
  return value.startsWith(AIR_SHARE_PREFIX_V2) || value.startsWith(AIR_SHARE_PREFIX_V1);
}

export function extractAirShareCode(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (isAirShareCode(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const param = parsed.searchParams.get(AIR_SHARE_QUERY_PARAM);
    if (param && isAirShareCode(param)) {
      return param;
    }
    if (parsed.hash) {
      const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
      const hashCode = hashParams.get(AIR_SHARE_QUERY_PARAM);
      if (hashCode && isAirShareCode(hashCode)) {
        return hashCode;
      }
    }
  } catch {
    const match = trimmed.match(/(?:^|[?&#])airshare=([^&#\s]+)/);
    if (match?.[1]) {
      try {
        const decoded = decodeURIComponent(match[1]);
        if (isAirShareCode(decoded)) return decoded;
      } catch {
        return null;
      }
    }
  }

  return null;
}

function decodeV2Code(code: string): AirSharePayload | null {
  const body = code.slice(AIR_SHARE_PREFIX_V2.length);
  if (body.startsWith('t.')) {
    const videoId = sanitizeVideoId(body.slice(2));
    if (!videoId) return null;
    return {
      kind: 'track',
      track: createPlaceholderTrack(videoId),
      needsHydration: true,
    };
  }

  if (body.startsWith('p.')) {
    const rest = body.slice(2);
    const sepIdx = rest.indexOf('~');
    const idsRaw = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
    const metaRaw = sepIdx >= 0 ? rest.slice(sepIdx + 1) : '';

    const seen = new Set<string>();
    const tracks: Track[] = [];
    if (idsRaw) {
      for (const token of idsRaw.split(',')) {
        const videoId = sanitizeVideoId(token);
        if (videoId && !seen.has(videoId)) {
          seen.add(videoId);
          tracks.push(createPlaceholderTrack(videoId));
        }
      }
    }

    let title = 'Air share プレイリスト';
    let description = '';
    if (metaRaw) {
      try {
        const json = LZString.decompressFromEncodedURIComponent(metaRaw);
        if (json) {
          const parsed = JSON.parse(json) as unknown;
          if (Array.isArray(parsed)) {
            title = sanitizeText(parsed[0], 100) || title;
            description = sanitizeText(parsed[1], 200);
          }
        }
      } catch {
        // Fallback to default title if metadata section is corrupted
      }
    }

    if (tracks.length === 0) return null;
    return {
      kind: 'playlist',
      playlist: { title, description, accentColor: DEFAULT_ACCENT },
      tracks,
      needsHydration: true,
    };
  }

  return null;
}

function decodeV1Code(code: string): AirSharePayload | null {
  const compressed = code.slice(AIR_SHARE_PREFIX_V1.length);
  if (!compressed) return null;

  let json: string | null = null;
  try {
    json = LZString.decompressFromEncodedURIComponent(compressed);
  } catch {
    return null;
  }
  if (!json) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1) return null;

  if (obj.k === 't') {
    const track = fromCompactTrackV1(obj.t);
    if (!track) return null;
    return { kind: 'track', track, needsHydration: false };
  }

  if (obj.k === 'p') {
    if (!Array.isArray(obj.i)) return null;
    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const item of obj.i) {
      const track = fromCompactTrackV1(item);
      if (track && !seen.has(track.videoId)) {
        seen.add(track.videoId);
        tracks.push(track);
      }
    }
    const title = sanitizeText(obj.n, 100) || 'Air share プレイリスト';
    const description = sanitizeText(obj.d, 200);
    const accentColor = sanitizeAccentColor(obj.c);
    return {
      kind: 'playlist',
      playlist: { title, description, accentColor },
      tracks,
      needsHydration: false,
    };
  }

  return null;
}

export function decodeAirSharePayload(rawInput: string): AirSharePayload | null {
  const code = extractAirShareCode(rawInput);
  if (!code) return null;

  if (code.startsWith(AIR_SHARE_PREFIX_V2)) {
    return decodeV2Code(code);
  }
  if (code.startsWith(AIR_SHARE_PREFIX_V1)) {
    return decodeV1Code(code);
  }
  return null;
}

export function createImportedPlaylist(
  shared: Extract<AirSharePayload, { kind: 'playlist' }>,
  existingIds: Set<string> = new Set(),
  now = Date.now()
): Playlist {
  let id = `pl-airshare-${now}`;
  let suffix = 1;
  while (existingIds.has(id)) {
    id = `pl-airshare-${now}-${suffix++}`;
  }
  return {
    id,
    title: shared.playlist.title,
    description: shared.playlist.description,
    accentColor: shared.playlist.accentColor,
    trackIds: shared.tracks.map((t) => t.id),
    createdAt: now,
    updatedAt: now,
  };
}
