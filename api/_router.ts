import express from 'express';
import type { Request, Response } from 'express';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const VERCEL_MAX_CHUNK_BYTES = 2 * 1024 * 1024; // Keep each serverless response well below Vercel's 4.5MB limit

export interface SearchTrackResult {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  isLive: boolean;
  thumbnail: string;
  genre: string;
  accentColor: string;
  source: 'youtube' | 'youtube_music';
}

export interface TrackStreamInfo {
  found: boolean;
  videoId: string;
  durationSec: number;
  isLive: boolean;
  hasAudio: boolean;
  audioItag: string | null;
  audioLowItag: string | null;
  host?: string;
  recommended: SearchTrackResult[];
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const FIRST_CHUNK_BYTES = 256 * 1024; // 256 KB (~16s of 128kbps AAC; holds complete ftyp+moov+sidx+first ~163KB moof/mdat fragment)
const NEXT_CHUNK_BYTES = 512 * 1024; // 512 KB (~32s) progressive chunks for low-latency streaming
const MAX_FIRST_CHUNK_ENTRIES = 12; // ~3 MB max memory footprint

interface FirstChunkEntry {
  bytes: Buffer;
  contentType: string;
  totalLength: number;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<SearchTrackResult[]>>();
const lyricsCache = new Map<
  string,
  CacheEntry<{ syncedLyrics: string | null; plainLyrics: string | null; found: boolean }>
>();
const trackInfoCache = new Map<string, CacheEntry<TrackStreamInfo>>();
const trackInfoInFlight = new Map<string, Promise<TrackStreamInfo>>();
const trackFormatUrlCache = new Map<
  string,
  CacheEntry<{ audio?: string; audiolow?: string; host: string }>
>();
const relatedCache = new Map<string, CacheEntry<SearchTrackResult[]>>();
const streamLocationCache = new Map<string, CacheEntry<{ url: string; host: string }>>();
const firstChunkCache = new Map<string, FirstChunkEntry>();
const warmupInFlight = new Map<string, Promise<{ ok: boolean; cached: boolean; bytes: number }>>();
const unavailableItagCache = new Map<string, CacheEntry<true>>();
const MAX_CACHE_ENTRIES = 120;

function getFirstChunk(key: string): FirstChunkEntry | null {
  const entry = firstChunkCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    firstChunkCache.delete(key);
    return null;
  }
  // Refresh LRU order
  firstChunkCache.delete(key);
  firstChunkCache.set(key, entry);
  return entry;
}

function setFirstChunk(key: string, entry: Omit<FirstChunkEntry, 'expiresAt'>): void {
  if (entry.bytes.length === 0 || entry.totalLength <= 0) return;
  if (firstChunkCache.has(key)) {
    firstChunkCache.delete(key);
  } else if (firstChunkCache.size >= MAX_FIRST_CHUNK_ENTRIES) {
    const oldestKey = firstChunkCache.keys().next().value;
    if (oldestKey !== undefined) {
      firstChunkCache.delete(oldestKey);
    }
  }
  firstChunkCache.set(key, {
    ...entry,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
}

function parseRequestedRange(rangeHeader: string | undefined): { start: number; end: number | null } | null {
  if (!rangeHeader) return { start: 0, end: null };
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : null;
  if (!Number.isFinite(start) || start < 0) return null;
  if (end !== null && (!Number.isFinite(end) || end < start)) return null;
  return { start, end };
}

function parseTotalLength(upstream: globalThis.Response): number {
  const cr = upstream.headers.get('content-range');
  if (cr) {
    const m = /\/(\d+)\s*$/.exec(cr);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const cl = upstream.headers.get('content-length');
  if (cl) {
    const n = Number(cl);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

const configuredHosts = (process.env.INVIDIOUS_HOSTS || 'https://yt.omada.cafe')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter((s) => s.startsWith('https://'));

const INVIDIOUS_HOSTS = configuredHosts.length > 0 ? configuredHosts : ['https://yt.omada.cafe'];
let preferredInvidiousHost = INVIDIOUS_HOSTS[0];

function getOrderedInvidiousHosts(): string[] {
  return [preferredInvidiousHost, ...INVIDIOUS_HOSTS.filter((h) => h !== preferredInvidiousHost)];
}

function setCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function getCache<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function normalizeUpstreamRange(rangeHeader: string | undefined, isVercelRuntime: boolean): string | undefined {
  if (!rangeHeader) {
    // Only synthesize a Range header on Vercel to stay safely below the 4.5MB serverless response limit
    return isVercelRuntime ? `bytes=0-${FIRST_CHUNK_BYTES - 1}` : undefined;
  }
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return rangeHeader;
  const start = Number(match[1]);
  const rawEnd = match[2] ? Number(match[2]) : null;
  if (!Number.isFinite(start) || start < 0) return rangeHeader;

  // Progressive chunk sizing on ALL runtimes so browsers & reverse proxies return 206 Partial Content
  // and begin playing from the first loaded fragment immediately instead of buffering the whole song.
  const openEndedChunkSize = start === 0 ? FIRST_CHUNK_BYTES : NEXT_CHUNK_BYTES;
  const maxChunkBytes = isVercelRuntime ? VERCEL_MAX_CHUNK_BYTES : Math.max(openEndedChunkSize, VERCEL_MAX_CHUNK_BYTES);

  if (rawEnd === null || !Number.isFinite(rawEnd)) {
    return `bytes=${start}-${start + openEndedChunkSize - 1}`;
  }
  if (rawEnd - start + 1 > maxChunkBytes) {
    return `bytes=${start}-${start + maxChunkBytes - 1}`;
  }
  return `bytes=${start}-${rawEnd}`;
}

function parseDurationText(text: string): { seconds: number; isLive: boolean } {
  const normalized = text.trim();
  if (!normalized || /live|ライブ/i.test(normalized)) {
    return { seconds: 0, isLive: true };
  }
  const parts = normalized.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) {
    return { seconds: 0, isLive: false };
  }
  if (parts.length === 2) {
    return { seconds: parts[0] * 60 + parts[1], isLive: false };
  }
  if (parts.length === 3) {
    return { seconds: parts[0] * 3600 + parts[1] * 60 + parts[2], isLive: false };
  }
  return { seconds: 0, isLive: false };
}

function extractText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, unknown>).text
          : ''
      )
      .join('');
  }
  return '';
}

function safeHttpsUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function upgradeMusicThumbUrl(raw: string): string {
  const safe = safeHttpsUrl(raw);
  if (!safe) return '';
  try {
    const u = new URL(safe);
    if (u.hostname.endsWith('googleusercontent.com')) {
      return safe.replace(/=w\d+-h\d+([^&]*)$/, '=w544-h544$1');
    }
  } catch {
    // ignore
  }
  return safe;
}

function parseYouTubeMusicSongs(payload: unknown): SearchTrackResult[] {
  if (!payload || typeof payload !== 'object') return [];
  const results: SearchTrackResult[] = [];
  const seen = new Set<string>();

  const walk = (node: unknown): void => {
    if (results.length >= 24 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const obj = node as Record<string, unknown>;
    const renderer = obj.musicResponsiveListItemRenderer as Record<string, unknown> | undefined;
    if (renderer) {
      const playlistItemData = renderer.playlistItemData as Record<string, unknown> | undefined;
      let videoId = typeof playlistItemData?.videoId === 'string' ? playlistItemData.videoId : '';

      const flexCols = Array.isArray(renderer.flexColumns) ? renderer.flexColumns : [];
      const col0 = (flexCols[0] as Record<string, unknown> | undefined)
        ?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown> | undefined;
      const col0Runs = Array.isArray((col0?.text as Record<string, unknown> | undefined)?.runs)
        ? ((col0?.text as Record<string, unknown>).runs as Array<Record<string, unknown>>)
        : [];
      const title = col0Runs
        .map((r) => (typeof r?.text === 'string' ? r.text : ''))
        .join('')
        .trim();

      if (!videoId) {
        const navWatch = (col0Runs[0]?.navigationEndpoint as Record<string, unknown> | undefined)
          ?.watchEndpoint as Record<string, unknown> | undefined;
        if (typeof navWatch?.videoId === 'string') {
          videoId = navWatch.videoId;
        }
      }

      const musicVideoType = (
        ((col0Runs[0]?.navigationEndpoint as Record<string, unknown> | undefined)?.watchEndpoint as
          | Record<string, unknown>
          | undefined)?.watchEndpointMusicSupportedConfigs as Record<string, unknown> | undefined
      )?.watchEndpointMusicConfig as Record<string, unknown> | undefined;
      const vType =
        typeof musicVideoType?.musicVideoType === 'string' ? musicVideoType.musicVideoType : '';
      const isMusicAsset =
        !vType || vType === 'MUSIC_VIDEO_TYPE_ATV' || vType === 'MUSIC_VIDEO_TYPE_OMV';

      if (videoId && VIDEO_ID_REGEX.test(videoId) && !seen.has(videoId) && title && isMusicAsset) {
        seen.add(videoId);
        const col1 = (flexCols[1] as Record<string, unknown> | undefined)
          ?.musicResponsiveListItemFlexColumnRenderer as Record<string, unknown> | undefined;
        const col1Runs = Array.isArray((col1?.text as Record<string, unknown> | undefined)?.runs)
          ? ((col1?.text as Record<string, unknown>).runs as Array<Record<string, unknown>>)
          : [];

        const rawParts = col1Runs
          .map((r) => (typeof r?.text === 'string' ? r.text.trim() : ''))
          .filter((t) => t && t !== '•' && t !== '·');

        let durationSec = 0;
        let isLive = false;
        const metaParts: string[] = [];

        for (const part of rawParts) {
          if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(part)) {
            const parsedDur = parseDurationText(part);
            durationSec = parsedDur.seconds;
            isLive = parsedDur.isLive;
          } else if (!/^(曲|ソング|動画|Song|Video)$/i.test(part)) {
            metaParts.push(part);
          }
        }

        const artist = metaParts[0] || 'YouTube Music';
        const album = metaParts[1] || 'YouTube Music';

        const thumbs = (
          ((renderer.thumbnail as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
            | Record<string, unknown>
            | undefined)?.thumbnail as Record<string, unknown> | undefined
        )?.thumbnails as Array<Record<string, unknown>> | undefined;
        const rawThumb = thumbs && thumbs.length > 0 ? String(thumbs[thumbs.length - 1].url || '') : '';
        const thumbnail =
          upgradeMusicThumbUrl(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        results.push({
          id: `ytm-${videoId}`,
          videoId,
          title,
          artist,
          album,
          durationSec,
          isLive,
          thumbnail,
          genre: 'YouTube Music',
          accentColor: '#3A3A44',
          source: 'youtube_music',
        });
      }
      return;
    }

    for (const val of Object.values(obj)) {
      walk(val);
    }
  };

  walk(payload);
  return results;
}

function parseYouTubeSearchHtml(html: string): SearchTrackResult[] {
  const marker = 'var ytInitialData = ';
  const startIdx = html.indexOf(marker);
  if (startIdx === -1) return [];
  const jsonStart = startIdx + marker.length;
  const endIdx = html.indexOf(';</script>', jsonStart);
  if (endIdx === -1) return [];

  let data: unknown;
  try {
    data = JSON.parse(html.slice(jsonStart, endIdx));
  } catch {
    return [];
  }

  const results: SearchTrackResult[] = [];
  const seen = new Set<string>();

  const walk = (node: unknown): void => {
    if (results.length >= 24 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const vr = obj.videoRenderer as Record<string, unknown> | undefined;
    if (
      vr &&
      typeof vr.videoId === 'string' &&
      VIDEO_ID_REGEX.test(vr.videoId) &&
      !seen.has(vr.videoId)
    ) {
      seen.add(vr.videoId);
      const title = extractText(vr.title).trim();
      const artist = extractText(vr.ownerText || vr.shortBylineText).trim() || 'YouTube';
      const lengthStr = extractText(vr.lengthText).trim();
      const badges = Array.isArray(vr.badges) ? vr.badges : [];
      const badgeLive = badges.some((b) => {
        const meta = (b as Record<string, unknown>)?.metadataBadgeRenderer as
          | Record<string, unknown>
          | undefined;
        return typeof meta?.style === 'string' && meta.style.includes('LIVE');
      });
      const { seconds, isLive } = badgeLive
        ? { seconds: 0, isLive: true }
        : parseDurationText(lengthStr);
      const thumbs =
        ((vr.thumbnail as Record<string, unknown> | undefined)?.thumbnails as
          | Array<Record<string, unknown>>
          | undefined) || [];
      const rawThumb =
        thumbs.length > 0
          ? String(thumbs[thumbs.length - 1].url || '')
          : `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;
      const thumbnail =
        safeHttpsUrl(rawThumb) || `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;

      if (title) {
        results.push({
          id: `yt-${vr.videoId}`,
          videoId: vr.videoId,
          title,
          artist,
          album: isLive ? 'ライブ配信' : 'YouTube Music',
          durationSec: seconds,
          isLive,
          thumbnail,
          genre: '検索結果',
          accentColor: '#3A3A44',
          source: 'youtube',
        });
      }
      return;
    }
    for (const val of Object.values(obj)) {
      walk(val);
    }
  };

  walk(data);
  return results;
}

async function searchYouTubeMusicSongs(
  query: string,
  signal: AbortSignal
): Promise<SearchTrackResult[]> {
  const ytmRes = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20240724.01.00',
          hl: 'ja',
          gl: 'JP',
        },
      },
      query,
      params: 'EgWKAQIIAWoKEAoQAxAEEAkQBQ==',
    }),
  });
  if (!ytmRes.ok) return [];
  const ytmData = (await ytmRes.json()) as unknown;
  return parseYouTubeMusicSongs(ytmData);
}

async function searchViaInvidious(
  query: string,
  musicOnly: boolean,
  signal: AbortSignal
): Promise<SearchTrackResult[]> {
  for (const host of getOrderedInvidiousHosts()) {
    try {
      const searchUrl = new URL(`${host}/api/v1/search`);
      searchUrl.searchParams.set('q', query);
      searchUrl.searchParams.set('type', 'video');
      const res = await fetch(searchUrl.toString(), {
        signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HibikiMusicPlayer/1.0',
        },
      });
      if (!res.ok) continue;
      const items = (await res.json()) as unknown;
      if (!Array.isArray(items)) continue;

      const results: SearchTrackResult[] = [];
      const seen = new Set<string>();
      for (const raw of items) {
        if (results.length >= 24) break;
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const videoId = typeof item.videoId === 'string' ? item.videoId.trim() : '';
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        if (!videoId || !VIDEO_ID_REGEX.test(videoId) || seen.has(videoId) || !title) continue;
        const len =
          typeof item.lengthSeconds === 'number' && Number.isFinite(item.lengthSeconds)
            ? Math.max(0, Math.round(item.lengthSeconds))
            : 0;
        const isLive = Boolean(item.liveNow) || len <= 0;
        if (musicOnly) {
          if (isLive || len < 30 || len > 900) continue;
          if (/#shorts|切り抜き|ゲーム実況|ゆっくり解説|料理|vlog/i.test(title)) continue;
        }
        seen.add(videoId);
        const artist =
          typeof item.author === 'string' && item.author.trim() ? item.author.trim() : 'YouTube Music';
        const thumbs = Array.isArray(item.videoThumbnails)
          ? (item.videoThumbnails as Array<Record<string, unknown>>)
          : [];
        const rawThumb = thumbs.length > 0 ? String(thumbs[0]?.url || '') : '';
        const thumbnail =
          safeHttpsUrl(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        results.push({
          id: `inv-${videoId}`,
          videoId,
          title,
          artist,
          album: isLive ? 'ライブ配信' : 'YouTube Music',
          durationSec: len,
          isLive,
          thumbnail,
          genre: '検索結果',
          accentColor: '#3A3A44',
          source: 'youtube_music',
        });
      }
      if (results.length > 0) {
        preferredInvidiousHost = host;
        return results;
      }
    } catch {
      // Try next host
    }
  }
  return [];
}

async function fetchTrackInfoFromInvidious(videoId: string): Promise<TrackStreamInfo> {
  const cached = getCache(trackInfoCache, videoId);
  if (cached) return cached;

  const inflight = trackInfoInFlight.get(videoId);
  if (inflight) return inflight;

  const task = fetchTrackInfoFromInvidiousUncached(videoId).finally(() => {
    trackInfoInFlight.delete(videoId);
  });
  trackInfoInFlight.set(videoId, task);
  return task;
}

async function fetchTrackInfoFromInvidiousUncached(videoId: string): Promise<TrackStreamInfo> {

  for (const host of getOrderedInvidiousHosts()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5500);
      try {
        const url = `${host}/api/v1/videos/${encodeURIComponent(videoId)}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'HibikiMusicPlayer/1.0',
          },
        });
        if (res.status >= 500 && attempt === 0) {
          clearTimeout(timeout);
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        if (!res.ok) break;

        const data = (await res.json()) as Record<string, unknown>;
        const durationSec =
          typeof data.lengthSeconds === 'number' && Number.isFinite(data.lengthSeconds)
            ? Math.max(0, Math.round(data.lengthSeconds))
            : 0;
        const isLive = Boolean(data.liveNow);

        const adaptiveFormats = Array.isArray(data.adaptiveFormats)
          ? (data.adaptiveFormats as Array<Record<string, unknown>>)
          : [];

        const findFormat = (
          list: Array<Record<string, unknown>>,
          pred: (fmt: Record<string, unknown>) => boolean
        ): { itag: string; url?: string } | null => {
          const hit = list.find(pred);
          if (!hit || hit.itag === undefined) return null;
          return {
            itag: String(hit.itag),
            url: typeof hit.url === 'string' && hit.url.startsWith('https://') ? hit.url : undefined,
          };
        };

        const audioFmt =
          findFormat(adaptiveFormats, (f) => String(f.itag) === '140') ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '139') ||
          findFormat(adaptiveFormats, (f) => String(f.type || '').startsWith('audio/mp4')) ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '251') ||
          findFormat(adaptiveFormats, (f) => String(f.type || '').startsWith('audio/'));

        const audioLowFmt =
          findFormat(adaptiveFormats, (f) => String(f.itag) === '139') ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '140') ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '249') ||
          audioFmt;

        const rawRecs = Array.isArray(data.recommendedVideos)
          ? (data.recommendedVideos as Array<Record<string, unknown>>)
          : [];
        const recommended: SearchTrackResult[] = [];
        const seenRec = new Set<string>([videoId]);
        for (const rec of rawRecs) {
          if (recommended.length >= 16) break;
          const recId = typeof rec.videoId === 'string' ? rec.videoId : '';
          const recTitle = typeof rec.title === 'string' ? rec.title.trim() : '';
          const recLen = typeof rec.lengthSeconds === 'number' ? rec.lengthSeconds : 0;
          const recLive = Boolean(rec.liveNow) || recLen <= 0;
          if (!recId || !VIDEO_ID_REGEX.test(recId) || seenRec.has(recId) || !recTitle) continue;
          if (recLive || recLen < 30 || recLen > 900) continue;
          seenRec.add(recId);

          const recAuthor =
            typeof rec.author === 'string' && rec.author.trim()
              ? rec.author.trim()
              : 'YouTube Music';
          const thumbs = Array.isArray(rec.videoThumbnails)
            ? (rec.videoThumbnails as Array<Record<string, unknown>>)
            : [];
          const rawThumb = thumbs.length > 0 ? String(thumbs[0]?.url || '') : '';
          const thumbnail =
            safeHttpsUrl(rawThumb) || `https://i.ytimg.com/vi/${recId}/hqdefault.jpg`;

          recommended.push({
            id: `ytm-${recId}`,
            videoId: recId,
            title: recTitle,
            artist: recAuthor,
            album: '関連楽曲',
            durationSec: Math.round(recLen),
            isLive: false,
            thumbnail,
            genre: '関連楽曲',
            accentColor: '#3A3A44',
            source: 'youtube_music',
          });
        }

        preferredInvidiousHost = host;
        setCache(
          trackFormatUrlCache,
          videoId,
          {
            audio: audioFmt?.url,
            audiolow: audioLowFmt?.url,
            host,
          },
          20 * 60 * 1000
        );

        const info: TrackStreamInfo = {
          found: true,
          videoId,
          durationSec,
          isLive,
          hasAudio: Boolean(audioFmt) && !isLive,
          audioItag: audioFmt?.itag || null,
          audioLowItag: audioLowFmt?.itag || null,
          host,
          recommended,
        };
        setCache(trackInfoCache, videoId, info, 10 * 60 * 1000);
        return info;
      } catch {
        // Try retry/next host
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  return {
    found: false,
    videoId,
    durationSec: 0,
    isLive: false,
    hasAudio: false,
    audioItag: null,
    audioLowItag: null,
    recommended: [],
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  const isVercel = Boolean(process.env.VERCEL);

  const safeSetNoDelay = (res: Response): void => {
    try {
      if (typeof res.socket?.setNoDelay === 'function') {
        res.socket.setNoDelay(true);
      }
    } catch {
      // Ignore on serverless runtimes with synthetic sockets
    }
  };

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      mode: 'direct-audio',
      runtime: isVercel ? 'vercel' : 'node',
      hosts: INVIDIOUS_HOSTS,
    });
  });

  router.get('/track-info', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: '有効なYouTube動画IDを指定してください。', found: false });
      return;
    }
    const info = await fetchTrackInfoFromInvidious(videoId);
    res.json(info);
  });

  function buildCandidateTargets(
    videoId: string,
    kind: 'audio' | 'audiolow',
    forceRefresh: boolean,
    info?: TrackStreamInfo | null
  ): Array<{ url: string; host: string; fromCache: boolean; cacheKey: string }> {
    const defaultItag = kind === 'audiolow' ? '139' : '140';
    const itag = info
      ? kind === 'audiolow'
        ? info.audioLowItag || info.audioItag || defaultItag
        : info.audioItag || defaultItag
      : defaultItag;
    const streamCacheKey = `${videoId}::${kind}`;
    const hosts = info?.host
      ? [info.host, ...getOrderedInvidiousHosts().filter((h) => h !== info.host)]
      : getOrderedInvidiousHosts();

    const formatUrls = getCache(trackFormatUrlCache, videoId);
    const rawFormatUrl =
      kind === 'audiolow' ? formatUrls?.audiolow || formatUrls?.audio : formatUrls?.audio;

    const cachedLoc = forceRefresh ? null : getCache(streamLocationCache, streamCacheKey);
    const targets: Array<{ url: string; host: string; fromCache: boolean; cacheKey: string }> = [];
    const seen = new Set<string>();
    const pushUnique = (url: string, host: string, fromCache: boolean) => {
      if (seen.has(url)) return;
      seen.add(url);
      targets.push({ url, host, fromCache, cacheKey: streamCacheKey });
    };

    if (cachedLoc) {
      pushUnique(cachedLoc.url, cachedLoc.host, true);
    }
    if (rawFormatUrl) {
      try {
        const parsedFmt = new URL(rawFormatUrl);
        for (const host of hosts) {
          if (parsedFmt.pathname === '/videoplayback') {
            const sep = parsedFmt.search ? '&' : '?';
            const hostParam = parsedFmt.searchParams.has('host')
              ? ''
              : `${sep}host=${encodeURIComponent(parsedFmt.host)}`;
            pushUnique(`${host}/companion/videoplayback${parsedFmt.search}${hostParam}`, host, false);
          }
          pushUnique(`${host}${parsedFmt.pathname}${parsedFmt.search}`, host, false);
        }
      } catch {
        // Ignore invalid format URL
      }
    }
    // Hit /companion/latest_version directly first to eliminate an extra 302 hop
    for (const host of hosts) {
      const encoded = encodeURIComponent(videoId);
      const itagEnc = encodeURIComponent(itag);
      const skipItag = getCache(unavailableItagCache, `${videoId}::${itag}`);
      if (!skipItag) {
        pushUnique(`${host}/companion/latest_version?id=${encoded}&itag=${itagEnc}&local=true`, host, false);
      }
      if (kind === 'audiolow' && itag !== '140') {
        pushUnique(`${host}/companion/latest_version?id=${encoded}&itag=140&local=true`, host, false);
      }
      if (!skipItag) {
        pushUnique(`${host}/latest_version?id=${encoded}&itag=${itagEnc}&local=true`, host, false);
      }
    }
    return targets;
  }

  async function warmStreamFirstChunk(
    videoId: string,
    kind: 'audio' | 'audiolow'
  ): Promise<{ ok: boolean; cached: boolean; bytes: number }> {
    const chunkKey = `${videoId}::${kind}`;
    const existing = getFirstChunk(chunkKey);
    if (existing) {
      return { ok: true, cached: true, bytes: existing.bytes.length };
    }
    const inflight = warmupInFlight.get(chunkKey);
    if (inflight) return inflight;

    const task = (async () => {
      const cachedInfo = getCache(trackInfoCache, videoId);
      if (cachedInfo?.isLive) {
        return { ok: false, cached: false, bytes: 0 };
      }
      const targets = buildCandidateTargets(videoId, kind, false, cachedInfo);
      const failedCompanionHosts = new Set<string>();

      for (const target of targets) {
        // If /companion/latest_version already returned 5xx/404 on this host, /latest_version just redirects back to it
        if (failedCompanionHosts.has(target.host) && target.url.includes('/latest_version?')) {
          continue;
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const upstream = await fetch(target.url, {
            method: 'GET',
            headers: {
              'User-Agent': 'HibikiMusicPlayer/1.0',
              Accept: '*/*',
              Range: `bytes=0-${FIRST_CHUNK_BYTES - 1}`,
            },
            signal: controller.signal,
          });
          clearTimeout(timeout);

          const rawContentType = (upstream.headers.get('content-type') || '').toLowerCase();
          const isInvalidMedia =
            (!upstream.ok && upstream.status !== 206) ||
            rawContentType.includes('text/html') ||
            rawContentType.includes('text/plain');
          if (isInvalidMedia) {
            if (target.fromCache) {
              streamLocationCache.delete(target.cacheKey);
            }
            if (
              target.url.includes('/companion/latest_version?') &&
              (upstream.status >= 500 || upstream.status === 404)
            ) {
              failedCompanionHosts.add(target.host);
              const itagMatch = /[?&]itag=(\d+)/.exec(target.url);
              if (itagMatch && itagMatch[1] === '139') {
                setCache(unavailableItagCache, `${videoId}::139`, true, 15 * 60 * 1000);
              }
            }
            await upstream.body?.cancel().catch(() => {});
            continue;
          }

          const totalLength = parseTotalLength(upstream);
          const contentType = upstream.headers.get('content-type') || 'audio/mp4';
          const arrBuf = await upstream.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length === 0) continue;

          preferredInvidiousHost = target.host;
          if (upstream.url && upstream.url.startsWith('https://')) {
            setCache(
              streamLocationCache,
              target.cacheKey,
              { url: upstream.url, host: target.host },
              20 * 60 * 1000
            );
          }
          if (totalLength > 0) {
            setFirstChunk(chunkKey, {
              bytes: buf.subarray(0, FIRST_CHUNK_BYTES),
              contentType,
              totalLength,
            });
          }
          return { ok: true, cached: false, bytes: buf.length };
        } catch {
          clearTimeout(timeout);
        }
      }
      return { ok: false, cached: false, bytes: 0 };
    })().finally(() => {
      warmupInFlight.delete(chunkKey);
    });

    warmupInFlight.set(chunkKey, task);
    return task;
  }

  router.get('/warmup', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const kind = req.query.kind === 'audiolow' ? 'audiolow' : 'audio';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ ok: false, error: '有効なYouTube動画IDを指定してください。' });
      return;
    }
    const result = await warmStreamFirstChunk(videoId, kind);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  // Query-parameter bounded chunk endpoint (returns HTTP 200 with exact Content-Length)
  // Immune to reverse proxies/CDNs/browsers that strip Range headers or buffer open-ended streams.
  router.get('/chunk', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const kind = req.query.kind === 'audiolow' ? 'audiolow' : 'audio';
    const forceRefresh = req.query.retry === '1';

    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: '有効なYouTube動画IDを指定してください。' });
      return;
    }

    const rawStart = typeof req.query.start === 'string' ? Number(req.query.start) : 0;
    const start = Number.isFinite(rawStart) && rawStart >= 0 ? Math.floor(rawStart) : 0;
    const defaultEnd = start + (start === 0 ? FIRST_CHUNK_BYTES : NEXT_CHUNK_BYTES) - 1;
    const rawEnd = typeof req.query.end === 'string' ? Number(req.query.end) : defaultEnd;
    const requestedEnd =
      Number.isFinite(rawEnd) && rawEnd >= start
        ? Math.min(Math.floor(rawEnd), start + VERCEL_MAX_CHUNK_BYTES - 1)
        : defaultEnd;

    const chunkKey = `${videoId}::${kind}`;
    if (forceRefresh) {
      trackInfoCache.delete(videoId);
      trackFormatUrlCache.delete(videoId);
      streamLocationCache.delete(chunkKey);
      firstChunkCache.delete(chunkKey);
    }

    const sendChunkHeaders = (contentType: string, byteLength: number, totalLength: number, cacheStatus: string) => {
      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Encoding', 'identity');
      if (byteLength > 0) {
        res.setHeader('Content-Length', String(byteLength));
      }
      if (totalLength > 0) {
        res.setHeader('X-Hibiki-Total-Length', String(totalLength));
      }
      res.setHeader('X-Hibiki-Chunk-Range', byteLength > 0 ? `${start}-${start + byteLength - 1}` : `${start}-`);
      res.setHeader('X-Hibiki-Cache', cacheStatus);
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Cache-Control', 'public, max-age=1800, no-transform');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'X-Hibiki-Total-Length, X-Hibiki-Chunk-Range, X-Hibiki-Cache');
      safeSetNoDelay(res);
      res.flushHeaders();
    };

    // Fast path: serve from in-memory first-chunk cache when start === 0
    if (!forceRefresh && start === 0) {
      let cachedChunk = getFirstChunk(chunkKey);
      if (!cachedChunk) {
        const inflightWarmup = warmupInFlight.get(chunkKey);
        if (inflightWarmup) {
          await Promise.race([
            inflightWarmup.catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
          ]);
          cachedChunk = getFirstChunk(chunkKey);
        }
      }
      if (cachedChunk && cachedChunk.totalLength > 0) {
        const maxCachedEnd = cachedChunk.bytes.length - 1;
        const targetEnd = Math.min(requestedEnd, cachedChunk.totalLength - 1);
        if (targetEnd <= maxCachedEnd) {
          const slice = cachedChunk.bytes.subarray(0, targetEnd + 1);
          sendChunkHeaders(cachedChunk.contentType, slice.length, cachedChunk.totalLength, 'hit');
          res.end(slice);
          return;
        }
      }
    }

    let info = forceRefresh ? await fetchTrackInfoFromInvidious(videoId) : getCache(trackInfoCache, videoId);
    if (info?.isLive) {
      res.status(422).json({ error: 'ライブ配信のダイレクト音声ストリームは非対応です。' });
      return;
    }

    const expectedLen = requestedEnd - start + 1;
    const tryChunkTargets = async (
      targets: Array<{ url: string; host: string; fromCache: boolean; cacheKey: string }>
    ): Promise<boolean> => {
      const failedCompanionHosts = new Set<string>();
      for (const target of targets) {
        if (failedCompanionHosts.has(target.host) && target.url.includes('/latest_version?')) {
          continue;
        }
        const controller = new AbortController();
        const connectTimeout = setTimeout(() => controller.abort(), 12000);
        const onClientClose = () => {
          if (!res.writableEnded) {
            controller.abort();
          }
        };
        res.on('close', onClientClose);

        try {
          const upstream = await fetch(target.url, {
            method: 'GET',
            headers: {
              'User-Agent': 'HibikiMusicPlayer/1.0',
              Accept: '*/*',
              Range: `bytes=${start}-${requestedEnd}`,
            },
            signal: controller.signal,
          });
          clearTimeout(connectTimeout);

          const rawContentType = (upstream.headers.get('content-type') || '').toLowerCase();
          const isInvalidMedia =
            (!upstream.ok && upstream.status !== 206) ||
            rawContentType.includes('text/html') ||
            rawContentType.includes('text/plain');

          if (isInvalidMedia) {
            if (target.fromCache) {
              streamLocationCache.delete(target.cacheKey);
            }
            if (
              target.url.includes('/companion/latest_version?') &&
              (upstream.status >= 500 || upstream.status === 404)
            ) {
              failedCompanionHosts.add(target.host);
              const itagMatch = /[?&]itag=(\d+)/.exec(target.url);
              if (itagMatch && itagMatch[1] === '139') {
                setCache(unavailableItagCache, `${videoId}::139`, true, 15 * 60 * 1000);
              }
            }
            if (!target.fromCache && (upstream.status === 403 || upstream.status === 404 || upstream.status === 410)) {
              trackFormatUrlCache.delete(videoId);
              trackInfoCache.delete(videoId);
            }
            await upstream.body?.cancel().catch(() => {});
            res.off('close', onClientClose);
            continue;
          }

          preferredInvidiousHost = target.host;
          if (upstream.url && upstream.url.startsWith('https://')) {
            setCache(
              streamLocationCache,
              target.cacheKey,
              { url: upstream.url, host: target.host },
              20 * 60 * 1000
            );
          }

          const contentType = upstream.headers.get('content-type') || 'audio/mp4';
          const totalLength = parseTotalLength(upstream);

          if (!upstream.body) {
            res.off('close', onClientClose);
            continue;
          }

          // Stream exact [start..requestedEnd] bytes even if upstream ignored Range and sent HTTP 200
          const isPartialUpstream = upstream.status === 206;
          const exactExpectedLen =
            totalLength > 0 ? Math.max(0, Math.min(expectedLen, totalLength - start)) : expectedLen;
          const clHeader = upstream.headers.get('content-length');
          const declaredLen = clHeader ? Number(clHeader) : 0;
          const responseLen =
            isPartialUpstream && Number.isFinite(declaredLen) && declaredLen > 0
              ? Math.min(declaredLen, expectedLen)
              : exactExpectedLen;
          // Only declare Content-Length when upstream gave us a known file/part size (prevents ERR_CONTENT_LENGTH_MISMATCH at EOF)
          const advertisedLen =
            totalLength > 0 || (isPartialUpstream && Number.isFinite(declaredLen) && declaredLen > 0)
              ? responseLen
              : 0;

          sendChunkHeaders(contentType, advertisedLen, totalLength, 'miss');

          const minCaptureTarget = Math.min(192 * 1024, totalLength > 0 ? totalLength : 192 * 1024);
          const shouldCaptureFirstChunk =
            start === 0 &&
            requestedEnd >= minCaptureTarget - 1 &&
            totalLength > 0 &&
            !getFirstChunk(chunkKey);
          const captureChunks: Buffer[] = [];
          let capturedBytes = 0;
          let streamPos = isPartialUpstream ? start : 0;
          let sentBytes = 0;

          const reader = upstream.body.getReader();
          try {
            while (sentBytes < responseLen) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value || value.length === 0) continue;

              const chunkBuf = Buffer.from(value);
              const chunkEnd = streamPos + chunkBuf.length;
              if (chunkEnd <= start) {
                streamPos = chunkEnd;
                continue;
              }
              const sliceStart = Math.max(0, start - streamPos);
              const remainingToSend = responseLen - sentBytes;
              const sliceEnd = Math.min(chunkBuf.length, sliceStart + remainingToSend);
              const outSlice =
                sliceStart === 0 && sliceEnd === chunkBuf.length
                  ? chunkBuf
                  : chunkBuf.subarray(sliceStart, sliceEnd);
              streamPos = chunkEnd;

              if (shouldCaptureFirstChunk && capturedBytes < FIRST_CHUNK_BYTES) {
                const remCap = FIRST_CHUNK_BYTES - capturedBytes;
                captureChunks.push(outSlice.length > remCap ? outSlice.subarray(0, remCap) : outSlice);
                capturedBytes += Math.min(outSlice.length, remCap);
              }

              sentBytes += outSlice.length;
              if (!res.writableEnded) {
                const ok = res.write(outSlice);
                if (!ok) {
                  await new Promise<void>((resolve) => {
                    const doneWait = () => {
                      res.off('drain', doneWait);
                      res.off('close', doneWait);
                      resolve();
                    };
                    res.once('drain', doneWait);
                    res.once('close', doneWait);
                  });
                }
              }
            }
          } finally {
            await reader.cancel().catch(() => {});
            res.off('close', onClientClose);
          }

          if (shouldCaptureFirstChunk && capturedBytes >= Math.min(FIRST_CHUNK_BYTES, exactExpectedLen)) {
            const combined = Buffer.concat(captureChunks);
            setFirstChunk(chunkKey, {
              bytes: combined.subarray(0, FIRST_CHUNK_BYTES),
              contentType,
              totalLength,
            });
          }

          if (!res.writableEnded) {
            res.end();
          }
          return true;
        } catch {
          clearTimeout(connectTimeout);
          res.off('close', onClientClose);
        }
      }
      return false;
    };

    const initialTargets = buildCandidateTargets(videoId, kind, forceRefresh, info);
    if (await tryChunkTargets(initialTargets)) return;

    if ((!info || !getCache(trackFormatUrlCache, videoId)) && !res.headersSent) {
      info = await fetchTrackInfoFromInvidious(videoId);
      if (info.isLive) {
        res.status(422).json({ error: 'ライブ配信のダイレクト音声ストリームは非対応です。' });
        return;
      }
      const triedUrls = new Set(initialTargets.map((t) => t.url));
      const fallbackTargets = buildCandidateTargets(videoId, kind, true, info).filter(
        (t) => !triedUrls.has(t.url)
      );
      if (fallbackTargets.length > 0 && (await tryChunkTargets(fallbackTargets))) {
        return;
      }
    }

    if (!res.headersSent) {
      res.status(502).json({ error: '音声チャンクを取得できませんでした。' });
    }
  });

  router.get('/stream', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const kind = req.query.kind === 'audiolow' ? 'audiolow' : 'audio';
    const forceRefresh = req.query.retry === '1';

    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: '有効なYouTube動画IDを指定してください。' });
      return;
    }

    const chunkKey = `${videoId}::${kind}`;
    const rawRangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const parsedRange = parseRequestedRange(rawRangeHeader);

    if (forceRefresh) {
      trackInfoCache.delete(videoId);
      trackFormatUrlCache.delete(videoId);
      streamLocationCache.delete(chunkKey);
      firstChunkCache.delete(chunkKey);
    }

    // Fast path 1: Instant serve from in-memory first-chunk cache ONLY when client sent an explicit Range header starting at 0
    // (RFC 9110: never return 206 Partial Content if the client did not send a Range header)
    if (!forceRefresh && rawRangeHeader && parsedRange && parsedRange.start === 0) {
      let cachedChunk = getFirstChunk(chunkKey);
      if (!cachedChunk) {
        const inflightWarmup = warmupInFlight.get(chunkKey);
        if (inflightWarmup) {
          await Promise.race([
            inflightWarmup.catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
          ]);
          cachedChunk = getFirstChunk(chunkKey);
        }
      }
      if (cachedChunk && cachedChunk.totalLength > 0) {
        const maxCachedEnd = cachedChunk.bytes.length - 1;
        const hasEnoughForRequest =
          parsedRange.end !== null
            ? Math.min(parsedRange.end, cachedChunk.totalLength - 1) <= maxCachedEnd
            : maxCachedEnd >= Math.min(FIRST_CHUNK_BYTES, cachedChunk.totalLength) - 1;
        if (hasEnoughForRequest) {
          const requestedEnd =
            parsedRange.end !== null
              ? Math.min(parsedRange.end, cachedChunk.totalLength - 1, maxCachedEnd)
              : maxCachedEnd;
          const slice = cachedChunk.bytes.subarray(0, requestedEnd + 1);
          res.status(206);
          res.setHeader('Content-Type', cachedChunk.contentType);
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Length', String(slice.length));
          res.setHeader('Content-Range', `bytes 0-${requestedEnd}/${cachedChunk.totalLength}`);
          res.setHeader('Cache-Control', 'public, max-age=1800, no-transform');
          res.setHeader('Vary', 'Range');
          res.setHeader('X-Accel-Buffering', 'no');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('X-Hibiki-Cache', 'hit');
          safeSetNoDelay(res);
          res.flushHeaders();
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          res.end(slice);
          return;
        }
      }
    }

    // Fast path 2: Hit cached format URL or /companion/latest_version first.
    // Only fall back to /api/v1/videos/:id if companion fails (never block on trackInfo if cached URL exists).
    let info = forceRefresh ? await fetchTrackInfoFromInvidious(videoId) : getCache(trackInfoCache, videoId);
    if (info?.isLive) {
      res.status(422).json({ error: 'ライブ配信のダイレクト音声ストリームは非対応です。' });
      return;
    }

    const rangeHeader = normalizeUpstreamRange(rawRangeHeader, isVercel);

    const tryTargets = async (
      targets: Array<{ url: string; host: string; fromCache: boolean; cacheKey: string }>
    ): Promise<boolean> => {
      const failedCompanionHosts = new Set<string>();
      for (const target of targets) {
        if (failedCompanionHosts.has(target.host) && target.url.includes('/latest_version?')) {
          continue;
        }
        const controller = new AbortController();
        const connectTimeout = setTimeout(() => controller.abort(), 12000);
        const onClientClose = () => {
          if (!res.writableEnded) {
            controller.abort();
          }
        };
        res.on('close', onClientClose);

        try {
          const headers: Record<string, string> = {
            'User-Agent': 'HibikiMusicPlayer/1.0',
            Accept: '*/*',
          };
          if (rangeHeader) {
            headers.Range = rangeHeader;
          }

          const upstream = await fetch(target.url, {
            method: req.method === 'HEAD' ? 'HEAD' : 'GET',
            headers,
            signal: controller.signal,
          });
          clearTimeout(connectTimeout);

          const rawContentType = (upstream.headers.get('content-type') || '').toLowerCase();
          const isInvalidMedia =
            (!upstream.ok && upstream.status !== 206) ||
            rawContentType.includes('text/html') ||
            rawContentType.includes('text/plain');

          if (isInvalidMedia) {
            if (target.fromCache) {
              streamLocationCache.delete(target.cacheKey);
            }
            if (
              target.url.includes('/companion/latest_version?') &&
              (upstream.status >= 500 || upstream.status === 404)
            ) {
              failedCompanionHosts.add(target.host);
              const itagMatch = /[?&]itag=(\d+)/.exec(target.url);
              if (itagMatch && itagMatch[1] === '139') {
                setCache(unavailableItagCache, `${videoId}::139`, true, 15 * 60 * 1000);
              }
            }
            if (!target.fromCache && (upstream.status === 403 || upstream.status === 404 || upstream.status === 410)) {
              trackFormatUrlCache.delete(videoId);
              trackInfoCache.delete(videoId);
            }
            await upstream.body?.cancel().catch(() => {});
            res.off('close', onClientClose);
            continue;
          }

          preferredInvidiousHost = target.host;
          if (upstream.url && upstream.url.startsWith('https://')) {
            setCache(
              streamLocationCache,
              target.cacheKey,
              { url: upstream.url, host: target.host },
              20 * 60 * 1000
            );
          }

          const contentType = upstream.headers.get('content-type') || 'audio/mp4';
          const contentLength = upstream.headers.get('content-length');
          const contentRange = upstream.headers.get('content-range');
          const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';
          const totalLength = parseTotalLength(upstream);

          res.status(upstream.status);
          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('Accept-Ranges', acceptRanges);
          res.setHeader('Cache-Control', 'public, max-age=1800, no-transform');
          res.setHeader('Vary', 'Range');
          res.setHeader('X-Accel-Buffering', 'no');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('X-Hibiki-Cache', 'miss');
          if (contentLength) res.setHeader('Content-Length', contentLength);
          if (contentRange) res.setHeader('Content-Range', contentRange);
          safeSetNoDelay(res);
          // Flush headers right away so <audio> can decode and play the very first bytes immediately
          res.flushHeaders();

          if (req.method === 'HEAD' || !upstream.body) {
            res.off('close', onClientClose);
            res.end();
            return true;
          }

          const shouldCaptureFirstChunk =
            parsedRange !== null &&
            parsedRange.start === 0 &&
            (parsedRange.end === null || parsedRange.end >= FIRST_CHUNK_BYTES - 1) &&
            totalLength > 0 &&
            !getFirstChunk(chunkKey);
          const captureChunks: Buffer[] = [];
          let capturedBytes = 0;
          let firstChunkSaved = false;

          const reader = upstream.body.getReader();
          const pump = async () => {
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) {
                  if (shouldCaptureFirstChunk && !firstChunkSaved && capturedBytes > 0) {
                    firstChunkSaved = true;
                    const combined = Buffer.concat(captureChunks);
                    setFirstChunk(chunkKey, {
                      bytes: combined.subarray(0, FIRST_CHUNK_BYTES),
                      contentType,
                      totalLength,
                    });
                  }
                  res.end();
                  break;
                }
                if (value && !res.writableEnded) {
                  const buf = Buffer.from(value);
                  if (shouldCaptureFirstChunk && !firstChunkSaved && capturedBytes < FIRST_CHUNK_BYTES) {
                    const remaining = FIRST_CHUNK_BYTES - capturedBytes;
                    captureChunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
                    capturedBytes += Math.min(buf.length, remaining);
                    if (capturedBytes >= FIRST_CHUNK_BYTES) {
                      firstChunkSaved = true;
                      const combined = Buffer.concat(captureChunks);
                      setFirstChunk(chunkKey, {
                        bytes: combined.subarray(0, FIRST_CHUNK_BYTES),
                        contentType,
                        totalLength,
                      });
                    }
                  }
                  const ok = res.write(buf);
                  if (!ok) {
                    await new Promise<void>((resolve) => res.once('drain', resolve));
                  }
                }
              }
            } catch {
              if (!res.writableEnded) {
                res.end();
              }
            } finally {
              res.off('close', onClientClose);
            }
          };
          void pump();
          return true;
        } catch {
          clearTimeout(connectTimeout);
          res.off('close', onClientClose);
        }
      }
      return false;
    };

    const initialTargets = buildCandidateTargets(videoId, kind, forceRefresh, info);
    const streamed = await tryTargets(initialTargets);
    if (streamed) return;

    // Fallback: if direct companion path failed without fresh trackInfo (or cached format URL expired), fetch trackInfo now
    if ((!info || !getCache(trackFormatUrlCache, videoId)) && !res.headersSent) {
      info = await fetchTrackInfoFromInvidious(videoId);
      if (info.isLive) {
        res.status(422).json({ error: 'ライブ配信のダイレクト音声ストリームは非対応です。' });
        return;
      }
      const triedUrls = new Set(initialTargets.map((t) => t.url));
      const fallbackTargets = buildCandidateTargets(videoId, kind, true, info).filter(
        (t) => !triedUrls.has(t.url)
      );
      if (fallbackTargets.length > 0) {
        const fallbackOk = await tryTargets(fallbackTargets);
        if (fallbackOk) return;
      }
    }

    if (!res.headersSent) {
      res.status(502).json({ error: '音声ストリームを取得できませんでした。' });
    }
  });

  router.get('/related', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 100) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 100) : '';
    const cacheKey = `${videoId}::${artist.toLowerCase()}::${title.toLowerCase()}`;

    const cached = getCache(relatedCache, cacheKey);
    if (cached) {
      res.json({ results: cached, cached: true });
      return;
    }

    if (VIDEO_ID_REGEX.test(videoId)) {
      const info = await fetchTrackInfoFromInvidious(videoId);
      if (info.recommended.length > 0) {
        setCache(relatedCache, cacheKey, info.recommended, 10 * 60 * 1000);
        res.json({ results: info.recommended, source: 'invidious' });
        return;
      }
    }

    const q = [artist, title].filter(Boolean).join(' ').trim();
    if (q) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const songs = (await searchYouTubeMusicSongs(q, controller.signal)).filter(
          (s) => s.videoId !== videoId && !s.isLive
        );
        if (songs.length > 0) {
          setCache(relatedCache, cacheKey, songs, 10 * 60 * 1000);
          res.json({ results: songs, source: 'youtube_music' });
          return;
        }
      } catch {
        // Fall through
      } finally {
        clearTimeout(timeout);
      }
    }

    res.json({ results: [], source: 'empty' });
  });

  router.get('/search', async (req: Request, res: Response) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQuery) {
      res.status(400).json({ error: '検索キーワードを入力してください。', results: [] });
      return;
    }
    const musicOnly = req.query.musicOnly !== '0';
    const query = rawQuery.slice(0, 120);
    const cacheKey = `${musicOnly ? 'music' : 'all'}::${query.toLowerCase()}`;
    const cached = getCache(searchCache, cacheKey);
    if (cached) {
      res.json({
        results: cached,
        source: cached[0]?.source || (musicOnly ? 'youtube_music' : 'youtube'),
        cached: true,
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);

    try {
      if (musicOnly) {
        try {
          const songs = await searchYouTubeMusicSongs(query, controller.signal);
          if (songs.length > 0) {
            setCache(searchCache, cacheKey, songs, 5 * 60 * 1000);
            res.json({ results: songs, source: 'youtube_music' });
            return;
          }
        } catch {
          // Fall through to filtered fallback below
        }
      }

      const targetUrl = new URL('https://www.youtube.com/results');
      targetUrl.searchParams.set('search_query', musicOnly ? `${query} official audio` : query);
      targetUrl.searchParams.set('sp', 'EgIQAQ==');

      const response = await fetch(targetUrl.toString(), {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
        },
      });

      if (!response.ok) {
        res.json({ results: [], source: 'fallback', reason: 'upstream_status' });
        return;
      }

      const html = await response.text();
      let parsed = parseYouTubeSearchHtml(html);
      if (musicOnly) {
        parsed = parsed.filter(
          (item) =>
            !item.isLive &&
            item.durationSec >= 30 &&
            item.durationSec <= 900 &&
            !/#shorts|切り抜き|ゲーム実況|ゆっくり解説|料理|vlog/i.test(item.title)
        );
      }
      if (parsed.length > 0) {
        setCache(searchCache, cacheKey, parsed, 5 * 60 * 1000);
        res.json({ results: parsed, source: 'youtube' });
        return;
      }

      // Fallback 3: Invidious search API (reliable from datacenter IPs such as Vercel)
      const invidiousResults = await searchViaInvidious(query, musicOnly, controller.signal);
      if (invidiousResults.length > 0) {
        setCache(searchCache, cacheKey, invidiousResults, 5 * 60 * 1000);
        res.json({ results: invidiousResults, source: 'invidious' });
        return;
      }

      res.json({ results: [], source: 'fallback', reason: 'no_parse' });
    } catch {
      try {
        const fallbackCtrl = new AbortController();
        const fallbackTimer = setTimeout(() => fallbackCtrl.abort(), 5000);
        try {
          const invidiousResults = await searchViaInvidious(query, musicOnly, fallbackCtrl.signal);
          if (invidiousResults.length > 0) {
            setCache(searchCache, cacheKey, invidiousResults, 5 * 60 * 1000);
            res.json({ results: invidiousResults, source: 'invidious' });
            return;
          }
        } finally {
          clearTimeout(fallbackTimer);
        }
      } catch {
        // Ignore secondary fallback error
      }
      res.json({ results: [], source: 'fallback', reason: 'unavailable' });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/oembed', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: '有効なYouTube動画IDを指定してください。' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const oembedUrl = new URL('https://www.youtube.com/oembed');
      oembedUrl.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
      oembedUrl.searchParams.set('format', 'json');

      const response = await fetch(oembedUrl.toString(), { signal: controller.signal });
      if (!response.ok) {
        res.json({ found: false, videoId });
        return;
      }
      const data = (await response.json()) as Record<string, unknown>;
      res.json({
        found: true,
        videoId,
        title: typeof data.title === 'string' ? data.title : '',
        artist: typeof data.author_name === 'string' ? data.author_name : '',
        thumbnail: typeof data.thumbnail_url === 'string' ? safeHttpsUrl(data.thumbnail_url) : '',
      });
    } catch {
      res.json({ found: false, videoId });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/lyrics', async (req: Request, res: Response) => {
    const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    if (!title) {
      res.status(400).json({ error: '曲名を指定してください。', found: false });
      return;
    }

    const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
    const cached = getCache(lyricsCache, cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    try {
      const searchUrl = new URL('https://lrclib.net/api/search');
      searchUrl.searchParams.set('track_name', title);
      if (artist) {
        searchUrl.searchParams.set('artist_name', artist);
      }

      const response = await fetch(searchUrl.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'HibikiMusicPlayer/1.0',
        },
      });

      if (!response.ok) {
        res.json({ syncedLyrics: null, plainLyrics: null, found: false });
        return;
      }

      const items = (await response.json()) as unknown;
      if (!Array.isArray(items) || items.length === 0) {
        const notFound = { syncedLyrics: null, plainLyrics: null, found: false };
        setCache(lyricsCache, cacheKey, notFound, 5 * 60 * 1000);
        res.json(notFound);
        return;
      }

      const best =
        items.find(
          (it) =>
            it &&
            typeof it === 'object' &&
            typeof (it as Record<string, unknown>).syncedLyrics === 'string' &&
            (it as Record<string, unknown>).syncedLyrics
        ) || items[0];
      const bestObj = (best || {}) as Record<string, unknown>;
      const syncedLyrics = typeof bestObj.syncedLyrics === 'string' ? bestObj.syncedLyrics : null;
      const plainLyrics = typeof bestObj.plainLyrics === 'string' ? bestObj.plainLyrics : null;
      const payload = { syncedLyrics, plainLyrics, found: Boolean(syncedLyrics || plainLyrics) };
      setCache(lyricsCache, cacheKey, payload, 10 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({ syncedLyrics: null, plainLyrics: null, found: false });
    } finally {
      clearTimeout(timeout);
    }
  });

  router.get('/artwork', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const safeUrl = safeHttpsUrl(rawUrl);
    if (!safeUrl || safeUrl.length > 2048) {
      res.status(400).json({ error: '有効な画像URLを指定してください。' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(safeUrl);
    } catch {
      res.status(400).json({ error: '無効なURLです。' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    const allowedExact = new Set([
      'i.ytimg.com',
      'i1.ytimg.com',
      'i2.ytimg.com',
      'i3.ytimg.com',
      'i4.ytimg.com',
      'img.youtube.com',
      's.ytimg.com',
    ]);
    const allowedSuffix =
      (host.endsWith('.googleusercontent.com') && host.length > '.googleusercontent.com'.length) ||
      (host.endsWith('.ggpht.com') && host.length > '.ggpht.com'.length);

    if (parsed.username || parsed.password || (!allowedExact.has(host) && !allowedSuffix)) {
      res.status(403).json({ error: '許可されていない画像ホストです。' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': 'HibikiMusicPlayer/1.0',
          Accept: 'image/*',
        },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'アートワークを取得できませんでした。' });
        return;
      }
      const contentType = (upstream.headers.get('content-type') || 'image/jpeg').toLowerCase();
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: '画像以外のレスポンスです。' });
        return;
      }
      const arr = await upstream.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
        res.status(502).json({ error: 'アートワークサイズが不正です。' });
        return;
      }
      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(buf);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'アートワークの取得に失敗しました。' });
      }
    } finally {
      clearTimeout(timeout);
    }
  });

  return router;
}
