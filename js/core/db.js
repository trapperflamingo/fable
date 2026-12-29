// IndexedDB storage: one database per project, 4 stores each.

/* ==========================================================================
   3. NORMALIZED INDEXEDDB v2 (4 STORES + LEGACY MIGRATION)
   ========================================================================== */
// Each project lives in its own IndexedDB database with the same 4 stores.
// The original single-project database ('fable_studio_v2') is kept as-is and
// registered as the first project, so existing work needs no migration.
export const LEGACY_DB = 'fable_studio_v2';

export const LEGACY_BACKUP_KEY = 'fable_studio_data_v1';

// Browser storage is "best effort" by default: under disk pressure a browser may clear a
// site's IndexedDB without asking, which for Fable means someone's manuscript. Asking for
// persistence marks the origin as one the browser should keep. Chrome usually grants it
// silently to installed or frequently used sites, Firefox asks, Safari decides on
// engagement — so it can be refused, and is never relied on in place of a real backup.
export const StorageHealth = {
  async persisted() {
    try { return !!(navigator.storage?.persisted && await navigator.storage.persisted()); }
    catch (_) { return false; }
  },
  async request() {
    try {
      if (!navigator.storage?.persist) return false;
      if (await this.persisted()) return true;
      return !!(await navigator.storage.persist());
    } catch (_) { return false; }
  },
  async estimate() {
    try { return (navigator.storage?.estimate && await navigator.storage.estimate()) || null; }
    catch (_) { return null; }
  }
};

export const FableDB = {
  name: LEGACY_DB,
  conns: new Map(),
  get db() { return this.conns.get(this.name) || null; },
  useDb(name) { this.name = name; },
  backupKey(name = this.name) { return name === LEGACY_DB ? LEGACY_BACKUP_KEY : `fable_backup_${name}`; },
  close(name) { const c = this.conns.get(name); if (c) { c.close(); this.conns.delete(name); } },
  deleteDb(name) {
    this.close(name);
    try { window.__memLS.removeItem(this.backupKey(name)); } catch (_) {}
    return new Promise((res) => {
      const req = window.__memIDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => res();
    });
  },
  open(name = this.name) {
    if (this.conns.has(name)) return Promise.resolve(this.conns.get(name));
    return new Promise((res, rej) => {
      if (typeof window.__memIDB === 'undefined') return rej(new Error('IndexedDB unavailable'));
      const req = window.__memIDB.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('writingLog')) db.createObjectStore('writingLog', { keyPath: 'date' });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); this.conns.delete(name); };
        this.conns.set(name, db); res(db);
      };
      req.onerror = () => rej(req.error);
    });
  },
  async load(name = this.name) {
    try {
      const db = await this.open(name);
      const getOne = (store, key) => new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).get(key);
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      const getAll = (store) => new Promise((res, rej) => {
        const r = db.transaction(store, 'readonly').objectStore(store).getAll();
        r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error);
      });
      const metaRow = await getOne('meta', 'current');
      if (metaRow?.value) {
        const [documents, snapshots, logRows] = await Promise.all([getAll('documents'), getAll('snapshots'), getAll('writingLog')]);
        const writingLog = {};
        logRows.forEach(r => { writingLog[r.date] = r.words; });
        return { version: 2, meta: metaRow.value, documents, snapshots, writingLog };
      }
    } catch (_) {}
    try {
      const raw = window.__memLS.getItem(this.backupKey(name));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.meta && Array.isArray(parsed.documents)) {
          await this.saveFull(parsed, name).catch(() => {});
          return parsed;
        }
      }
    } catch (_) {}
    return null;
  },
  async saveFull(state, name = this.name) {
    const db = await this.open(name);
    return new Promise((res, rej) => {
      const tx = db.transaction(['meta', 'documents', 'snapshots', 'writingLog'], 'readwrite');
      tx.objectStore('meta').put({ key: 'current', value: state.meta });
      const ds = tx.objectStore('documents'); ds.clear();
      state.documents.forEach(d => ds.put(d));
      const ss = tx.objectStore('snapshots'); ss.clear();
      state.snapshots.forEach(s => ss.put(s));
      const ls = tx.objectStore('writingLog'); ls.clear();
      Object.entries(state.writingLog || {}).forEach(([date, words]) => ls.put({ date, words }));
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
  async saveDelta(state, delta, name = this.name) {
    const stores = [];
    if (delta.metaDirty) stores.push('meta');
    if (delta.dirtyDocIds.size || delta.deletedDocIds.size) stores.push('documents');
    if (delta.dirtySnapshotIds.size || delta.deletedSnapshotIds.size) stores.push('snapshots');
    if (delta.dirtyLogDates.size) stores.push('writingLog');
    if (!stores.length) return;
    const db = await this.open(name);
    return new Promise((res, rej) => {
      const tx = db.transaction(stores, 'readwrite');
      if (delta.metaDirty) tx.objectStore('meta').put({ key: 'current', value: state.meta });
      if (delta.dirtyDocIds.size || delta.deletedDocIds.size) {
        const ds = tx.objectStore('documents');
        delta.dirtyDocIds.forEach(id => { const d = state.documents.find(x => x.id === id); if (d) ds.put(d); });
        delta.deletedDocIds.forEach(id => ds.delete(id));
      }
      if (delta.dirtySnapshotIds.size || delta.deletedSnapshotIds.size) {
        const ss = tx.objectStore('snapshots');
        delta.dirtySnapshotIds.forEach(id => { const s = state.snapshots.find(x => x.id === id); if (s) ss.put(s); });
        delta.deletedSnapshotIds.forEach(id => ss.delete(id));
      }
      if (delta.dirtyLogDates.size) {
        const ls = tx.objectStore('writingLog');
        delta.dirtyLogDates.forEach(date => ls.put({ date, words: state.writingLog[date] || 0 }));
      }
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  }
};
