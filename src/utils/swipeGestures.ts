export type SwipeAxis = 'none' | 'horizontal' | 'vertical';
export type SwipeAction = 'none' | 'next' | 'prev' | 'close' | 'open';

export interface SwipeDelta {
  dx: number;
  dy: number;
  elapsedMs: number;
}

/**
 * Locks a touch/pointer drag gesture onto either horizontal or vertical axis
 * so vertical list/lyrics scrolling never fights horizontal track swiping.
 */
export function lockSwipeAxis(dx: number, dy: number, deadZonePx = 10): SwipeAxis {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < deadZonePx && absY < deadZonePx) return 'none';
  if (absX > absY * 1.25) return 'horizontal';
  if (absY > absX * 1.25) return 'vertical';
  return 'none';
}

/**
 * Resolves a completed horizontal swipe into next (left) or prev (right) action.
 */
export function resolveHorizontalSwipe(
  delta: SwipeDelta,
  distanceThreshold = 68,
  velocityThreshold = 0.45
): 'none' | 'next' | 'prev' {
  const velocity = Math.abs(delta.dx) / Math.max(1, delta.elapsedMs);
  const triggered =
    Math.abs(delta.dx) >= distanceThreshold ||
    (Math.abs(delta.dx) >= 32 && velocity >= velocityThreshold);
  if (!triggered) return 'none';
  return delta.dx < 0 ? 'next' : 'prev';
}

/**
 * Resolves a completed downward swipe (e.g., dismiss NowPlayingOverlay).
 */
export function resolveDismissSwipe(
  delta: SwipeDelta,
  distanceThreshold = 90,
  velocityThreshold = 0.5
): boolean {
  if (delta.dy <= 0) return false;
  const velocity = delta.dy / Math.max(1, delta.elapsedMs);
  return delta.dy >= distanceThreshold || (delta.dy >= 42 && velocity >= velocityThreshold);
}

/**
 * Resolves a completed upward swipe (e.g., expand mini PlayerBar into NowPlayingOverlay).
 */
export function resolveOpenSwipe(
  delta: SwipeDelta,
  distanceThreshold = 44,
  velocityThreshold = 0.35
): boolean {
  if (delta.dy >= 0) return false;
  const dist = Math.abs(delta.dy);
  const velocity = dist / Math.max(1, delta.elapsedMs);
  return dist >= distanceThreshold || (dist >= 24 && velocity >= velocityThreshold);
}

/**
 * Applies soft rubber-band resistance beyond max visual drag offset.
 */
export function rubberBandOffset(value: number, limit = 140): number {
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  if (abs <= limit) return value;
  return sign * (limit + (abs - limit) * 0.25);
}

/**
 * Normalizes a hex accent color and returns RGB components.
 */
export function parseHexRgb(hex?: string | null): [number, number, number] {
  if (!hex || typeof hex !== 'string') return [255, 59, 92];
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [255, 59, 92];
}

/**
 * Picks high-contrast foreground ink (#0E0F12 or #FFFFFF) for a given hex accent color.
 */
export function getAccentContrastInk(hex?: string | null): '#0E0F12' | '#FFFFFF' {
  const [r, g, b] = parseHexRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.45 ? '#0E0F12' : '#FFFFFF';
}
