import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import LZString from 'lz-string';
import {
  AIR_SHARE_MAX_CODE_CHARS,
  AIR_SHARE_MAX_PLAYLIST_TRACKS,
  AIR_SHARE_PREFIX_V1,
  AIR_SHARE_PREFIX_V2,
  buildAirShareUrl,
  createImportedPlaylist,
  decodeAirSharePayload,
  extractAirShareCode,
  isPlaceholderTrack,
} from './airShare';
import type { Track } from '../types/music';

function makeTrack(index: number, overrides: Partial<Track> = {}): Track {
  const vid = `v${String(index).padStart(10, '0')}`;
  return {
    id: `yt-${vid}`,
    videoId: vid,
    title: `テスト楽曲 ${index}`,
    artist: `アーティスト ${index}`,
    album: `アルバム ${index}`,
    durationSec: 180 + index,
    thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    genre: 'City Pop',
    accentColor: '#1482FF',
    source: 'youtube_music',
    ...overrides,
  };
}

describe('airShare v2 (videoId-only)', () => {
  it('encodes a single track strictly as its videoId', () => {
    const track = makeTrack(1, { title: '真夜中のドア〜stay with me', artist: '松原みき' });
    const encoded = buildAirShareUrl({ kind: 'track', track }, 'https://hibiki.example.com/');

    assert.equal(encoded.code, `${AIR_SHARE_PREFIX_V2}t.${track.videoId}`);
    assert.ok(!encoded.code.includes('stay'));
    assert.ok(encoded.url.length < 80);
    assert.equal(encoded.includedTrackCount, 1);

    const decoded = decodeAirSharePayload(encoded.url);
    assert.ok(decoded && decoded.kind === 'track');
    assert.equal(decoded.needsHydration, true);
    assert.equal(decoded.track.videoId, track.videoId);
    assert.equal(isPlaceholderTrack(decoded.track), true);
  });

  it('encodes playlist title, description, and deduplicated videoIds without track metadata', () => {
    const t1 = makeTrack(10, { title: 'すごく長い曲名テストデータ' });
    const t2 = makeTrack(20, { artist: '長めのアーティスト名テスト' });
    const encoded = buildAirShareUrl(
      {
        kind: 'playlist',
        playlist: {
          title: '深夜の東京ハイウェイ',
          description: 'ドライブ向けのシティポップ厳選',
          accentColor: '#1482FF',
        },
        tracks: [t1, t2, t1],
      },
      'https://hibiki.example.com/'
    );

    assert.ok(encoded.code.startsWith(`${AIR_SHARE_PREFIX_V2}p.`));
    assert.ok(encoded.code.includes(`${t1.videoId},${t2.videoId}~`));
    assert.ok(!encoded.code.includes('すごく長い曲名'));

    const decoded = decodeAirSharePayload(encoded.url);
    assert.ok(decoded && decoded.kind === 'playlist');
    assert.equal(decoded.needsHydration, true);
    assert.equal(decoded.playlist.title, '深夜の東京ハイウェイ');
    assert.equal(decoded.playlist.description, 'ドライブ向けのシティポップ厳選');
    assert.deepEqual(
      decoded.tracks.map((t) => t.videoId),
      [t1.videoId, t2.videoId]
    );
  });

  it('fits over 100 tracks inside a single scannable QR payload', () => {
    const tracks = Array.from({ length: 120 }, (_, idx) => makeTrack(idx + 1));
    const encoded = buildAirShareUrl(
      {
        kind: 'playlist',
        playlist: {
          title: '120曲メガミックス',
          description: '長距離ドライブ用ベスト盤',
          accentColor: '#1482FF',
        },
        tracks,
      },
      'https://hibiki.example.com/'
    );

    assert.equal(encoded.includedTrackCount, 120);
    assert.equal(encoded.truncatedCount, 0);
    assert.ok(encoded.code.length <= AIR_SHARE_MAX_CODE_CHARS);

    const decoded = decodeAirSharePayload(encoded.url);
    assert.ok(decoded && decoded.kind === 'playlist');
    assert.equal(decoded.tracks.length, 120);
  });

  it('caps oversized playlists cleanly at AIR_SHARE_MAX_PLAYLIST_TRACKS', () => {
    const manyTracks = Array.from({ length: 200 }, (_, idx) => makeTrack(idx + 1));
    const encoded = buildAirShareUrl(
      {
        kind: 'playlist',
        playlist: { title: 'Mega', description: '', accentColor: '#48749E' },
        tracks: manyTracks,
      },
      'https://hibiki.example.com/'
    );

    assert.equal(encoded.includedTrackCount, AIR_SHARE_MAX_PLAYLIST_TRACKS);
    assert.equal(encoded.truncatedCount, 50);
  });

  it('remains backward-compatible with legacy as1. links', () => {
    const legacy = {
      v: 1,
      k: 't',
      t: ['fJ9rUzIMcZQ', 'Bohemian Rhapsody', 'Queen', 'A Night at the Opera', 355, 0, 'Rock', '#1482FF', ''],
    };
    const code = `${AIR_SHARE_PREFIX_V1}${LZString.compressToEncodedURIComponent(JSON.stringify(legacy))}`;
    const decoded = decodeAirSharePayload(`https://hibiki.example.com/?airshare=${encodeURIComponent(code)}`);
    assert.ok(decoded && decoded.kind === 'track');
    assert.equal(decoded.needsHydration, false);
    assert.equal(decoded.track.title, 'Bohemian Rhapsody');
    assert.equal(decoded.track.artist, 'Queen');
  });

  it('extracts codes from raw codes, query strings, and hash URLs', () => {
    const raw = `${AIR_SHARE_PREFIX_V2}t.fJ9rUzIMcZQ`;
    assert.equal(extractAirShareCode(raw), raw);
    assert.equal(extractAirShareCode(`https://x.test/?foo=1&airshare=${encodeURIComponent(raw)}`), raw);
    assert.equal(extractAirShareCode(`https://x.test/#airshare=${encodeURIComponent(raw)}`), raw);
    assert.equal(extractAirShareCode('not-a-share-link'), null);
    assert.equal(decodeAirSharePayload('as2.t.bad'), null);
    assert.equal(decodeAirSharePayload('as1.INVALID_DATA'), null);
  });

  it('creates unique playlist IDs when importing shared playlists', () => {
    const payload = {
      kind: 'playlist' as const,
      playlist: { title: 'Shared Mix', description: '', accentColor: '#1482FF' },
      tracks: [makeTrack(1), makeTrack(2)],
    };
    const existing = new Set(['pl-airshare-1000']);
    const pl = createImportedPlaylist(payload, existing, 1000);
    assert.equal(pl.id, 'pl-airshare-1000-1');
    assert.deepEqual(pl.trackIds, ['yt-v0000000001', 'yt-v0000000002']);
  });
});
