import { useEffect, useState } from 'react';
import { pickAccentFromRgbaPixels } from '../utils/artworkAccent';

const accentCache = new Map<string, string>();

/**
 * Extracts a harmonious accent hex color directly from a jacket image URL via Canvas,
 * caching results and gracefully falling back to provided metadata color if unavailable.
 */
export function useArtworkAccent(imageUrl?: string, fallbackHex = '#48749E'): string {
  const [accent, setAccent] = useState<string>(() => {
    if (imageUrl && accentCache.has(imageUrl)) {
      return accentCache.get(imageUrl)!;
    }
    return fallbackHex;
  });

  useEffect(() => {
    if (!imageUrl) {
      setAccent(fallbackHex);
      return;
    }
    const cached = accentCache.get(imageUrl);
    if (cached) {
      setAccent(cached);
      return;
    }
    setAccent(fallbackHex);

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const extracted = pickAccentFromRgbaPixels(data);
        if (extracted) {
          accentCache.set(imageUrl, extracted);
          setAccent(extracted);
        }
      } catch {
        // Cross-origin image without CORS headers keeps fallbackHex
      }
    };

    img.src = imageUrl;

    return () => {
      cancelled = true;
    };
  }, [imageUrl, fallbackHex]);

  return accent;
}
