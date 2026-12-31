// IndexedDB storage: one database per project, 4 stores each.
import { logged } from './problems.js';
import { closeDb, idb, keepLocal, local, openDb, transact } from './storage.js';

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

const STORES = { meta: 'key', documents: 'id', snapshots: 'id', writingLog: 'date' };
const emergencies = new Set(); // projects with an emergency copy newer than their database

export const FableDB = {
  name: LEGACY_DB,
  useDb(name) { this.name = name; },
  backupKey(name = this.name) { return name === LEGACY_DB ? LEGACY_BACKUP_KEY : `fable_backup_${name}`; },
  open(name = this.name) { return openDb(name, STORES); },
  close: closeDb,
  deleteDb(name) {
    closeDb(name); this.dropEmergency(name);
    return new Promise((res) => {
      const req = idb.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => res();
    });
  },
  // When a save fails, the whole project goes here instead, and load() prefers it, because
  // it's newer than the database. It's dropped once a save works.
  keepEmergency(state, name = this.name) {
    if (!keepLocal(this.backupKey(name), JSON.stringify({ ...state, emergencyAt: new Date().toISOString() }))) return false;
    emergencies.add(name); return true;
  },
  dropEmergency(name) {
    emergencies.delete(name);
    try { local.removeItem(this.backupKey(name)); } catch (_) { /* nothing to drop */ }
  },
  // The project, or null if there's nothing stored under that name. Throws if it's there but
  // can't be read: never take that for an empty project, or saving would write over it.
  async load(name = this.name) {
    let copy = null;
    try { copy = JSON.parse(local.getItem(this.backupKey(name)) || 'null'); } catch (_) { /* damaged: use the database */ }
    if (!copy?.meta || !Array.isArray(copy.documents)) copy = null;
    if (!copy?.emergencyAt) {
      const stored = await this.read(name);
      if (stored || !copy) return stored;
    }
    const { emergencyAt, ...proj } = copy;
    proj.snapshots ||= [];
    try { await this.saveFull(proj, name); } catch (_) { emergencies.add(name); }
    return proj;
  },
  // For looking into a project where null is answer enough.
  async tryLoad(name) {
    try { return await this.load(name); }
    catch (err) { logged(`couldn’t read ${name}`)(err); return null; }
  },
  read(name) {
    return transact(name, STORES, 'readonly', (tx) => {
      const meta = tx.objectStore('meta').get('current');
      const [documents, snapshots, log] = ['documents', 'snapshots', 'writingLog'].map(s => tx.objectStore(s).getAll());
      return () => (meta.result?.value ? {
        version: 2, meta: meta.result.value, documents: documents.result, snapshots: snapshots.result,
        writingLog: Object.fromEntries(log.result.map(r => [r.date, r.words]))
      } : null);
    });
  },
  async saveFull(state, name = this.name) {
    await transact(name, STORES, 'readwrite', (tx) => {
      const replace = (store, rows) => { const s = tx.objectStore(store); s.clear(); rows.forEach(r => s.put(r)); };
      tx.objectStore('meta').put({ key: 'current', value: state.meta });
      replace('documents', state.documents);
      replace('snapshots', state.snapshots);
      replace('writingLog', Object.entries(state.writingLog || {}).map(([date, words]) => ({ date, words })));
    });
    this.dropEmergency(name);
  },
  async saveDelta(state, delta, name = this.name) {
    const stores = [];
    if (delta.metaDirty) stores.push('meta');
    if (delta.dirtyDocIds.size || delta.deletedDocIds.size) stores.push('documents');
    if (delta.dirtySnapshotIds.size || delta.deletedSnapshotIds.size) stores.push('snapshots');
    if (delta.dirtyLogDates.size) stores.push('writingLog');
    if (!stores.length) return;
    await transact(name, STORES, 'readwrite', (tx) => {
      const change = (store, dirty, gone, rows) => {
        const s = tx.objectStore(store);
        dirty.forEach(id => { const row = rows.find(x => x.id === id); if (row) s.put(row); });
        gone.forEach(id => s.delete(id));
      };
      if (delta.metaDirty) tx.objectStore('meta').put({ key: 'current', value: state.meta });
      if (stores.includes('documents')) change('documents', delta.dirtyDocIds, delta.deletedDocIds, state.documents);
      if (stores.includes('snapshots')) change('snapshots', delta.dirtySnapshotIds, delta.deletedSnapshotIds, state.snapshots);
      if (stores.includes('writingLog')) { const s = tx.objectStore('writingLog'); delta.dirtyLogDates.forEach(date => s.put({ date, words: state.writingLog[date] || 0 })); }
    }, stores);
    if (emergencies.has(name)) this.dropEmergency(name);
  }
};
