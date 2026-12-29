// Real .fable files in the browser (Chrome, Edge and other Chromium browsers) through the
// File System Access API. It offers the same calls and results as the desktop app's
// window.fableDesktop.files, so file-link.js works the same way in both.
//
// The browser never reveals where a file lives, so each picked file gets an id. Its "path"
// is "browser:<id>/<name>", and its handle is kept in a small IndexedDB database
// ("fable_files") so the project can keep saving to it after the page is reopened.
// Chrome may ask again for permission to edit the file after a reload. Asking needs a click
// or key press, so those calls return { needsPermission } and the page asks the user.

export const PREFIX = 'browser:';
const DB_NAME = 'fable_files';
const STORE = 'handles';
const MAX_BYTES = 256 * 1024 * 1024;
const TYPES = [{ description: 'Fable Project', accept: { 'application/x-fable': ['.fable'] } }];

export const isBrowserPath = (p) => typeof p === 'string' && p.startsWith(PREFIX);
export const browserPath = (id, name) => `${PREFIX}${id}/${name}`;
export const idOf = (p) => (isBrowserPath(p) ? p.slice(PREFIX.length).split('/')[0] : null);

const pad = (n) => String(n).padStart(2, '0');
export function conflictName(name, d = new Date()) {
  const base = String(name || 'Untitled').replace(/\.fable$/i, '');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `${base} (conflicted copy ${stamp}).fable`;
}
export function suggestedFileName(title) {
  const clean = String(title || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
  return /\.fable$/i.test(clean) ? clean : `${clean}.fable`;
}

export function browserFilesSupported(w = typeof window !== 'undefined' ? window : null) {
  return !!(w && w.isSecureContext !== false && typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function');
}

/* ---------- Handle storage ---------- */
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const req = window.__memIDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => { dbp = null; rej(req.error); };
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), st = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(st)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const getRec = (id) => tx('readonly', st => req2p(st.get(id)));
const allRecs = () => tx('readonly', st => req2p(st.getAll()));
const putRec = (rec) => tx('readwrite', st => { st.put(rec); });

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Store a handle, reusing the id of a handle we already have for the same file.
async function register(handle) {
  for (const rec of await allRecs()) {
    try {
      if (await rec.handle.isSameEntry(handle)) {
        await putRec({ ...rec, handle, name: handle.name, usedAt: Date.now() });
        return browserPath(rec.id, handle.name);
      }
    } catch (_) {}
  }
  const id = newId();
  await putRec({ id, handle, name: handle.name, addedAt: Date.now(), usedAt: Date.now() });
  return browserPath(id, handle.name);
}

async function handleFor(p) {
  const id = idOf(p);
  const rec = id && await getRec(id);
  return rec ? rec.handle : null;
}

/* ---------- File helpers ---------- */
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function permitted(h, mode) {
  try { return (await h.queryPermission({ mode })) === 'granted'; } catch (_) { return false; }
}
const errName = (err) => err && (err.name || '');
function fail(err) {
  const n = errName(err);
  if (n === 'NotFoundError') return { ok: false, missing: true };
  if (n === 'NotAllowedError' || n === 'SecurityError') return { ok: false, needsPermission: true };
  return { ok: false, error: String(err?.message || err) };
}
async function readHandle(h, p) {
  const file = await h.getFile();
  if (file.size > MAX_BYTES) return { ok: false, error: 'The file is too large' };
  const content = await file.text();
  return { ok: true, path: p, content, hash: await sha256(content), mtimeMs: file.lastModified, size: file.size };
}
async function writeHandle(h, content) {
  const w = await h.createWritable(); // writes to a temporary file that replaces this one on close
  try { await w.write(content); await w.close(); }
  catch (err) { try { await w.abort(); } catch (_) {} throw err; }
  const file = await h.getFile();
  return { hash: await sha256(content), mtimeMs: file.lastModified, size: file.size };
}

/* ---------- The API (same shape as window.fableDesktop.files) ---------- */
const listeners = [];
const pending = [];
function emitOpen(p) { if (listeners.length) listeners.forEach(fn => fn(p)); else pending.push(p); }

export const WebFiles = {
  kind: 'browser',
  canShow: false,

  async openDialog() {
    let h;
    try { [h] = await window.showOpenFilePicker({ types: TYPES, excludeAcceptAllOption: false, multiple: false, id: 'fable-files' }); }
    catch (err) { return errName(err) === 'AbortError' ? { ok: false, canceled: true } : { ok: false, error: String(err?.message || err) }; }
    // Ask for edit access now, while the click that opened the picker still counts.
    try { await h.requestPermission({ mode: 'readwrite' }); } catch (_) {}
    const p = await register(h);
    try { return await readHandle(h, p); } catch (err) { return { ...fail(err), path: p }; }
  },

  async saveDialog(title) {
    let h;
    try { h = await window.showSaveFilePicker({ suggestedName: suggestedFileName(title), types: TYPES, id: 'fable-files' }); }
    catch (err) { return errName(err) === 'AbortError' ? { ok: false, canceled: true } : { ok: false, error: String(err?.message || err) }; }
    return { ok: true, path: await register(h) };
  },

  async read(p) {
    const h = await handleFor(p);
    if (!h) return { ok: false, missing: true, path: p };
    if (!await permitted(h, 'read')) return { ok: false, needsPermission: true, path: p };
    try { return await readHandle(h, p); } catch (err) { return { ...fail(err), path: p }; }
  },

  async check(p, known) {
    const h = await handleFor(p);
    if (!h) return { ok: false, missing: true };
    if (!await permitted(h, 'read')) return { ok: false, needsPermission: true };
    try {
      const file = await h.getFile();
      if (known && file.lastModified === known.mtimeMs && file.size === known.size) {
        return { ok: true, changed: false, hash: known.hash, mtimeMs: file.lastModified, size: file.size };
      }
      const hash = await sha256(await file.text());
      return { ok: true, changed: !known || hash !== known.hash, hash, mtimeMs: file.lastModified, size: file.size };
    } catch (err) { return fail(err); }
  },

  async write(p, content, opts = {}) {
    const h = await handleFor(p);
    if (!h) return { ok: false, missing: true };
    if (!await permitted(h, 'readwrite')) return { ok: false, needsPermission: true };
    try {
      if (opts.mustExist || opts.expectHash) {
        let cur;
        try { cur = await readHandle(h, p); }
        catch (err) { if (errName(err) === 'NotFoundError') return { ok: false, missing: true }; throw err; }
        if (opts.expectHash && cur.hash !== opts.expectHash) return { ok: false, conflict: true, hash: cur.hash, mtimeMs: cur.mtimeMs, size: cur.size };
      }
      const r = await writeHandle(h, content);
      return { ok: true, path: p, ...r };
    } catch (err) { return fail(err); }
  },

  // The browser can only create a file the user picks, so a conflicted copy needs a save
  // picker. Call this straight from a click, before anything slow.
  async pickConflictCopy(p) {
    const h = await handleFor(p);
    try {
      const target = await window.showSaveFilePicker({
        suggestedName: conflictName(h?.name || p.split('/').pop()), types: TYPES, ...(h ? { startIn: h } : { id: 'fable-files' })
      });
      return { ok: true, target };
    } catch (err) { return errName(err) === 'AbortError' ? { ok: false, canceled: true } : { ok: false, error: String(err?.message || err) }; }
  },

  async writeConflictCopy(p, content, target) {
    if (!target) return { ok: false, error: 'No place was chosen for the copy' };
    try { await writeHandle(target, content); return { ok: true, path: browserPath('copy', target.name) }; }
    catch (err) { const f = fail(err); return { ...f, error: f.error || "Couldn't write the copy" }; }
  },

  // Ask the browser for edit access again. Must run from a click or key press.
  async requestAccess(p) {
    const h = await handleFor(p);
    if (!h) return { ok: false, missing: true };
    try { return { ok: (await h.requestPermission({ mode: 'readwrite' })) === 'granted' }; }
    catch (err) { return { ok: false, error: String(err?.message || err) }; }
  },

  async needsAccess(p) {
    const h = await handleFor(p);
    return !!h && !await permitted(h, 'readwrite');
  },

  show() { return Promise.resolve({ ok: false }); },
  async recent() { return (await allRecs()).sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0)).slice(0, 10).map(r => browserPath(r.id, r.name)); },
  remember() { return Promise.resolve(); },
  takePending() { return Promise.resolve(pending.splice(0)); },
  onOpenPath(fn) { listeners.push(fn); },

  // Installed app: .fable files opened from the computer's file manager arrive here.
  listenForLaunches() {
    if (typeof window === 'undefined' || !('launchQueue' in window)) return;
    window.launchQueue.setConsumer(async (params) => {
      for (const h of params.files || []) {
        if (h.kind === 'file' && /\.fable$/i.test(h.name)) emitOpen(await register(h));
      }
    });
  }
};
