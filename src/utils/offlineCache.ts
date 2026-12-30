import { useEffect, useState } from 'react';
import type { LyricsResult, Playlist, Track } from '../types/music';
import { clearArtworkCache, warmArtworkCache } from './artworkCache';
import {
  buildChunkDownloadRanges,
  computeUnreferencedVideoIds,
  getMissingOfflineTracks,
} from './offlineMath';

const DB_NAME = 'hibiki-offline-db';
const DB_VERSION = 1;
const STORE_AUDIO = 'audio_48k';
const STORE_PLAYLISTS = 'playlists';
const STORE_LYRICS = 'lyrics';

const DOWNLOAD_CHUNK_SIZE = 512 * 1024; // 512 KB per bounded /api/chunk request

export interface OfflineAudioRecord {
  videoId: string;
  blob: Blob;
  totalBytes: number;
  contentType: string;
  downloadedAt: number;
  kind: 'audiolow';
}

export interface OfflinePlaylistRecord {
  playlistId: string;
  title: string;
  trackVideoIds: string[];
  artworkUrls: string[];
  totalAudioBytes: number;
  downloadedAt: number;
}

export interface PlaylistDownloadProgress {
  playlistId: string;
  completedTracks: number;
  totalTracks: number;
  currentTrackTitle: string;
  bytesDownloaded: number;
}

export interface OfflineCacheSnapshot {
  initialized: boolean;
  cachedPlaylists: Record<string, OfflinePlaylistRecord>;
  cachedVideoIds: Set<string>;
  totalAudioBytes: number;
  activeDownload: PlaylistDownloadProgress | null;
}

const listeners = new Set<() => void>();
const activeDownloadControllers = new Map<string, AbortController>();

let state: OfflineCacheSnapshot = {
  initialized: false,
  cachedPlaylists: {},
  cachedVideoIds: new Set<string>(),
  totalAudioBytes: 0,
  activeDownload: null,
};

let dbPromise: Promise<IDBDatabase | null> | null = null;
let initStarted = false;

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<OfflineCacheSnapshot>): void {
  state = { ...state, ...patch };
  emitChange();
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_AUDIO)) {
          db.createObjectStore(STORE_AUDIO, { keyPath: 'videoId' });
        }
        if (!db.objectStoreNames.contains(STORE_PLAYLISTS)) {
          db.createObjectStore(STORE_PLAYLISTS, { keyPath: 'playlistId' });
        }
        if (!db.objectStoreNames.contains(STORE_LYRICS)) {
          db.createObjectStore(STORE_LYRICS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB error'));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB tx error'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB tx aborted'));
  });
}

export async function refreshOfflineIndex(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    setState({ initialized: true });
    return;
  }
  try {
    const tx = db.transaction([STORE_PLAYLISTS, STORE_AUDIO], 'readonly');
    const playlists = (await idbReq(
      tx.objectStore(STORE_PLAYLISTS).getAll()
    )) as OfflinePlaylistRecord[];
    const audioRecords = (await idbReq(
      tx.objectStore(STORE_AUDIO).getAll()
    )) as OfflineAudioRecord[];

    const cachedPlaylists: Record<string, OfflinePlaylistRecord> = {};
    for (const pl of playlists) {
      if (pl && pl.playlistId) {
        cachedPlaylists[pl.playlistId] = pl;
      }
    }

    const cachedVideoIds = new Set<string>();
    let totalAudioBytes = 0;
    for (const rec of audioRecords) {
      if (rec && rec.videoId && rec.totalBytes > 0) {
        cachedVideoIds.add(rec.videoId);
        totalAudioBytes += rec.totalBytes;
      }
    }

    setState({
      initialized: true,
      cachedPlaylists,
      cachedVideoIds,
      totalAudioBytes,
    });
  } catch {
    setState({ initialized: true });
  }
}

export function ensureOfflineIndexLoaded(): void {
  if (initStarted) return;
  initStarted = true;
  void refreshOfflineIndex();
}

export function getOfflineCacheSnapshot(): OfflineCacheSnapshot {
  ensureOfflineIndexLoaded();
  return state;
}

export function subscribeOfflineCache(listener: () => void): () => void {
  ensureOfflineIndexLoaded();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOfflineCacheState(): OfflineCacheSnapshot {
  const [snap, setSnap] = useState<OfflineCacheSnapshot>(() => getOfflineCacheSnapshot());
  useEffect(() => {
    setSnap(getOfflineCacheSnapshot());
    return subscribeOfflineCache(() => {
      setSnap(getOfflineCacheSnapshot());
    });
  }, []);
  return snap;
}

export function hasOfflineAudio(videoId: string): boolean {
  if (!videoId) return false;
  return state.cachedVideoIds.has(videoId);
}

export async function getOfflineAudioRecord(videoId: string): Promise<OfflineAudioRecord | null> {
  if (!videoId) return null;
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    const rec = (await idbReq(tx.objectStore(STORE_AUDIO).get(videoId))) as
      | OfflineAudioRecord
      | undefined;
    if (!rec || !rec.blob || rec.blob.size === 0) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function readOfflineAudioRange(
  videoId: string,
  start: number,
  endInclusive: number
): Promise<{ bytes: Uint8Array; contentType: string; totalLength: number } | null> {
  const rec = await getOfflineAudioRecord(videoId);
  if (!rec) return null;
  const totalLength = rec.blob.size;
  if (totalLength <= 0 || start >= totalLength) return null;
  const safeStart = Math.max(0, Math.floor(start));
  const safeEndExclusive = Math.min(totalLength, Math.max(safeStart, Math.floor(endInclusive) + 1));
  const slice = rec.blob.slice(safeStart, safeEndExclusive);
  const arr = await slice.arrayBuffer();
  return {
    bytes: new Uint8Array(arr),
    contentType: rec.contentType || 'audio/mp4',
    totalLength,
  };
}

function buildLyricsKey(title: string, artist: string): string {
  return `${artist.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

export async function saveCachedLyrics(
  title: string,
  artist: string,
  result: LyricsResult
): Promise<void> {
  if (!title.trim()) return;
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_LYRICS, 'readwrite');
    tx.objectStore(STORE_LYRICS).put({
      key: buildLyricsKey(title, artist),
      result,
      cachedAt: Date.now(),
    });
    await idbTxDone(tx);
  } catch {
    // Non-fatal
  }
}

export async function getCachedLyrics(
  title: string,
  artist: string
): Promise<LyricsResult | null> {
  if (!title.trim()) return null;
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    const tx = db.transaction(STORE_LYRICS, 'readonly');
    const rec = (await idbReq(tx.objectStore(STORE_LYRICS).get(buildLyricsKey(title, artist)))) as
      | { key: string; result: LyricsResult }
      | undefined;
    return rec?.result || null;
  } catch {
    return null;
  }
}

async function fetchFullAudio48kBlob(
  videoId: string,
  signal: AbortSignal,
  onProgressBytes?: (bytesSoFar: number) => void
): Promise<{ blob: Blob; contentType: string; totalBytes: number }> {
  const firstEnd = DOWNLOAD_CHUNK_SIZE - 1;
  const res0 = await fetch(
    `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=audiolow&start=0&end=${firstEnd}`,
    { signal }
  );
  if (!res0.ok) {
    throw new Error(`48k音声の取得に失敗しました (${res0.status})`);
  }

  const contentType = res0.headers.get('content-type') || 'audio/mp4';
  const totalHeader = Number(res0.headers.get('x-hibiki-total-length') || '0');
  const buf0 = new Uint8Array(await res0.arrayBuffer());
  if (buf0.length === 0) {
    throw new Error('48k音声データが空でした');
  }

  const parts: Uint8Array[] = [buf0];
  let received = buf0.length;
  onProgressBytes?.(received);

  const totalLength =
    Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : received;

  if (totalLength > received) {
    const remainingRanges = buildChunkDownloadRanges(totalLength, DOWNLOAD_CHUNK_SIZE, received);
    for (const range of remainingRanges) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const resN = await fetch(
        `/api/chunk?videoId=${encodeURIComponent(videoId)}&kind=audiolow&start=${range.start}&end=${range.end}`,
        { signal }
      );
      if (!resN.ok) {
        throw new Error(`48k音声チャンク取得に失敗しました (${resN.status})`);
      }
      const bufN = new Uint8Array(await resN.arrayBuffer());
      if (bufN.length === 0) break;
      parts.push(bufN);
      received += bufN.length;
      onProgressBytes?.(received);
    }
  }

  const arrayParts = parts.map(
    (p) => p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength) as ArrayBuffer
  );
  const blob = new Blob(arrayParts, { type: contentType });
  return {
    blob,
    contentType,
    totalBytes: blob.size,
  };
}

export function cancelPlaylistDownload(playlistId: string): void {
  const controller = activeDownloadControllers.get(playlistId);
  if (controller) {
    controller.abort();
    activeDownloadControllers.delete(playlistId);
  }
  if (state.activeDownload?.playlistId === playlistId) {
    setState({ activeDownload: null });
  }
}

export async function downloadPlaylistOffline(
  playlist: Playlist,
  tracks: Track[]
): Promise<{
  ok: boolean;
  savedTracks: number;
  newlyDownloadedTracks: number;
  skippedTracks: number;
  cancelled?: boolean;
  error?: string;
}> {
  const db = await openOfflineDb();
  if (!db) {
    return {
      ok: false,
      savedTracks: 0,
      newlyDownloadedTracks: 0,
      skippedTracks: tracks.length,
      error: 'IndexedDBが利用できません。',
    };
  }

  if (state.activeDownload) {
    cancelPlaylistDownload(state.activeDownload.playlistId);
  }

  const downloadable: Track[] = [];
  const seenVid = new Set<string>();
  for (const t of tracks) {
    if (!t.videoId || t.isLive || seenVid.has(t.videoId)) continue;
    seenVid.add(t.videoId);
    downloadable.push(t);
  }

  if (downloadable.length === 0) {
    return {
      ok: false,
      savedTracks: 0,
      newlyDownloadedTracks: 0,
      skippedTracks: tracks.length,
      error: 'ダウンロード可能な楽曲がありません。',
    };
  }

  const missingTracks = getMissingOfflineTracks(downloadable, state.cachedVideoIds);
  const progressTotal = missingTracks.length > 0 ? missingTracks.length : downloadable.length;
  const firstProgressTrack = missingTracks[0] || downloadable[0];

  const controller = new AbortController();
  activeDownloadControllers.set(playlist.id, controller);

  let cumulativeBytes = 0;
  let savedCount = 0;
  let newlyDownloadedCount = 0;
  let processedForProgress = 0;
  const savedVideoIds: string[] = [];
  const artworkUrls: string[] = [];
  let totalPlaylistAudioBytes = 0;

  setState({
    activeDownload: {
      playlistId: playlist.id,
      completedTracks: 0,
      totalTracks: progressTotal,
      currentTrackTitle: firstProgressTrack.title,
      bytesDownloaded: 0,
    },
  });

  try {
    if (playlist.cover) {
      artworkUrls.push(playlist.cover);
      await warmArtworkCache(playlist.cover);
    }

    for (let i = 0; i < downloadable.length; i += 1) {
      if (controller.signal.aborted) {
        return {
          ok: false,
          savedTracks: savedCount,
          newlyDownloadedTracks: newlyDownloadedCount,
          skippedTracks: downloadable.length - savedCount,
          cancelled: true,
        };
      }
      const track = downloadable[i];

      // Warm artwork cache in parallel with 48k audio download
      const artPromise = track.thumbnail
        ? (artworkUrls.push(track.thumbnail), warmArtworkCache(track.thumbnail))
        : Promise.resolve(null);

      // Warm lyrics quietly in background (non-fatal)
      const lyricsPromise = (async () => {
        try {
          const cachedLyr = await getCachedLyrics(track.title, track.artist);
          if (cachedLyr) return;
          const lyrRes = await fetch(
            `/api/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`,
            { signal: controller.signal }
          );
          if (lyrRes.ok) {
            const data = (await lyrRes.json()) as LyricsResult;
            await saveCachedLyrics(track.title, track.artist, data);
          }
        } catch {
          // Lyrics optional
        }
      })();

      const existing = await getOfflineAudioRecord(track.videoId);
      if (existing) {
        totalPlaylistAudioBytes += existing.totalBytes;
        savedVideoIds.push(track.videoId);
        savedCount += 1;
        if (missingTracks.length === 0) {
          processedForProgress += 1;
        }
      } else {
        setState({
          activeDownload: {
            playlistId: playlist.id,
            completedTracks: processedForProgress,
            totalTracks: progressTotal,
            currentTrackTitle: track.title,
            bytesDownloaded: cumulativeBytes,
          },
        });

        const downloaded = await fetchFullAudio48kBlob(
          track.videoId,
          controller.signal,
          (partialBytes) => {
            setState({
              activeDownload: {
                playlistId: playlist.id,
                completedTracks: processedForProgress,
                totalTracks: progressTotal,
                currentTrackTitle: track.title,
                bytesDownloaded: cumulativeBytes + partialBytes,
              },
            });
          }
        );

        const tx = db.transaction(STORE_AUDIO, 'readwrite');
        const audioRec: OfflineAudioRecord = {
          videoId: track.videoId,
          blob: downloaded.blob,
          totalBytes: downloaded.totalBytes,
          contentType: downloaded.contentType,
          downloadedAt: Date.now(),
          kind: 'audiolow',
        };
        tx.objectStore(STORE_AUDIO).put(audioRec);
        await idbTxDone(tx);

        cumulativeBytes += downloaded.totalBytes;
        totalPlaylistAudioBytes += downloaded.totalBytes;
        savedVideoIds.push(track.videoId);
        savedCount += 1;
        newlyDownloadedCount += 1;
        processedForProgress += 1;
      }

      await Promise.all([artPromise, lyricsPromise]);
    }

    const plRecord: OfflinePlaylistRecord = {
      playlistId: playlist.id,
      title: playlist.title,
      trackVideoIds: savedVideoIds,
      artworkUrls: Array.from(new Set(artworkUrls)),
      totalAudioBytes: totalPlaylistAudioBytes,
      downloadedAt: Date.now(),
    };
    const plTx = db.transaction(STORE_PLAYLISTS, 'readwrite');
    plTx.objectStore(STORE_PLAYLISTS).put(plRecord);
    await idbTxDone(plTx);

    await refreshOfflineIndex();
    return {
      ok: true,
      savedTracks: savedCount,
      newlyDownloadedTracks: newlyDownloadedCount,
      skippedTracks: tracks.length - downloadable.length,
    };
  } catch (err: unknown) {
    if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
      await refreshOfflineIndex();
      return {
        ok: false,
        savedTracks: savedCount,
        newlyDownloadedTracks: newlyDownloadedCount,
        skippedTracks: downloadable.length - savedCount,
        cancelled: true,
      };
    }
    const msg =
      err instanceof Error ? err.message : 'オフラインキャッシュの保存に失敗しました。';
    await refreshOfflineIndex();
    return {
      ok: false,
      savedTracks: savedCount,
      newlyDownloadedTracks: newlyDownloadedCount,
      skippedTracks: downloadable.length - savedCount,
      error: msg,
    };
  } finally {
    if (activeDownloadControllers.get(playlist.id) === controller) {
      activeDownloadControllers.delete(playlist.id);
    }
    if (state.activeDownload?.playlistId === playlist.id) {
      setState({ activeDownload: null });
    }
  }
}

export async function removePlaylistOffline(playlistId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const readTx = db.transaction(STORE_PLAYLISTS, 'readonly');
    const allPlaylists = (await idbReq(
      readTx.objectStore(STORE_PLAYLISTS).getAll()
    )) as OfflinePlaylistRecord[];

    const target = allPlaylists.find((p) => p.playlistId === playlistId);
    const remaining = allPlaylists.filter((p) => p.playlistId !== playlistId);
    const orphanVideoIds = target
      ? computeUnreferencedVideoIds(
          target.trackVideoIds,
          remaining.map((p) => p.trackVideoIds)
        )
      : [];

    const writeTx = db.transaction([STORE_PLAYLISTS, STORE_AUDIO], 'readwrite');
    writeTx.objectStore(STORE_PLAYLISTS).delete(playlistId);
    const audioStore = writeTx.objectStore(STORE_AUDIO);
    for (const vid of orphanVideoIds) {
      audioStore.delete(vid);
    }
    await idbTxDone(writeTx);
    await refreshOfflineIndex();
  } catch {
    await refreshOfflineIndex();
  }
}

export async function clearAllOfflineCache(): Promise<void> {
  for (const id of activeDownloadControllers.keys()) {
    cancelPlaylistDownload(id);
  }
  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction([STORE_PLAYLISTS, STORE_AUDIO, STORE_LYRICS], 'readwrite');
      tx.objectStore(STORE_PLAYLISTS).clear();
      tx.objectStore(STORE_AUDIO).clear();
      tx.objectStore(STORE_LYRICS).clear();
      await idbTxDone(tx);
    } catch {
      // ignore
    }
  }
  await clearArtworkCache();
  await refreshOfflineIndex();
}
