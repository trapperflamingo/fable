// Loose notes: writing that belongs to no project. They have a database of their own on this
// device ("fable_notes", one record per note), so opening, switching or deleting projects
// never touches them, and they travel in full backups (features/backup.js).
//
// A deleted note waits 30 days before it's really gone. No DOM code lives here; the panel,
// the editor and sending a note to a project are in features/loose-notes-ui.js.
import { SAFE_ID } from './sanitize.js';
import { logged } from './problems.js';
import { inMemory, keepLocal, local, transact } from './storage.js';
import { uid } from './utils.js';
import { dataChanged } from './calls.js';

export const NOTES_FORMAT = 'fable-loose-notes';
export const NOTE_MAX_CHARS = 100000;
export const NOTES_MAX = 5000;
const KEEP_DELETED_MS = 30 * 86400000;
const DB = 'fable_notes', STORE = 'notes', STORES = { [STORE]: 'id' };

let unread = false; // they couldn't be read, which isn't the same as there being none
export const notesUnread = () => unread;
let all = new Map(), queue = Promise.resolve(true);
const listeners = new Set(), errorListeners = new Set();
export const onNotesChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const onNotesError = (fn) => { errorListeners.add(fn); return () => errorListeners.delete(fn); };
const changed = () => listeners.forEach(fn => fn());

// Other tabs hear of every change once it's stored, so a note open in two windows is the same
// in both. known: the text of each note as it was last stored or read, for telling whether
// one has changed elsewhere since.
const channel = !inMemory && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fable-notes') : null;
const known = new Map();
if (channel) channel.onmessage = ({ data }) => {
  cleanNotes(data?.put).forEach(n => { all.set(n.id, n); known.set(n.id, n.text); });
  (Array.isArray(data?.gone) ? data.gone : []).forEach(id => { all.delete(id); known.delete(id); });
  changed();
};

// Stores and removes notes. Writes go one after another, so an older version of a note can't
// land after a newer one.
//
// from: what this tab took each note's text to be. The database is asked as it's written, so
// even two tabs saving at the same instant can't lose anything: if the text is no longer
// that, new words become a note of their own, and a pin or a deletion leaves the words be.
const splits = new Set(), apartAs = new Map(); // note id → the copy last made of it
export const onNoteSplit = (fn) => { splits.add(fn); return () => splits.delete(fn); };
function write({ put = [], gone = [], from = null }) {
  dataChanged();
  let stored = [], split = [];
  queue = queue.then(() => transact(DB, STORES, 'readwrite', tx => {
    const s = tx.objectStore(STORE);
    stored = []; split = [];
    const store = (n) => { s.put(n); stored.push(n); };
    put.forEach(n => {
      const was = from?.get(n.id);
      if (was === undefined) { store(n); return; }
      s.get(n.id).onsuccess = ({ target }) => {
        const row = cleanNote(target.result);
        if (!row || row.text === was || row.text === n.text) store(n);
        else if (n.text === was) store({ ...n, text: row.text, updatedAt: row.updatedAt });
        else {
          // Words typed since the last split, saved before this tab had heard of it.
          const last = apartAs.get(n.id), copy = { ...n, id: last?.text === was ? last.id : uid('ln') };
          apartAs.set(n.id, copy); store(copy); split.push([row, copy]);
        }
      };
    });
    gone.forEach(id => s.delete(id));
  })).then(() => {
      stored.forEach(n => known.set(n.id, n.text)); gone.forEach(id => known.delete(id));
      unstash(stored); channel?.postMessage({ put: stored, gone });
      if (split.length) {
        split.forEach(([row, copy]) => { all.set(row.id, row); known.set(row.id, row.text); all.set(copy.id, copy); splits.forEach(fn => fn(row.id, copy.id)); });
        changed();
      }
      return true;
    }, err => { errorListeners.forEach(fn => fn(err)); return false; });
  return queue;
}
// Whether the last write worked, once it's finished.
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
  unread = false;
  try {
    const rows = await transact(DB, STORES, 'readonly', (tx) => { const r = tx.objectStore(STORE).getAll(); return () => r.result; });
    all = new Map(cleanNotes(rows).map(n => [n.id, n]));
    known.clear(); all.forEach(n => known.set(n.id, n.text));
    const old = [...all.values()].filter(n => n.deletedAt && Date.now() - Date.parse(n.deletedAt) > KEEP_DELETED_MS);
    if (old.length) { old.forEach(n => all.delete(n.id)); void write({ gone: old.map(n => n.id) }); }
    changed();
    return true;
  } catch (err) { logged('couldn’t read the loose notes')(err); unread = true; return false; }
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

const putAll = (list) => {
  if (!list.length) return;
  const from = new Map(list.filter(n => all.has(n.id)).map(n => [n.id, all.get(n.id).text]));
  list.forEach(n => all.set(n.id, n)); void write({ put: list, from }); changed();
};
const put = (n) => { putAll([n]); return n; };
const each = (ids, change) => putAll(ids.map(id => all.get(id)).filter(Boolean).map(change));

// A page that's closing may not get to finish a database write, so what was being typed is
// also set down in local storage, which is immediate, and picked up the next time.
const STASH = 'fable_notes_unsaved';
// Each is { text, was }, where was is the note as this tab last knew it to be stored.
function readStash() { try { const s = JSON.parse(local.getItem(STASH) || 'null'); return s && typeof s === 'object' ? s : {}; } catch (_) { return {}; /* damaged: start again */ } }
function writeStash(s) { if (Object.keys(s).length) keepLocal(STASH, JSON.stringify(s)); else try { local.removeItem(STASH); } catch (_) { /* it's harmless */ } }
export function stashNote(id, text) {
  const t = String(text).slice(0, NOTE_MAX_CHARS), was = known.get(id);
  if (t !== was) writeStash({ ...readStash(), [id]: { text: t, was: was ?? '' } });
}
// The page didn't close after all, and they've been stored in the ordinary way.
function unstash(list) {
  const s = readStash(), done = list.filter(n => s[n.id]?.text === n.text);
  if (done.length) { done.forEach(n => delete s[n.id]); writeStash(s); }
}
export async function takeStash() {
  const s = readStash(), ids = Object.keys(s);
  ids.forEach(id => {
    const { text, was } = typeof s[id] === 'string' ? { text: s[id], was: all.get(id)?.text } : s[id] || {}; // text alone, before 0.54
    if (SAFE_ID.test(id) && typeof text === 'string') saveNote(id, text, was);
  });
  // If they couldn't be stored, they wait here for the next time.
  if (ids.length && await notesSaved()) { const left = readStash(); ids.forEach(id => { if (JSON.stringify(left[id]) === JSON.stringify(s[id])) delete left[id]; }); writeStash(left); }
}
// Another tab closed with words that may not have been stored: this one stores them.
if (!inMemory) window.addEventListener('storage', (e) => { if (e.key === STASH && e.newValue) void takeStash(); });

// Makes a note, or changes the text of one. Returns null for an empty or surplus note. was is
// the text the writer started from: if the note has been changed in another tab since, theirs
// is left alone and this becomes a note of its own, with a new id.
export function saveNote(id, text, was) {
  const t = String(text ?? '').slice(0, NOTE_MAX_CHARS), now = new Date().toISOString(), had = id && all.get(id);
  const apart = had && was !== undefined && had.text !== was && had.text !== t;
  if (!t.trim() || t === was && apart) return had || null;
  if ((!had || apart) && all.size >= NOTES_MAX) return null;
  if (had && had.text === t) return had;
  const { deletedAt, ...kept } = had || {}; // writing in one that was deleted elsewhere brings it back
  return put(had && !apart ? { ...kept, text: t, updatedAt: now } : { id: apart || !id ? uid('ln') : id, createdAt: now, text: t, updatedAt: now });
}
export function trashNotes(ids) { const deletedAt = new Date().toISOString(); each(ids, n => ({ ...n, deletedAt })); }
export const restoreNotes = (ids) => each(ids, ({ deletedAt, ...n }) => n);
export const pinNotes = (ids, on) => each(ids, ({ pinned, ...n }) => (on ? { ...n, pinned: true } : n));
export function destroyNote(id) { if (all.delete(id)) { void write({ gone: [id] }); changed(); } }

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
  if (added.length) { void write({ put: added }); changed(); }
  return added.length;
}
