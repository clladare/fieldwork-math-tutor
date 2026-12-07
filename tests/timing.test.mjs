import test from 'node:test';
import assert from 'node:assert/strict';
import { QuestionTimer, formatDuration, bindQuestionTimer } from '../timing.js';
import { Progress, timingTrends, read, write } from '../progress.js';
import { practiceCeiling } from '../curriculum.js';

test('active time survives reload, overlapping pauses, unclear reviews and revisions', () => {
  let now = 1000;
  const timer = new QuestionTimer(() => now);
  timer.reset(null, true);
  now += 6000;
  timer.setPaused('dialog', true);
  now += 3000;
  timer.setPaused('hidden', true);
  timer.setPaused('dialog', false);
  now += 45000;
  timer.setPaused('hidden', false);
  now += 1700;
  const draft = timer.snapshot();
  assert.deepEqual(draft, { enabled: true, elapsedMs: 7700, frozen: false });
  now += 60000;
  const restored = new QuestionTimer(() => now);
  restored.reset(draft, false);
  now += 300;
  assert.equal(restored.freeze(), 8000);
  now += 70000;
  assert.equal(restored.freeze(), 8000);
  restored.reset(restored.snapshot(), true);
  now += 5000;
  assert.equal(restored.elapsedMs(), 8000);
  restored.reset(null, false);
  now += 12000;
  assert.equal(restored.freeze(), null);
  assert.equal(formatDuration(3610000), '60:10');
  assert.equal(formatDuration(null), '—');
});

test('visibility and native dialogs checkpoint the draft; clock output stays accessible', (t) => {
  const document = new EventTarget(),
    window = new EventTarget();
  let focused = true,
    dialog = false,
    now = 0,
    openChanged,
    tick,
    saves = 0;
  document.documentElement = {};
  document.visibilityState = 'visible';
  document.hasFocus = () => focused;
  document.querySelector = () => (dialog ? {} : null);
  window.setInterval = (cb) => {
    tick = cb;
    return 1;
  };
  window.clearInterval = () => {};
  const saved = ['document', 'window', 'MutationObserver'].map((k) => [k, globalThis[k]]);
  Object.assign(globalThis, {
    document,
    window,
    MutationObserver: class {
      constructor(fn) {
        openChanged = fn;
      }
      observe() {}
      disconnect() {}
    },
  });
  t.after(() => {
    for (const [k, v] of saved)
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
  });
  const attrs = {},
    output = {
      textContent: '',
      setAttribute(k, v) {
        attrs[k] = v;
      },
    };
  const timer = new QuestionTimer(() => now);
  timer.reset(null, true);
  const binding = bindQuestionTimer(timer, {
    output,
    onSave: () => {
      saves++;
    },
  });
  now = 1300;
  tick();
  assert.equal(output.textContent, '0:01');
  assert.equal(attrs['aria-live'], 'off');
  assert.equal(attrs.role, 'timer');
  dialog = true;
  openChanged();
  now += 10000;
  focused = false;
  window.dispatchEvent(new Event('blur'));
  dialog = false;
  openChanged();
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  now += 10000;
  focused = true;
  window.dispatchEvent(new Event('focus'));
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  now += 700;
  window.dispatchEvent(new Event('pagehide'));
  now += 10000;
  window.dispatchEvent(new Event('pageshow'));
  now += 1000;
  assert.equal(timer.freeze(), 3000);
  assert.ok(saves >= 4);
  binding.destroy();
});

function mockStorage(t) {
  const data = new Map();
  const original = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, val) => data.set(key, val),
  };
  t.after(() => {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  });
}

const problem = (id, grade = 14, skill = 'derivatives') => ({
  id,
  grade,
  skill,
  skillLabel: skill === 'derivatives' ? 'Derivatives' : 'Slope',
  subject: 'math',
});

test('a saved graded sheet can recover its last review once without creating another score or elapsed time', (t) => {
  mockStorage(t);
  const ledger = new Progress(null);
  const sheet = problem('saved-sheet');
  ledger.submit(sheet, false, null, { feedback: 'original' });
  const record = Object.values(ledger.records).find((r) => r.ids?.includes(sheet.id));
  delete record.recent;
  const draft = {
    problem: sheet,
    firstGraded: true,
    review: { correct: false, feedback: 'Check the exponent.', nextStep: 'Differentiate again.' },
  };
  assert.equal(
    ledger.recoverLastReview({ ...draft, review: { ...draft.review, correct: true } }),
    false,
  );
  assert.equal(ledger.recoverLastReview(draft), true);
  assert.equal(ledger.recoverLastReview(draft), false);
  assert.equal(ledger.summary().reviewed, 1);
  assert.equal(ledger.summary().recent[0].elapsedMs, null);
  assert.equal(ledger.summary().recent[0].feedback, 'Check the exponent.');
});

test('rereading the same written steps updates only the matching first review comments', (t) => {
  mockStorage(t);
  const ledger = new Progress(null);
  const sheet = problem('crossed-coefficient', 9, 'linear-models');
  const previous = { correct: false, feedback: 'Check the coefficient.', nextStep: 'Rewrite it.' };
  const revised = {
    correct: false,
    feedback: 'The coefficient multiplies the variable.',
    nextStep: 'Divide both sides by that coefficient.',
  };
  ledger.submit(sheet, false, null, { ...previous, elapsedMs: 8000 });
  const before = ledger.summary();
  assert.equal(
    ledger.updateReviewFeedback(sheet.id, previous, { ...revised, correct: true }),
    false,
  );
  assert.equal(ledger.updateReviewFeedback(sheet.id, previous, revised), true);
  assert.equal(ledger.updateReviewFeedback(sheet.id, previous, revised), false);
  const after = new Progress(null).summary();
  assert.deepEqual(after.recent, [
    { ...before.recent[0], feedback: revised.feedback, nextStep: revised.nextStep },
  ]);
  assert.deepEqual({ ...after, recent: [] }, { ...before, recent: [] });
});

test('historical placements resolve at read time and new pass evidence survives a reload', (t) => {
  mockStorage(t);
  const stamp = 123456;
  const legacy = {
    reviewed: 6,
    correct: 4,
    skills: {},
    last: null,
    updated: stamp,
    ids: [],
    placement: { grade: 8, at: stamp, source: 'quiz' },
  };
  write('record:guest', { archived: legacy });
  const ledger = new Progress(null);
  const previous = ledger.summary().placement;
  assert.deepEqual(previous, { grade: 8, at: stamp, source: 'quiz', passed: true });
  assert.deepEqual(ledger.summary().highestPlacement, previous);
  assert.equal(practiceCeiling(previous), 9);
  let now = stamp;
  t.mock.method(Date, 'now', () => ++now);
  for (const [i, [placement, grade, passed, limit]] of [
    [1, 1, false, 1],
    [{ grade: 1, passed: true }, 1, true, 2],
    [8, 8, true, 9],
    [{ grade: 8, passed: true }, 8, true, 9],
    [{ grade: 14, passed: true }, 14, true, 14],
  ].entries()) {
    assert.ok(ledger.submit(problem('placement-' + i), false, placement, { mode: 'quiz' }));
    const summary = new Progress(null).summary();
    const saved = summary.placement;
    assert.deepEqual(saved, { grade, passed, at: now });
    assert.equal(practiceCeiling(saved), limit);
    assert.equal(practiceCeiling(summary.highestPlacement), Math.max(9, limit));
  }
});

test('a weaker retest on the same device preserves the best pass across reloads and older tabs', (t) => {
  mockStorage(t);
  const ledger = new Progress(null);
  let now = 1000;
  t.mock.method(Date, 'now', () => ++now);
  assert.equal(ledger.summary().highestPlacement, null);
  ledger.submit(problem('advanced'), true, { grade: 9, passed: true }, { mode: 'quiz' });
  const best = ledger.summary().placement;
  ledger.submit(problem('retest'), false, { grade: 8, passed: false }, { mode: 'quiz' });
  const restored = new Progress(null);
  assert.deepEqual(restored.summary().highestPlacement, best);
  assert.equal(restored.summary().placement.passed, false);
  const [deviceId, record] = Object.entries(restored.records).find(([, row]) => row.ids);
  const olderClient = { ...record, placement: { grade: 2, at: ++now }, updated: now };
  delete olderClient.highestPlacement;
  write(restored.key, { [deviceId]: olderClient });
  restored.store();
  const merged = new Progress(null).summary();
  assert.deepEqual(merged.highestPlacement, best);
  assert.equal(merged.placement.grade, 2);
  assert.equal(practiceCeiling(merged.highestPlacement), 10);
});

test('reset progression keeps independent best passing quiz results across resets and devices', (t) => {
  mockStorage(t);
  const ledger = new Progress(null);
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const level = (id) => {
    const summary = new Progress(null).summary();
    return practiceCeiling(
      summary.highestPlacement,
      { level: null, baselineLevel: 2, resetId: id },
      summary.resetPasses,
    );
  };
  const submit = (id, resetId, grade, passed = true, mode = 'quiz') =>
    ledger.submit(problem(id, grade), false, { grade, passed }, { mode, resetId });
  // A final miss can close a real quiz with an earlier pass. The pass, rather
  // than the correctness of the terminal answer, is the evidence for promotion.
  submit('before-reset', undefined, 11);
  submit('in-practice', first, 10, true, 'practice');
  submit('missed', first, 8, false);
  submit('bad-id', 'constructor', 9);
  assert.deepEqual(ledger.summary().resetPasses, {});
  assert.equal(level(first), 2);
  submit('pass-two', first, 2);
  assert.equal(level(first), 3);
  submit('easier-pass', first, 1);
  assert.equal(level(first), 3);
  assert.equal(level(second), 2);
  submit('new-pass', second, 3);
  assert.equal(level(second), 4);
  const [deviceId, record] = Object.entries(ledger.records).find(([, value]) => value.ids);
  // Merge a higher-revision record from an older client that omitted the reset map.
  const olderClient = { ...record, updated: record.updated + 1 };
  delete olderClient.resetPasses;
  ledger.merge(deviceId, olderClient);
  ledger.store();
  assert.deepEqual(new Progress(null).summary().resetPasses, { [first]: 2, [second]: 3 });
  assert.ok(ledger.records[deviceId].updated > olderClient.updated);
  const remote = {
    reviewed: 1,
    correct: 0,
    skills: {},
    ids: ['remote-quiz'],
    updated: 1,
    resetPasses: { [first]: 6, [second]: 1, invalid: 14, [crypto.randomUUID()]: 15 },
  };
  ledger.merge('another-device', remote);
  ledger.store();
  assert.deepEqual(new Progress(null).summary().resetPasses, { [first]: 6, [second]: 3 });
  assert.equal(level(first), 7);
  assert.equal(level(second), 4);
  assert.equal(ledger.summary().highestPlacement.grade, 11);
  assert.equal(ledger.summary().reviewed, 8);
  assert.deepEqual(new Progress({ id: 'unrelated' }).summary().resetPasses, {});
});

test('daily trends weight only first, correct timed responses; legacy counts stay intact', (t) => {
  mockStorage(t);
  const legacy = {
    reviewed: 7,
    correct: 4,
    skills: { Derivatives: { reviewed: 7, correct: 4 } },
    last: null,
    placement: { grade: 8, at: 1200 },
    updated: 1200,
    ids: ['already-counted'],
  };
  write('record:guest', { legacy });
  const ledger = new Progress(null);
  const day1 = new Date(2026, 0, 4, 12).getTime(),
    day2 = new Date(2026, 0, 5, 12).getTime();
  let clock = day1;
  t.mock.method(Date, 'now', () => clock);
  assert.equal(ledger.submit(problem('unknown'), null, null, { elapsedMs: 90 }), false);
  assert.equal(ledger.submit(problem('already-counted'), true, null), false);
  assert.equal(
    ledger.submit(problem('a'), true, null, {
      elapsedMs: 1200,
      mode: 'quiz',
      feedback: 'Found the power.',
    }),
    true,
  );
  assert.equal(
    ledger.submit(problem('b'), false, null, {
      elapsedMs: 90000,
      feedback: 'Check the exponent.',
      workImage: 'image-should-never-be-stored',
    }),
    true,
  );
  assert.equal(ledger.submit(problem('b'), true, null, { elapsedMs: 100 }), false);
  ledger.submit(problem('c'), true, null);
  clock = day2;
  ledger.submit(problem('d'), true, null, { elapsedMs: 3600 });
  ledger.submit(problem('e'), true, 14, { elapsedMs: 4200 });
  ledger.submit(problem('other', 8, 'slope'), true, null, { elapsedMs: 60000 });
  const restored = new Progress(null).summary();
  assert.equal(restored.reviewed, 13);
  assert.equal(restored.correct, 9);
  assert.deepEqual(restored.skills.Derivatives, { reviewed: 12, correct: 8 });
  assert.equal(restored.placement.grade, 14);
  assert.equal(restored.recent.length, 6);
  assert.equal(restored.recent.find((r) => r.id === 'b').feedback, 'Check the exponent.');
  assert.doesNotMatch(JSON.stringify(read('record:guest', {})), /workImage|image-should-never/);
  const all = timingTrends(restored, { subject: 'math', grade: 14, skill: 'derivatives' });
  assert.equal(all.days.length, 2);
  assert.equal(all.days[0].timedCorrect, 1);
  assert.equal(all.days[0].meanMs, 1200);
  assert.equal(all.days[1].meanMs, 3900);
  assert.equal(all.totals.meanMs, 3000);
  assert.equal(all.totals.timedAttempts, 4);
  assert.equal(all.totals.attempts, 5);
  assert.equal(all.totals.correct, 4);
  assert.equal(timingTrends(restored, { from: '2026-01-05', grade: 14 }).days.length, 1);
  assert.equal(timingTrends(restored, { grade: 9 }).totals.meanMs, null);
});

test('private sync retries a partially written historical record and retains recent feedback bounds', async (t) => {
  mockStorage(t);
  const remote = new Map(),
    original = globalThis.puter;
  let rejectDay = true;
  globalThis.puter = {
    auth: { isSignedIn: () => true, getUser: async () => ({ uuid: 'tester' }) },
    ai: {},
    kv: {
      set: async (key, value, opts) => {
        assert.equal(opts.disableSharing, true);
        if (rejectDay && value.kind === 'daily-v1') throw new Error('offline');
        remote.set(key, structuredClone(value));
        return true;
      },
      list: async () => [...remote].map(([key, value]) => ({ key, value })),
    },
  };
  t.after(() => {
    if (original === undefined) delete globalThis.puter;
    else globalThis.puter = original;
  });
  const ledger = new Progress({ id: 'tester' });
  ledger.submit(problem('r1'), false, null, { elapsedMs: 500 });
  await ledger.pending;
  assert.match(ledger.syncState, /pending/);
  rejectDay = false;
  for (let i = 2; i <= 45; i++)
    ledger.submit(problem('r' + i), true, null, { elapsedMs: 1000, feedback: 'Reviewed' });
  const resetId = crypto.randomUUID();
  ledger.submit(
    problem('after-reset', 3),
    false,
    { grade: 3, passed: true },
    { mode: 'quiz', resetId },
  );
  await ledger.pending;
  assert.equal(remote.size, 2);
  // A stale tab with a same-timestamp revision published before it knew the
  // new reset field. The device with the pass must repair the remote copy.
  const synced = [...remote].find(([, record]) => record.ids);
  delete synced[1].resetPasses;
  await ledger.sync();
  assert.deepEqual(remote.get(synced[0]).resetPasses, { [resetId]: 3 });
  write('record:tester', {});
  const other = new Progress({ id: 'tester' });
  await other.sync(() => {});
  const summary = other.summary();
  assert.equal(summary.reviewed, 46);
  assert.deepEqual(summary.resetPasses, { [resetId]: 3 });
  assert.equal(summary.recent.length, 40);
  assert.equal(timingTrends(summary).totals.meanMs, 1000);
});
