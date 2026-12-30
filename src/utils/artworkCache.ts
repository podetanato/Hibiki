import { useEffect, useState } from 'react';
import { resolveArtworkFetchUrl } from './offlineMath';

export const ARTWORK_CACHE_NAME = 'hibiki-artwork-v1';

const objectUrlCache = new Map<string, string>();
const inFlightWarmups = new Map<string, Promise<string | null>>();

function canUseCacheStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.caches !== 'undefined';
}

function buildCanonicalArtworkKey(src: string): string {
  // Always use a same-origin absolute URL key for CacheStorage consistency across routes
  if (typeof window === 'undefined') return src;
  const resolved = resolveArtworkFetchUrl(src) || src;
  if (resolved.startsWith('/')) {
    return new URL(resolved, window.location.origin).toString();
  }
  return new URL(`/__hibiki_artwork__?src=${encodeURIComponent(src)}`, window.location.origin).toString();
}

function responseToObjectUrl(key: string, res: Response): Promise<string | null> {
  return res
    .blob()
    .then((blob) => {
      if (!blob || blob.size === 0) return null;
      const existing = objectUrlCache.get(key);
      if (existing) return existing;
      const objUrl = URL.createObjectURL(blob);
      objectUrlCache.set(key, objUrl);
      return objUrl;
    })
    .catch(() => null);
}

/**
 * Looks up a cached artwork ObjectURL strictly from memory or CacheStorage (zero network).
 */
export async function getCachedArtworkUrl(src?: string | null): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('blob:') || src.startsWith('data:')) return src;

  const cacheKey = buildCanonicalArtworkKey(src);
  const mem = objectUrlCache.get(cacheKey);
  if (mem) return mem;

  if (!canUseCacheStorage()) return null;
  try {
    const cache = await window.caches.open(ARTWORK_CACHE_NAME);
    const match = await cache.match(cacheKey);
    if (!match) return null;
    return await responseToObjectUrl(cacheKey, match);
  } catch {
    return null;
  }
}

/**
 * Returns a cached artwork ObjectURL if present; otherwise fetches via same-origin path
 * or /api/artwork proxy when online, persists into CacheStorage (`hibiki-artwork-v1`),
 * and returns the ObjectURL. Safe for canvas pixel extraction & offline rendering.
 */
export async function warmArtworkCache(src?: string | null): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('blob:') || src.startsWith('data:')) return src;

  const cacheKey = buildCanonicalArtworkKey(src);
  const mem = objectUrlCache.get(cacheKey);
  if (mem) return mem;

  const existingFlight = inFlightWarmups.get(cacheKey);
  if (existingFlight) return existingFlight;

  const task = (async (): Promise<string | null> => {
    const cached = await getCachedArtworkUrl(src);
    if (cached) return cached;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    const fetchUrl = resolveArtworkFetchUrl(src);
    if (!fetchUrl) return null;

    try {
      const res = await fetch(fetchUrl, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/')) {
        return null;
      }

      if (canUseCacheStorage()) {
        try {
          const cache = await window.caches.open(ARTWORK_CACHE_NAME);
          await cache.put(cacheKey, res.clone());
        } catch {
          // Ignore quota errors on artwork cache put
        }
      }

      return await responseToObjectUrl(cacheKey, res);
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightWarmups.delete(cacheKey);
  });

  inFlightWarmups.set(cacheKey, task);
  return task;
}

export async function clearArtworkCache(): Promise<void> {
  for (const objUrl of objectUrlCache.values()) {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // ignore
    }
  }
  objectUrlCache.clear();
  if (canUseCacheStorage()) {
    try {
      await window.caches.delete(ARTWORK_CACHE_NAME);
    } catch {
      // ignore
    }
  }
}

export async function getArtworkCacheCount(): Promise<number> {
  if (!canUseCacheStorage()) return 0;
  try {
    const cache = await window.caches.open(ARTWORK_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

/**
 * React hook returning a locally-cached ObjectURL for any jacket artwork when available
 * (auto-warming CacheStorage on first display while online, falling back smoothly).
 */
export function useCachedArtworkSrc(src?: string): string | undefined {
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() => {
    if (!src) return undefined;
    if (src.startsWith('blob:') || src.startsWith('data:')) return src;
    const key = buildCanonicalArtworkKey(src);
    return objectUrlCache.get(key) || src;
  });

  useEffect(() => {
    if (!src) {
      setResolvedSrc(undefined);
      return;
    }
    if (src.startsWith('blob:') || src.startsWith('data:')) {
      setResolvedSrc(src);
      return;
    }

    const key = buildCanonicalArtworkKey(src);
    const immediate = objectUrlCache.get(key);
    if (immediate) {
      setResolvedSrc(immediate);
      return;
    }

    setResolvedSrc(src);
    let cancelled = false;

    void getCachedArtworkUrl(src).then((cachedUrl) => {
      if (cancelled) return;
      if (cachedUrl) {
        setResolvedSrc(cachedUrl);
        return;
      }
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void warmArtworkCache(src).then((warmed) => {
          if (!cancelled && warmed) {
            setResolvedSrc(warmed);
          }
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return resolvedSrc;
}
