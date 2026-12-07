import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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
  enableHistorySharing,
  enrollmentFor,
  publishProjection,
  studentSnapshot,
  inviteFromHash,
  instructorFromHash,
  inviteUrl,
  reportProjection,
  studentPracticeSetting,
  instructorPracticeSetting,
  setInstructorPracticeSetting,
  stopSharing,
  readNotes,
  refreshNotes,
} = await import('../roster.js');
hooks.deregister();
const { rosterPlacement } = await import('../roster-view.js');
const { publishStudentHistory, instructorHistorySource } = await import('../roster-history.js');
const { sealPracticeLevel } = await import('../practice-channel.js');
const { isPracticeResetId } = await import('../curriculum.js');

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
      const options = typeof arg === 'object' ? arg : { pattern: arg, returnValues: values };
      const pattern = options.pattern.replace(/\*$/, '');
      const g = options.optConfig?.handle ? shared(options.optConfig.handle) : null;
      const items = g ? stores.get(g.from) : own();
      const found = [...items]
        .filter(
          ([k, row]) =>
            k.startsWith((g?.prefix ?? '') + pattern) && !(g && row.options.disableSharing)
        )
        .map(([k, row]) => {
          const key = g ? k.slice(g.prefix.length) : k;
          return options.returnValues ? { key, value: structuredClone(row.value) } : key;
        });
      if (!options.limit) return found;
      // Force multiple pages in fixtures without hundreds of worksheets.
      const start = Number(options.cursor || 0),
        end = start + 2;
      return { items: found.slice(start, end), cursor: end < found.length ? String(end) : null };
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

test('student authorizes full worksheets separately from old summary grants; only pinned instructor can reopen them', async (t) => {
  const f = setup(t),
    student = await addStudent('Practice learner');
  const now = Date.now();
  const entry = {
    id: 'problem-91',
    at: now,
    grade: 9,
    correct: false,
    mode: 'quiz',
    subject: 'math',
    skill: 'linear-models',
    skillLabel: 'Linear models',
    hasWorksheet: true,
    prompt: 'Solve the equation.',
    feedback: 'Try an inverse operation.',
    sheet: {
      mode: 'quiz',
      typed: '8',
      answerMode: 'type',
      problem: { id: 'problem-91', grade: 9, prompt: 'Solve the equation.', steps: ['Divide.'] },
      review: {
        correct: false,
        answerRead: '8',
        feedback: 'Try an inverse operation.',
        annotations: [],
      },
      work: [{ color: '#345', points: [{ x: 1, y: 2 }] }],
      discussions: {
        feedback: {
          label: 'Tutor feedback',
          detail: 'Try an inverse operation.',
          turns: [{ question: 'Why divide?', reply: 'It undoes the multiplication.' }],
        },
      },
    },
  };
  const legacy = Array.from({ length: 5 }, (_, i) => ({
    ...fixture.recent[0],
    id: 'older-' + i,
    hasWorksheet: false,
    revision: 'summary',
  }));
  const store = {
    list: async () => [entry, ...legacy],
    get: async (id) => (id === entry.id ? entry : null),
  };
  f.login(learner);
  await enroll(learner, student.id, instructor);
  assert.equal(await publishStudentHistory(learner, store), false);
  assert.equal(
    f.writes.some((w) => w.key.includes(':history:attempt:')),
    false
  );
  await assert.rejects(() => instructorHistorySource(student.id).list(), /instructor account/);
  await enableHistorySharing(learner);
  assert.equal(await publishStudentHistory(learner, store), true);
  const savedPages = f.writes.filter((w) => w.key.includes(':history:page:')).length;
  assert.equal(savedPages, 1);
  entry.sheet.discussions.feedback.turns.push({
    question: 'What about both sides?',
    reply: 'Keep them equal.',
  });
  assert.equal(await publishStudentHistory(learner, store, entry.id), true);
  assert.equal(f.writes.filter((w) => w.key.includes(':history:page:')).length, savedPages);

  f.login(instructor);
  const src = instructorHistorySource(student.id, [fixture.recent[0], legacy[0]]);
  assert.equal(src.set, undefined);
  assert.equal((await src.list()).length, 7);
  const detail = await src.get(entry.id);
  assert.equal(detail.mode, 'quiz');
  assert.equal(detail.correct, false);
  assert.deepEqual(detail.sheet.work, entry.sheet.work);
  assert.equal(detail.sheet.typed, '8');
  assert.equal(detail.sheet.discussions.feedback.turns.length, 2);
  assert.equal(await src.get('older-3'), null);
  const unbound = await addStudent('Waiting for invitation');
  await assert.rejects(
    () => instructorHistorySource(unbound.id).get(entry.id),
    /has not connected/
  );
  await assert.rejects(() => instructorHistorySource(other).list(), /not in your roster/);
  f.login(other);
  await assert.rejects(() => src.get(entry.id), /instructor account/);
  f.login(learner);
  await stopSharing(learner);
  assert.equal(await publishStudentHistory(learner, store, entry.id), false);
  f.login(instructor);
  await assert.rejects(() => src.get(entry.id), { code: 'kv_handle_not_found' });
});

test('new history enrollment opts in during acceptance and interrupted publishing resumes without duplicating the attempt', async (t) => {
  const f = setup(t),
    student = await addStudent('New enrollment');
  f.login(learner);
  const consent = await enroll(learner, student.id, instructor, { shareHistory: true });
  assert.equal(consent.historyEnabled, true);
  const row = { ...fixture.recent[0], id: 'summary-row', hasWorksheet: false, revision: 'summary' };
  const store = { list: async () => [row], get: async () => null };
  const set = f.kv.set;
  let offline = true;
  f.kv.set = (...args) => {
    if (args[0].includes(':history:summary:') && offline) throw new Error('Offline');
    return set(...args);
  };
  assert.equal(await publishStudentHistory(learner, store), false);
  offline = false;
  assert.equal(await publishStudentHistory(learner, store), true);
  assert.equal(await publishStudentHistory(learner, store), true);
  assert.equal(f.writes.filter((w) => w.key.includes(':history:summary:')).length, 1);
  f.login(instructor);
  assert.equal((await instructorHistorySource(student.id).list())[0].id, 'summary-row');
});

test('legacy step conversations mirror on single updates and catch-up only after the learner opts into history', async (t) => {
  const f = setup(t);
  const student = await addStudent('Original student');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  const row = {
    ...fixture.recent[0],
    hasWorksheet: false,
    hasDiscussions: true,
    revision: 'first',
  };
  const discussions = {
    feedback: {
      label: 'Tutor feedback',
      detail: row.feedback,
      turns: [
        {
          id: 'original',
          question: 'Why count the groups?',
          reply: 'Each group contains the same amount.',
        },
      ],
    },
  };
  const store = {
    get: async () => null,
    getSummary: async (id) => (id === row.id ? row : null),
    getDiscussions: async () => discussions,
    list: async () => [row],
  };
  const reader = instructorHistorySource(student.id, [row]);
  assert.equal(await publishStudentHistory(learner, store, row.id), false);
  await publishProjection(learner, fixture);
  f.login(instructor);
  assert.equal((await reader.list())[0].hasWorksheet, false);
  assert.deepEqual(Object.keys(await reader.getDiscussions(row.id)), []);
  f.login(learner);
  await enableHistorySharing(learner);
  assert.equal(await publishStudentHistory(learner, store, row.id), true);
  f.login(instructor);
  assert.equal(
    (await reader.getDiscussions(row.id)).feedback.turns[0].question,
    'Why count the groups?'
  );
  const first = (await reader.list())[0];
  assert.equal(first.hasDiscussions, true);
  assert.equal(await reader.get(row.id), null);
  f.login(learner);
  discussions.feedback.turns.push({
    id: 'followup',
    question: 'What can I try?',
    reply: 'Draw equal groups.',
  });
  row.revision = 'second';
  assert.equal(await publishStudentHistory(learner, store), true);
  f.login(instructor);
  assert.notEqual((await reader.list())[0].revision, first.revision);
  assert.equal((await reader.getDiscussions(row.id)).feedback.turns[1].reply, 'Draw equal groups.');
  f.login(learner);
  await stopSharing(learner);
  f.login(instructor);
  await assert.rejects(() => reader.getDiscussions(row.id), { code: 'kv_handle_not_found' });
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
  const gradeEight = { grade: 8, at, passed: true };
  const latest = { grade: 1, at, passed: false };
  assert.deepEqual(rosterPlacement(latest, { level: 3 }, gradeEight), {
    available: 'Grade 3',
    assessment: 'Placement starting point · Grade 1',
  });
  assert.equal(rosterPlacement(latest, null, gradeEight).available, 'Algebra I');
  assert.deepEqual(rosterPlacement(null, { level: 14 }), {
    available: 'Calculus BC',
    assessment: 'No placement yet.',
  });
  assert.equal(reportProjection({ placement: { grade: 8, at, passed: 'true' } }).placement, null);
  assert.deepEqual(
    reportProjection({ placement: latest, highestPlacement: gradeEight }).highestPlacement,
    gradeEight
  );
  assert.deepEqual(rosterPlacement(null), {
    available: 'Grade 1',
    assessment: 'No placement yet.',
  });
});

test('instructor can assign, lower and release a highest level across accounts and devices', async (t) => {
  const f = setup(t);
  const student = await addStudent('A learner');
  f.login(learner);
  assert.equal(await studentPracticeSetting(learner), null);
  const enrollment = await enroll(learner, student.id, instructor);
  assert.equal(await studentPracticeSetting(learner), null);
  await assert.rejects(() => setInstructorPracticeSetting(student.id, 14), /instructor account/);
  await assert.rejects(() => instructorPracticeSetting(student.id), /instructor account/);
  f.login(instructor);
  await assert.rejects(() => setInstructorPracticeSetting(student.id, 0), /available/);
  f.allow(false);
  await assert.rejects(() => setInstructorPracticeSetting(student.id, 9), /declined/);
  assert.deepEqual(await instructorPracticeSetting(student.id), { level: null, delivery: 'ready' });
  f.allow(true);
  for (const level of [9, 1, 14]) {
    f.login(instructor);
    assert.deepEqual(await setInstructorPracticeSetting(student.id, level), {
      level,
      delivery: 'ready',
    });
    f.login(learner);
    assert.deepEqual(await studentPracticeSetting(learner), { level });
  }
  f.login(instructor);
  const released = await setInstructorPracticeSetting(student.id, null);
  assert.ok(isPracticeResetId(released.resetId));
  const policy = { level: null, baselineLevel: 14, resetId: released.resetId };
  assert.deepEqual(released, { ...policy, delivery: 'ready' });
  assert.deepEqual(await setInstructorPracticeSetting(student.id, null), released);
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), policy);
  assert.equal(f.grants.size, 2);
  const grant = [...f.grants.values()].find((g) => g.handle !== enrollment.handle);
  assert.equal(grant.access, 'read');
  assert.equal(grant.recipient.uid, learner);
  assert.equal(grant.from, instructor);
  assert.ok(grant.prefix.includes(student.id));
  const rows = await f.kv.list({
    pattern: '*',
    returnValues: true,
    optConfig: { handle: grant.handle },
  });
  assert.equal(rows.length, 4);
  assert.ok(
    rows.every((r) => r.key.startsWith('setting:') && r.value.data && !('level' in r.value))
  );
  f.login(other);
  assert.equal(await studentPracticeSetting(other), null);
  await assert.rejects(() => f.kv.list({ pattern: '*', optConfig: { handle: grant.handle } }));
  f.login(learner);
  await stopSharing(learner);
  assert.equal(await studentPracticeSetting(learner), null);
  f.login(instructor);
  await assert.rejects(() => setInstructorPracticeSetting(student.id, 14));
});

test('an old enrollment can queue an assignment until the learner and instructor reopen their views', async (t) => {
  const f = setup(t);
  const student = await addStudent('Earlier learner');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  await f.kv.del('fieldwork-report:' + student.id + ':practice-pair');
  f.login(instructor);
  const pending = { level: 4, delivery: 'awaiting-student' };
  assert.deepEqual(await setInstructorPracticeSetting(student.id, 4), pending);
  assert.deepEqual(await instructorPracticeSetting(student.id), pending);
  assert.equal(f.grants.size, 1);
  f.login(learner);
  assert.equal(await studentPracticeSetting(learner), null);
  f.login(instructor);
  assert.deepEqual(await instructorPracticeSetting(student.id), {
    level: 4,
    delivery: 'ready',
  });
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), { level: 4 });
});

test('an invited student can be assigned before joining and the owner can restore a revoked return grant', async (t) => {
  const f = setup(t);
  const student = await addStudent('Invited learner');
  assert.deepEqual(await setInstructorPracticeSetting(student.id, 7), {
    level: 7,
    delivery: 'awaiting-student',
  });
  assert.equal(f.grants.size, 0);
  f.login(learner);
  await enroll(learner, student.id, instructor);
  f.login(instructor);
  assert.deepEqual(await instructorPracticeSetting(student.id), { level: 7, delivery: 'ready' });
  const grant = [...f.grants.values()].find((g) => g.from === instructor);
  await f.kv.unshare(grant.handle);
  assert.deepEqual(await instructorPracticeSetting(student.id), {
    level: 7,
    delivery: 'needs-permission',
  });
  assert.deepEqual(await setInstructorPracticeSetting(student.id, 7), {
    level: 7,
    delivery: 'ready',
  });
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), { level: 7 });
});

test('a copied label cannot supersede the connected instructor and offline lookup does not clear a limit', async (t) => {
  const f = setup(t);
  const student = await addStudent('A learner');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  f.login(instructor);
  await setInstructorPracticeSetting(student.id, 3);
  const validGrant = [...f.grants.values()].find((g) => g.from === instructor);
  f.login(other);
  const forged = await f.kv.share({
    prefix: 'other:',
    recipient: { uid: learner },
    access: 'read',
    label: validGrant.label,
  });
  const stamp = '99999999999999-' + crypto.randomUUID();
  await f.kv.set(forged.prefix + 'setting:' + stamp, {
    v: 1,
    iv: '00'.repeat(12),
    data: '00'.repeat(100),
  });
  f.login(learner);
  const listShares = f.kv.listShared;
  f.kv.listShared = async () => ({
    items: [
      { handle: crypto.randomUUID(), access: 'read', label: validGrant.label },
      ...(await listShares()).items,
    ],
  });
  assert.deepEqual(await studentPracticeSetting(learner), { level: 3 });
  f.kv.listShared = async () => {
    throw new Error('offline');
  };
  await assert.rejects(() => studentPracticeSetting(learner), /offline/);
  await assert.rejects(() => studentPracticeSetting(other), /changed/);
});

test('permission to set the instructor’s own level is private to the verified owner', async (t) => {
  const f = setup(t);
  assert.deepEqual(await setInstructorPracticeSetting('self', null), {
    level: null,
    delivery: 'ready',
  });
  assert.deepEqual(await setInstructorPracticeSetting('self', 9), { level: 9, delivery: 'ready' });
  assert.deepEqual(await studentPracticeSetting(instructor), { level: 9 });
  const { resetId } = await setInstructorPracticeSetting('self', null);
  assert.ok(isPracticeResetId(resetId));
  const policy = { level: null, baselineLevel: 9, resetId };
  assert.deepEqual(await studentPracticeSetting(instructor), policy);
  assert.deepEqual(await setInstructorPracticeSetting('self', null), {
    ...policy,
    delivery: 'ready',
  });
  await setInstructorPracticeSetting('self', 9);
  const next = await setInstructorPracticeSetting('self', null);
  assert.equal(next.baselineLevel, 9);
  assert.notEqual(next.resetId, resetId);
  assert.equal(f.grants.size, 0);
  f.login(learner);
  await assert.rejects(() => instructorPracticeSetting('self'), /instructor account/);
  await assert.rejects(() => setInstructorPracticeSetting('self', 9), /instructor account/);
});

test('release before enrollment sends the last assigned level and the original reset ID', async (t) => {
  const f = setup(t);
  const { id } = await addStudent('New learner');
  await setInstructorPracticeSetting(id, 9);
  await setInstructorPracticeSetting(id, 3);
  const release = await setInstructorPracticeSetting(id, null);
  assert.ok(isPracticeResetId(release.resetId));
  const policy = { level: null, baselineLevel: 3, resetId: release.resetId };
  assert.deepEqual(release, { ...policy, delivery: 'awaiting-student' });
  f.login(learner);
  await enroll(learner, id, instructor);
  f.login(instructor);
  assert.deepEqual(await instructorPracticeSetting(id), { ...policy, delivery: 'ready' });
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), policy);
});

test('legacy release is reconstructed from authenticated assignments and repairs a missing delivery', async (t) => {
  const f = setup(t);
  const { id } = await addStudent('Returning learner');
  f.login(learner);
  await enroll(learner, id, instructor);
  const pair = await f.kv.get('fieldwork-report:' + id + ':practice-pair');
  f.login(instructor);
  await setInstructorPracticeSetting(id, 5);
  const grant = [...f.grants.values()].find((g) => g.from === instructor);
  await setInstructorPracticeSetting(id, null);
  const prefix = 'fieldwork-instructor-v1:practice:' + id + ':';
  const { key } = (await f.kv.list(prefix + 'change:*', true)).find(
    (row) => row.value.level === null
  );
  const stamp = key.slice((prefix + 'change:').length);
  const policy = { level: null, resetId: stamp.slice(15), baselineLevel: 5 };
  const oldRelease = { stamp, level: null };
  // Simulate the production schema before releases carried a baseline.
  await f.kv.set(key, { level: null }, { disableSharing: true });
  await f.kv.set(
    prefix + 'sent:' + stamp,
    { channel: pair.channel, handle: grant.handle },
    { disableSharing: true }
  );
  await f.kv.set(grant.prefix + 'setting:' + stamp, await sealPracticeLevel(pair, oldRelease));
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), policy);

  f.login(instructor);
  const older = (await f.kv.list(grant.prefix + 'setting:*')).find((key) => !key.endsWith(stamp));
  await f.kv.del(older);
  f.login(learner);
  await assert.rejects(() => studentPracticeSetting(learner), {
    code: 'practice_baseline_unavailable',
  });
  f.login(instructor);
  assert.deepEqual(await instructorPracticeSetting(id), { ...policy, delivery: 'ready' });
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), policy);
});

test('concurrent releases of an old instructor self assignment share one quiz baseline', async (t) => {
  const f = setup(t);
  await f.kv.set(
    'fieldwork-instructor-v1:practice:self:setting',
    { level: 8 },
    { disableSharing: true }
  );
  assert.deepEqual(await studentPracticeSetting(instructor), { level: 8 });
  const [release, repeat] = await Promise.all([
    setInstructorPracticeSetting('self', null),
    setInstructorPracticeSetting('self', null),
  ]);
  assert.equal(release.baselineLevel, 8);
  assert.ok(isPracticeResetId(release.resetId));
  assert.equal(repeat.resetId, release.resetId);
  const rows = await f.kv.list('fieldwork-instructor-v1:practice:self:change:*', true);
  assert.deepEqual([...new Set(rows.map((row) => row.value.resetId))], [release.resetId]);
});

test('instructor receives valid reset-specific passes across different student devices', async (t) => {
  const f = setup(t);
  const { id } = await addStudent('Two devices');
  const resetId = crypto.randomUUID(),
    otherReset = crypto.randomUUID();
  f.login(learner);
  await enroll(learner, id, instructor);
  await publishProjection(learner, {
    ...fixture,
    resetPasses: { [resetId]: 4, [otherReset]: 15, invalid: 5 },
  });
  const snapshotPrefix = 'fieldwork-report:' + id + ':snapshot:';
  const prior = (await f.kv.list(snapshotPrefix + '*', true))[0].value;
  assert.deepEqual(prior.summary.resetPasses, { [resetId]: 4 });
  await f.kv.set(snapshotPrefix + 'other', {
    ...prior,
    summary: { reviewed: 5, resetPasses: { [otherReset]: 3 } },
  });
  await publishProjection(learner, { ...fixture, reviewed: 1, resetPasses: { [resetId]: 6 } });
  await publishProjection(learner, fixture);
  f.login(instructor);
  const summary = (await studentSnapshot(id)).summary;
  assert.equal(summary.reviewed, 5);
  assert.deepEqual(summary.resetPasses, { [resetId]: 6, [otherReset]: 3 });
});

test('reusing an enrolled invitation does not transfer the assigned level to a second account', async (t) => {
  const f = setup(t);
  const student = await addStudent('Enrolled learner');
  f.login(learner);
  await enroll(learner, student.id, instructor);
  f.login(instructor);
  await studentSnapshot(student.id);
  f.login(other);
  await enroll(other, student.id, instructor);
  f.login(instructor);
  await setInstructorPracticeSetting(student.id, 5);
  f.login(other);
  assert.equal(await studentPracticeSetting(other), null);
  f.login(learner);
  assert.deepEqual(await studentPracticeSetting(learner), { level: 5 });
});
