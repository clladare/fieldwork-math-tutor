import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HistoryStore,
  listRemoteHistory,
  readRemoteDiscussions,
  readRemoteHistory,
  writeRemoteDiscussions,
  writeRemoteHistory,
} from '../history-store.js';

const sheet = {
  mode: 'quiz',
  problem: {
    id: 'q1',
    grade: 9,
    skill: 'linear-models',
    skillLabel: 'Linear models',
    prompt: 'Solve the equation.',
    expression: '5h = 25',
    answer: '5',
    steps: ['Divide both sides by 5.'],
  },
  review: {
    correct: false,
    feedback: 'Check the cancellation.',
    nextStep: 'Use the inverse operation.',
    answerRead: '20',
    annotations: [],
  },
  typed: '20',
  answerMode: 'type',
  work: [{ color: '#000000', width: 2, points: [{ x: 3, y: 7, p: 0.6 }] }],
  answer: [],
};
function storage() {
  const data = new Map(),
    dirty = new Set(),
    scans = [],
    uploads = [];
  return {
    data,
    scans,
    uploads,
    async get(key) {
      return structuredClone(data.get(key) ?? null);
    },
    async set(key, value, { onlyIfAbsent, pending = true } = {}) {
      uploads.push(key);
      if (data.has(key) && onlyIfAbsent) return false;
      data.set(key, structuredClone(value));
      if (pending) dirty.add(key);
      return true;
    },
    async list(pattern, values = true) {
      scans.push([pattern, values]);
      return [...data]
        .filter(([key]) => key.startsWith(pattern.slice(0, -1)))
        .map(([key, value]) => (values ? { key, value: structuredClone(value) } : key));
    },
    async dirtyKeys() {
      return [...dirty];
    },
    async clean(key, value) {
      dirty.delete(key);
      if (value != null) data.set(key, value);
    },
  };
}
const inputs = { id: 'q1', grade: 9, at: 10000, mode: 'quiz', correct: false, sheet };
const thread = (turns) => ({
  next: { label: 'Next step', detail: 'Use the inverse operation.', turns },
});

test('a legacy result with saved feedback keeps its questions and replies without acquiring a fabricated worksheet', async () => {
  const cache = storage(),
    remote = storage(),
    shared = storage();
  const store = new HistoryStore({ id: 'learner' }, { cache, remote: async () => remote });
  const legacy = {
    ...inputs,
    id: 'legacy',
    feedback: 'Check the sign when subtracting.',
    hasWorksheet: false,
  };
  await store.retainSummaries([legacy]);
  await store.sync();
  const [before] = await store.list();
  assert.equal(before.revision, 'summary');
  assert.equal(before.hasDiscussions, false);
  await store.saveDiscussions(
    'legacy',
    thread([
      {
        id: 'legacy-followup',
        at: 20,
        question: 'Which sign?',
        reply: 'The minus before the parentheses.',
      },
    ])
  );
  await store.sync();
  const [after] = await store.list();
  assert.equal(after.hasWorksheet, false);
  assert.equal(after.hasDiscussions, true);
  assert.notEqual(after.revision, before.revision);
  assert.equal(await store.get('legacy'), null);
  const summary = await store.getSummary('legacy');
  assert.equal(summary.feedback, legacy.feedback);
  const discussions = await store.getDiscussions('legacy');
  assert.equal(discussions.next.turns[0].reply, 'The minus before the parentheses.');
  await writeRemoteHistory(shared, { ...summary, discussions });
  assert.deepEqual(await listRemoteHistory(shared), await listRemoteHistory(remote));
  assert.deepEqual(await readRemoteDiscussions(shared, 'legacy'), discussions);
  assert.equal(await readRemoteHistory(shared, 'legacy'), null);
  assert.equal(
    [...shared.data.keys()].some((k) => k.startsWith('page:')),
    false
  );
});

test('restoring an already archived desk does not upload media, duplicate its ledger row, or retransmit discussions', async () => {
  const cache = storage(),
    remote = storage();
  const store = new HistoryStore({ id: 'student' }, { cache, remote: async () => remote });
  const discussions = thread([
    { id: 'one', at: 1, question: 'First?', reply: 'First.' },
    { id: 'two', at: 2, question: 'Second?', reply: 'Second.' },
  ]);
  await store.save({ ...sheet, discussions }, { at: 10000 });
  await store.sync();
  remote.uploads.length = 0;
  await store.retainSummaries([inputs]);
  await store.save({ ...sheet, discussions }, { at: 10000 });
  await store.sync();
  assert.deepEqual(remote.uploads, []);
  assert.equal(await remote.get('summary:q1'), null);
  const mirrored = storage();
  const opened = await store.get('q1');
  await writeRemoteHistory(mirrored, opened);
  mirrored.uploads.length = 0;
  await writeRemoteHistory(mirrored, opened);
  assert.deepEqual(mirrored.uploads, []);
});

test('history keeps all results, supports metadata upgrades and lists no image or conversation payloads', async () => {
  const backend = storage();
  for (let n = 0; n < 53; n++)
    await writeRemoteHistory(backend, { ...inputs, id: 'q' + n, hasWorksheet: false });
  assert.equal((await listRemoteHistory(backend)).length, 53);
  assert.equal(await readRemoteHistory(backend, 'q20'), null);
  await writeRemoteHistory(backend, inputs);
  backend.scans.length = 0;
  const rows = await listRemoteHistory(backend);
  assert.equal(rows.length, 53);
  assert.equal(rows.find((x) => x.id === 'q1').hasWorksheet, true);
  assert.equal(rows.find((x) => x.id === 'q1').expression, '5h = 25');
  assert.ok(
    !backend.scans.some(
      ([pattern, values]) =>
        pattern.startsWith('page:') || (pattern.startsWith('dialog:') && values)
    )
  );
  const full = await readRemoteHistory(backend, 'q1');
  assert.equal(full.sheet.problem.answer, '5');
  assert.equal(full.sheet.mode, 'quiz');
  assert.deepEqual(full.sheet.work, sheet.work);
});

test('retries after interruption publish complete snapshots only and preserve initial answer', async () => {
  const backend = storage();
  let interrupt = true;
  const broken = {
    ...backend,
    async set(key, value, options) {
      if (key.startsWith('page:') && key.endsWith(':1') && interrupt) {
        interrupt = false;
        throw new Error('temporarily offline');
      }
      return backend.set(key, value, options);
    },
  };
  const large = {
    ...inputs,
    sheet: {
      ...sheet,
      work: [{ points: Array.from({ length: 9000 }, () => ({ x: 1, y: 2, p: 0.5 })) }],
    },
  };
  await assert.rejects(writeRemoteHistory(broken, large), /temporarily/);
  assert.deepEqual(await listRemoteHistory(backend), []);
  await writeRemoteHistory(broken, large);
  assert.equal((await readRemoteHistory(backend, 'q1')).sheet.work[0].points.length, 9000);
  const pages = backend.uploads.length;
  await writeRemoteHistory(backend, { ...inputs, sheet: { ...sheet, typed: '999' } });
  assert.equal(backend.uploads.length, pages);
  assert.equal((await readRemoteHistory(backend, 'q1')).sheet.typed, '20');
  assert.ok(
    [...backend.data]
      .filter(([k]) => k.startsWith('page:'))
      .every(([, v]) => JSON.stringify(v).length < 400000)
  );
});

test('simultaneous discussion updates merge across independent devices, retries and sharing', async () => {
  const backend = storage();
  const a = { id: 'a', at: 11, question: 'Why?', reply: 'Divide.' },
    b = { id: 'b', at: 12, question: 'Why?', reply: 'Divide.' };
  await writeRemoteHistory(backend, inputs);
  const before = (await listRemoteHistory(backend))[0].revision;
  await Promise.all([
    writeRemoteDiscussions(backend, 'q1', thread([b])),
    writeRemoteDiscussions(backend, 'q1', thread([a])),
  ]);
  await writeRemoteDiscussions(backend, 'q1', thread([a]));
  const row = await readRemoteHistory(backend, 'q1');
  assert.deepEqual(row.sheet.discussions.next.turns, [a, b]);
  const source = (await listRemoteHistory(backend))[0].revision;
  assert.notEqual(source, before);
  const replica = storage();
  await writeRemoteHistory(replica, row);
  assert.equal((await listRemoteHistory(replica))[0].revision, source);
});

test('offline saves, rereads and legacy turns survive restart and converge with a read-only replica', async () => {
  const cache = storage(),
    remote = storage();
  const offline = new HistoryStore(
    { id: 'one' },
    {
      cache,
      remote: async () => {
        throw new Error('offline');
      },
    }
  );
  await offline.save(
    { ...sheet, discussions: thread([{ question: 'When?', reply: 'Now.' }]) },
    { at: 10000, elapsedMs: 136 }
  );
  await offline.pending.catch(() => {});
  await offline.updateReview('q1', { review: { ...sheet.review, feedback: 'Revised reading.' } });
  await offline.pending.catch(() => {});
  offline.close();
  const online = new HistoryStore({ id: 'one' }, { cache, remote: async () => remote });
  await online.sync();
  const archived = await readRemoteHistory(remote, 'q1');
  assert.equal(archived.feedback, 'Revised reading.');
  assert.equal(archived.baseSheet.review.feedback, sheet.review.feedback);
  assert.equal(archived.elapsedMs, 136);
  assert.equal(archived.sheet.discussions.next.turns.length, 1);
  const shared = storage();
  await writeRemoteHistory(shared, archived);
  assert.deepEqual(await listRemoteHistory(shared), await listRemoteHistory(remote));
  assert.equal((await readRemoteHistory(shared, 'q1')).sheet.review.feedback, 'Revised reading.');
  assert.ok(
    remote.uploads.findIndex((k) => k.startsWith('page:')) <
      remote.uploads.findIndex((k) => k.startsWith('attempt:'))
  );
});

test('switching authenticated accounts prevents cloud access and cannot return the previous account cache', async () => {
  const prior = globalThis.puter;
  let username = 'a',
    accesses = 0;
  globalThis.puter = {
    authToken: 't',
    auth: { isSignedIn: () => true, getUser: async () => ({ uuid: username }) },
    kv: {
      list: async () => {
        accesses++;
        return { items: [], cursor: null };
      },
      set: async () => {
        accesses++;
        return true;
      },
    },
  };
  const store = new HistoryStore({ id: 'a' }, { cache: storage() });
  try {
    await store.save(sheet, { at: 10000 });
    await store.sync();
    username = 'b';
    const count = accesses;
    await assert.rejects(store.list(), /account changed/);
    assert.equal(accesses, count);
  } finally {
    globalThis.puter = prior;
  }
});
