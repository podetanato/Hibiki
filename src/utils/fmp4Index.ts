export interface Fmp4Segment {
  index: number;
  offset: number;
  size: number;
  end: number; // exclusive byte offset
  startSec: number;
  durationSec: number;
}

export interface Fmp4Index {
  initEnd: number;
  dataStart: number;
  timescale: number;
  totalDurationSec: number;
  totalLength: number;
  segments: Fmp4Segment[];
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint64(bytes: Uint8Array, offset: number): number {
  const high = readUint32(bytes, offset);
  const low = readUint32(bytes, offset + 4);
  return high * 4294967296 + low;
}

function readBoxType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  );
}

/**
 * Parses the top-level ftyp/moov/sidx boxes of a YouTube DASH fragmented MP4 audio stream
 * so playback can start from the very first ~160KB (~10s) fragment and seek by exact byte offsets.
 */
export function parseFmp4Index(bytes: Uint8Array, totalFileLength = 0): Fmp4Index | null {
  if (!bytes || bytes.length < 32) return null;

  let offset = 0;
  let seenFtyp = false;
  let seenMoov = false;

  while (offset + 8 <= bytes.length) {
    let boxSize = readUint32(bytes, offset);
    const boxType = readBoxType(bytes, offset + 4);
    let headerSize = 8;

    if (boxSize === 1) {
      if (offset + 16 > bytes.length) return null;
      boxSize = readUint64(bytes, offset + 8);
      headerSize = 16;
    } else if (boxSize === 0) {
      return null;
    }

    if (boxSize < headerSize || offset + boxSize > bytes.length) {
      return null;
    }

    if (boxType === 'ftyp') {
      seenFtyp = true;
    } else if (boxType === 'moov') {
      seenMoov = true;
    } else if (boxType === 'sidx') {
      if (!seenFtyp || !seenMoov) return null;
      const boxEnd = offset + boxSize;
      let p = offset + headerSize;
      if (p + 12 > boxEnd) return null;

      const version = bytes[p];
      p += 4; // version + flags
      p += 4; // reference_ID
      const timescale = readUint32(bytes, p);
      p += 4;
      if (timescale <= 0) return null;

      let earliestPresentationTime = 0;
      let firstOffset = 0;
      if (version === 0) {
        if (p + 8 > boxEnd) return null;
        earliestPresentationTime = readUint32(bytes, p);
        p += 4;
        firstOffset = readUint32(bytes, p);
        p += 4;
      } else {
        if (p + 16 > boxEnd) return null;
        earliestPresentationTime = readUint64(bytes, p);
        p += 8;
        firstOffset = readUint64(bytes, p);
        p += 8;
      }

      if (p + 4 > boxEnd) return null;
      p += 2; // reserved
      const referenceCount = ((bytes[p] << 8) | bytes[p + 1]) >>> 0;
      p += 2;
      if (referenceCount === 0 || p + referenceCount * 12 > boxEnd) return null;

      const dataStart = boxEnd + firstOffset;
      let byteCursor = dataStart;
      let timeCursor = earliestPresentationTime / timescale;
      const segments: Fmp4Segment[] = [];

      for (let i = 0; i < referenceCount; i += 1) {
        const refWord = readUint32(bytes, p);
        const refType = (refWord >>> 31) & 1;
        const referencedSize = refWord & 0x7fffffff;
        const subsegmentDuration = readUint32(bytes, p + 4);
        p += 12;

        // Only handle leaf media segments (reference_type === 0)
        if (refType !== 0 || referencedSize <= 0) return null;
        const durationSec = subsegmentDuration / timescale;
        segments.push({
          index: i,
          offset: byteCursor,
          size: referencedSize,
          end: byteCursor + referencedSize,
          startSec: timeCursor,
          durationSec,
        });
        byteCursor += referencedSize;
        timeCursor += durationSec;
      }

      const inferredTotalLen = totalFileLength > 0 ? totalFileLength : byteCursor;
      return {
        initEnd: boxEnd,
        dataStart,
        timescale,
        totalDurationSec: timeCursor,
        totalLength: inferredTotalLen,
        segments,
      };
    }

    offset += boxSize;
  }

  return null;
}

export function findSegmentIndexForTime(segments: Fmp4Segment[], timeSec: number): number {
  if (segments.length === 0) return 0;
  const target = Math.max(0, timeSec);
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const seg = segments[mid];
    if (target < seg.startSec) {
      high = mid - 1;
    } else if (target >= seg.startSec + seg.durationSec) {
      low = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, Math.min(segments.length - 1, low));
}

/**
 * Reads the AAC AudioSpecificConfig audioObjectType from the MP4 moov/esds box
 * so SourceBuffer receives the exact real codec (e.g. mp4a.40.2 vs mp4a.40.5)
 * even when upstream falls back from itag 139 to itag 140.
 */
export function parseMp4AudioCodec(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 24) return null;
  // Locate 'esds' box signature inside init bytes
  const limit = Math.min(bytes.length - 4, 16384);
  let esdsIdx = -1;
  for (let i = 0; i <= limit; i += 1) {
    if (
      bytes[i] === 0x65 && // e
      bytes[i + 1] === 0x73 && // s
      bytes[i + 2] === 0x64 && // d
      bytes[i + 3] === 0x73 // s
    ) {
      esdsIdx = i;
      break;
    }
  }
  if (esdsIdx === -1) return null;

  const end = Math.min(bytes.length, esdsIdx + 96);
  // Find DecoderSpecificInfo tag (0x05) inside esds payload
  for (let i = esdsIdx + 8; i < end - 2; i += 1) {
    if (bytes[i] === 0x05) {
      let j = i + 1;
      // Skip expandable descriptor length bytes (high bit = continuation)
      let lenBytes = 0;
      while (j < end && (bytes[j] & 0x80) !== 0 && lenBytes < 4) {
        j += 1;
        lenBytes += 1;
      }
      j += 1; // skip final length byte
      if (j < end) {
        const aot = (bytes[j] >> 3) & 0x1f;
        if (aot === 5 || aot === 29) return 'audio/mp4; codecs="mp4a.40.5"';
        if (aot === 2) return 'audio/mp4; codecs="mp4a.40.2"';
        if (aot > 0) return `audio/mp4; codecs="mp4a.40.${aot}"`;
      }
    }
  }
  return null;
}

export function detectMp4AudioMime(
  contentType: string,
  kind: 'audio' | 'audiolow',
  initBytes?: Uint8Array
): string | null {
  const normalized = (contentType || '').toLowerCase();
  if (!normalized.includes('audio/mp4') && !normalized.includes('mp4')) {
    return null;
  }
  if (initBytes) {
    const detected = parseMp4AudioCodec(initBytes);
    if (detected) return detected;
  }
  // YouTube itag 140 is AAC-LC (mp4a.40.2); itag 139 is HE-AAC (mp4a.40.5)
  return kind === 'audiolow'
    ? 'audio/mp4; codecs="mp4a.40.5"'
    : 'audio/mp4; codecs="mp4a.40.2"';
}
