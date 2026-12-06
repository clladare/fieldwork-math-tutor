import { saveProgress, loadProgress } from './tutor.js';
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
const empty = () => ({
  reviewed: 0,
  correct: 0,
  skills: {},
  placement: null,
  last: null,
  updated: 0,
  ids: [],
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
export class Progress {
  constructor(user) {
    this.user = user;
    this.key = 'record:' + (user?.id ?? 'guest');
    this.records = read(this.key, {});
    this.pending = Promise.resolve();
    this.active = true;
    this.syncState = user ? 'Connecting…' : 'Saved in this browser';
  }
  store() {
    write(this.key, this.records);
  }
  merge(id, record) {
    if (
      safeRecord(record) &&
      (!safeRecord(this.records[id]) || record.updated > this.records[id].updated)
    )
      this.records[id] = record;
  }
  async sync(onSync) {
    if (!this.user) return;
    try {
      for (const { deviceId, record } of await loadProgress()) this.merge(deviceId, record);
      if (!this.active) return;
      this.store();
      // This also retries a prior offline save on the next sign-in or reload.
      if (this.records[device]) await this.upload();
      else this.syncState = 'Synced to your account';
    } catch {
      this.syncState = 'Saved here · sync pending';
    }
    if (this.active) onSync();
  }
  upload() {
    if (!this.user) return Promise.resolve();
    this.pending = this.pending.then(async () => {
      if (!this.active) return;
      try {
        await saveProgress(device, this.records[device]);
        this.syncState = 'Synced to your account';
      } catch {
        this.syncState = 'Saved here · sync pending';
      }
    });
    return this.pending;
  }
  summary() {
    const out = empty();
    for (const record of Object.values(this.records).filter(safeRecord)) {
      out.reviewed += record.reviewed;
      out.correct += record.correct;
      if (record.placement?.at > (out.placement?.at ?? 0)) out.placement = record.placement;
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
    return out;
  }
  submit(problem, correct, placement) {
    const saved = read(this.key, {});
    for (const [id, record] of Object.entries(saved)) this.merge(id, record);
    const record = safeRecord(this.records[device]) ? this.records[device] : empty();
    if (record.ids.includes(problem.id)) return;
    const t = Date.now(),
      label = problem.skillLabel;
    const tally = record.skills[label] ?? { reviewed: 0, correct: 0 };
    record.skills[label] = {
      reviewed: tally.reviewed + 1,
      correct: tally.correct + Number(correct),
    };
    record.reviewed++;
    record.correct += Number(correct);
    record.updated = t;
    if (placement) record.placement = { grade: placement, at: t };
    record.last = { skill: label, correct, at: t };
    record.ids = [...record.ids.slice(-63), problem.id];
    this.records[device] = record;
    this.store();
    void this.upload();
  }
}
