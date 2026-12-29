// Loose notes: writing that belongs to no project. They have a database of their own on this
// device ("fable_notes", one record per note), so opening, switching or deleting projects
// never touches them, and they travel in full backups (features/backup.js).
//
// A deleted note waits 30 days before it's really gone. No DOM code lives here; the panel,
// the editor and sending a note to a project are in features/loose-notes-ui.js.
import { SAFE_ID } from './sanitize.js';
import { uid } from './utils.js';
import { AutoBackup } from '../features/auto-backup.js';

export const NOTES_FORMAT = 'fable-loose-notes';
export const NOTE_MAX_CHARS = 100000;
export const NOTES_MAX = 5000;
const KEEP_DELETED_MS = 30 * 86400000;
const DB = 'fable_notes', STORE = 'notes';

let all = new Map(), conn = null, queue = Promise.resolve();
const listeners = new Set(), errorListeners = new Set();
export const onNotesChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const onNotesError = (fn) => { errorListeners.add(fn); return () => errorListeners.delete(fn); };
const changed = () => listeners.forEach(fn => fn());

function open() {
  if (conn) return Promise.resolve(conn);
  return new Promise((res, rej) => {
    if (typeof window.__memIDB === 'undefined') return rej(new Error('IndexedDB unavailable'));
    const req = window.__memIDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => { conn = req.result; conn.onversionchange = () => { conn.close(); conn = null; }; res(conn); };
    req.onerror = () => rej(req.error);
    req.onblocked = () => rej(new Error('blocked'));
  });
}
// Writes go one after another, so an older version of a note can't land after a newer one.
function write(work) {
  AutoBackup.markDirty();
  queue = queue.then(open).then(db => new Promise((res, rej) => {
    const tx = db.transaction([STORE], 'readwrite');
    work(tx.objectStore(STORE));
    tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error || new Error('write failed'));
  })).catch(err => { errorListeners.forEach(fn => fn(err)); });
  return queue;
}
export const notesSaved = () => queue;

const iso = (v, or) => (typeof v === 'string' && Date.parse(v) ? new Date(v).toISOString() : or);
// One note from storage, a backup or another tab, checked before it's used.
export function cleanNote(n) {
  if (!n || typeof n !== 'object' || typeof n.text !== 'string' || !n.text.trim()) return null;
  const now = new Date().toISOString(), createdAt = iso(n.createdAt, now);
  const out = { id: typeof n.id === 'string' && SAFE_ID.test(n.id) ? n.id : uid('ln'), text: n.text.slice(0, NOTE_MAX_CHARS), createdAt, updatedAt: iso(n.updatedAt, createdAt) };
  if (n.pinned === true) out.pinned = true;
  if (iso(n.deletedAt, null)) out.deletedAt = iso(n.deletedAt, null);
  return out;
}
export const cleanNotes = (list) => (Array.isArray(list) ? list.slice(0, NOTES_MAX).map(cleanNote).filter(Boolean) : []);

// Reads the notes into memory: at startup, and again when the window comes back into view,
// in case another tab changed them.
export async function loadNotes() {
  await queue;
  try {
    const db = await open();
    const rows = await new Promise((res, rej) => { const r = db.transaction([STORE], 'readonly').objectStore(STORE).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });
    all = new Map(cleanNotes(rows).map(n => [n.id, n]));
    const old = [...all.values()].filter(n => n.deletedAt && Date.now() - Date.parse(n.deletedAt) > KEEP_DELETED_MS);
    if (old.length) { old.forEach(n => all.delete(n.id)); void write(s => old.forEach(n => s.delete(n.id))); }
    changed();
    return true;
  } catch (_) { return false; }
}

const newest = (key) => (a, b) => b[key].localeCompare(a[key]);
export const looseNotes = () => [...all.values()].filter(n => !n.deletedAt).sort(newest('updatedAt'));
// For showing: pinned notes first, then by order: 'edited', 'newest' or 'az'.
export function sortNotes(list, order = 'edited') {
  const by = order === 'az' ? (a, b) => a.text.trim().localeCompare(b.text.trim(), undefined, { sensitivity: 'base', numeric: true }) : newest(order === 'newest' ? 'createdAt' : 'updatedAt');
  return [...list].sort((a, b) => (b.pinned === true) - (a.pinned === true) || by(a, b));
}
export const deletedNotes = () => [...all.values()].filter(n => n.deletedAt).sort(newest('deletedAt'));
export const getNote = (id) => all.get(id) || null;

const putAll = (list) => { if (!list.length) return; list.forEach(n => all.set(n.id, n)); void write(s => list.forEach(n => s.put(n))); changed(); };
const put = (n) => { putAll([n]); return n; };
const each = (ids, change) => putAll(ids.map(id => all.get(id)).filter(Boolean).map(change));

// A page that's closing may not get to finish a database write, so what was being typed is
// also set down in local storage, which is immediate, and picked up the next time.
const STASH = 'fable_notes_unsaved';
export function stashNote(id, text) {
  try { const s = JSON.parse(window.__memLS.getItem(STASH) || '{}'); s[id] = String(text).slice(0, NOTE_MAX_CHARS); window.__memLS.setItem(STASH, JSON.stringify(s)); } catch (_) {}
}
export async function takeStash() {
  let s = null;
  try { s = JSON.parse(window.__memLS.getItem(STASH) || 'null'); } catch (_) {}
  if (!s || typeof s !== 'object') return;
  Object.entries(s).forEach(([id, text]) => { if (SAFE_ID.test(id) && typeof text === 'string') saveNote(id, text); });
  await notesSaved();
  try { window.__memLS.removeItem(STASH); } catch (_) {}
}

// Makes a note, or changes the text of one. Returns null for an empty or surplus note.
export function saveNote(id, text) {
  const t = String(text ?? '').slice(0, NOTE_MAX_CHARS), now = new Date().toISOString(), had = id && all.get(id);
  if (!t.trim() || (!had && all.size >= NOTES_MAX)) return null;
  if (had && had.text === t) return had;
  return put({ ...(had || { id: id || uid('ln'), createdAt: now }), text: t, updatedAt: now });
}
export function trashNotes(ids) { const deletedAt = new Date().toISOString(); each(ids, n => ({ ...n, deletedAt })); }
export const restoreNotes = (ids) => each(ids, ({ deletedAt, ...n }) => n);
export const pinNotes = (ids, on) => each(ids, ({ pinned, ...n }) => (on ? { ...n, pinned: true } : n));
export function destroyNote(id) { if (all.delete(id)) { void write(s => s.delete(id)); changed(); } }

/* ---- Backups ---- */
export const notesForBackup = () => ({ format: NOTES_FORMAT, version: 1, notes: looseNotes() });
export function readNotesSection(v) {
  return v && v.format === NOTES_FORMAT ? cleanNotes(v.notes).map(({ deletedAt, ...n }) => n) : [];
}
// Brings a backup's notes in beside what's here. Text that's already here isn't doubled. A
// note that has changed since keeps its newer text, and the backup's version is added as a
// note of its own, so nothing is ever overwritten. Returns how many were added.
export function mergeNotes(list) {
  const texts = new Set(looseNotes().map(n => n.text)), added = [];
  list.forEach(n => {
    if (texts.has(n.text) || all.size >= NOTES_MAX) return;
    const mine = all.get(n.id);
    const fresh = { ...n, id: mine && !mine.deletedAt ? uid('ln') : n.id };
    texts.add(n.text); all.set(fresh.id, fresh); added.push(fresh);
  });
  if (added.length) { void write(s => added.forEach(n => s.put(n))); changed(); }
  return added.length;
}
