import {
  listRemoteHistory,
  readRemoteHistory,
  readRemoteDiscussions,
  writeRemoteHistory,
} from './history-store.js';
import { enrollmentFor, instructorHistoryGrant, verifiedAccount } from './roster.js';

// This adapter addresses only the history sub-prefix of the existing
// recipient-bound grant. The instructor adapter has no write method.
function historyBackend(puter, token, prefix, handle, active = () => true) {
  function guard() {
    if (
      globalThis.puter !== puter ||
      puter.authToken !== token ||
      !puter.auth.isSignedIn() ||
      !active()
    ) {
      throw new Error('The signed-in account changed. Reopen problem history.');
    }
  }
  const backend = {
    async get(key) {
      guard();
      const value = await puter.kv.get(prefix + key, handle ? { handle } : {});
      guard();
      return value;
    },
    async list(pattern, returnValues = true) {
      const rows = [];
      let cursor;
      do {
        guard();
        const page = await puter.kv.list({
          pattern: prefix + pattern,
          returnValues,
          limit: 200,
          ...(cursor ? { cursor } : {}),
          ...(handle ? { optConfig: { handle } } : {}),
        });
        guard();
        for (const row of Array.isArray(page) ? page : page.items) {
          const key = typeof row === 'string' ? row : row.key;
          if (key.startsWith(prefix)) {
            const relative = key.slice(prefix.length);
            rows.push(returnValues ? { key: relative, value: row.value } : relative);
          }
        }
        cursor = page.cursor;
      } while (cursor);
      return rows;
    },
  };
  if (!handle) {
    backend.set = async (key, value, options = {}) => {
      guard();
      const wrote = await puter.kv.set(
        prefix + key,
        value,
        options.onlyIfAbsent ? { onlyIfAbsent: true } : {}
      );
      guard();
      return wrote;
    };
  }
  return backend;
}

export async function publishStudentHistory(userId, store, attemptId, active = () => true) {
  if (!store || !active()) return false;
  const enrollment = await enrollmentFor(userId);
  if (!enrollment?.handle || enrollment.historyEnabled !== true || !active()) return false;
  await verifiedAccount(userId);
  const puter = globalThis.puter;
  const prefix = 'fieldwork-report:' + enrollment.id + ':history:';
  const backend = historyBackend(puter, puter.authToken, prefix, null, active);
  const summaryWithDiscussions = async (row) =>
    row.hasDiscussions ? { ...row, discussions: await store.getDiscussions(row.id) } : row;
  if (attemptId) {
    let entry = await store.get(attemptId);
    if (!entry) {
      const row = await store.getSummary(attemptId);
      if (!row) return false;
      entry = { ...row, discussions: await store.getDiscussions(attemptId) };
    }
    await writeRemoteHistory(backend, entry);
    return true;
  }
  const [source, published] = await Promise.all([store.list(), listRemoteHistory(backend)]);
  const revisions = new Map(published.map((row) => [row.id, row.revision]));
  let complete = true;
  for (const row of source) {
    if (!active()) return false;
    if (row.revision && row.revision === revisions.get(row.id)) continue;
    // A missing worksheet on one device should not prevent other attempts
    // from reaching the instructor. Retry unresolved records on the next sync.
    try {
      const entry = row.hasWorksheet ? await store.get(row.id) : await summaryWithDiscussions(row);
      if (entry) await writeRemoteHistory(backend, entry);
      else complete = false;
    } catch {
      if (!active()) return false;
      complete = false;
    }
  }
  return complete;
}

export function instructorHistorySource(studentId, recent = []) {
  async function open() {
    const { puter, handle, token } = await instructorHistoryGrant(studentId);
    return historyBackend(puter, token, 'history:', handle);
  }
  return {
    async list() {
      const rows = await listRemoteHistory(await open());
      const byId = new Map(recent.map((row) => [row.id, { ...row, hasWorksheet: false }]));
      for (const row of rows) byId.set(row.id, row);
      return [...byId.values()].sort((a, b) => b.at - a.at);
    },
    async get(id) {
      return readRemoteHistory(await open(), id);
    },
    async getDiscussions(id) {
      return readRemoteDiscussions(await open(), id);
    },
  };
}
