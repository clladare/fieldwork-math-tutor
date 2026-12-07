import { saveProgress, loadProgress } from './tutor.js';
import { isPracticeResetId, mergeResetPasses, normalizePlacement } from './curriculum.js';
const prefix = 'fieldwork:math:v1:';
export function read(key, fallback, session = false) {
  try {
    return JSON.parse((session ? sessionStorage : localStorage).getItem(prefix + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function write(key, value, session = false) {
  try {
    (session ? sessionStorage : localStorage).setItem(prefix + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
const device = read('device', null) ?? crypto.randomUUID();
write('device', device);
const maxRecent = 40;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value, limit) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');
const validDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
function localDay(at) {
  const d = new Date(at);
  return (
    String(d.getFullYear()) +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
const measures = ['attempts', 'correct', 'timedAttempts', 'timedCorrect', 'correctMs'];
function blankMeasures() {
  return { attempts: 0, correct: 0, timedAttempts: 0, timedCorrect: 0, correctMs: 0 };
}
function addMeasures(target, row) {
  for (const key of measures) target[key] += row[key];
  return target;
}
function validRow(row) {
  return (
    row &&
    typeof row.subject === 'string' &&
    Number.isSafeInteger(row.grade) &&
    row.grade > 0 &&
    typeof row.skill === 'string' &&
    typeof row.skillLabel === 'string' &&
    measures.every((key) => count(row[key])) &&
    row.correct <= row.attempts &&
    row.timedAttempts <= row.attempts &&
    row.timedCorrect <= Math.min(row.correct, row.timedAttempts)
  );
}
function dailyRecord(value) {
  return (
    value?.kind === 'daily-v1' &&
    validDay(value.day) &&
    Array.isArray(value.rows) &&
    count(value.updated)
  );
}
const empty = () => ({
  reviewed: 0,
  correct: 0,
  skills: {},
  placement: null,
  highestPlacement: null,
  resetPasses: {},
  last: null,
  updated: 0,
  ids: [],
  recent: [],
});
function safeRecord(value) {
  return (
    value &&
    Number.isSafeInteger(value.reviewed) &&
    value.reviewed >= 0 &&
    Number.isSafeInteger(value.correct) &&
    value.correct >= 0 &&
    value.correct <= value.reviewed &&
    value.skills &&
    typeof value.skills === 'object' &&
    Array.isArray(value.ids)
  );
}

// A device can have a recent assessment below a level it passed earlier.
// Grade-only records from older versions can also supply that evidence.
function highestPass(...placements) {
  let highest = null;
  for (const placement of placements) {
    if (!count(placement?.at) || !normalizePlacement(placement)?.passed) continue;
    if (
      !highest ||
      placement.grade > highest.grade ||
      (placement.grade === highest.grade && placement.at > highest.at)
    ) {
      highest = placement;
    }
  }
  return highest;
}

export class Progress {
  constructor(user) {
    this.user = user;
    this.key = 'record:' + (user?.id ?? 'guest');
    this.records = read(this.key, {});
    this.pending = Promise.resolve();
    this.unsynced = new Set();
    this.active = true;
    this.syncState = user ? 'Connecting…' : 'Saved in this browser';
  }
  store() {
    const saved = read(this.key, {});
    for (const [id, record] of Object.entries(saved)) this.merge(id, record);
    if (!write(this.key, this.records)) this.syncState = 'Browser storage unavailable';
  }
  merge(id, record) {
    if (!safeRecord(record) && !dailyRecord(record)) return;
    const current = this.records[id];
    const incomingWins = !Object.hasOwn(this.records, id) || record.updated > current?.updated;
    if (safeRecord(current) && safeRecord(record)) {
      const newer = incomingWins ? record : current;
      const older = incomingWins ? current : record;
      const newestPass = highestPass(newer.highestPlacement, newer.placement);
      const highest = highestPass(newestPass, older.highestPlacement, older.placement);
      const resetPasses = { ...newer.resetPasses };
      const recoveredPasses = mergeResetPasses(resetPasses, older.resetPasses);
      // An older tab may have saved a newer assessment without the earlier passes.
      // Only this device can publish a repaired revision of its own record.
      if (highest !== newestPass || recoveredPasses) {
        this.records[id] = {
          ...newer,
          highestPlacement: highest,
          resetPasses,
          updated: id === device ? Math.max(Date.now(), (newer.updated || 0) + 1) : newer.updated,
        };
        return;
      }
    }
    if (incomingWins) this.records[id] = record;
  }
  async sync(onSync) {
    if (!this.user) return;
    try {
      const remote = new Map();
      for (const { deviceId, record } of await loadProgress(this.user.id)) {
        this.merge(deviceId, record);
        remote.set(deviceId, record);
      }
      if (!this.active) return;
      this.store();
      // This also retries a prior offline save on the next sign-in or reload.
      const missing = Object.keys(this.records).filter((id) => {
        if (id !== device && !id.startsWith(device + '_d_')) return false;
        const synced = remote.get(id);
        if (!synced || this.records[id].updated > synced.updated) return true;
        // Two tabs can save at the same millisecond. Repair missing passes even
        // when the older client's revision ties the local revision.
        return (
          id === device && mergeResetPasses({ ...synced.resetPasses }, this.records[id].resetPasses)
        );
      });
      if (missing.length) await this.upload(missing);
      else this.syncState = 'Synced to your account';
    } catch {
      this.syncState = 'Saved here · sync pending';
    }
    if (this.active) onSync?.();
  }
  upload(ids = [device]) {
    if (!this.user) return Promise.resolve();
    for (const id of ids) this.unsynced.add(id);
    this.pending = this.pending.then(async () => {
      if (!this.active) return;
      try {
        for (const id of [...this.unsynced]) {
          if (!this.active) return;
          const revision = this.records[id].updated;
          await saveProgress(this.user.id, id, this.records[id]);
          if (this.records[id]?.updated === revision) this.unsynced.delete(id);
        }
        this.syncState = this.unsynced.size
          ? 'Saved here · sync pending'
          : 'Synced to your account';
      } catch {
        this.syncState = 'Saved here · sync pending';
      }
    });
    return this.pending;
  }
  historicalReviews() {
    const recent = new Map();
    for (const record of Object.values(this.records).filter(safeRecord)) {
      for (const entry of Array.isArray(record.recent) ? record.recent : []) {
        if (typeof entry?.id !== 'string' || !count(entry.at) || typeof entry.correct !== 'boolean')
          continue;
        if (!recent.has(entry.id) || entry.at < recent.get(entry.id).at)
          recent.set(entry.id, entry);
      }
    }
    return Array.from(recent.values()).sort((a, b) => b.at - a.at);
  }
  summary() {
    const out = empty();
    const buckets = new Map();
    for (const record of Object.values(this.records).filter(dailyRecord)) {
      for (const row of record.rows.filter(validRow)) {
        const key = JSON.stringify([record.day, row.subject, row.grade, row.skill]);
        if (!buckets.has(key)) buckets.set(key, { ...row, day: record.day, ...blankMeasures() });
        addMeasures(buckets.get(key), row);
      }
    }
    out.daily = Array.from(buckets.values()).sort((a, b) => a.day.localeCompare(b.day));
    for (const record of Object.values(this.records).filter(safeRecord)) {
      out.reviewed += record.reviewed;
      out.correct += record.correct;
      mergeResetPasses(out.resetPasses, record.resetPasses);
      out.highestPlacement = highestPass(
        out.highestPlacement,
        record.highestPlacement,
        record.placement
      );
      if (record.placement?.at > (out.placement?.at ?? 0)) {
        const placement = normalizePlacement(record.placement);
        if (placement) out.placement = { ...record.placement, ...placement };
      }
      if (record.last?.at > (out.last?.at ?? 0)) out.last = record.last;
      for (const [label, tally] of Object.entries(record.skills)) {
        const n = out.skills[label] ?? { reviewed: 0, correct: 0 };
        if (Number.isSafeInteger(tally?.reviewed) && Number.isSafeInteger(tally?.correct)) {
          out.skills[label] = {
            reviewed: n.reviewed + tally.reviewed,
            correct: n.correct + tally.correct,
          };
        }
      }
    }
    if (out.highestPlacement) out.highestPlacement = { ...out.highestPlacement, passed: true };
    out.recent = this.historicalReviews().slice(0, maxRecent);
    return out;
  }
  // Recover a previous-version tab's feedback only if the stored first score
  // independently identifies the same sheet. No historical timings are inferred.
  recoverLastReview(draft) {
    const p = draft?.problem,
      review = draft?.review;
    if (!p?.id || !draft.firstGraded || typeof review?.correct !== 'boolean' || !review.feedback)
      return false;
    const record = this.records[device];
    if (
      !safeRecord(record) ||
      record.ids.at(-1) !== p.id ||
      record.last?.skill !== p.skillLabel ||
      record.last.correct !== review.correct ||
      !count(record.last.at) ||
      record.recent?.some((e) => e.id === p.id)
    )
      return false;
    record.recent = [
      {
        id: p.id,
        at: record.last.at,
        day: localDay(record.last.at),
        subject: 'math',
        grade: p.grade,
        skill: p.skill,
        skillLabel: p.skillLabel,
        correct: review.correct,
        elapsedMs: null,
        mode: draft.mode === 'quiz' ? 'quiz' : 'practice',
        feedback: text(review.feedback, 500),
        nextStep: text(review.nextStep, 280),
      },
      ...(record.recent ?? []),
    ].slice(0, maxRecent);
    record.updated = Math.max(Date.now(), (record.updated ?? 0) + 1);
    this.store();
    void this.upload();
    return true;
  }
  updateReviewFeedback(problemId, previous, review) {
    if (typeof review?.correct !== 'boolean' || previous?.correct !== review.correct) return false;
    for (const [id, record] of Object.entries(read(this.key, {}))) this.merge(id, record);
    const record = this.records[device];
    const entry = record?.recent?.find((item) => item.id === problemId);
    // A practice revision can share a problem ID with the first scored answer.
    // Only replace comments that still match the original saved review.
    if (
      !entry ||
      entry.correct !== previous.correct ||
      entry.feedback !== text(previous.feedback, 500) ||
      entry.nextStep !== text(previous.nextStep, 280)
    )
      return false;
    const feedback = text(review.feedback, 500);
    const nextStep = text(review.nextStep, 280);
    if (!feedback || (entry.feedback === feedback && entry.nextStep === nextStep)) return false;
    entry.feedback = feedback;
    entry.nextStep = nextStep;
    record.updated = Math.max(Date.now(), (record.updated ?? 0) + 1);
    this.store();
    void this.upload();
    return true;
  }
  submit(problem, correct, placement, details = {}) {
    if (typeof correct !== 'boolean' || !problem?.id) return false;
    const saved = read(this.key, {});
    for (const [id, record] of Object.entries(saved)) this.merge(id, record);
    const record = safeRecord(this.records[device]) ? this.records[device] : empty();
    if (Object.values(this.records).some((r) => safeRecord(r) && r.ids.includes(problem.id)))
      return false;
    const t = Date.now(),
      label = problem.skillLabel;
    const day = localDay(t),
      dayId = device + '_d_' + day;
    const dayData = dailyRecord(this.records[dayId])
      ? this.records[dayId]
      : { kind: 'daily-v1', day, rows: [], updated: 0 };
    const subject = text(problem.subject, 80) || 'math';
    const skill = text(problem.skill, 100) || label;
    const grade = problem.grade;
    const elapsedMs =
      Number.isFinite(details.elapsedMs) &&
      details.elapsedMs >= 0 &&
      Number.isSafeInteger(Math.round(details.elapsedMs))
        ? Math.round(details.elapsedMs)
        : null;
    let row = dayData.rows.find(
      (r) => r.grade === grade && r.subject === subject && r.skill === skill
    );
    if (!row) {
      row = { subject, grade, skill, skillLabel: label, ...blankMeasures() };
      dayData.rows.push(row);
    }
    row.attempts++;
    row.correct += Number(correct);
    if (elapsedMs !== null) {
      row.timedAttempts++;
      if (correct) {
        row.timedCorrect++;
        row.correctMs += elapsedMs;
      }
    }
    dayData.updated = Math.max(t, dayData.updated + 1);
    const tally = record.skills[label] ?? { reviewed: 0, correct: 0 };
    record.skills[label] = {
      reviewed: tally.reviewed + 1,
      correct: tally.correct + Number(correct),
    };
    record.reviewed++;
    record.correct += Number(correct);
    record.updated = Math.max(t, (record.updated ?? 0) + 1);
    const result = normalizePlacement(placement);
    if (result) {
      const assessment = { ...result, at: t };
      record.highestPlacement = highestPass(record.highestPlacement, record.placement, assessment);
      record.placement = assessment;
      if (
        details.mode === 'quiz' &&
        placement?.passed === true &&
        isPracticeResetId(details.resetId)
      ) {
        record.resetPasses = { ...record.resetPasses };
        mergeResetPasses(record.resetPasses, { [details.resetId]: assessment.grade });
      }
    }
    record.last = { skill: label, correct, at: t };
    record.ids = [...record.ids.slice(-63), problem.id];
    const recent = Array.isArray(record.recent) ? record.recent : [];
    record.recent = [
      {
        id: problem.id,
        at: t,
        day,
        subject,
        grade,
        skill,
        skillLabel: label,
        correct,
        elapsedMs,
        mode: details.mode === 'quiz' ? 'quiz' : 'practice',
        feedback: text(details.feedback, 500),
        nextStep: text(details.nextStep, 280),
      },
      ...recent,
    ].slice(0, maxRecent);
    this.records[device] = record;
    this.records[dayId] = dayData;
    this.store();
    void this.upload([device, dayId]);
    return true;
  }
}

// Dates are inclusive local calendar dates, as seen by the learner when they
// solved the problem. Timing is weighted by timed correct answers across days.
export function timingTrends(summary, { subject, grade, skill, from, to } = {}) {
  const dates = new Map();
  const totals = blankMeasures();
  for (const row of summary?.daily ?? []) {
    if (!validRow(row) || !validDay(row.day)) continue;
    if (
      (subject && row.subject !== subject) ||
      (grade && row.grade !== Number(grade)) ||
      (skill && row.skill !== skill && row.skillLabel !== skill) ||
      (from && row.day < from) ||
      (to && row.day > to)
    )
      continue;
    if (!dates.has(row.day)) dates.set(row.day, { day: row.day, ...blankMeasures() });
    addMeasures(dates.get(row.day), row);
    addMeasures(totals, row);
  }
  const mean = (row) => ({
    ...row,
    meanMs: row.timedCorrect ? row.correctMs / row.timedCorrect : null,
  });
  return {
    days: Array.from(dates.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .map(mean),
    totals: mean(totals),
  };
}
