import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEducationSandboxPolicy,
  buildEducationUrlAtTime,
  buildLibraryBackup,
  buildQuickPicksTracks,
  createYoutubeEducationEmbedUrl,
  createYoutubeNocookieEmbedUrl,
  extractYouTubeVideoId,
  filterTracks,
  findActiveLyricIndex,
  formatDuration,
  formatTotalDurationJa,
  getNextTrackIndex,
  getPrevTrackIndex,
  getTotalDurationSec,
  moveArrayItem,
  normalizeEducationParameterText,
  parseGoogleVisualizationResponse,
  parseLibraryBackup,
  parseLrcLyrics,
  pickAutoPlayNextTrack,
  pickNextRelatedTrack,
  pickRandomEditorialPlaylist,
  shouldUseNativeStream,
  validateGasProxyUrl,
  validateSafeEmbedUrl,
} from './musicUtils';
import {
  clampEqDb,
  computeEqCurveDb,
  DEFAULT_EQ_SETTINGS,
  EQ_PRESETS,
  eqDbToFaderPercent,
  faderPositionToEqDb,
  hasActiveEqAdjustment,
  normalizeEqSettings,
  shouldPreferWebAudioEqEngine,
} from './equalizer';
import {
  alignSegmentFromOverlapSamples,
  computeInitialSegmentSlice,
  computeTrimmedAudioSegmentSlice,
  mergeSegmentBufferedRanges,
  resolveAudibleTrackTimeSec,
} from './webAudioFmp4Player';
import type { Playlist, Track } from '../types/music';

const sampleTracks: Track[] = [
  {
    id: 't1',
    videoId: 'WpQCCB0Lpik',
    title: 'Plastic Love',
    artist: '竹内まりや',
    album: 'Variety',
    durationSec: 292,
    thumbnail: '',
    genre: 'シティ・ポップ',
    accentColor: '#C46E63',
    source: 'curated',
  },
  {
    id: 't2',
    videoId: 'LGs_vGt0MY8',
    title: 'Merry Christmas, Mr. Lawrence',
    artist: '坂本龍一',
    album: 'Playing the Piano',
    durationSec: 345,
    thumbnail: '',
    genre: 'ピアノ・クラシック',
    accentColor: '#8B6F4E',
    source: 'curated',
  },
  {
    id: 't3',
    videoId: 'jfKfPfyJRdk',
    title: 'lofi hip hop radio',
    artist: 'Lofi Girl',
    album: 'ライブ配信',
    durationSec: 0,
    isLive: true,
    thumbnail: '',
    genre: 'ローファイ・ジャズ',
    accentColor: '#4E5F6E',
    source: 'curated',
  },
];

test('extractYouTubeVideoId handles standard, music, short, embed, and raw IDs', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(extractYouTubeVideoId('https://music.youtube.com/watch?v=WpQCCB0Lpik&list=RD123'), 'WpQCCB0Lpik');
  assert.equal(extractYouTubeVideoId('https://youtu.be/LGs_vGt0MY8?t=30'), 'LGs_vGt0MY8');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/SeZc-COmioY'), 'SeZc-COmioY');
  assert.equal(extractYouTubeVideoId('music.youtube.com/watch?v=x8SXtrYOwMU'), 'x8SXtrYOwMU');
  assert.equal(extractYouTubeVideoId('2pQKqQ9sG50'), '2pQKqQ9sG50');
  assert.equal(extractYouTubeVideoId('not a url'), null);
  assert.equal(extractYouTubeVideoId('https://example.com/watch?v=jfKfPfyJRdk'), null);
});

test('formatDuration formats minutes, hours, live, and edge values', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(185), '3:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration(0, true), 'ライブ');
  assert.equal(formatDuration(-10), '0:00');
});

test('parseLrcLyrics and findActiveLyricIndex work accurately', () => {
  const lrc = `
    [00:12.50] 最初のフレーズ
    [00:05.00] イントロ明け
    [00:20.00] サビに入る
    [ti:Ignored Metadata]
  `;
  const parsed = parseLrcLyrics(lrc);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].text, 'イントロ明け');
  assert.equal(parsed[1].timeSec, 12.5);
  assert.equal(findActiveLyricIndex(parsed, 1), -1);
  assert.equal(findActiveLyricIndex(parsed, 5.1), 0);
  assert.equal(findActiveLyricIndex(parsed, 15), 1);
  assert.equal(findActiveLyricIndex(parsed, 25), 2);
});

test('getNextTrackIndex and getPrevTrackIndex handle repeat and shuffle', () => {
  assert.equal(getNextTrackIndex(0, 3, false, 'off'), 1);
  assert.equal(getNextTrackIndex(2, 3, false, 'off'), null);
  assert.equal(getNextTrackIndex(2, 3, false, 'all'), 0);
  assert.equal(getNextTrackIndex(1, 3, false, 'one'), 1);
  // Deterministic shuffle returning same index wraps to next
  assert.equal(getNextTrackIndex(1, 3, true, 'off', () => 0.4), 2);
  // Previous restarts track if >3s elapsed
  assert.equal(getPrevTrackIndex(1, 3, 12), 1);
  assert.equal(getPrevTrackIndex(1, 3, 1), 0);
  assert.equal(getPrevTrackIndex(0, 3, 0), 2);
});

test('moveArrayItem reorders immutably', () => {
  const input = ['a', 'b', 'c', 'd'];
  const moved = moveArrayItem(input, 0, 2);
  assert.deepEqual(moved, ['b', 'c', 'a', 'd']);
  assert.deepEqual(input, ['a', 'b', 'c', 'd']);
});

test('filterTracks filters by query and genre', () => {
  assert.equal(filterTracks(sampleTracks, '竹内').length, 1);
  assert.equal(filterTracks(sampleTracks, '', 'ピアノ・クラシック').length, 1);
  assert.equal(filterTracks(sampleTracks, 'merry', 'すべて')[0].id, 't2');
  assert.equal(filterTracks(sampleTracks, '存在しない曲').length, 0);
});

test('library backup round-trips safely and rejects invalid JSON', () => {
  const playlists: Playlist[] = [
    {
      id: 'pl-1',
      title: '深夜ドライブ',
      description: '雨の高速道路に合う選曲',
      accentColor: '#E83B3B',
      trackIds: ['t1', 't2'],
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const snapshot = buildLibraryBackup(playlists, ['t1'], [sampleTracks[0]], sampleTracks);
  const parsed = parseLibraryBackup(JSON.stringify(snapshot));
  assert.ok(parsed);
  assert.equal(parsed.playlists.length, 1);
  assert.equal(parsed.playlists[0].title, '深夜ドライブ');
  assert.deepEqual(parsed.likedTrackIds, ['t1']);
  assert.equal(parseLibraryBackup('{broken'), null);
  assert.equal(parseLibraryBackup('{"version":2}'), null);
});

test('total duration helpers ignore live streams and format naturally', () => {
  assert.equal(getTotalDurationSec(sampleTracks), 637);
  assert.equal(formatTotalDurationJa(637), '11分');
  assert.equal(formatTotalDurationJa(4320), '1時間12分');
});

test('Education parameter normalization and URL construction preserve signed values', () => {
  const raw = '?autoplay=1&amp;mute=0&#38;origin=https%3A%2F%2Fcreate.kahoot.it&#x26;embed_config=%7B%22enc%22%3A%22abc%22%7D';
  const normalized = normalizeEducationParameterText(raw);
  assert.equal(
    normalized,
    'autoplay=1&mute=0&origin=https%3A%2F%2Fcreate.kahoot.it&embed_config=%7B%22enc%22%3A%22abc%22%7D'
  );
  const eduUrl = createYoutubeEducationEmbedUrl('WpQCCB0Lpik', raw);
  assert.equal(
    eduUrl,
    'https://www.youtubeeducation.com/embed/WpQCCB0Lpik?autoplay=1&mute=0&origin=https%3A%2F%2Fcreate.kahoot.it&embed_config=%7B%22enc%22%3A%22abc%22%7D'
  );
  assert.throws(() => createYoutubeEducationEmbedUrl('invalid', raw));
  assert.throws(() => createYoutubeEducationEmbedUrl('WpQCCB0Lpik', '   '));
});

test('parseGoogleVisualizationResponse extracts cell values cleanly', () => {
  const sample = '/*O_o*/google.visualization.Query.setResponse({"status":"ok","table":{"rows":[{"c":[{"v":"?autoplay=1&mute=0"}]}]}});';
  const parsed = parseGoogleVisualizationResponse(sample);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.table?.rows?.[0]?.c?.[0]?.v, '?autoplay=1&mute=0');
  assert.throws(() => parseGoogleVisualizationResponse('invalid payload'));
});

test('createYoutubeNocookieEmbedUrl and validators enforce expected hosts', () => {
  const nocookieUrl = createYoutubeNocookieEmbedUrl('jfKfPfyJRdk', 'http://localhost:3000', 'http://localhost:3000/', true);
  assert.ok(nocookieUrl.startsWith('https://www.youtube-nocookie.com/embed/jfKfPfyJRdk?'));
  assert.ok(nocookieUrl.includes('enablejsapi=1'));
  assert.ok(nocookieUrl.includes('autoplay=1'));

  assert.ok(validateSafeEmbedUrl(nocookieUrl, 'www.youtube-nocookie.com'));
  assert.equal(validateSafeEmbedUrl(nocookieUrl, 'www.youtubeeducation.com'), null);
  assert.equal(validateSafeEmbedUrl('javascript:alert(1)', 'www.youtube-nocookie.com'), null);

  assert.ok(validateGasProxyUrl('https://script.google.com/macros/s/abc123/exec'));
  assert.equal(validateGasProxyUrl('https://evil.example.com/exec'), null);
  assert.equal(validateGasProxyUrl('http://script.google.com/macros/s/abc/exec'), null);
});

test('buildEducationUrlAtTime updates start timestamp without modifying signed tokens', () => {
  const base =
    'https://www.youtubeeducation.com/embed/WpQCCB0Lpik?autoplay=1&mute=0&start=0&origin=https%3A%2F%2Fcreate.kahoot.it&embed_config=%7B%22enc%22%3A%22abc%22%7D';
  const sought = buildEducationUrlAtTime(base, 74.8);
  assert.ok(sought.includes('start=74&'));
  assert.ok(sought.includes('origin=https%3A%2F%2Fcreate.kahoot.it'));
  assert.ok(sought.includes('embed_config=%7B%22enc%22%3A%22abc%22%7D'));
  assert.equal(buildEducationUrlAtTime(base, -5).includes('start=0&'), true);
});

test('createYoutubeNocookieEmbedUrl respects lowQualityMode vq=tiny flag', () => {
  const lowQ = createYoutubeNocookieEmbedUrl('jfKfPfyJRdk', 'http://localhost:3000', 'http://localhost:3000/', true, true);
  assert.ok(lowQ.includes('vq=tiny'));
  const normalQ = createYoutubeNocookieEmbedUrl('jfKfPfyJRdk', 'http://localhost:3000', 'http://localhost:3000/', true, false);
  assert.equal(normalQ.includes('vq=tiny'), false);
});

test('pickAutoPlayNextTrack chooses related non-live track outside current queue', () => {
  const extraTrack: Track = {
    id: 't4',
    videoId: 'abc123def45',
    title: 'Stay With Me',
    artist: '松原みき',
    album: 'Pocket Park',
    durationSec: 312,
    thumbnail: '',
    genre: 'シティ・ポップ',
    accentColor: '#3A3A44',
    source: 'curated',
  };
  const next = pickAutoPlayNextTrack(sampleTracks[0], [sampleTracks[0], sampleTracks[1]], [...sampleTracks, extraTrack]);
  assert.equal(next?.id, 't4');
});

test('equalizer clampEqDb and computeEqCurveDb compute realistic frequency curves', () => {
  assert.equal(clampEqDb(18), 12);
  assert.equal(clampEqDb(-20), -12);
  assert.equal(clampEqDb(3.3), 3.5);

  const flatCurve = computeEqCurveDb(DEFAULT_EQ_SETTINGS, [60, 910, 14000]);
  assert.deepEqual(flatCurve, [0, 0, 0]);

  const bassPreset = EQ_PRESETS.find((p) => p.id === 'bass')!;
  const boosted = computeEqCurveDb(
    { enabled: true, presetId: 'bass', preampDb: bassPreset.preampDb, bands: bassPreset.bands },
    [60, 910, 14000]
  );
  assert.ok(boosted[0] > boosted[1]);

  const disabled = computeEqCurveDb(
    { enabled: false, presetId: 'bass', preampDb: 3, bands: [6, 4, 2, 1, 2] },
    [60, 910, 14000]
  );
  assert.deepEqual(disabled, [0, 0, 0]);
});

test('shouldUseNativeStream routes audio, 144p, direct, and live streams properly', () => {
  assert.equal(shouldUseNativeStream('education', 'audio', false, false), true);
  assert.equal(shouldUseNativeStream('education', 'video', true, false), true);
  assert.equal(shouldUseNativeStream('education', 'video', false, false), false);
  assert.equal(shouldUseNativeStream('direct', 'video', false, false), true);
  assert.equal(shouldUseNativeStream('direct', 'audio', false, true), false);
});

test('buildEducationSandboxPolicy blocks fullscreen and popups when preventFullscreen is true', () => {
  const locked = buildEducationSandboxPolicy(true);
  assert.ok(locked);
  assert.ok(locked.includes('allow-scripts'));
  assert.equal(locked.includes('allow-fullscreen'), false);
  assert.equal(locked.includes('allow-popups'), false);
  assert.equal(buildEducationSandboxPolicy(false), null);
});

test('pickNextRelatedTrack prefers live related tracks not in queue before curated fallback', () => {
  const rel1: Track = {
    id: 'rel-1',
    videoId: 'relatedVid01',
    title: 'Lemon',
    artist: '米津玄師',
    album: '関連楽曲',
    durationSec: 255,
    thumbnail: '',
    genre: '関連楽曲',
    accentColor: '#3A3A44',
    source: 'youtube_music',
  };
  const picked = pickNextRelatedTrack(sampleTracks[0], [sampleTracks[0]], [rel1], sampleTracks);
  assert.equal(picked?.videoId, 'relatedVid01');

  const alreadyQueued = pickNextRelatedTrack(sampleTracks[0], [sampleTracks[0], rel1], [rel1], sampleTracks);
  assert.equal(alreadyQueued?.id, 't2');
});

test('hasActiveEqAdjustment detects non-flat EQ settings accurately', () => {
  assert.equal(hasActiveEqAdjustment(DEFAULT_EQ_SETTINGS), false);
  assert.equal(
    hasActiveEqAdjustment({ enabled: false, presetId: 'bass', preampDb: -1, bands: [6, 4, 0, 1, 2] }),
    false
  );
  assert.equal(
    hasActiveEqAdjustment({ enabled: true, presetId: 'bass', preampDb: -1, bands: [6, 4, 0, 1, 2] }),
    true
  );
  assert.equal(
    hasActiveEqAdjustment({ enabled: true, presetId: 'custom', preampDb: 1.5, bands: [0, 0, 0, 0, 0] }),
    true
  );
});

test('normalizeEqSettings guards against corrupt or partial localStorage values', () => {
  assert.deepEqual(normalizeEqSettings(null), DEFAULT_EQ_SETTINGS);
  assert.deepEqual(
    normalizeEqSettings({
      enabled: undefined,
      presetId: '',
      preampDb: 99,
      bands: [Number.NaN, -30, 3.3] as unknown as [number, number, number, number, number],
    }),
    {
      enabled: true,
      presetId: 'custom',
      preampDb: 12,
      bands: [0, -12, 3.5, 0, 0],
    }
  );
});

test('vertical EQ fader math maps pointer ratios and dB values cleanly', () => {
  assert.equal(faderPositionToEqDb(1), 12);
  assert.equal(faderPositionToEqDb(0.5), 0);
  assert.equal(faderPositionToEqDb(0), -12);
  assert.equal(faderPositionToEqDb(0.75), 6);
  assert.equal(faderPositionToEqDb(1.5), 12);
  assert.equal(faderPositionToEqDb(-0.2), -12);
  assert.equal(eqDbToFaderPercent(-12), 0);
  assert.equal(eqDbToFaderPercent(0), 50);
  assert.equal(eqDbToFaderPercent(12), 100);
});

test('shouldPreferWebAudioEqEngine selects WebAudio fMP4 player for WebKit/iOS Safari and keeps MSE for Chromium/Firefox', () => {
  // iOS Safari 17.1+ with ManagedMediaSource
  assert.equal(
    shouldPreferWebAudioEqEngine({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      vendor: 'Apple Computer, Inc.',
      platform: 'iPhone',
      maxTouchPoints: 5,
      hasMediaSource: false,
      hasManagedMediaSource: true,
    }),
    true
  );
  // macOS Safari
  assert.equal(
    shouldPreferWebAudioEqEngine({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      vendor: 'Apple Computer, Inc.',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      hasMediaSource: true,
      hasManagedMediaSource: false,
    }),
    true
  );
  // Desktop Chrome
  assert.equal(
    shouldPreferWebAudioEqEngine({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      vendor: 'Google Inc.',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      hasMediaSource: true,
      hasManagedMediaSource: false,
    }),
    false
  );
});

test('WebAudio fMP4 helpers compute gapless priming trim and merge contiguous buffered segments', () => {
  const slice = computeTrimmedAudioSegmentSlice(19.969161, 9.984580498866213, 44100);
  assert.ok(Math.abs(slice.trimOffsetSec - 9.984580498866213) < 0.0001);
  assert.ok(Math.abs(slice.playDurationSec - 9.9845805) < 0.001);

  const segments = [
    { index: 0, offset: 0, size: 100, end: 100, startSec: 0, durationSec: 10 },
    { index: 1, offset: 100, size: 100, end: 200, startSec: 10, durationSec: 10 },
    { index: 2, offset: 200, size: 100, end: 300, startSec: 20, durationSec: 10 },
    { index: 3, offset: 300, size: 100, end: 400, startSec: 30, durationSec: 8 },
  ];
  assert.deepEqual(mergeSegmentBufferedRanges(segments, [0, 1, 3]), [
    { start: 0, end: 20 },
    { start: 30, end: 38 },
  ]);
});

test('alignSegmentFromOverlapSamples compensates CoreAudio priming trims, insertions, and falls back on silence', () => {
  const sr = 48000;
  const prevLen = 48000; // 1.0s
  const curLen = 48000;  // 1.0s
  const makeChirp = (length: number, offset = 0): Float32Array => {
    const out = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const t = (i + offset) / sr;
      out[i] = 0.6 * Math.sin(2 * Math.PI * (220 + 440 * t) * t);
    }
    return out;
  };

  const fullWave = makeChirp(prevLen + curLen + 4096);
  const prevSamples = fullWave.subarray(0, prevLen);

  // 1) Exact 0-lag splice: pairBuffer = prev + cur
  const exactPair = fullWave.subarray(0, prevLen + curLen);
  const exactAligned = alignSegmentFromOverlapSamples({
    prevSamples,
    prevTrimOffsetSamples: 0,
    prevPlayDurationSamples: prevLen,
    pairSamples: exactPair,
    prevNominalSamples: prevLen,
    curNominalSamples: curLen,
    sampleRate: sr,
  });
  assert.equal(exactAligned.alignedByOverlap, true);
  assert.ok(Math.abs(exactAligned.trimOffsetSec - prevLen / sr) < 1e-4);
  assert.ok(Math.abs(exactAligned.playDurationSec - curLen / sr) < 1e-4);

  // 2) CoreAudio trimmed 2112 priming samples from start of pairBuffer
  const trimmedPair = fullWave.subarray(2112, prevLen + curLen + 1024);
  const trimmedAligned = alignSegmentFromOverlapSamples({
    prevSamples,
    prevTrimOffsetSamples: 0,
    prevPlayDurationSamples: prevLen,
    pairSamples: trimmedPair,
    prevNominalSamples: prevLen,
    curNominalSamples: curLen,
    sampleRate: sr,
  });
  assert.equal(trimmedAligned.alignedByOverlap, true);
  const expectedTrimmedSec = (prevLen - 2112) / sr;
  assert.ok(
    Math.abs(trimmedAligned.trimOffsetSec - expectedTrimmedSec) < 2 / sr,
    `expected ~${expectedTrimmedSec}, got ${trimmedAligned.trimOffsetSec}`
  );

  // 3) CoreAudio prepended 2112 silence samples before pairBuffer
  const insertedPair = new Float32Array(2112 + prevLen + curLen);
  insertedPair.set(fullWave.subarray(0, prevLen + curLen), 2112);
  const insertedAligned = alignSegmentFromOverlapSamples({
    prevSamples,
    prevTrimOffsetSamples: 0,
    prevPlayDurationSamples: prevLen,
    pairSamples: insertedPair,
    prevNominalSamples: prevLen,
    curNominalSamples: curLen,
    sampleRate: sr,
  });
  assert.equal(insertedAligned.alignedByOverlap, true);
  const expectedInsertedSec = (prevLen + 2112) / sr;
  assert.ok(
    Math.abs(insertedAligned.trimOffsetSec - expectedInsertedSec) < 2 / sr,
    `expected ~${expectedInsertedSec}, got ${insertedAligned.trimOffsetSec}`
  );

  // 4) Digital silence falls back cleanly without false correlation
  const silentPrev = new Float32Array(prevLen);
  const silentPair = new Float32Array(prevLen + curLen);
  const silentAligned = alignSegmentFromOverlapSamples({
    prevSamples: silentPrev,
    prevTrimOffsetSamples: 0,
    prevPlayDurationSamples: prevLen,
    pairSamples: silentPair,
    prevNominalSamples: prevLen,
    curNominalSamples: curLen,
    sampleRate: sr,
  });
  assert.equal(silentAligned.alignedByOverlap, false);
  assert.ok(Math.abs(silentAligned.trimOffsetSec - prevLen / sr) < 1e-4);
});

test('computeInitialSegmentSlice and computeTrimmedAudioSegmentSlice trim priming and cap padding', () => {
  const sr = 48000;
  // 2112 leading silent priming samples + 1.0s nominal audio + 1024 trailing padding
  const totalSamples = 2112 + sr + 1024;
  const buf = new Float32Array(totalSamples);
  for (let i = 2112; i < totalSamples; i += 1) {
    buf[i] = 0.4;
  }
  const initSlice = computeInitialSegmentSlice(buf, totalSamples / sr, 1.0, sr);
  assert.ok(Math.abs(initSlice.trimOffsetSec - 2112 / sr) < 1e-4);
  assert.ok(Math.abs(initSlice.playDurationSec - 1.0) < 1e-4);

  // Fallback trimmer when pairBuffer is shorter than prevNominal + curNominal
  const shortPairSec = 9.9845805 - 2112 / 44100 + 9.9845805;
  const shortSlice = computeTrimmedAudioSegmentSlice(shortPairSec, 9.9845805, 44100, 9.9845805);
  assert.ok(Math.abs(shortSlice.trimOffsetSec - (shortPairSec - 9.9845805)) < 1e-4);
  assert.ok(Math.abs(shortSlice.playDurationSec - 9.9845805) < 1e-4);
});

test('resolveAudibleTrackTimeSec locks clock to scheduled AudioBufferSource entries', () => {
  const timeline = [
    { segIdx: 0, startCtxTime: 10.0, endCtxTime: 20.0, trackStartSec: 0, trackEndSec: 10, rate: 1 },
    { segIdx: 1, startCtxTime: 20.05, endCtxTime: 30.05, trackStartSec: 10, trackEndSec: 20, rate: 1 },
  ];
  assert.equal(resolveAudibleTrackTimeSec(timeline, 9.9, 0), 0);
  assert.ok(Math.abs(resolveAudibleTrackTimeSec(timeline, 15.25, 0) - 5.25) < 1e-6);
  // Gap between entry[0] and entry[1] never jumps ahead of seg[0] end
  assert.equal(resolveAudibleTrackTimeSec(timeline, 20.02, 0), 10);
  assert.ok(Math.abs(resolveAudibleTrackTimeSec(timeline, 25.05, 0) - 15.0) < 1e-6);
  assert.equal(resolveAudibleTrackTimeSec(timeline, 35.0, 0), 20);
});

test('pickRandomEditorialPlaylist defaults to 深夜の東京ハイウェイ when no user playlist exists and picks randomly among user playlists when present', () => {
  const trackMap = new Map(sampleTracks.map((t) => [t.id, t]));
  const presetPlaylists: Playlist[] = [
    {
      id: 'mix-tokyo-night',
      title: '深夜の東京ハイウェイ',
      description: '',
      accentColor: '#B84A4A',
      trackIds: ['t2'],
      createdAt: 1,
      updatedAt: 1,
      isCurated: true,
    },
    {
      id: 'preset-other',
      title: 'Other Preset',
      description: '',
      accentColor: '#9E6B43',
      trackIds: ['t1'],
      createdAt: 2,
      updatedAt: 2,
      isCurated: true,
    },
  ];

  // No user playlists -> always defaults to 深夜の東京ハイウェイ
  for (let i = 1; i <= 10; i += 1) {
    const picked = pickRandomEditorialPlaylist([], presetPlaylists, trackMap, i / 13);
    assert.equal(picked?.id, 'mix-tokyo-night');
  }

  // With user playlists -> randomly picks only from playable user playlists
  const userPlaylists: Playlist[] = [
    {
      id: 'user-pl-1',
      title: 'My Mix 1',
      description: '',
      accentColor: '#E83B3B',
      trackIds: ['t1'],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'user-pl-2',
      title: 'My Mix 2',
      description: '',
      accentColor: '#E83B3B',
      trackIds: ['t2'],
      createdAt: 2,
      updatedAt: 2,
    },
    {
      id: 'user-empty',
      title: 'Empty Mix',
      description: '',
      accentColor: '#E83B3B',
      trackIds: [],
      createdAt: 3,
      updatedAt: 3,
    },
  ];

  const pickedIds = new Set<string>();
  for (let i = 1; i <= 30; i += 1) {
    const picked = pickRandomEditorialPlaylist(userPlaylists, presetPlaylists, trackMap, i / 37);
    assert.ok(picked);
    assert.notEqual(picked.id, 'mix-tokyo-night');
    assert.notEqual(picked.id, 'preset-other');
    assert.notEqual(picked.id, 'user-empty');
    pickedIds.add(picked.id);
  }
  assert.equal(pickedIds.has('user-pl-1'), true);
  assert.equal(pickedIds.has('user-pl-2'), true);
});

test('buildQuickPicksTracks combines liked, user playlists, and history without duplicates or preset tracks', () => {
  const dupByVideoId: Track = {
    ...sampleTracks[0],
    id: 'yt-WpQCCB0Lpik',
    source: 'youtube_music',
  };
  const extraHistory: Track = {
    ...sampleTracks[1],
    id: 'yt-LGs_vGt0MY8',
    source: 'youtube_music',
  };
  const thirdTrack: Track = {
    ...sampleTracks[2],
    id: 'yt-third',
    videoId: 'abc12345678',
    source: 'youtube',
  };

  const trackMap = new Map<string, Track>([
    [sampleTracks[0].id, sampleTracks[0]],
    [dupByVideoId.id, dupByVideoId],
    [extraHistory.id, extraHistory],
    [thirdTrack.id, thirdTrack],
  ]);

  const userPlaylists: Playlist[] = [
    {
      id: 'user-pl',
      title: 'Favorites',
      description: '',
      accentColor: '#E83B3B',
      trackIds: [dupByVideoId.id, thirdTrack.id],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'curated-ignored',
      title: 'Preset',
      description: '',
      accentColor: '#B84A4A',
      trackIds: ['t2'],
      createdAt: 1,
      updatedAt: 1,
      isCurated: true,
    },
  ];

  // Empty user sources -> returns empty (never falls back to pre-installed tracks)
  assert.deepEqual(
    buildQuickPicksTracks({
      likedTracks: [],
      userPlaylists: [userPlaylists[1]],
      historyTracks: [],
      trackMap,
      seed: 0.42,
    }),
    []
  );

  // Overlapping tracks across liked + user playlist + history are strictly deduplicated
  const picks = buildQuickPicksTracks({
    likedTracks: [sampleTracks[0]],
    userPlaylists,
    historyTracks: [sampleTracks[0], dupByVideoId, extraHistory],
    trackMap,
    seed: 0.42,
  });

  assert.equal(picks.length, 3);
  const uniqueVideoIds = new Set(picks.map((t) => t.videoId));
  assert.equal(uniqueVideoIds.size, 3);
  assert.equal(uniqueVideoIds.has(sampleTracks[0].videoId), true);
  assert.equal(uniqueVideoIds.has(extraHistory.videoId), true);
  assert.equal(uniqueVideoIds.has(thirdTrack.videoId), true);
});




