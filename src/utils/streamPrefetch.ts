const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PREFETCH_TTL_MS = 5 * 60 * 1000;
const MAX_PREFETCH_KEYS = 40;

const prefetchedKeys = new Map<string, number>();
const activeControllers = new Map<string, AbortController>();

function readLowQualityPreference(): boolean {
  try {
    return window.localStorage.getItem('hibiki_low_quality') === 'true';
  } catch {
    return false;
  }
}

export function prefetchStream(videoId: string, explicitLowQuality?: boolean): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) return Promise.resolve();

  const isLowQuality = explicitLowQuality ?? readLowQualityPreference();
  const kind = isLowQuality ? 'audiolow' : 'audio';
  const key = `${videoId}::${kind}`;
  const now = Date.now();
  const lastTs = prefetchedKeys.get(key) || 0;
  if (now - lastTs < PREFETCH_TTL_MS) return Promise.resolve();

  prefetchedKeys.set(key, now);
  if (prefetchedKeys.size > MAX_PREFETCH_KEYS) {
    const oldest = prefetchedKeys.keys().next().value;
    if (oldest !== undefined) prefetchedKeys.delete(oldest);
  }

  const controller = new AbortController();
  activeControllers.set(videoId, controller);

  return fetch(`/api/warmup?videoId=${encodeURIComponent(videoId)}&kind=${kind}`, {
    priority: 'low',
    signal: controller.signal,
  } as RequestInit)
    .then(() => {})
    .catch((err: unknown) => {
      if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
        prefetchedKeys.delete(key);
        return;
      }
      prefetchedKeys.delete(key);
    })
    .finally(() => {
      if (activeControllers.get(videoId) === controller) {
        activeControllers.delete(videoId);
      }
    });
}

export function cancelBackgroundPrefetches(keepVideoId?: string): void {
  for (const [vid, controller] of activeControllers.entries()) {
    if (keepVideoId && vid === keepVideoId) continue;
    controller.abort();
    activeControllers.delete(vid);
  }
}

export function isLowQualityDataSaverActive(): boolean {
  if (typeof window === 'undefined') return false;
  return readLowQualityPreference();
}
