// Where Fable keeps things. Every other module gets storage from here, never from the browser
// directly, so the same files run as the preview and as the real app.
//
// Work is kept in the browser's own storage, except in two cases where it's held in memory
// and lost on reload: inside another page's frame, which is how the preview is shown, and
// where the browser blocks storage. The app says so whenever that happens (inMemory).
import { memoryIdb, memoryStore } from './memory-storage.js';
import { logged } from './problems.js';

function browserStorage() {
  let framed = true;
  try { framed = window.self !== window.top; } catch (_) { /* another site's frame */ }
  if (framed && !window.fableDesktop) return { why: 'framed' };
  try {
    const { localStorage: local, sessionStorage: session, indexedDB: idb } = window;
    if (local && session && idb) return { local, session, idb };
  } catch (_) { /* asking for it throws when it's blocked */ }
  return { why: 'blocked' };
}
const found = browserStorage();
export const inMemory = found.why || false;
export const local = found.local || memoryStore();
export const session = found.session || memoryStore();
export const idb = found.idb || memoryIdb;

// For small things the app can do without, or build again. Logs why a write
// failed, and returns whether it worked.
export function keepLocal(key, value) {
  try { local.setItem(key, value); return true; }
  catch (err) { logged(`couldn’t store ${key}`)(err); return false; }
}

/* ---- Databases ---- */
const conns = new Map();
// stores: { name: keyPath }, made when the database is new.
export function openDb(name, stores) {
  if (conns.has(name)) return Promise.resolve(conns.get(name));
  return new Promise((res, rej) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => {
      for (const [store, keyPath] of Object.entries(stores)) if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store, { keyPath });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => closeDb(name);
      // Safari drops connections while an app is in the background; the next use opens a new one.
      db.onclose = () => { if (conns.get(name) === db) conns.delete(name); };
      conns.set(name, db); res(db);
    };
    req.onerror = () => rej(req.error || new Error('open failed'));
    req.onblocked = () => rej(new Error('blocked'));
  });
}
export function closeDb(name) { const db = conns.get(name); conns.delete(name); db?.close(); }

// Runs work(tx) and settles once it's all stored, or none of it is. To read, work returns a
// function that gives the result: tx => { const r = tx.objectStore('a').get(1); return () => r.result; }
export async function transact(name, stores, mode, work, use = Object.keys(stores)) {
  let tx;
  try { tx = (await openDb(name, stores)).transaction(use, mode); }
  catch (_) { closeDb(name); tx = (await openDb(name, stores)).transaction(use, mode); } // a dead connection
  return new Promise((res, rej) => {
    let out;
    tx.oncomplete = () => res(typeof out === 'function' ? out() : undefined);
    // A full disk aborts without an error event, so both matter.
    tx.onerror = tx.onabort = () => rej(tx.error || new Error(`${mode} failed`));
    try { out = work(tx); }
    catch (err) { rej(err); try { tx.abort(); } catch (_) { /* it had already ended */ } }
  });
}
