import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanAnnotations } from '../markup.js';

const note = { observed: '6 × 7 = 41', correction: 'Count six groups of seven again.' };
const bounds = { left: 30, top: 20, right: 450, bottom: 270 };

test('older reviews, unreadable steps and incomplete suggestions yield no marks', () => {
  assert.deepEqual(cleanAnnotations(undefined), []);
  assert.deepEqual(
    cleanAnnotations([
      null,
      {},
      { observed: '', correction: 'Guess.' },
      { ...note, correction: '' },
    ]),
    []
  );
});

test('invalid, whole-page, or whitespace bounds preserve the correction only as text', () => {
  for (const invalid of [
    null,
    { ...bounds, top: -1 },
    { ...bounds, right: 0 },
    { ...bounds, top: Infinity },
    { ...bounds, left: '30' },
    { left: 0, top: 0, right: 1000, bottom: 1000 },
  ]) {
    assert.deepEqual(cleanAnnotations([{ ...note, bounds: invalid }]), [{ ...note, bounds: null }]);
  }
  assert.deepEqual(
    cleanAnnotations([{ ...note, bounds }], () => null),
    [{ ...note, bounds: null }]
  );
});

test('valid located notes survive serialization, with at most three displayed', () => {
  const source = Array(5).fill({ ...note, bounds });
  const result = cleanAnnotations(source, (box) => ({ ...box, left: box.left + 10 }));
  assert.equal(result.length, 3);
  assert.equal(result[0].bounds.left, 40);
  assert.equal(bounds.left, 30);
  assert.deepEqual(cleanAnnotations(JSON.parse(JSON.stringify(result))), result);
});
