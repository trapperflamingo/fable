// In-memory stand-ins for browser storage, for places where Fable isn't allowed any
// (storage.js decides). Everything in them goes when the page reloads.
export function memoryStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: k => { m.delete(String(k)); },
    clear: () => m.clear(), key: i => [...m.keys()][i] ?? null,
    get length() { return m.size; }
  };
}

// The parts of IndexedDB that Fable uses.
const clone = v => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const later = f => setTimeout(f, 0);
const dbs = new Map();
function req() { return { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null }; }
function names(o) { return { contains: n => o.has(n), get length() { return o.size; } }; }
function makeDb(name) {
  const stores = new Map();
  const db = { name, version: 1, onversionchange: null, close() {},
    get objectStoreNames() { return names(stores); },
    createObjectStore(n, opts) { stores.set(n, { keyPath: opts && opts.keyPath, rows: new Map() }); return {}; },
    transaction(list, mode) {
      const t = { oncomplete: null, onerror: null, onabort: null, error: null, pending: 0, done: false, abort() { t.done = true; } };
      const finish = () => { if (!t.done && t.pending === 0) { t.done = true; later(() => t.oncomplete && t.oncomplete()); } };
      const op = fn => {
        const r = req();
        t.pending++;
        later(() => { try { r.result = fn(); r.onsuccess && r.onsuccess({ target: r }); } catch (e) { r.error = e; r.onerror && r.onerror(e); } t.pending--; later(finish); });
        return r;
      };
      t.objectStore = n => { const s = stores.get(n); if (!s) throw new Error('No store ' + n);
        return { get: k => op(() => (s.rows.has(k) ? clone(s.rows.get(k)) : undefined)),
          getAll: () => op(() => [...s.rows.values()].map(clone)),
          put: v => op(() => { const k = v[s.keyPath]; s.rows.set(k, clone(v)); return k; }),
          delete: k => op(() => { s.rows.delete(k); }),
          clear: () => op(() => { s.rows.clear(); }) }; };
      later(finish);
      return t;
    } };
  return db;
}
export const memoryIdb = {
  open(name) { const r = req(); later(() => { let db = dbs.get(name); const fresh = !db;
    if (fresh) { db = makeDb(name); dbs.set(name, db); }
    r.result = db; if (fresh && r.onupgradeneeded) r.onupgradeneeded({ target: r });
    r.onsuccess && r.onsuccess({ target: r }); }); return r; },
  deleteDatabase(name) { const r = req(); later(() => { dbs.delete(name); r.onsuccess && r.onsuccess({}); }); return r; },
  databases: async () => [...dbs.keys()].map(name => ({ name, version: 1 }))
};
