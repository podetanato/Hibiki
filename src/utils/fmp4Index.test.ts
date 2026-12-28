import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMp4AudioMime,
  findSegmentIndexForTime,
  parseFmp4Index,
  parseMp4AudioCodec,
} from './fmp4Index';

function writeBox(type: string, payload: Uint8Array): Uint8Array {
  const buf = new Uint8Array(8 + payload.length);
  const view = new DataView(buf.buffer);
  view.setUint32(0, buf.length, false);
  for (let i = 0; i < 4; i += 1) {
    buf[4 + i] = type.charCodeAt(i);
  }
  buf.set(payload, 8);
  return buf;
}

function buildSidxPayload(
  timescale: number,
  refs: Array<{ size: number; duration: number; refType?: number }>
): Uint8Array {
  const payload = new Uint8Array(24 + refs.length * 12);
  const view = new DataView(payload.buffer);
  view.setUint32(0, 0, false); // version 0 + flags
  view.setUint32(4, 1, false); // reference_ID
  view.setUint32(8, timescale, false);
  view.setUint32(12, 0, false); // earliest_presentation_time
  view.setUint32(16, 0, false); // first_offset
  view.setUint16(20, 0, false); // reserved
  view.setUint16(22, refs.length, false);
  let p = 24;
  for (const r of refs) {
    const word = (((r.refType ?? 0) & 1) << 31) | (r.size & 0x7fffffff);
    view.setUint32(p, word >>> 0, false);
    view.setUint32(p + 4, r.duration, false);
    view.setUint32(p + 8, 0, false);
    p += 12;
  }
  return payload;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

describe('fmp4Index', () => {
  it('parses valid ftyp + moov + sidx boxes and computes exact segment offsets', () => {
    const ftyp = writeBox('ftyp', new Uint8Array(16));
    const moov = writeBox('moov', new Uint8Array(40));
    const sidx = writeBox(
      'sidx',
      buildSidxPayload(44100, [
        { size: 160000, duration: 441000 },
        { size: 158000, duration: 441000 },
        { size: 120000, duration: 220500 },
      ])
    );
    const partialTail = new Uint8Array(200);
    const bytes = concatBytes([ftyp, moov, sidx, partialTail]);

    const index = parseFmp4Index(bytes, 438000 + ftyp.length + moov.length + sidx.length);
    assert.ok(index);
    const expectedInitEnd = ftyp.length + moov.length + sidx.length;
    assert.equal(index.initEnd, expectedInitEnd);
    assert.equal(index.dataStart, expectedInitEnd);
    assert.equal(index.segments.length, 3);
    assert.equal(index.segments[0].offset, expectedInitEnd);
    assert.equal(index.segments[0].end, expectedInitEnd + 160000);
    assert.equal(index.segments[1].offset, expectedInitEnd + 160000);
    assert.equal(index.segments[1].startSec, 10);
    assert.equal(index.segments[2].durationSec, 5);
    assert.equal(index.totalDurationSec, 25);
  });

  it('returns null for truncated or non-fMP4 buffers', () => {
    assert.equal(parseFmp4Index(new Uint8Array(10)), null);
    assert.equal(parseFmp4Index(new Uint8Array(128)), null);
  });

  it('finds correct segment index for arbitrary seek times', () => {
    const ftyp = writeBox('ftyp', new Uint8Array(8));
    const moov = writeBox('moov', new Uint8Array(8));
    const sidx = writeBox(
      'sidx',
      buildSidxPayload(1000, [
        { size: 100, duration: 10000 },
        { size: 100, duration: 10000 },
        { size: 100, duration: 10000 },
      ])
    );
    const index = parseFmp4Index(concatBytes([ftyp, moov, sidx]));
    assert.ok(index);
    assert.equal(findSegmentIndexForTime(index.segments, 0), 0);
    assert.equal(findSegmentIndexForTime(index.segments, 9.9), 0);
    assert.equal(findSegmentIndexForTime(index.segments, 10), 1);
    assert.equal(findSegmentIndexForTime(index.segments, 25), 2);
    assert.equal(findSegmentIndexForTime(index.segments, 999), 2);
  });

  it('maps audio/mp4 mime types cleanly and skips webm', () => {
    assert.equal(detectMp4AudioMime('audio/mp4', 'audio'), 'audio/mp4; codecs="mp4a.40.2"');
    assert.equal(detectMp4AudioMime('audio/mp4', 'audiolow'), 'audio/mp4; codecs="mp4a.40.5"');
    assert.equal(detectMp4AudioMime('audio/webm', 'audio'), null);
  });

  it('detects real AAC object type from MP4 esds box even when audiolow falls back to itag 140', () => {
    // Minimal synthetic esds box containing DecoderSpecificInfo tag 0x05 + length 0x02 + AudioSpecificConfig
    const aacLcEsds = writeBox(
      'esds',
      new Uint8Array([0, 0, 0, 0, 0x03, 0x10, 0, 0, 0, 0x04, 0x08, 0x40, 0x15, 0, 0, 0, 0x05, 0x02, 0x12, 0x10])
    );
    const heAacEsds = writeBox(
      'esds',
      new Uint8Array([0, 0, 0, 0, 0x03, 0x10, 0, 0, 0, 0x04, 0x08, 0x40, 0x15, 0, 0, 0, 0x05, 0x02, 0x2b, 0x10])
    );
    assert.equal(parseMp4AudioCodec(aacLcEsds), 'audio/mp4; codecs="mp4a.40.2"');
    assert.equal(detectMp4AudioMime('audio/mp4', 'audiolow', aacLcEsds), 'audio/mp4; codecs="mp4a.40.2"');
    assert.equal(parseMp4AudioCodec(heAacEsds), 'audio/mp4; codecs="mp4a.40.5"');
  });
});
