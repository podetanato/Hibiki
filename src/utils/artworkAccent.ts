function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const r = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
  const g = Math.round(hue2rgb(p, q, h) * 255);
  const b = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase();
}

/**
 * Computes a vivid, balanced hex accent color from raw RGBA pixel samples of jacket artwork.
 * Filters out near-black/near-white noise and picks the strongest harmonious hue cluster.
 */
export function pickAccentFromRgbaPixels(pixels: Uint8ClampedArray | number[]): string | null {
  if (!pixels || pixels.length < 4) return null;

  const NUM_BINS = 18;
  const binWeight = new Float64Array(NUM_BINS);
  const binR = new Float64Array(NUM_BINS);
  const binG = new Float64Array(NUM_BINS);
  const binB = new Float64Array(NUM_BINS);

  let fallbackWeight = 0;
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);

    if (l < 0.1 || l > 0.92) continue;

    // Give every mid-tone pixel a baseline weight for muted/monochrome jackets
    const lumScore = 1 - Math.abs(l - 0.52) * 1.4;
    if (lumScore <= 0) continue;

    fallbackWeight += lumScore;
    fallbackR += r * lumScore;
    fallbackG += g * lumScore;
    fallbackB += b * lumScore;

    if (s < 0.12) continue;

    const score = Math.pow(s, 1.35) * lumScore;
    const bin = Math.min(NUM_BINS - 1, Math.floor(h * NUM_BINS));
    binWeight[bin] += score;
    binR[bin] += r * score;
    binG[bin] += g * score;
    binB[bin] += b * score;
  }

  let bestBin = -1;
  let bestScore = 0;
  for (let i = 0; i < NUM_BINS; i += 1) {
    if (binWeight[i] > bestScore) {
      bestScore = binWeight[i];
      bestBin = i;
    }
  }

  let avgR: number;
  let avgG: number;
  let avgB: number;

  if (bestBin >= 0 && bestScore > 0) {
    avgR = binR[bestBin] / bestScore;
    avgG = binG[bestBin] / bestScore;
    avgB = binB[bestBin] / bestScore;
  } else if (fallbackWeight > 0) {
    avgR = fallbackR / fallbackWeight;
    avgG = fallbackG / fallbackWeight;
    avgB = fallbackB / fallbackWeight;
  } else {
    return null;
  }

  const [h, s, l] = rgbToHsl(avgR, avgG, avgB);
  // Normalize into a refined metallic-friendly saturation & lightness band so buttons & halos remain legible
  const tunedS = s < 0.08 ? s : Math.min(0.76, Math.max(0.38, s * 1.15));
  const tunedL = Math.min(0.62, Math.max(0.44, l));
  return hslToHex(h, tunedS, tunedL);
}
