import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

interface SearchTrackResult {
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

interface TrackStreamInfo {
  found: boolean;
  videoId: string;
  durationSec: number;
  isLive: boolean;
  hasAudio: boolean;
  has144p: boolean;
  has360p: boolean;
  audioItag: string | null;
  audioLowItag: string | null;
  video144Itag: string | null;
  video360Itag: string | null;
  host?: string;
  recommended: SearchTrackResult[];
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<SearchTrackResult[]>>();
const lyricsCache = new Map<string, CacheEntry<{ syncedLyrics: string | null; plainLyrics: string | null; found: boolean }>>();
const trackInfoCache = new Map<string, CacheEntry<TrackStreamInfo>>();
const trackFormatUrlCache = new Map<
  string,
  CacheEntry<{ audio?: string; audiolow?: string; video144?: string; video360?: string; host: string }>
>();
const relatedCache = new Map<string, CacheEntry<SearchTrackResult[]>>();
const streamLocationCache = new Map<string, CacheEntry<{ url: string; host: string }>>();
const MAX_CACHE_ENTRIES = 120;

const INVIDIOUS_HOSTS = ['https://yt.omada.cafe'];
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
      .map((r) => (r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string' ? (r as Record<string, unknown>).text : ''))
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
      const col0 = (flexCols[0] as Record<string, unknown> | undefined)?.musicResponsiveListItemFlexColumnRenderer as
        | Record<string, unknown>
        | undefined;
      const col0Runs = Array.isArray((col0?.text as Record<string, unknown> | undefined)?.runs)
        ? ((col0?.text as Record<string, unknown>).runs as Array<Record<string, unknown>>)
        : [];
      const title = col0Runs
        .map((r) => (typeof r?.text === 'string' ? r.text : ''))
        .join('')
        .trim();

      if (!videoId) {
        const navWatch = (col0Runs[0]?.navigationEndpoint as Record<string, unknown> | undefined)?.watchEndpoint as
          | Record<string, unknown>
          | undefined;
        if (typeof navWatch?.videoId === 'string') {
          videoId = navWatch.videoId;
        }
      }

      // Skip entries explicitly marked as non-music UGC videos when music-only shelf includes them
      const musicVideoType = (
        ((col0Runs[0]?.navigationEndpoint as Record<string, unknown> | undefined)?.watchEndpoint as
          | Record<string, unknown>
          | undefined)?.watchEndpointMusicSupportedConfigs as Record<string, unknown> | undefined
      )?.watchEndpointMusicConfig as Record<string, unknown> | undefined;
      const vType = typeof musicVideoType?.musicVideoType === 'string' ? musicVideoType.musicVideoType : '';
      const isMusicAsset =
        !vType || vType === 'MUSIC_VIDEO_TYPE_ATV' || vType === 'MUSIC_VIDEO_TYPE_OMV';

      if (videoId && VIDEO_ID_REGEX.test(videoId) && !seen.has(videoId) && title && isMusicAsset) {
        seen.add(videoId);
        const col1 = (flexCols[1] as Record<string, unknown> | undefined)?.musicResponsiveListItemFlexColumnRenderer as
          | Record<string, unknown>
          | undefined;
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

        const thumbs =
          (((renderer.thumbnail as Record<string, unknown> | undefined)?.musicThumbnailRenderer as
            | Record<string, unknown>
            | undefined)?.thumbnail as Record<string, unknown> | undefined)?.thumbnails as
            | Array<Record<string, unknown>>
            | undefined;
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
    if (vr && typeof vr.videoId === 'string' && VIDEO_ID_REGEX.test(vr.videoId) && !seen.has(vr.videoId)) {
      seen.add(vr.videoId);
      const title = extractText(vr.title).trim();
      const artist = extractText(vr.ownerText || vr.shortBylineText).trim() || 'YouTube';
      const lengthStr = extractText(vr.lengthText).trim();
      const badges = Array.isArray(vr.badges) ? vr.badges : [];
      const badgeLive = badges.some((b) => {
        const meta = (b as Record<string, unknown>)?.metadataBadgeRenderer as Record<string, unknown> | undefined;
        return typeof meta?.style === 'string' && meta.style.includes('LIVE');
      });
      const { seconds, isLive } = badgeLive ? { seconds: 0, isLive: true } : parseDurationText(lengthStr);
      const thumbs = ((vr.thumbnail as Record<string, unknown> | undefined)?.thumbnails as Array<Record<string, unknown>> | undefined) || [];
      const rawThumb = thumbs.length > 0 ? String(thumbs[thumbs.length - 1].url || '') : `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;
      const thumbnail = safeHttpsUrl(rawThumb) || `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;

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

async function searchYouTubeMusicSongs(query: string, signal: AbortSignal): Promise<SearchTrackResult[]> {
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

async function fetchTrackInfoFromInvidious(videoId: string): Promise<TrackStreamInfo> {
  const cached = getCache(trackInfoCache, videoId);
  if (cached) return cached;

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
        const formatStreams = Array.isArray(data.formatStreams)
          ? (data.formatStreams as Array<Record<string, unknown>>)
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

        const video144Fmt =
          findFormat(adaptiveFormats, (f) => String(f.itag) === '160') ||
          findFormat(
            adaptiveFormats,
            (f) => String(f.qualityLabel || '').includes('144p') && String(f.type || '').startsWith('video/mp4')
          ) ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '394') ||
          findFormat(adaptiveFormats, (f) => String(f.qualityLabel || '').includes('144p'));

        const video360Fmt =
          findFormat(formatStreams, (f) => String(f.itag) === '18') ||
          findFormat(adaptiveFormats, (f) => String(f.itag) === '134') ||
          findFormat(formatStreams, (f) => String(f.type || '').startsWith('video/mp4'));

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

          const recAuthor = typeof rec.author === 'string' && rec.author.trim() ? rec.author.trim() : 'YouTube Music';
          const thumbs = Array.isArray(rec.videoThumbnails) ? (rec.videoThumbnails as Array<Record<string, unknown>>) : [];
          const rawThumb = thumbs.length > 0 ? String(thumbs[0]?.url || '') : '';
          const thumbnail = safeHttpsUrl(rawThumb) || `https://i.ytimg.com/vi/${recId}/hqdefault.jpg`;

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
            video144: video144Fmt?.url,
            video360: video360Fmt?.url,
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
          has144p: Boolean(video144Fmt) && !isLive,
          has360p: Boolean(video360Fmt) && !isLive,
          audioItag: audioFmt?.itag || null,
          audioLowItag: audioLowFmt?.itag || null,
          video144Itag: video144Fmt?.itag || null,
          video360Itag: video360Fmt?.itag || null,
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
    has144p: false,
    has360p: false,
    audioItag: null,
    audioLowItag: null,
    video144Itag: null,
    video360Itag: null,
    recommended: [],
  };
}

function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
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

  router.get('/stream', async (req: Request, res: Response) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const kind = typeof req.query.kind === 'string' ? req.query.kind : 'audio';
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: '有効なYouTube動画IDを指定してください。' });
      return;
    }

    const info = await fetchTrackInfoFromInvidious(videoId);
    if (info.isLive) {
      res.status(422).json({ error: 'ライブ配信のダイレクトストリームは非対応です。' });
      return;
    }

    let itag: string | null = null;
    if (kind === 'video144') {
      itag = info.video144Itag || '160';
    } else if (kind === 'video360') {
      itag = info.video360Itag || '18';
    } else if (kind === 'audiolow') {
      itag = info.audioLowItag || info.audioItag || '140';
    } else {
      itag = info.audioItag || '140';
    }

    const hosts = info.host
      ? [info.host, ...getOrderedInvidiousHosts().filter((h) => h !== info.host)]
      : getOrderedInvidiousHosts();

    const formatUrls = getCache(trackFormatUrlCache, videoId);
    const rawFormatUrl =
      kind === 'video144'
        ? formatUrls?.video144
        : kind === 'video360'
          ? formatUrls?.video360
          : kind === 'audiolow'
            ? formatUrls?.audiolow || formatUrls?.audio
            : formatUrls?.audio;

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const streamCacheKey = `${videoId}::${kind}::${itag}`;
    const cachedLoc = getCache(streamLocationCache, streamCacheKey);

    const candidateTargets: Array<{ url: string; host: string; fromCache: boolean }> = [];
    if (cachedLoc) {
      candidateTargets.push({ url: cachedLoc.url, host: cachedLoc.host, fromCache: true });
    }
    if (rawFormatUrl) {
      try {
        const parsedFmt = new URL(rawFormatUrl);
        for (const host of hosts) {
          candidateTargets.push({
            url: `${host}${parsedFmt.pathname}${parsedFmt.search}`,
            host,
            fromCache: false,
          });
          if (parsedFmt.pathname === '/videoplayback') {
            candidateTargets.push({
              url: `${host}/companion/videoplayback${parsedFmt.search}`,
              host,
              fromCache: false,
            });
          }
        }
      } catch {
        // Ignore invalid format URL
      }
    }
    for (const host of hosts) {
      candidateTargets.push({
        url: `${host}/latest_version?id=${encodeURIComponent(videoId)}&itag=${encodeURIComponent(itag)}&local=true`,
        host,
        fromCache: false,
      });
    }

    for (const target of candidateTargets) {
      const controller = new AbortController();
      const connectTimeout = setTimeout(() => controller.abort(), 6500);
      const onClientClose = () => controller.abort();
      req.on('close', onClientClose);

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
            streamLocationCache.delete(streamCacheKey);
          }
          if (upstream.status === 403 || upstream.status === 404 || upstream.status === 410) {
            trackFormatUrlCache.delete(videoId);
            trackInfoCache.delete(videoId);
          }
          await upstream.body?.cancel().catch(() => {});
          req.off('close', onClientClose);
          continue;
        }

        preferredInvidiousHost = target.host;
        if (upstream.url && upstream.url.startsWith('https://')) {
          setCache(
            streamLocationCache,
            streamCacheKey,
            { url: upstream.url, host: target.host },
            20 * 60 * 1000
          );
        }

        const contentType =
          upstream.headers.get('content-type') ||
          (kind.startsWith('video') ? 'video/mp4' : 'audio/mp4');
        const contentLength = upstream.headers.get('content-length');
        const contentRange = upstream.headers.get('content-range');
        const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        res.setHeader('Accept-Ranges', acceptRanges);
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        if (contentRange) res.setHeader('Content-Range', contentRange);

        if (req.method === 'HEAD' || !upstream.body) {
          req.off('close', onClientClose);
          res.end();
          return;
        }

        const reader = upstream.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                res.end();
                break;
              }
              if (value && !res.writableEnded) {
                const ok = res.write(Buffer.from(value));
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
            req.off('close', onClientClose);
          }
        };
        void pump();
        return;
      } catch {
        clearTimeout(connectTimeout);
        req.off('close', onClientClose);
      }
    }

    if (!res.headersSent) {
      res.status(502).json({ error: '音声・映像ストリームを取得できませんでした。' });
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
      // Primary: YouTube Music Songs-only search (avoids normal YouTube videos)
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
      res.json({ results: [], source: 'fallback', reason: 'no_parse' });
    } catch {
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
        items.find((it) => it && typeof it === 'object' && typeof (it as Record<string, unknown>).syncedLyrics === 'string' && (it as Record<string, unknown>).syncedLyrics) ||
        items[0];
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

  const EDUCATION_SHEET_ID = '1dily2wiik92TAyK3zyIsu8TDuyYNoF20IM1iMk_X-pg';
  const EDUCATION_SHEET_NAME = 'Youtube-education-parameter';
  let educationCache: { parameterText: string; cachedAt: number } | null = null;

  router.get('/education-params', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    if (!forceRefresh && educationCache && now - educationCache.cachedAt < 30 * 60 * 1000) {
      res.json({ parameterText: educationCache.parameterText, cachedAt: educationCache.cachedAt, cached: true });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    try {
      const sheetUrl = new URL(`https://docs.google.com/spreadsheets/d/${EDUCATION_SHEET_ID}/gviz/tq`);
      sheetUrl.searchParams.set('tqx', 'out:json');
      sheetUrl.searchParams.set('sheet', EDUCATION_SHEET_NAME);
      sheetUrl.searchParams.set('range', 'A1:A2');
      sheetUrl.searchParams.set('headers', '0');

      const response = await fetch(sheetUrl.toString(), {
        signal: controller.signal,
        headers: { Accept: 'text/plain' },
      });

      if (!response.ok) {
        res.status(502).json({ error: `Spreadsheet取得エラー (${response.status})`, parameterText: null });
        return;
      }

      const rawText = await response.text();
      const marker = 'google.visualization.Query.setResponse(';
      const start = rawText.indexOf(marker);
      const end = rawText.lastIndexOf(');');
      if (start < 0 || end <= start) {
        res.status(502).json({ error: 'Spreadsheetのレスポンス形式が不正です。', parameterText: null });
        return;
      }

      const parsed = JSON.parse(rawText.slice(start + marker.length, end)) as {
        status?: string;
        table?: { rows?: Array<{ c?: Array<{ v?: unknown } | null> }> };
      };

      const parameterText = parsed?.table?.rows?.[0]?.c?.[0]?.v;
      if (parsed?.status === 'error' || typeof parameterText !== 'string' || !parameterText.trim()) {
        res.status(502).json({ error: 'Educationパラメータを取得できませんでした。', parameterText: null });
        return;
      }

      educationCache = { parameterText, cachedAt: now };
      res.json({ parameterText, cachedAt: now, cached: false });
    } catch {
      res.status(502).json({ error: 'Spreadsheetへの接続に失敗しました。', parameterText: null });
    } finally {
      clearTimeout(timeout);
    }
  });

  return router;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', createApiRouter());

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hibiki server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
