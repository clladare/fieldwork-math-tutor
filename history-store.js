import { historyCache } from './history-cache.js';
import { MAX_LEVEL } from './curriculum.js';
import { cleanAnnotations } from './markup.js';
import { isReviewPng, isFrame } from './ink-regions.js';

const privatePrefix = 'fieldwork-history-v1:';
const chunkSize = 95_000; // Even three-byte Unicode text fits Puter's 399 KB value limit.
const maxChunks = 512;
const immutable = { onlyIfAbsent: true };
const idOk = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const timestamp = (value) => Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const missing = () => new Error('This worksheet is unavailable. Reconnect and open it again.');
const changedAccount = () =>
  Object.assign(new Error('The signed-in account changed. Reopen history.'), {
    code: 'history_identity_changed',
  });
const keyOf = (row) => (typeof row === 'string' ? row : row.key);
async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
function metadata(row) {
  if (
    !idOk(row?.id) ||
    !timestamp(row.at) ||
    !Number.isInteger(row.grade) ||
    row.grade < 1 ||
    row.grade > MAX_LEVEL ||
    typeof row.correct !== 'boolean'
  )
    return null;
  return {
    id: row.id,
    at: row.at,
    subject: clip(row.subject, 80) || 'math',
    grade: row.grade,
    skill: clip(row.skill, 100),
    skillLabel: clip(row.skillLabel, 140),
    prompt: clip(row.prompt, 2400),
    expression: clip(row.expression, 1400),
    mode: row.mode === 'quiz' ? 'quiz' : 'practice',
    correct: row.correct,
    feedback: clip(row.feedback, 1400),
    nextStep: clip(row.nextStep, 650),
    elapsedMs: Number.isSafeInteger(row.elapsedMs) && row.elapsedMs >= 0 ? row.elapsedMs : null,
  };
}
function reviewFields(sheet) {
  const review = sheet?.review;
  if (typeof review?.correct !== 'boolean') throw missing();
  return {
    review: {
      correct: review.correct,
      answerRead: clip(review.answerRead, 600),
      feedback: clip(review.feedback, 1400),
      nextStep: clip(review.nextStep, 650),
      annotations: cleanAnnotations(review.annotations),
    },
    reviewImage: isReviewPng(sheet.reviewImage) ? sheet.reviewImage : null,
    reviewFrame: isFrame(sheet.reviewFrame) ? sheet.reviewFrame : null,
  };
}
function sheetBody(sheet) {
  const problem = sheet?.problem;
  if (!idOk(problem?.id) || typeof problem.prompt !== 'string' || !Array.isArray(problem.steps))
    throw missing();
  return {
    problem,
    mode: sheet.mode === 'quiz' ? 'quiz' : 'practice',
    ...reviewFields(sheet),
    work: Array.isArray(sheet.work) ? sheet.work : [],
    answer: Array.isArray(sheet.answer) ? sheet.answer : [],
    answerMode: sheet.answerMode === 'type' ? 'type' : 'draw',
    typed: clip(sheet.typed, 2000),
    answerImage: isReviewPng(sheet.answerImage) ? sheet.answerImage : null,
    workView: sheet.workView || null,
  };
}
// Pages are content addressed and written before the small manifest. Retrying
// a failed upload or racing another device cannot expose a half-written image.
async function putBody(backend, body) {
  const json = JSON.stringify(body),
    pages = Math.ceil(json.length / chunkSize);
  if (pages > maxChunks) throw new Error('This worksheet is too large to archive.');
  const digest = await hash(json);
  for (let i = 0; i < pages; i++) {
    await backend.set(
      'page:' + digest + ':' + i,
      json.slice(i * chunkSize, (i + 1) * chunkSize),
      immutable
    );
  }
  return { digest, pages };
}
const validManifest = (m) =>
  /^[a-f0-9]{64}$/.test(m?.digest || '') &&
  Number.isInteger(m.pages) &&
  m.pages > 0 &&
  m.pages <= maxChunks;
async function getBody(backend, manifest) {
  if (!validManifest(manifest)) throw missing();
  const pieces = [];
  for (let i = 0; i < manifest.pages; i++) {
    const piece = await backend.get('page:' + manifest.digest + ':' + i);
    if (typeof piece !== 'string' || piece.length > chunkSize) throw missing();
    pieces.push(piece);
  }
  const json = pieces.join('');
  if ((await hash(json)) !== manifest.digest) throw missing();
  return JSON.parse(json);
}
async function saveBase(backend, header, base) {
  const key = 'attempt:' + header.id;
  if (await backend.get(key)) return;
  const manifest = await putBody(backend, base);
  await backend.set(key, { ...header, ...manifest }, immutable);
}
async function saveAmendment(backend, id, amendment) {
  const body = reviewFields(amendment);
  const at = timestamp(amendment.at) ? amendment.at : Date.now();
  const stamp = String(at).padStart(16, '0') + '-' + (await hash(JSON.stringify(body)));
  const key = 'amend:' + id + ':' + stamp;
  if (await backend.get(key)) return;
  const manifest = await putBody(backend, body);
  await backend.set(
    key,
    {
      ...manifest,
      correct: body.review.correct,
      feedback: body.review.feedback,
      nextStep: body.review.nextStep,
      at,
    },
    immutable
  );
}
export async function writeRemoteDiscussions(backend, id, discussions) {
  if (!idOk(id)) throw missing();
  const threads = Object.entries(discussions || {});
  // A student can ask repeatedly on the same worksheet. A single key scan
  // avoids reuploading every earlier transcript on each new reply.
  const count = threads.reduce((n, [, v]) => n + (Array.isArray(v?.turns) ? v.turns.length : 0), 0);
  const known =
    count > 1 ? new Set((await backend.list('dialog:' + id + ':*', false)).map(keyOf)) : null;
  for (const [target, thread] of threads) {
    if (
      !/^[a-zA-Z0-9:_-]{1,160}$/.test(target) ||
      ['constructor', '__proto__', 'prototype'].includes(target) ||
      !Array.isArray(thread?.turns)
    )
      continue;
    const detail = clip(thread.detail, 1600),
      label = clip(thread.label, 220);
    const counts = new Map();
    for (let order = 0; order < thread.turns.length; order++) {
      const t = thread.turns[order],
        question = clip(t?.question, 1000),
        reply = clip(t?.reply, 3200);
      if (!question || !reply) continue;
      const content = JSON.stringify([target, detail, question, reply]);
      const occurrence = counts.get(content) ?? 0;
      counts.set(content, occurrence + 1);
      const turnId = idOk(t.id) ? t.id : 'old-' + (await hash(content + ':' + occurrence));
      const key = 'dialog:' + id + ':' + turnId;
      if (known?.has(key)) continue;
      await backend.set(
        key,
        {
          target,
          detail,
          label,
          question,
          reply,
          order,
          id: turnId,
          at: timestamp(t.at) ? t.at : 0,
        },
        immutable
      );
    }
  }
}
function discussionsFrom(rows) {
  const threads = Object.create(null);
  const turns = rows
    .map((r) => r.value)
    .filter(
      (v) =>
        v &&
        idOk(v.id) &&
        /^[a-zA-Z0-9:_-]{1,160}$/.test(v.target) &&
        !['constructor', '__proto__', 'prototype'].includes(v.target) &&
        typeof v.question === 'string' &&
        typeof v.reply === 'string'
    );
  turns.sort((a, b) => (a.at || 0) - (b.at || 0) || a.order - b.order || a.id.localeCompare(b.id));
  for (const t of turns) {
    if (!threads[t.target] || threads[t.target].detail !== t.detail)
      threads[t.target] = { label: clip(t.label, 220), detail: clip(t.detail, 1600), turns: [] };
    threads[t.target].turns.push({
      id: t.id,
      at: t.at,
      question: clip(t.question, 1000),
      reply: clip(t.reply, 3200),
    });
  }
  return threads;
}
export async function writeRemoteHistory(backend, entry) {
  const header = metadata(entry);
  if (!header) throw missing();
  if (entry.hasWorksheet === false) {
    await backend.set('summary:' + header.id, header, immutable);
    await writeRemoteDiscussions(backend, header.id, entry.discussions);
    return;
  }
  // Keep the original grading context and the latest explicit reread separate.
  const base = sheetBody(entry.baseSheet || entry.sheet);
  await saveBase(
    backend,
    {
      ...header,
      prompt: clip(base.problem.prompt, 2400),
      expression: clip(base.problem.expression, 1400),
      feedback: base.review.feedback,
      nextStep: base.review.nextStep,
    },
    base
  );
  if (entry.amendment) await saveAmendment(backend, header.id, entry.amendment);
  await writeRemoteDiscussions(backend, header.id, entry.sheet?.discussions);
}
const latestFirst = (a, b) => b.key.localeCompare(a.key);
function asEntry(header, amendment) {
  const row = metadata(header);
  if (!row || !validManifest(header)) return null;
  if (amendment && amendment.correct === row.correct) {
    row.feedback = clip(amendment.feedback, 1400);
    row.nextStep = clip(amendment.nextStep, 650);
  }
  return { ...row, hasWorksheet: true };
}
export async function listRemoteHistory(backend) {
  // Small indexes and conversation keys only; do not download boards or chat bodies to browse.
  const summaries = await backend.list('summary:*');
  const bases = await backend.list('attempt:*');
  const amendments = bases.length ? await backend.list('amend:*') : [];
  const conversations =
    bases.length || summaries.length ? await backend.list('dialog:*', false) : [];
  const rows = new Map(),
    changes = new Map(),
    dialogs = new Map();
  for (const m of amendments.sort(latestFirst)) {
    const id = m.key.split(':')[1];
    const key = id + ':' + m.value?.correct;
    if (!changes.has(key) && validManifest(m.value)) changes.set(key, m);
  }
  for (const item of conversations) {
    const key = keyOf(item),
      id = key.split(':')[1];
    if (!dialogs.has(id)) dialogs.set(id, []);
    dialogs.get(id).push(key);
  }
  for (const { key, value } of summaries) {
    const row = metadata(value);
    if (!row || key !== 'summary:' + row.id) continue;
    const keys = dialogs.get(row.id);
    rows.set(row.id, {
      ...row,
      hasWorksheet: false,
      hasDiscussions: !!keys,
      revision: keys ? 'summary.' + (await hash(JSON.stringify(keys.sort()))) : 'summary',
    });
  }
  for (const { key, value } of bases) {
    const change = changes.get(value?.id + ':' + value?.correct);
    const row = asEntry(value, change?.value);
    if (!row || key !== 'attempt:' + row.id) continue;
    const keys = dialogs.get(row.id);
    row.hasDiscussions = !!keys;
    row.revision = [
      value.digest,
      change?.key || '',
      keys ? await hash(JSON.stringify(keys.sort())) : '',
    ].join('.');
    rows.set(row.id, row);
  }
  return [...rows.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}
export async function readRemoteDiscussions(backend, id) {
  if (!idOk(id)) throw missing();
  return discussionsFrom(await backend.list('dialog:' + id + ':*'));
}
export async function readRemoteHistory(backend, id) {
  if (!idOk(id)) throw missing();
  const header = await backend.get('attempt:' + id);
  if (!header) return null;
  if (header.id !== id || !asEntry(header)) throw missing();
  const baseSheet = sheetBody(await getBody(backend, header));
  const amendments = (await backend.list('amend:' + id + ':*'))
    .filter((e) => e.value?.correct === header.correct && validManifest(e.value))
    .sort(latestFirst);
  const head = amendments[0];
  const amendment = head
    ? { ...reviewFields(await getBody(backend, head.value)), at: head.value.at }
    : null;
  const sheet = {
    ...baseSheet,
    ...(amendment || {}),
    discussions: await readRemoteDiscussions(backend, id),
  };
  return { ...asEntry(header, head?.value), sheet, baseSheet, amendment };
}

async function privateBackend(store) {
  const puter = globalThis.puter,
    token = puter?.authToken;
  function check() {
    if (!store.active || puter !== globalThis.puter || puter?.authToken !== token)
      throw changedAccount();
    if (!puter?.auth) throw new Error('Sign in to sync history.');
    if (!puter.auth.isSignedIn()) throw changedAccount();
  }
  check();
  if ((await puter.auth.getUser())?.uuid !== store.user.id) throw changedAccount();
  check();
  return {
    async get(key) {
      check();
      const value = await puter.kv.get(privatePrefix + key);
      check();
      return value;
    },
    async set(key, value, options) {
      check();
      const saved = await puter.kv.set(privatePrefix + key, value, {
        ...options,
        disableSharing: true,
      });
      check();
      if (saved !== true && !(options?.onlyIfAbsent && saved === false)) throw missing();
      return saved;
    },
    async list(pattern, values = true) {
      const out = [];
      let cursor;
      do {
        check();
        const page = await puter.kv.list({
          pattern: privatePrefix + pattern,
          returnValues: values,
          limit: 250,
          ...(cursor ? { cursor } : {}),
        });
        check();
        const items = Array.isArray(page) ? page : page?.items;
        if (!Array.isArray(items)) throw missing();
        for (const item of items) {
          const key = keyOf(item);
          if (typeof key === 'string' && key.startsWith(privatePrefix)) {
            const localKey = key.slice(privatePrefix.length);
            out.push(values ? { key: localKey, value: item.value } : localKey);
          }
        }
        cursor = page.cursor;
      } while (cursor);
      return out;
    },
  };
}

export class HistoryStore {
  constructor(user, { cache, remote = privateBackend } = {}) {
    if (!user?.id) throw new Error('Sign in to see your problem history.');
    this.user = user;
    this.cache = cache || historyCache(user.id);
    this.remote = remote;
    this.active = true;
    this.pending = Promise.resolve();
    this.syncState = 'Saved on this device';
  }
  close() {
    this.active = false;
  }
  async write(operation) {
    if (!this.active) throw missing();
    // If this device denies IndexedDB (or its disk is full), a connected
    // student can still save directly to their own private account.
    try {
      await operation(this.cache);
    } catch {
      await operation(await this.remote(this));
      return;
    }
    void this.sync().catch(() => {});
  }
  save(sheet, { id = sheet?.problem?.id, at = Date.now(), elapsedMs = null } = {}) {
    const core = structuredClone(sheetBody(sheet));
    const problem = core.problem;
    // Capture synchronously: the desk may advance or the learner may change the ink immediately.
    const entry = {
      id,
      at,
      elapsedMs,
      mode: core.mode,
      grade: problem.grade,
      skill: problem.skill,
      skillLabel: problem.skillLabel,
      subject: problem.subject,
      prompt: problem.prompt,
      expression: problem.expression,
      ...core.review,
      sheet: { ...core, discussions: structuredClone(sheet.discussions || {}) },
    };
    return this.write((backend) => writeRemoteHistory(backend, entry)).then(() => id);
  }
  retainSummaries(entries) {
    const rows = entries.map(metadata).filter(Boolean);
    if (!rows.length) return Promise.resolve();
    return this.write(async (backend) => {
      for (const row of rows) {
        if (!(await backend.get('attempt:' + row.id)))
          await writeRemoteHistory(backend, { ...row, hasWorksheet: false });
      }
    });
  }
  updateReview(id, update) {
    if (!idOk(id)) return Promise.reject(missing());
    const patch = { ...structuredClone(reviewFields(update)), at: Date.now() };
    return this.write((backend) => saveAmendment(backend, id, patch));
  }
  saveDiscussions(id, discussions) {
    const copy = structuredClone(discussions || {});
    return this.write((backend) => writeRemoteDiscussions(backend, id, copy));
  }
  sync() {
    this.pending = this.pending
      .catch(() => {})
      .then(async () => {
        if (!this.active) return;
        const keys = await this.cache.dirtyKeys();
        if (!keys.length) return;
        const remote = await this.remote(this);
        // Page rows must exist in the account before listing an attempt or reread.
        const order = (key) => (key.startsWith('page:') ? 0 : key.startsWith('dialog:') ? 2 : 1);
        keys.sort((a, b) => order(a) - order(b));
        for (const key of keys) {
          if (!this.active) return;
          const value = await this.cache.get(key);
          if (value == null) continue;
          const created = await remote.set(key, value, immutable);
          const authoritative =
            !created && key.startsWith('attempt:') ? await remote.get(key) : null;
          await this.cache.clean(key, authoritative);
        }
        this.syncState = 'Synced to your account';
      })
      .catch((error) => {
        this.syncState = 'Saved on this device · sync pending';
        throw error;
      });
    return this.pending;
  }
  async reader() {
    if (!this.active) throw missing();
    const cache = this.cache;
    let remote;
    const offline = () => {
      this.syncState = 'Showing history saved on this device';
    };
    try {
      remote = await this.remote(this);
    } catch (error) {
      if (error?.code === 'history_identity_changed') throw error;
      offline();
    }
    if (!this.active) throw missing();
    return {
      get: async (key) => {
        let local;
        try {
          local = await cache.get(key);
        } catch {
          /* Device cache unavailable. */
        }
        if (local != null || !remote) return local;
        const value = await remote.get(key);
        if (value != null)
          await cache.set(key, value, { ...immutable, pending: false }).catch(() => {});
        return value;
      },
      list: async (pattern, values = true) => {
        let local = [];
        try {
          local = await cache.list(pattern, values);
        } catch {
          /* Read directly from the account. */
        }
        if (!remote) return local;
        let rows;
        try {
          rows = await remote.list(pattern, values);
        } catch (error) {
          if (error?.code === 'history_identity_changed') throw error;
          offline();
          remote = null;
          return local;
        }
        const known = new Map(local.map((item) => [keyOf(item), item]));
        for (const row of rows) {
          const key = keyOf(row);
          if (!known.has(key) && values)
            await cache.set(key, row.value, { ...immutable, pending: false }).catch(() => {});
          known.set(key, row);
        }
        return [...known.values()];
      },
    };
  }
  async list() {
    return listRemoteHistory(await this.reader());
  }
  async get(id) {
    return readRemoteHistory(await this.reader(), id);
  }
  async getSummary(id) {
    if (!idOk(id)) throw missing();
    const row = metadata(await (await this.reader()).get('summary:' + id));
    return row?.id === id ? { ...row, hasWorksheet: false } : null;
  }
  async getDiscussions(id) {
    return readRemoteDiscussions(await this.reader(), id);
  }
}
