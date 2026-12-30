import test from 'node:test';
import assert from 'node:assert/strict';
import { pickAccentFromRgbaPixels } from './artworkAccent';

function solidRgba(samples: Array<[number, number, number, number?]>): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(samples.length * 4);
  samples.forEach(([r, g, b, a = 255], idx) => {
    arr[idx * 4] = r;
    arr[idx * 4 + 1] = g;
    arr[idx * 4 + 2] = b;
    arr[idx * 4 + 3] = a;
  });
  return arr;
}

test('extracts cool midnight blue from highway sky artwork pixels rather than red accents', () => {
  const pixels = solidRgba([
    [35, 78, 125],
    [42, 86, 138],
    [48, 92, 145],
    [44, 88, 136],
    [15, 18, 24], // dark asphalt ignored
    [220, 75, 50], // tiny tail-light outlier
  ]);
  const hex = pickAccentFromRgbaPixels(pixels);
  assert.ok(hex);
  const r = parseInt(hex.slice(1, 3), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  assert.ok(b > r, `Expected blue-dominant accent, got ${hex}`);
});

test('extracts warm amber tone from jazz lounge artwork pixels', () => {
  const pixels = solidRgba([
    [176, 114, 52],
    [184, 122, 58],
    [168, 108, 48],
    [20, 18, 16],
  ]);
  const hex = pickAccentFromRgbaPixels(pixels);
  assert.ok(hex);
  const r = parseInt(hex.slice(1, 3), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  assert.ok(r > b, `Expected warm amber accent, got ${hex}`);
});

test('returns null cleanly on empty or transparent buffers', () => {
  assert.equal(pickAccentFromRgbaPixels([]), null);
  assert.equal(pickAccentFromRgbaPixels(solidRgba([[255, 0, 0, 0]])), null);
});
