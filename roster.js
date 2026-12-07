import { matchesOwner } from './owner.js';
import { MAX_LEVEL, gradeSkills, isPracticeResetId, mergeResetPasses } from './curriculum.js';
import { generatePerformanceReport } from './tutor.js';
import { newPracticePair, openPracticeLevel, sealPracticeLevel } from './practice-channel.js';

const adminPrefix = 'fieldwork-instructor-v1:';
const studentPrefix = adminPrefix + 'student:';
const enrollmentKey = 'fieldwork-enrollment-v1';
const privateEntry = { disableSharing: true };
const createOnly = { disableSharing: true, onlyIfAbsent: true };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sharePrefix = (id) => 'fieldwork-report:' + id + ':';
const shareLabel = (id) => 'Fieldwork ' + id;
const isUuid = (s) => typeof s === 'string' && uuidPattern.test(s);
const num = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const date = (n) => (num(n) && n <= 8.64e15 ? n : 0);
const gradeOk = (n) => Number.isInteger(n) && n > 0 && n <= MAX_LEVEL;
const dayOk = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const clip = (s, n) =>
  typeof s === 'string'
    ? s
        .replace(/data:image\/[^\s]+/gi, '')
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, n)
    : '';
const skills = new Map();
for (let grade = 1; grade <= MAX_LEVEL; grade++) {
  for (const item of gradeSkills(grade)) skills.set(grade + ':' + item.id, item.label);
}

export function inviteFromHash(hash) {
  const id = new URLSearchParams(String(hash).replace(/^#/, '')).get('enroll');
  return isUuid(id) ? id.toLowerCase() : null;
}

export function instructorFromHash(hash) {
  const id = new URLSearchParams(String(hash).replace(/^#/, '')).get('instructor');
  return isUuid(id) ? id.toLowerCase() : null;
}

export async function inviteUrl(id, page, ownerUuid) {
  if (!isUuid(id) || !isUuid(ownerUuid)) throw new Error('This invitation is invalid.');
  if (!(await matchesOwner(await verifiedAccount(ownerUuid))))
    throw new Error('Verify the instructor account to create this invitation.');
  const link = new URL(page);
  link.search = '';
  link.hash = new URLSearchParams({ enroll: id, instructor: ownerUuid }).toString();
  return link.href;
}

// This allowlist is also applied when reading a student's untrusted shared
// record. Account details, strokes, questions and submitted answers stay out.
function projectPlacement(input) {
  if (!gradeOk(input?.grade) || ('passed' in input && typeof input.passed !== 'boolean'))
    return null;
  const placement = { grade: input.grade, at: date(input.at) };
  if (typeof input.passed === 'boolean') placement.passed = input.passed;
  return placement;
}

export function reportProjection(input) {
  const reviewed = num(input?.reviewed),
    correct = Math.min(reviewed, num(input?.correct));
  const placement = projectPlacement(input?.placement);
  const highestPlacement = projectPlacement(input?.highestPlacement);
  const resetPasses = {};
  mergeResetPasses(resetPasses, input?.resetPasses);
  const recent = [];
  for (const item of Array.isArray(input?.recent) ? input.recent : []) {
    const skillLabel = skills.get(item?.grade + ':' + item?.skill);
    if (!skillLabel || !date(item.at) || !clip(item.id, 100) || typeof item.correct !== 'boolean')
      continue;
    recent.push({
      id: clip(item.id, 100),
      at: item.at,
      day: dayOk(item.day) ? item.day : new Date(item.at).toISOString().slice(0, 10),
      subject: 'math',
      grade: item.grade,
      skill: item.skill,
      skillLabel,
      correct: item.correct,
      mode: item.mode === 'quiz' ? 'quiz' : 'practice',
      elapsedMs:
        Number.isSafeInteger(item.elapsedMs) && item.elapsedMs >= 0 ? item.elapsedMs : null,
      feedback: clip(item.feedback, 360),
      nextStep: clip(item.nextStep, 200),
    });
  }
  recent.sort((a, b) => b.at - a.at);
  const daily = [];
  for (const item of Array.isArray(input?.daily) ? input.daily : []) {
    const skillLabel = skills.get(item?.grade + ':' + item?.skill);
    if (!skillLabel || !dayOk(item.day)) continue;
    const attempts = num(item.attempts),
      right = Math.min(attempts, num(item.correct));
    const timedAttempts = Math.min(attempts, num(item.timedAttempts));
    const timedCorrect = Math.min(right, timedAttempts, num(item.timedCorrect));
    daily.push({
      day: item.day,
      subject: 'math',
      grade: item.grade,
      skill: item.skill,
      skillLabel,
      attempts,
      correct: right,
      timedAttempts,
      timedCorrect,
      correctMs: timedCorrect ? num(item.correctMs) : 0,
    });
  }
  daily.sort((a, b) => b.day.localeCompare(a.day));
  // Whole days keep the instructor's selected date range internally consistent.
  const cutoff = daily[200]?.day;
  return {
    reviewed,
    correct,
    placement,
    ...(highestPlacement ? { highestPlacement } : {}),
    resetPasses,
    recent: recent.slice(0, 20),
    daily: daily.slice(0, 200).filter((row) => !cutoff || row.day > cutoff),
  };
}

function requireId(id) {
  if (!isUuid(id)) throw new Error('This student invitation is invalid.');
}
function client() {
  const puter = globalThis.puter;
  if (!puter?.auth?.isSignedIn()) throw new Error('Sign in to open this account.');
  return puter;
}
export async function verifiedAccount(expected) {
  const puter = client(),
    token = puter.authToken;
  const user = await puter.auth.getUser();
  if (!isUuid(user?.uuid) || (expected && user.uuid !== expected) || token !== puter.authToken)
    throw new Error('The signed-in account has changed. Reopen this view.');
  return user.uuid;
}

async function ownerClient() {
  const puter = client(),
    token = puter.authToken;
  if (!(await matchesOwner(await verifiedAccount())) || puter.authToken !== token)
    throw new Error('This area is available to the instructor account.');
  return puter;
}
async function ownerRead(key) {
  return (await ownerClient()).kv.get(key);
}
async function ownerWrite(key, value, options = privateEntry) {
  return (await ownerClient()).kv.set(key, value, options);
}
const studentKey = (id) => studentPrefix + id;
const bindingKey = (id) => adminPrefix + 'binding:' + id;
const notesKey = (id) => adminPrefix + 'notes:' + id;

export async function addStudent(name) {
  const label = clip(name, 70);
  if (!label) throw new Error('Enter a name for this student.');
  const id = crypto.randomUUID(),
    student = { id, name: label, createdAt: Date.now() };
  if (!(await ownerWrite(studentKey(id), student, createOnly)))
    throw new Error('Try creating the invitation again.');
  return student;
}
export async function listStudents() {
  const entries = await (await ownerClient()).kv.list(studentPrefix + '*', true);
  return entries
    .map((e) => e.value)
    .filter((s) => isUuid(s?.id) && typeof s.name === 'string')
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function enrollmentFor(userId) {
  await verifiedAccount(userId);
  const entry = await client().kv.get(enrollmentKey);
  if (!isUuid(entry?.owner) || !isUuid(entry.id) || !(await matchesOwner(entry.owner))) return null;
  if (!entry.handle || entry.historyEnabled === true) return entry;
  await verifiedAccount(userId);
  const consent = await client().kv.get(enrollmentKey + ':history:' + entry.id);
  return consent?.handle === entry.handle ? { ...entry, historyEnabled: true } : entry;
}

export async function enroll(userId, id, instructor, { shareHistory = false } = {}) {
  requireId(id);
  if (!isUuid(instructor) || !(await matchesOwner(instructor)))
    throw new Error('This invitation does not match the verified instructor.');
  const actual = await verifiedAccount(userId);
  if (await matchesOwner(actual))
    throw new Error('Open this invitation with the student’s own Puter account.');
  const existing = await enrollmentFor(userId);
  if (existing && existing.id !== id)
    throw new Error('This account already has a different student invitation.');
  if (existing?.handle) return shareHistory ? enableHistorySharing(userId) : existing;
  if (await client().kv.get(enrollmentKey + ':stopped:' + id))
    throw new Error('Ask your instructor for a new invitation after stopping this share.');
  const prefix = sharePrefix(id);
  const allowed = await client().perms.request('kvShare', { prefix, access: 'read' });
  if (!allowed) throw new Error('Sharing was declined. You can continue practicing.');
  await verifiedAccount(userId);
  const pending = { owner: instructor, id };
  const reserved = await client().kv.set(enrollmentKey, pending, createOnly);
  if (!reserved && (await enrollmentFor(userId))?.id !== id)
    throw new Error('A different invitation is connected to this account.');
  await verifiedAccount(userId);
  // No progress exists under this prefix until explicit acceptance succeeds.
  await client().kv.set(prefix + 'meta', { v: 1, invite: id });
  await verifiedAccount(userId);
  const grant = await client().kv.share({
    prefix,
    recipient: { uid: instructor },
    access: 'read',
    label: shareLabel(id),
    notify: false,
  });
  if (!grant?.handle || grant.access !== 'read')
    throw new Error('Puter could not create the read-only share.');
  const entry = { ...pending, handle: grant.handle, historyEnabled: shareHistory };
  await verifiedAccount(userId);
  await client().kv.set(enrollmentKey, entry, privateEntry);
  await preparePracticePair(userId, id);
  return entry;
}

// Older enrollments explicitly limited the grant to summary data. Upgrade
// only after the student selects the worksheet-sharing control.
export async function enableHistorySharing(userId) {
  const entry = await enrollmentFor(userId);
  if (!entry?.handle) throw new Error('Connect to your instructor first.');
  if (entry.historyEnabled === true) return entry;
  await verifiedAccount(userId);
  // This scoped flag cannot recreate a concurrently removed enrollment.
  await client().kv.set(
    enrollmentKey + ':history:' + entry.id,
    { handle: entry.handle },
    privateEntry
  );
  return { ...entry, historyEnabled: true };
}

let ephemeralPublisher;
function publisherId(invite) {
  const key = 'fieldwork-report-publisher-v1:' + invite;
  try {
    let id = localStorage.getItem(key);
    if (!isUuid(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return (ephemeralPublisher ??= crypto.randomUUID());
  }
}

export async function publishProjection(userId, summary) {
  const entry = await enrollmentFor(userId);
  if (!entry?.handle) return false;
  const value = {
    v: 1,
    invite: entry.id,
    publishedAt: Date.now(),
    historyEnabled: entry.historyEnabled === true,
    summary: reportProjection(summary),
  };
  const key = sharePrefix(entry.id) + 'snapshot:' + publisherId(entry.id);
  await verifiedAccount(userId);
  const prior = await client().kv.get(key);
  if (num(prior?.summary?.reviewed) > value.summary.reviewed) {
    const summary = reportProjection(prior.summary);
    if (!mergeResetPasses(summary.resetPasses, value.summary.resetPasses)) return false;
    value.summary = summary;
  } else {
    mergeResetPasses(value.summary.resetPasses, prior?.summary?.resetPasses);
  }
  await verifiedAccount(userId);
  await client().kv.set(key, value);
  return true;
}

async function findShare(id) {
  const pinned = await ownerRead(bindingKey(id));
  if (pinned?.handle) return pinned.handle;
  let cursor;
  do {
    const page = await (
      await ownerClient()
    ).kv.listShared({ limit: 100, ...(cursor ? { cursor } : {}) });
    for (const share of page.items) {
      if (share.label !== shareLabel(id) || share.access !== 'read') continue;
      let meta;
      try {
        meta = await (await ownerClient()).kv.get('meta', { handle: share.handle });
      } catch {
        continue;
      }
      if (meta?.v !== 1 || meta.invite !== id) continue;
      await ownerWrite(bindingKey(id), { handle: share.handle }, createOnly);
      return (await ownerRead(bindingKey(id)))?.handle;
    }
    cursor = page.cursor;
  } while (cursor);
  return null;
}

export async function studentSnapshot(id) {
  requireId(id);
  const student = await ownerRead(studentKey(id));
  if (student?.id !== id) throw new Error('This student is not in your roster.');
  const handle = await findShare(id);
  if (!handle) return { student, status: 'Invited', summary: null };
  let entries;
  try {
    entries = await (
      await ownerClient()
    ).kv.list({ pattern: 'snapshot:*', returnValues: true, optConfig: { handle } });
  } catch (error) {
    if (
      ['kv_handle_not_found', 'subject_does_not_exist', 'kv_handle_access_denied'].includes(
        error?.code
      )
    )
      return { student, status: 'Sharing stopped', summary: null };
    throw error;
  }
  const snapshots = entries
    .map((e) => e.value)
    .filter((v) => v?.invite === id && v.v === 1 && date(v.publishedAt))
    .sort(
      (a, b) => num(b.summary?.reviewed) - num(a.summary?.reviewed) || b.publishedAt - a.publishedAt
    );
  const summary = snapshots.length ? reportProjection(snapshots[0].summary) : null;
  if (summary) {
    for (const snapshot of snapshots)
      mergeResetPasses(summary.resetPasses, snapshot.summary?.resetPasses);
  }
  return {
    student,
    status: 'Connected',
    historyEnabled: snapshots[0]?.historyEnabled === true,
    summary,
    at: snapshots[0]?.publishedAt,
  };
}

// The private roster lookup and pinned share prevent caller-supplied handles
// or invitations from selecting another account's worksheets.
export async function instructorHistoryGrant(id, { allowInvited = false } = {}) {
  requireId(id);
  if ((await ownerRead(studentKey(id)))?.id !== id)
    throw new Error('This student is not in your roster.');
  const handle = await findShare(id);
  if (!handle && allowInvited) return null;
  if (!handle) throw new Error('This student has not connected yet.');
  const puter = await ownerClient();
  const token = puter.authToken;
  const meta = await puter.kv.get('meta', { handle });
  if (meta?.invite !== id || meta.v !== 1 || puter.authToken !== token)
    throw new Error('This student’s share is unavailable.');
  return { handle, puter, token };
}

const practiceKey = (id) => adminPrefix + 'practice:' + id + ':';
const returnPrefix = (id) => 'fieldwork-practice:' + id + ':';
const returnLabel = (id) => 'Fieldwork practice ' + id;
const validLevel = (level) => level === null || gradeOk(level);
const validStamp = (stamp) =>
  typeof stamp === 'string' && /^\d{14}-[0-9a-f-]{36}$/.test(stamp) && isUuid(stamp.slice(15));

function validatePracticePair(pair, invite, student) {
  if (
    pair?.v !== 1 ||
    pair.invite !== invite ||
    !isUuid(pair.student) ||
    (student && pair.student !== student) ||
    !isUuid(pair.channel) ||
    typeof pair.secret !== 'string' ||
    !/^[0-9a-f]{64}$/.test(pair.secret)
  )
    throw new Error('The student connection could not be verified. Reopen the practice desk.');
  return pair;
}

function checkSession(puter, token) {
  if (globalThis.puter !== puter || !puter.auth.isSignedIn() || puter.authToken !== token)
    throw new Error('The signed-in account changed. Reopen the practice desk.');
}

// Older enrollments already granted this exact instructor read access to the
// report prefix. Publish the return address through that existing relationship.
async function preparePracticePair(userId, id) {
  const puter = client(),
    token = puter.authToken;
  await verifiedAccount(userId);
  const key = sharePrefix(id) + 'practice-pair';
  let pair = await puter.kv.get(key);
  if (pair == null) {
    checkSession(puter, token);
    await puter.kv.set(key, newPracticePair(id, userId), { onlyIfAbsent: true });
    checkSession(puter, token);
    pair = await puter.kv.get(key);
  }
  checkSession(puter, token);
  return validatePracticePair(pair, id, userId);
}

async function settingRows(puter, token, prefix, handle) {
  const rows = [];
  let cursor;
  do {
    checkSession(puter, token);
    const page = await puter.kv.list({
      pattern: prefix + '*',
      returnValues: true,
      limit: 100,
      ...(handle ? { optConfig: { handle } } : {}),
      ...(cursor ? { cursor } : {}),
    });
    for (const row of Array.isArray(page) ? page : page.items) {
      if (row.key.startsWith(prefix) && validStamp(row.key.slice(prefix.length)))
        rows.push({ stamp: row.key.slice(prefix.length), value: row.value });
    }
    cursor = page.cursor;
  } while (cursor);
  checkSession(puter, token);
  return rows;
}

// A release made by older clients stored only null. Its preceding instructor
// assignment and the immutable release ID recover the same starting point on
// every device. New releases include the baseline even if both changes were
// made before the student connected.
async function newestChange(rows, readValue = (row) => row.value) {
  let release = null;
  for (const row of rows.sort((a, b) => b.stamp.localeCompare(a.stamp))) {
    const value = await readValue(row);
    if (!validLevel(value?.level)) continue;
    if (release) {
      const baselineLevel = value.level ?? value.baselineLevel;
      if (gradeOk(baselineLevel)) return { ...release, baselineLevel };
      continue;
    }
    const change = { stamp: row.stamp, level: value.level };
    if (value.level !== null) return change;
    if (gradeOk(value.baselineLevel)) {
      return {
        ...change,
        baselineLevel: value.baselineLevel,
        resetId: isPracticeResetId(value.resetId) ? value.resetId : row.stamp.slice(15),
      };
    }
    release = change;
  }
  return release;
}

function practicePolicy(change) {
  if (change?.level === null && gradeOk(change.baselineLevel))
    return {
      level: null,
      baselineLevel: change.baselineLevel,
      resetId: change.resetId ?? change.stamp.slice(15),
    };
  return { level: change?.level ?? null };
}

export async function studentPracticeSetting(userId) {
  const puter = client(),
    token = puter.authToken;
  if (await matchesOwner(await verifiedAccount(userId))) {
    const setting = practicePolicy(await lastInstructorChange('self'));
    checkSession(puter, token);
    return setting;
  }
  const entry = await enrollmentFor(userId);
  checkSession(puter, token);
  if (!entry?.handle) return null;
  const pair = await preparePracticePair(userId, entry.id);
  const changes = [];
  let cursor, unavailable;
  do {
    checkSession(puter, token);
    const page = await puter.kv.listShared({ limit: 100, ...(cursor ? { cursor } : {}) });
    for (const share of page.items) {
      if (share.access !== 'read' || share.label !== returnLabel(entry.id)) continue;
      try {
        const rows = await settingRows(puter, token, 'setting:', share.handle);
        for (const row of rows) changes.push(row);
      } catch (error) {
        if (
          !['kv_handle_not_found', 'subject_does_not_exist', 'kv_handle_access_denied'].includes(
            error?.code
          )
        )
          throw error;
        unavailable = error;
      }
    }
    cursor = page.cursor;
  } while (cursor);
  const latest = await newestChange(changes, async (row) => {
    const change = await openPracticeLevel(pair, row.value);
    return change?.stamp === row.stamp ? change : null;
  });
  checkSession(puter, token);
  if (unavailable && !latest) throw unavailable;
  if (latest?.level === null && !gradeOk(latest.baselineLevel)) {
    const error = new Error(
      'Ask your instructor to reopen your student record to finish syncing your practice level.'
    );
    error.code = 'practice_baseline_unavailable';
    throw error;
  }
  return latest ? practicePolicy(latest) : null;
}

async function lastInstructorChange(id) {
  const puter = await ownerClient();
  const rows = await settingRows(puter, puter.authToken, practiceKey(id) + 'change:');
  const change = await newestChange(rows);
  if (change || id !== 'self') return change;
  // Older versions used one private value for the instructor's own level.
  const previous = await ownerRead(practiceKey('self') + 'setting');
  return gradeOk(previous?.level) ? { level: previous.level } : null;
}

async function practiceRecipient(id) {
  const grant = await instructorHistoryGrant(id, { allowInvited: true });
  if (!grant) return null;
  const record = await grant.puter.kv.get('practice-pair', { handle: grant.handle });
  checkSession(grant.puter, grant.token);
  return record == null ? null : validatePracticePair(record, id);
}

export async function instructorPracticeSetting(id) {
  if (id === 'self')
    return { ...practicePolicy(await lastInstructorChange(id)), delivery: 'ready' };
  const pair = await practiceRecipient(id);
  const change = await lastInstructorChange(id);
  const setting = practicePolicy(change);
  if (!change) return { level: null, delivery: 'ready' };
  if (!pair) return { ...setting, delivery: 'awaiting-student' };
  const marker = await ownerRead(practiceKey(id) + 'sent:' + change.stamp);
  if (marker?.channel === pair.channel && marker.resetId === setting.resetId) {
    const puter = await ownerClient(),
      token = puter.authToken;
    let cursor;
    do {
      checkSession(puter, token);
      const page = await puter.kv.listSharedByMe({
        state: 'live',
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      checkSession(puter, token);
      if (
        page.items.some(
          (grant) =>
            grant.handle === marker.handle &&
            grant.access === 'read' &&
            grant.prefix === returnPrefix(id)
        )
      )
        return { ...setting, delivery: 'ready' };
      cursor = page.cursor;
    } while (cursor);
    return { ...setting, delivery: 'needs-permission' };
  }
  // The instructor approved this student-specific prefix when saving the
  // pending change. Once the student connects we can finish without a prompt.
  try {
    await deliverPracticeChange(pair, change);
  } catch (error) {
    if (error?.code !== 'events_kv_handle_not_delegated') throw error;
    return { ...setting, delivery: 'needs-permission' };
  }
  return { ...setting, delivery: 'ready' };
}

async function deliverPracticeChange(pair, change) {
  const puter = await ownerClient(),
    token = puter.authToken;
  const prefix = returnPrefix(pair.invite);
  // Reissuing the tuple is idempotent and also repairs a revoked grant on Save.
  const grant = await puter.kv.share({
    prefix,
    recipient: { uid: pair.student },
    access: 'read',
    label: returnLabel(pair.invite),
    notify: false,
  });
  checkSession(puter, token);
  if (!grant?.handle || grant.access !== 'read')
    throw new Error('Puter could not share the practice level.');
  const envelope = await sealPracticeLevel(pair, change);
  checkSession(puter, token);
  await puter.kv.set(prefix + 'setting:' + change.stamp, envelope);
  await ownerWrite(practiceKey(pair.invite) + 'sent:' + change.stamp, {
    channel: pair.channel,
    handle: grant.handle,
    ...(change.level === null ? { resetId: practicePolicy(change).resetId } : {}),
  });
}

export async function setInstructorPracticeSetting(id, level) {
  if (!validLevel(level)) throw new Error('Select an available practice level.');
  const pair = id === 'self' ? null : await practiceRecipient(id);
  const prior = await lastInstructorChange(id);
  if (!prior && level === null) return { level, delivery: 'ready' };
  if (id !== 'self') {
    const puter = await ownerClient(),
      token = puter.authToken;
    const allowed = await puter.perms.request('kvShare', {
      prefix: returnPrefix(id),
      access: 'read',
    });
    checkSession(puter, token);
    if (!allowed)
      throw new Error(
        'Sharing was declined. Allow the student to read the assigned practice level.'
      );
  }
  let change = prior;
  if (!change || change.level !== level) {
    // Immutable revisions keep overlapping saves and retries in the same order
    // on the instructor's and student's devices, including on a slow connection.
    const time = Math.max(Date.now(), Number(prior?.stamp?.slice(0, 14) || 0) + 1);
    const stamp = String(time).padStart(14, '0') + '-' + crypto.randomUUID();
    const value = { level };
    if (level === null) {
      value.baselineLevel = prior.level;
      // Two tabs releasing the same fixed revision refer to one quiz cycle.
      // Only the old singleton for the instructor's own account lacks a revision.
      if (prior.stamp) value.resetId = prior.stamp.slice(15);
      else {
        const key = practiceKey('self') + 'legacy-reset-id';
        await ownerWrite(key, crypto.randomUUID(), createOnly);
        value.resetId = await ownerRead(key);
      }
    }
    change = { ...value, stamp };
    await ownerWrite(practiceKey(id) + 'change:' + stamp, value, createOnly);
  }
  if (pair) await deliverPracticeChange(pair, change);
  return instructorPracticeSetting(id);
}

export async function readNotes(id) {
  if (id !== 'self') requireId(id);
  return ownerRead(notesKey(id));
}
export async function refreshNotes(id, summary) {
  if (id !== 'self') requireId(id);
  await ownerClient();
  const source = id === 'self' ? summary : (await studentSnapshot(id)).summary;
  if (!source) throw new Error('The student’s shared progress is unavailable.');
  const clean = reportProjection(source);
  await ownerClient();
  const report = await generatePerformanceReport(clean);
  const value = { at: Date.now(), reviewed: clean.reviewed, sample: clean.recent.length, report };
  await ownerWrite(notesKey(id), value);
  return value;
}

export async function stopSharing(userId) {
  const entry = await enrollmentFor(userId);
  if (!entry) return;
  const handles = entry.handle ? [entry.handle] : [];
  if (!entry.handle) {
    // A grant may have succeeded before its response or private save was lost.
    // Find that exact invitation before releasing the student's reservation.
    let cursor;
    do {
      await verifiedAccount(userId);
      const page = await client().kv.listSharedByMe({
        state: 'live',
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      for (const grant of page.items) {
        if (
          grant.prefix === sharePrefix(entry.id) &&
          grant.label === shareLabel(entry.id) &&
          grant.access === 'read'
        )
          handles.push(grant.handle);
      }
      cursor = page.cursor;
    } while (cursor);
  }
  for (const handle of handles) {
    await verifiedAccount(userId);
    try {
      await client().kv.unshare(handle);
    } catch (error) {
      if (!['subject_does_not_exist', 'kv_handle_not_found'].includes(error?.code)) throw error;
    }
  }
  if (handles.length) {
    await verifiedAccount(userId);
    await client().kv.set(enrollmentKey + ':stopped:' + entry.id, true, privateEntry);
  }
  await verifiedAccount(userId);
  await client().kv.del(enrollmentKey);
}
