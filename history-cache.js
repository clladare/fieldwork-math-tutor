// Each immutable archive key has a durable, account-scoped outbox flag. An
// IndexedDB transaction settles only after its data is committed to disk.
let database;
function openDatabase() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('fieldwork-problem-history-v1', 1);
      request.onupgradeneeded = () => {
        const rows = request.result.createObjectStore('rows', { keyPath: ['owner', 'key'] });
        rows.createIndex('pending', ['owner', 'pending', 'key']);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          database = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        database = null;
        reject(request.error);
      };
    });
  return database;
}

export function historyCache(owner) {
  async function transaction(mode, run) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('rows', mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () =>
        reject(tx.error || new Error('History storage is unavailable.'));
      run(tx.objectStore('rows'), (value) => {
        result = value;
      });
    });
  }
  const range = (prefix) => IDBKeyRange.bound([owner, prefix], [owner, prefix + '\uffff']);
  return {
    get(key) {
      return transaction('readonly', (rows, done) => {
        const req = rows.get([owner, key]);
        req.onsuccess = () => done(req.result?.value ?? null);
      });
    },
    set(key, value, { onlyIfAbsent = false, pending = true } = {}) {
      return transaction('readwrite', (rows, done) => {
        const req = rows.get([owner, key]);
        req.onsuccess = () => {
          if (req.result && onlyIfAbsent) return done(false);
          rows.put({ owner, key, value, pending: Number(pending) });
          done(true);
        };
      });
    },
    list(pattern, values = true) {
      return transaction('readonly', (rows, done) => {
        const prefix = pattern.replace(/\*$/, '');
        const req = values ? rows.getAll(range(prefix)) : rows.getAllKeys(range(prefix));
        req.onsuccess = () =>
          done(
            values
              ? req.result.map(({ key, value }) => ({ key, value }))
              : req.result.map((pair) => pair[1])
          );
      });
    },
    dirtyKeys() {
      return transaction('readonly', (rows, done) => {
        const req = rows
          .index('pending')
          .getAllKeys(IDBKeyRange.bound([owner, 1, ''], [owner, 1, '\uffff']));
        req.onsuccess = () => done(req.result.map((pair) => pair[1]));
      });
    },
    clean(key, authoritativeValue) {
      return transaction('readwrite', (rows) => {
        const req = rows.get([owner, key]);
        req.onsuccess = () => {
          if (req.result)
            rows.put({ ...req.result, value: authoritativeValue ?? req.result.value, pending: 0 });
        };
      });
    },
  };
}
