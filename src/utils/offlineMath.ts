export const ALLOWED_ARTWORK_HOSTS = [
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'img.youtube.com',
  's.ytimg.com',
] as const;

export const ALLOWED_ARTWORK_SUFFIXES = ['.googleusercontent.com', '.ggpht.com'] as const;

/**
 * Validates that a remote artwork URL is an HTTPS URL pointing to a known
 * YouTube / Google artwork CDN (no private IPs, credentials, or arbitrary SSRF hosts).
 */
export function validateArtworkProxyUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':')) {
    return null;
  }
  const exactAllowed = (ALLOWED_ARTWORK_HOSTS as readonly string[]).includes(host);
  const suffixAllowed = ALLOWED_ARTWORK_SUFFIXES.some(
    (suffix) => host.endsWith(suffix) && host.length > suffix.length
  );
  if (!exactAllowed && !suffixAllowed) return null;
  return parsed.toString();
}

/**
 * Resolves a track/playlist artwork URL into a fetchable same-origin URL
 * (preserving local /src/... paths and wrapping external HTTPS URLs via /api/artwork).
 */
export function resolveArtworkFetchUrl(src: string | undefined | null): string | null {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return null;
  if (trimmed.startsWith('/')) return trimmed;
  const safeExternal = validateArtworkProxyUrl(trimmed);
  if (!safeExternal) return null;
  return `/api/artwork?url=${encodeURIComponent(safeExternal)}`;
}

export interface ByteRangeSpec {
  start: number;
  end: number;
}

/**
 * Generates inclusive byte ranges [start..end] from initialStart up to totalLength - 1.
 */
export function buildChunkDownloadRanges(
  totalLength: number,
  chunkSize: number,
  initialStart = 0
): ByteRangeSpec[] {
  if (!Number.isFinite(totalLength) || totalLength <= 0) return [];
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) return [];
  const safeStart = Math.max(0, Math.floor(initialStart));
  if (safeStart >= totalLength) return [];

  const ranges: ByteRangeSpec[] = [];
  let cursor = safeStart;
  while (cursor < totalLength) {
    const end = Math.min(totalLength - 1, cursor + Math.floor(chunkSize) - 1);
    ranges.push({ start: cursor, end });
    cursor = end + 1;
  }
  return ranges;
}

export function computeDownloadProgress(completed: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  if (!Number.isFinite(completed) || completed <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((completed / total) * 100)));
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Given track videoIds belonging to a playlist being removed from offline storage
 * and all remaining offline playlists' track videoId lists, returns only the videoIds
 * that are no longer referenced by any remaining offline playlist.
 */
export function computeUnreferencedVideoIds(
  candidateVideoIds: readonly string[],
  remainingPlaylistsVideoIds: readonly (readonly string[])[]
): string[] {
  const stillNeeded = new Set<string>();
  for (const list of remainingPlaylistsVideoIds) {
    for (const vid of list) {
      if (vid) stillNeeded.add(vid);
    }
  }
  const toDelete: string[] = [];
  const seen = new Set<string>();
  for (const vid of candidateVideoIds) {
    if (!vid || seen.has(vid)) continue;
    seen.add(vid);
    if (!stillNeeded.has(vid)) {
      toDelete.push(vid);
    }
  }
  return toDelete;
}

/**
 * Returns unique, non-live tracks whose videoId is not yet stored in cachedVideoIds.
 */
export function getMissingOfflineTracks<T extends { videoId: string; isLive?: boolean }>(
  tracks: readonly T[],
  cachedVideoIds: ReadonlySet<string>
): T[] {
  const missing: T[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    if (!t.videoId || t.isLive || seen.has(t.videoId) || cachedVideoIds.has(t.videoId)) continue;
    seen.add(t.videoId);
    missing.push(t);
  }
  return missing;
}

