import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { practiceCeiling, levelLabel } from '../curriculum.js';

// The production module pins its own fingerprint. Keep this allowlist inside
// this isolated test process so the fixtures cannot change the deployed pin.
const instructor = '12345678-1111-4000-8000-111111111111';
const learner = '22345678-2222-4000-8000-222222222222';
const other = '32345678-3333-4000-8000-333333333333';
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './owner.js' && context.parentURL?.endsWith('/roster.js'))
      return {
        shortCircuit: true,
        url:
          'data:text/javascript,' +
          encodeURIComponent(
            'export async function matchesOwner(id){return id===' +
              JSON.stringify(instructor) +
              ';}'
          ),
      };
    return next(specifier, context);
  },
});
const {
  addStudent,
  listStudents,
  enroll,
  enrollmentFor,
  publishProjection,
  studentSnapshot,
  inviteFromHash,
  instructorFromHash,
  inviteUrl,
  reportProjection,
  stopSharing,
  readNotes,
  refreshNotes,
} = await import('../roster.js');
hooks.deregister();
const { rosterPlacement } = await import('../roster-view.js');

const fixture = {
  reviewed: 2,
  correct: 1,
  placement: { grade: 3, at: Date.UTC(2026, 1, 1) },
  recent: [
    {
      id: 'a',
      at: Date.UTC(2026, 1, 2),
      day: '2026-02-02',
      grade: 3,
      skill: 'products',
      correct: false,
      feedback: 'Count each group.',
      nextStep: 'Multiply equal groups.',
      typedAnswer: '44',
      workImage: 'private board',
    },
  ],
  daily: [
    {
      day: '2026-02-02',
      grade: 3,
      skill: 'products',
      attempts: 2,
      correct: 1,
      timedAttempts: 2,
      timedCorrect: 1,
      correctMs: 7000,
    },
  ],
  accountName: 'private name',
  answerImage: 'private final result',
};

function setup(t) {
  let who = instructor,
    allowed = true;
  const stores = new Map(),
    grants = new Map(),
    requests = [],
    writes = [];
  const old = globalThis.puter;
  const own = () => {
    if (!stores.has(who)) stores.set(who, new Map());
    return stores.get(who);
  };
  function shared(handle) {
    const g = grants.get(handle);
    if (!g || g.recipient.uid !== who) throw { code: 'kv_handle_not_found' };
    return g;
  }
  const kv = {
    get: async (key, opt = {}) => {
      if (!opt.handle) return structuredClone(own().get(key)?.value ?? null);
      const g = shared(opt.handle),
        row = stores.get(g.from)?.get(g.prefix + key);
      return row && !row.options.disableSharing ? structuredClone(row.value) : null;
    },
    set: async (key, value, options = {}) => {
      if (options.onlyIfAbsent && own().has(key)) return false;
      writes.push({ who, key, options });
      own().set(key, { value: structuredClone(value), options });
      return true;
    },
    del: async (key) => own().delete(key),
    list: async (arg, values) => {
      const sharedList = typeof arg === 'object',
        pattern = (sharedList ? arg.pattern : arg).replace(/\*$/, '');
      const g = sharedList ? shared(arg.optConfig.handle) : null;
      const items = g ? stores.get(g.from) : own();
      assert.ok(g ? arg.returnValues : values);
      return [...items]
        .filter(
          ([k, row]) =>
            k.startsWith((g?.prefix ?? '') + pattern) && !(g && row.options.disableSharing)
        )
        .map(([k, row]) => ({
          key: g ? k.slice(g.prefix.length) : k,
          value: structuredClone(row.value),
        }));
    },
    share: async (input) => {
      const old = [...grants.values()].find(
        (g) =>
          g.prefix === input.prefix && g.recipient.uid === input.recipient.uid && g.from === who
      );
      if (old) return old;
      const grant = { ...input, handle: crypto.randomUUID(), from: who, createdAt: Date.now() };
      grants.set(grant.handle, grant);
      return grant;
    },
    listShared: async () => ({
      items: [...grants.values()]
        .filter((g) => g.recipient.uid === who)
        .map((g) => ({
          handle: g.handle,
          label: g.label,
          access: g.access,
          createdAt: g.createdAt,
        })),
    }),
    listSharedByMe: async () => ({ items: [...grants.values()].filter((g) => g.from === who) }),
    unshare: async (handle) => {
      if (grants.get(handle)?.from !== who) throw { code: 'subject_does_not_exist' };
      grants.delete(handle);
    },
  };
  globalThis.puter = {
    auth: { isSignedIn: () => true, getUser: async () => ({ uuid: who }) },
    ai: {
      chat: async () => ({
        message: {
          content: JSON.stringify({
            overview: 'Two first reviews.',
            strengths: [],
            reviewAreas: [],
          }),
        },
      }),
    },
    perms: {
      request: async (type, details) => {
        requests.push({ type, ...details });
        return allowed;
      },
    },
    kv,
  };
  t.after(() => {
    if (old === undefined) delete globalThis.puter;
    else globalThis.puter = old;
  });
  return {
    login: (id) => {
      who = id;
      globalThis.puter.authToken = id;
    },
    allow: (b) => {
      allowed = b;
    },
    requests,
    grants,
    writes,
    kv,
  };
}

test('private roster requires actual instructor identity and invitations contain only opaque IDs', async (t) => {
  const f = setup(t);
  const student = await addStudent('First student');
  const link = await inviteUrl(
    student.id,
    'https://example.test/tutor/?private=ignore',
    instructor
  );
  assert.equal(inviteFromHash(new URL(link).hash), student.id);
  assert.equal(instructorFromHash(new URL(link).hash), instructor);
  assert.doesNotMatch(link, /private|First/);
  assert.equal((await listStudents()).length, 1);
  f.login(learner);
  await assert.rejects(() => addStudent('Unverified'), /instructor account/);
  await assert.rejects(listStudents, /instructor account/);
  await assert.rejects(() => enroll(learner, student.id, other), /verified instructor/);
  await assert.rejects(() => enroll(instructor, student.id, instructor), /changed/);
  assert.equal(f.requests.length, 0);
  f.allow(false);
  await assert.rejects(() => enroll(learner, student.id, instructor), /declined/);
  assert.equal(f.grants.size, 0);
  assert.equal(await enrollmentFor(learner), null);
});

test('student share is narrowly scoped, read-only, opt-in, and excludes submitted material', async (t) => {
  const f = setup(t),
    student = await addStudent('Algebra practice');
  f.login(learner);
  const entry = await enroll(learner, student.id, instructor);
  assert.deepEqual(f.requests, [
    { type: 'kvShare', prefix: 'fieldwork-report:' + student.id + ':', access: 'read' },
  ]);
  const g = f.grants.get(entry.handle);
  assert.deepEqual(g.recipient, { uid: instructor });
  assert.equal(g.access, 'read');
  await publishProjection(learner, fixture);
  assert.equal((await enrollmentFor(learner)).handle, entry.handle);
  assert.ok(
    f.writes
      .filter((s) => s.key === 'fieldwork-enrollment-v1')
      .every((r) => r.options.disableSharing)
  );
  f.login(instructor);
  const snapshot = await studentSnapshot(student.id);
  assert.equal(snapshot.summary.reviewed, 2);
  assert.equal(snapshot.summary.recent[0].feedback, 'Count each group.');
  assert.equal(snapshot.summary.daily[0].correctMs, 7000);
  assert.doesNotMatch(
    JSON.stringify(snapshot.summary),
    /private board|private final|private name|typedAnswer|workImage/
  );
  const report = await refreshNotes(student.id, snapshot.summary);
  assert.equal(report.sample, 1);
  assert.equal((await readNotes(student.id)).report.overview, 'Two first reviews.');
  assert.ok(
    f.writes
      .filter((r) => r.key.startsWith('fieldwork-instructor-v1:'))
      .every((r) => r.who === instructor && r.options.disableSharing)
  );
});

test('first read handle remains bound even when another learner accepts a reused invitation', async (t) => {
  const f = setup(t),
    student = await addStudent('Student');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  await publishProjection(learner, fixture);
  f.login(instructor);
  assert.equal((await studentSnapshot(student.id)).summary.reviewed, 2);
  f.login(other);
  await enroll(other, student.id, instructor);
  await publishProjection(other, { ...fixture, reviewed: 100 });
  f.login(instructor);
  assert.equal((await studentSnapshot(student.id)).summary.reviewed, 2);
  f.login(learner);
  await stopSharing(learner);
  await assert.rejects(() => enroll(learner, student.id, instructor), /new invitation/);
  assert.equal(await publishProjection(learner, fixture), false);
  f.login(instructor);
  const closed = await studentSnapshot(student.id);
  assert.equal(closed.status, 'Sharing stopped');
  assert.equal(closed.summary, null);
  assert.ok(f.writes.find((r) => r.key.includes(':binding:') && r.options.onlyIfAbsent));
});

test('report projection is bounded and ignores arbitrary remote content', () => {
  const large = {
    ...fixture,
    recent: Array.from({ length: 200 }, (_, i) => ({
      ...fixture.recent[0],
      id: String(i),
      feedback: 'x'.repeat(5000),
    })),
  };
  const small = reportProjection(large);
  assert.equal(small.recent.length, 20);
  assert.equal(small.recent[0].feedback.length, 360);
  assert.equal(reportProjection({ reviewed: -2, recent: [null], daily: [{}] }).reviewed, 0);
});

test('a lost grant response can be revoked from a pending enrollment', async (t) => {
  const f = setup(t),
    student = await addStudent('Math practice');
  f.login(learner);
  const share = f.kv.share;
  f.kv.share = async (options) => {
    await share(options);
    throw new Error('Connection interrupted');
  };
  await assert.rejects(() => enroll(learner, student.id, instructor), /interrupted/);
  assert.equal(f.grants.size, 1);
  assert.equal((await enrollmentFor(learner)).handle, undefined);
  await stopSharing(learner);
  assert.equal(f.grants.size, 0);
  assert.equal(await enrollmentFor(learner), null);
});

test('instructor snapshots retain optional placement evidence and show the next available level', async (t) => {
  const f = setup(t);
  const student = await addStudent('Practice levels');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  const at = Date.UTC(2026, 5, 1);
  for (const input of [
    { grade: 8, at },
    { grade: 8, at, passed: true },
    { grade: 1, at, passed: false },
  ]) {
    f.login(learner);
    await publishProjection(learner, { ...fixture, placement: { ...input, practiceCeiling: 14 } });
    f.login(instructor);
    const { summary } = await studentSnapshot(student.id);
    assert.deepEqual(summary.placement, input);
    const view = rosterPlacement(summary.placement);
    assert.deepEqual(
      view,
      input.grade === 8
        ? { available: 'Algebra I', assessment: 'Assessed level · Grade 8' }
        : { available: 'Grade 1', assessment: 'Placement starting point · Grade 1' }
    );
  }
  const firstPass = reportProjection({ placement: { grade: 1, at, passed: true } }).placement;
  assert.equal(rosterPlacement(firstPass).available, 'Grade 2');
  assert.deepEqual(rosterPlacement({ grade: 1, at }), {
    available: 'Grade 1',
    assessment: 'Placement starting point · Grade 1',
  });
  assert.equal(rosterPlacement({ grade: 14, at, passed: true }).available, 'Calculus BC');
  assert.deepEqual(reportProjection({ placement: { grade: 1, at, passed: 'true' } }).placement, {
    grade: 1,
    at,
  });
  assert.deepEqual(rosterPlacement(null), {
    available: levelLabel(practiceCeiling(null)),
    assessment: 'No placement yet.',
  });
});
