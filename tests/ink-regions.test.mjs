import test from 'node:test';
import assert from 'node:assert/strict';
import { scanInk, recoverReviewFrame, verifiedInkLocation } from '../ink-regions.js';
import { lineTarget } from '../whiteboard-marks.js';

function raster(width, height, rectangles) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const [left, top, right, bottom] of rectangles)
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++)
        data.fill(40, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return scanInk(data, width, height);
}

test('actual ink, separate columns and lines supply stable neutral discussion targets', () => {
  const pixels = raster(200, 110, [
    [8, 10, 14, 19],
    [18, 10, 32, 18],
    [170, 10, 185, 18],
    [9, 48, 50, 57],
  ]);
  assert.equal(pixels.bands.length, 3);
  const targets = pixels.bands.map(lineTarget);
  assert.equal(targets[1].label, 'Handwritten step 2');
  assert.match(targets[1].key, /^ink:2:/);
  assert.ok(targets[0].bounds.right < targets[1].bounds.left);
  assert.ok(targets[1].bounds.bottom < targets[2].bounds.top);
  assert.deepEqual(raster(60, 60, []).bands, []);
  assert.deepEqual(scanInk(new Uint8ClampedArray(4 * 60 * 60), 60, 60).bands, []);
});

test('agreed ink region recovers an error location when numerical boxes are uncertain', () => {
  const row = { left: 60, top: 410, right: 750, bottom: 498 };
  const other = { left: 60, top: 210, right: 750, bottom: 298 };
  const guide = {
    inkBands: [
      { id: 1, bounds: other },
      { id: 2, bounds: row },
    ],
    locateInk: (b) => b,
  };
  assert.deepEqual(verifiedInkLocation(guide, null, null, 2, 2), row);
  assert.equal(verifiedInkLocation(guide, null, null, 2, 1), null);
  assert.equal(verifiedInkLocation(guide, null, null, 5, 5), null);
  assert.equal(verifiedInkLocation(guide, other, null, 2, 2), null);
  assert.equal(verifiedInkLocation(guide, row, row, 2, 1), null);
  assert.equal(verifiedInkLocation({ ...guide, locateInk: () => null }, row, row, 0, 0), null);
  assert.deepEqual(verifiedInkLocation(guide, row, row, 0, 0), row);
});

test('legacy transform matches different world crops and resolutions from the same drawing', () => {
  const ink = [
    [20, 20, 24, 40],
    [30, 32, 42, 38],
    [55, 52, 80, 57],
  ];
  const fromWorld = (rect, origin, scale) => rect.map((n, i) => (n - origin[i % 2]) * scale);
  const saved = raster(
    270,
    150,
    ink.map((r) => fromWorld(r, [0, 0], 2))
  );
  const reference = raster(
    210,
    150,
    ink.map((r) => fromWorld(r, [15, 15], 3))
  );
  assert.deepEqual(
    recoverReviewFrame(saved, reference, { left: 15, top: 15, right: 85, bottom: 65 }),
    { left: 0, top: 0, right: 135, bottom: 75 }
  );
});

test('same outside edges on a different written page do not recover a false live transform', () => {
  const outer = [
    [10, 10, 22, 15],
    [80, 60, 90, 65],
  ];
  const old = raster(100, 80, [...outer, [38, 32, 70, 37]]);
  const other = raster(100, 80, [...outer, [38, 17, 70, 22]]);
  assert.equal(recoverReviewFrame(old, other, { left: 0, top: 0, right: 100, bottom: 80 }), null);
  assert.equal(
    recoverReviewFrame(old, raster(100, 80, []), { left: 0, top: 0, right: 100, bottom: 80 }),
    null
  );
});
