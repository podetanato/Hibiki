import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAccentContrastInk,
  lockSwipeAxis,
  parseHexRgb,
  resolveDismissSwipe,
  resolveHorizontalSwipe,
  resolveOpenSwipe,
  rubberBandOffset,
} from './swipeGestures';

test('lockSwipeAxis locks cleanly and preserves dead zone', () => {
  assert.equal(lockSwipeAxis(3, 4), 'none');
  assert.equal(lockSwipeAxis(24, 6), 'horizontal');
  assert.equal(lockSwipeAxis(-30, 8), 'horizontal');
  assert.equal(lockSwipeAxis(5, 28), 'vertical');
  assert.equal(lockSwipeAxis(12, 12), 'none');
});

test('resolveHorizontalSwipe distinguishes left (next), right (prev), distance, and flick', () => {
  assert.equal(resolveHorizontalSwipe({ dx: -90, dy: 0, elapsedMs: 300 }), 'next');
  assert.equal(resolveHorizontalSwipe({ dx: 90, dy: 0, elapsedMs: 300 }), 'prev');
  assert.equal(resolveHorizontalSwipe({ dx: -40, dy: 0, elapsedMs: 60 }), 'next');
  assert.equal(resolveHorizontalSwipe({ dx: -20, dy: 0, elapsedMs: 300 }), 'none');
  assert.equal(resolveHorizontalSwipe({ dx: 35, dy: 0, elapsedMs: 400 }), 'none');
});

test('resolveDismissSwipe and resolveOpenSwipe obey direction, distance, and velocity', () => {
  assert.equal(resolveDismissSwipe({ dx: 0, dy: 110, elapsedMs: 300 }), true);
  assert.equal(resolveDismissSwipe({ dx: 0, dy: 50, elapsedMs: 70 }), true);
  assert.equal(resolveDismissSwipe({ dx: 0, dy: -120, elapsedMs: 200 }), false);
  assert.equal(resolveDismissSwipe({ dx: 0, dy: 30, elapsedMs: 400 }), false);

  assert.equal(resolveOpenSwipe({ dx: 0, dy: -60, elapsedMs: 250 }), true);
  assert.equal(resolveOpenSwipe({ dx: 0, dy: -30, elapsedMs: 60 }), true);
  assert.equal(resolveOpenSwipe({ dx: 0, dy: 60, elapsedMs: 200 }), false);
  assert.equal(resolveOpenSwipe({ dx: 0, dy: -15, elapsedMs: 250 }), false);
});

test('rubberBandOffset resists smoothly past limit without changing small drags', () => {
  assert.equal(rubberBandOffset(80, 140), 80);
  assert.equal(rubberBandOffset(-60, 140), -60);
  assert.equal(rubberBandOffset(220, 140), 160);
  assert.equal(rubberBandOffset(-220, 140), -160);
});

test('parseHexRgb and getAccentContrastInk compute reliable contrast foregrounds', () => {
  assert.deepEqual(parseHexRgb('#FF3B5C'), [255, 59, 92]);
  assert.deepEqual(parseHexRgb('#0f0'), [0, 255, 0]);
  assert.deepEqual(parseHexRgb('invalid'), [255, 59, 92]);
  assert.equal(getAccentContrastInk('#FFEB3B'), '#0E0F12');
  assert.equal(getAccentContrastInk('#FFFFFF'), '#0E0F12');
  assert.equal(getAccentContrastInk('#111827'), '#FFFFFF');
  assert.equal(getAccentContrastInk('#E11D48'), '#FFFFFF');
});
