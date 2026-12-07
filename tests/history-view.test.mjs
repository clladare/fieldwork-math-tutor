import test from 'node:test';
import assert from 'node:assert/strict';
import { historyPage } from '../history-view.js';

const rows = Array.from({ length: 31 }, (_, i) => ({
  id: String(i),
  skill: i % 2 ? 'linear-models' : 'linear-systems',
  subject: i % 2 ? 'math' : 'logic',
  grade: i % 3 ? 9 : 10,
  correct: i % 4 === 1,
  mode: i % 5 ? 'practice' : 'quiz',
}));

test('history pages intersect all four filters, including incorrect results', () => {
  const found = historyPage(rows, { subject: 'math', level: '10', mode: 'quiz', result: 'false' });
  assert.deepEqual(
    found.rows.map((row) => row.id),
    ['15']
  );
  assert.equal(found.total, 1);
  assert.equal(historyPage(rows, { result: 'true' }).total, 8);
  assert.equal(historyPage(rows, { skill: 'linear-models', subject: 'math' }).total, 15);
  assert.equal(historyPage(rows, { skill: 'linear-models', subject: 'logic' }).total, 0);
});

test('every result remains reachable and pages reset into range after filtering', () => {
  const one = historyPage(rows, {}, 1),
    two = historyPage(rows, {}, 2),
    three = historyPage(rows, {}, 99);
  assert.deepEqual([...one.rows, ...two.rows, ...three.rows], rows);
  assert.equal(three.current, 3);
  assert.equal(three.start, 24);
  assert.equal(historyPage([], {}, 2).current, 1);
  assert.equal(
    historyPage([{ subject: undefined, mode: 'practice', correct: false }], { subject: 'math' })
      .total,
    1
  );
});
