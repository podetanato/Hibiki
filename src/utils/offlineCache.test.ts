import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChunkDownloadRanges,
  computeDownloadProgress,
  computeUnreferencedVideoIds,
  formatBytesCompact,
  getMissingOfflineTracks,
  resolveArtworkFetchUrl,
  validateArtworkProxyUrl,
} from './offlineMath';

test('validateArtworkProxyUrl accepts allowlisted YouTube/Google HTTPS artwork URLs and blocks unsafe targets', () => {
  assert.equal(
    validateArtworkProxyUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  assert.equal(
    validateArtworkProxyUrl('https://lh3.googleusercontent.com/abc123=w544-h544'),
    'https://lh3.googleusercontent.com/abc123=w544-h544'
  );
  assert.equal(validateArtworkProxyUrl('http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'), null);
  assert.equal(validateArtworkProxyUrl('https://localhost/secret.png'), null);
  assert.equal(validateArtworkProxyUrl('https://127.0.0.1/secret.png'), null);
  assert.equal(validateArtworkProxyUrl('https://evil.example.com/a.jpg'), null);
  assert.equal(validateArtworkProxyUrl('https://user:pass@i.ytimg.com/vi/abc/hq.jpg'), null);
});

test('resolveArtworkFetchUrl keeps local paths and wraps external URLs cleanly', () => {
  assert.equal(resolveArtworkFetchUrl('/src/assets/images/cover.jpg'), '/src/assets/images/cover.jpg');
  assert.equal(
    resolveArtworkFetchUrl('https://i.ytimg.com/vi/abc123/hqdefault.jpg'),
    '/api/artwork?url=https%3A%2F%2Fi.ytimg.com%2Fvi%2Fabc123%2Fhqdefault.jpg'
  );
  assert.equal(resolveArtworkFetchUrl('blob:https://example.com/123'), null);
  assert.equal(resolveArtworkFetchUrl('https://untrusted.example/img.jpg'), null);
});

test('buildChunkDownloadRanges generates exact non-overlapping inclusive ranges', () => {
  const ranges = buildChunkDownloadRanges(1200, 500, 500);
  assert.deepEqual(ranges, [
    { start: 500, end: 999 },
    { start: 1000, end: 1199 },
  ]);

  assert.deepEqual(buildChunkDownloadRanges(1000, 1024, 0), [{ start: 0, end: 999 }]);
  assert.deepEqual(buildChunkDownloadRanges(500, 500, 500), []);
});

test('computeDownloadProgress & formatBytesCompact format accurately', () => {
  assert.equal(computeDownloadProgress(0, 5), 0);
  assert.equal(computeDownloadProgress(3, 5), 60);
  assert.equal(computeDownloadProgress(8, 5), 100);
  assert.equal(formatBytesCompact(512), '512 B');
  assert.equal(formatBytesCompact(1536), '1.5 KB');
  assert.equal(formatBytesCompact(2 * 1024 * 1024), '2.0 MB');
});

test('computeUnreferencedVideoIds preserves tracks still shared with other offline playlists', () => {
  const toDelete = computeUnreferencedVideoIds(
    ['v1', 'v2', 'v3', 'v2'],
    [['v2', 'v4'], ['v5']]
  );
  assert.deepEqual(toDelete, ['v1', 'v3']);
});

test('getMissingOfflineTracks returns only unique non-live uncached tracks in order', () => {
  const tracks = [
    { id: 't1', videoId: 'v1' },
    { id: 't2', videoId: 'v2' },
    { id: 't3', videoId: 'v3', isLive: true },
    { id: 't4', videoId: 'v2' },
    { id: 't5', videoId: '' },
    { id: 't6', videoId: 'v4' },
  ];
  const missing = getMissingOfflineTracks(tracks, new Set(['v1']));
  assert.deepEqual(
    missing.map((t) => t.videoId),
    ['v2', 'v4']
  );
});
