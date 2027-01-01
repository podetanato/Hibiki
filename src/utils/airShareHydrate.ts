import type { Track } from '../types/music';
import { defaultYtThumb, isPlaceholderTrack } from './airShare';

/**
 * Resolves metadata for a videoId-only Air share track using existing backend endpoints:
 * - /api/oembed for fast title, artist (channel), and thumbnail
 * - /api/track-info for durationSec and live status
 */
export async function hydrateSingleTrack(
  track: Track,
  signal?: AbortSignal
): Promise<Track> {
  const videoId = track.videoId;
  let title = isPlaceholderTrack(track) ? `トラック (${videoId})` : track.title;
  let artist = isPlaceholderTrack(track) ? '不明なアーティスト' : track.artist;
  let thumbnail = track.thumbnail || defaultYtThumb(videoId);
  let durationSec = track.durationSec || 0;
  let isLive = track.isLive;

  const oembedPromise = fetch(`/api/oembed?videoId=${encodeURIComponent(videoId)}`, { signal })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as {
        found?: boolean;
        title?: string;
        artist?: string;
        thumbnail?: string;
      };
      if (data.found) {
        if (data.title) title = data.title;
        if (data.artist) artist = data.artist;
        if (data.thumbnail) thumbnail = data.thumbnail;
      }
    })
    .catch(() => {});

  const infoPromise = fetch(`/api/track-info?videoId=${encodeURIComponent(videoId)}`, { signal })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as {
        found?: boolean;
        durationSec?: number;
        isLive?: boolean;
      };
      if (data.found) {
        if (typeof data.durationSec === 'number' && data.durationSec > 0) {
          durationSec = Math.round(data.durationSec);
        }
        if (typeof data.isLive === 'boolean') {
          isLive = data.isLive || undefined;
        }
      }
    })
    .catch(() => {});

  await Promise.all([oembedPromise, infoPromise]);

  return {
    ...track,
    title,
    artist,
    thumbnail,
    durationSec,
    isLive,
  };
}

/**
 * Hydrates an array of tracks with bounded concurrency, calling `onTrackResolved`
 * as each track finishes so the UI updates progressively.
 */
export async function hydrateAirShareTracks(
  tracks: Track[],
  onTrackResolved: (resolved: Track) => void,
  options: { concurrency?: number; signal?: AbortSignal } = {}
): Promise<void> {
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 8));
  const pending = tracks.filter((t) => isPlaceholderTrack(t));
  if (pending.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      if (options.signal?.aborted) return;
      const current = pending[cursor++];
      if (!current) continue;
      const resolved = await hydrateSingleTrack(current, options.signal);
      if (options.signal?.aborted) return;
      onTrackResolved(resolved);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
}
