// Shared mutable app state (S), dirty tracking, and saving.
import { craftOf } from './craft.js';
import { FableDB } from './db.js';
import { $ } from './dom.js';
import { ManuscriptIndexer } from './indexer.js';
import { createBlankProject } from './project-factory.js';
import { logged } from './problems.js';
import { Projects } from './registry.js';
import { todayKey } from './utils.js';
import { inMemory } from './storage.js';
import { dataChanged, projectSaved } from './calls.js';

// Mutable app-wide state shared across modules. Read and assign via S.<name>.
export const S = {
  state: createBlankProject(),
  activeInspTab: 'details',
  saveTimer: null,
  lensTimer: null,
  titleTimer: null,
  analyticsTab: 'progress',
  rafMirror: null,
  saveChain: Promise.resolve(),
  activeResizeObs: null,
  ttsPlaying: false,
  ttsSents: [],
  ttsIdx: 0,
  ttsRange: null,
  ttsBarOpen: false,
  ttsRate: 1.0,
  sprintTimer: null,
  sprintSec: 900,
  sprintRun: false,
  timelineOrder: 'chronological',
  webConnectMode: false,
  webConnectSrc: null,
  webZoom: 1,
  webView: null,       // what the Web is looking at; null means fit it all (views/web.js)
  dragDocId: null,
  dragIds: [],         // everything a drag is carrying
  picked: new Set(),   // documents selected together (js/ui/multi-select.js)
  dragCardId: null,
  wikiState: null,
};

export const delta = {
  metaDirty: false, dirtyDocIds: new Set(), deletedDocIds: new Set(),
  dirtySnapshotIds: new Set(), deletedSnapshotIds: new Set(), dirtyLogDates: new Set()
};

export function markMeta() { delta.metaDirty = true; scheduleSave(); }

// Bumped on every document change so the search worker can tell when the copy of the
// manuscript it holds has gone stale.
export let docsRev = 0;

export function bumpDocsRev() { docsRev++; }

export function markDoc(id) { delta.dirtyDocIds.add(id); bumpDocsRev(); scheduleSave(); }

// The daily count is net words for the day, not a running total of additions: deleting
// what you just wrote takes it back off again. It floors at zero so a day spent cutting
// can't push the heatmap or the streak negative.
export function recordWordDelta(doc, prevWords, nextWords) {
  const diff = nextWords - prevWords;
  if (!diff || doc.category !== 'manuscript') return;
  const key = todayKey();
  S.state.writingLog[key] = Math.max(0, (S.state.writingLog[key] || 0) + diff);
  delta.dirtyLogDates.add(key);
  noteSession(doc, diff);
}

/* ---------- Writing sessions ----------
   A session is a stretch of manuscript writing with no pause longer than SESSION_GAP_MS.
   It records when it ran, the net words or lines it added (in the project's unit at the
   time), what was added before deletions, and which documents it touched. The running
   session is saved every SESSION_SAVE_MS and whenever saves are flushed (tab hidden,
   switching project), not on every keystroke, since it lives in the project's settings. */
export const SESSION_GAP_MS = 10 * 60 * 1000;
const SESSION_SAVE_MS = 15000;
export const SESSIONS_KEPT = 300;

function noteSession(doc, diff) {
  const meta = S.state.meta, now = Date.now();
  const list = meta.sessions = Array.isArray(meta.sessions) ? meta.sessions : [];
  let cur = list[list.length - 1];
  const unit = craftOf(meta.projectType).unit;
  if (!cur || now - Date.parse(cur.end) > SESSION_GAP_MS || cur.unit !== unit) {
    cur = { id: `ses_${now.toString(36)}`, start: new Date(now).toISOString(), end: new Date(now).toISOString(), net: 0, added: 0, docs: [], unit };
    list.push(cur);
    if (list.length > SESSIONS_KEPT) list.splice(0, list.length - SESSIONS_KEPT);
    markMeta();
  }
  cur.end = new Date(now).toISOString();
  cur.net += diff;
  if (diff > 0) cur.added += diff;
  if (!cur.docs.includes(doc.id) && cur.docs.length < 20) cur.docs.push(doc.id);
  S.sessionPending = true;
  if (!S.sessionTimer) S.sessionTimer = setTimeout(() => { S.sessionTimer = null; if (S.sessionPending) { S.sessionPending = false; markMeta(); } }, SESSION_SAVE_MS);
}

// What the Book's foot says once work is saved. It says so when nothing is really
// kept, as in the preview.
export const savedLabel = () => inMemory ? 'Saved until you reload' : 'Saved on this device';

// A save waits for a pause in the typing, but never more than SAVE_MOST.
const SAVE_PAUSE = 360, SAVE_MOST = 2000;
let unsavedSince = 0;
export function scheduleSave() {
  const sp = $('save-pill');
  if (sp) { sp.textContent = 'Saving…'; sp.className = 'gold'; }
  clearTimeout(S.saveTimer);
  unsavedSince ||= Date.now();
  S.saveTimer = setTimeout(() => void flushSaves(), Math.max(0, Math.min(SAVE_PAUSE, unsavedSince + SAVE_MOST - Date.now())));
}

// Set when the project couldn't be read at startup (ui/startup-problem.js). What's in
// S.state then isn't the writer's, so it must never be stored.
let halted = false;
export function haltSaving() { halted = true; }

// Saves under way, and which of them has to finish before the last words can go.
const saving = new Set();
let saves = 0, lastWords = null;
const KINDS = ['dirtyDocIds', 'deletedDocIds', 'dirtySnapshotIds', 'deletedSnapshotIds', 'dirtyLogDates'];
const holds = (d) => d.metaDirty || KINDS.some(k => d[k].size);

// As the page goes: saves, and keeps a copy of what isn't stored yet somewhere that's written at
// once, in case the browser doesn't let the save finish.
export function keepLastWords() {
  if (halted) return;
  const name = FableDB.name, waiting = [...saving].filter(s => s.dbName === name && s.st === S.state).map(s => s.snap);
  if (S.sessionPending) { S.sessionPending = false; delta.metaDirty = true; }
  const all = [...waiting, delta];
  if (all.some(holds)) {
    const kept = FableDB.keepLast(S.state, { metaDirty: all.some(d => d.metaDirty), ...Object.fromEntries(KINDS.map(k => [k, new Set(all.flatMap(d => [...d[k]]))])) }, name);
    if (kept) lastWords = { name, after: saves + (holds(delta) ? 1 : 0) };
  }
  void flushSaves();
}
export function flushSaves() {
  if (halted) return S.saveChain;
  if (S.sessionPending) { S.sessionPending = false; delta.metaDirty = true; }
  if (S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; }
  unsavedSince = 0;
  const snap = {
    metaDirty: delta.metaDirty, dirtyDocIds: new Set(delta.dirtyDocIds), deletedDocIds: new Set(delta.deletedDocIds),
    dirtySnapshotIds: new Set(delta.dirtySnapshotIds), deletedSnapshotIds: new Set(delta.deletedSnapshotIds), dirtyLogDates: new Set(delta.dirtyLogDates)
  };
  delta.metaDirty = false; delta.dirtyDocIds.clear(); delta.deletedDocIds.clear();
  delta.dirtySnapshotIds.clear(); delta.deletedSnapshotIds.clear(); delta.dirtyLogDates.clear();
  if (!snap.metaDirty && !snap.dirtyDocIds.size && !snap.deletedDocIds.size && !snap.dirtySnapshotIds.size && !snap.deletedSnapshotIds.size && !snap.dirtyLogDates.size) {
    return S.saveChain;
  }
  const st = S.state, dbName = FableDB.name, number = ++saves, job = { st, dbName, snap };
  saving.add(job);
  S.saveChain = S.saveChain.then(async () => {
    try {
      await FableDB.saveDelta(st, snap, dbName); saving.delete(job);
      if (lastWords?.name === dbName && number >= lastWords.after) { FableDB.dropLast(dbName); lastWords = null; }
      if (st === S.state) { Projects.touch(st); projectSaved(); }
      dataChanged();
      const sp = $('save-pill');
      if (sp) { sp.textContent = savedLabel(); sp.className = 'green'; }
    } catch (err) {
      saving.delete(job); logged('couldn’t save')(err);
      // Re-queue dirty IDs on failure and store an emergency copy
      if (snap.metaDirty) delta.metaDirty = true;
      snap.dirtyDocIds.forEach(id => delta.dirtyDocIds.add(id));
      snap.deletedDocIds.forEach(id => delta.deletedDocIds.add(id));
      snap.dirtySnapshotIds.forEach(id => delta.dirtySnapshotIds.add(id));
      snap.deletedSnapshotIds.forEach(id => delta.deletedSnapshotIds.add(id));
      snap.dirtyLogDates.forEach(d => delta.dirtyLogDates.add(d));
      const kept = FableDB.keepEmergency(st, dbName);
      const sp = $('save-pill');
      if (sp) { sp.textContent = kept ? 'Saved as an emergency copy' : 'Not saved: storage is full'; sp.className = kept ? 'gold' : 'danger'; }
    }
  });
  return S.saveChain;
}

export function getDoc(id) { return id ? S.state.documents.find(d => d.id === id) : null; }

export function getActiveDoc() { return getDoc(S.state.meta.activeDocId); }

export function getManuscriptScenes() {
  const roots = S.state.documents.filter(d => !d.deleted && d.category === 'manuscript' && d.parentId === null).sort((a, b) => a.order - b.order);
  const out = [];
  const visit = (item) => {
    if (item.type === 'scene') out.push(item);
    else S.state.documents.filter(d => !d.deleted && d.parentId === item.id).sort((a, b) => a.order - b.order).forEach(visit);
  };
  roots.forEach(visit);
  return out;
}

// The manuscript in reading order with its folder hierarchy intact: one entry per folder
// and scene, each carrying its nesting depth. getManuscriptScenes() flattens folders away,
// which is right for word counts and the Corkboard but loses chapter structure on export.
export function getManuscriptOutline() {
  const childrenOf = (id) => S.state.documents.filter(d => !d.deleted && d.parentId === id).sort((a, b) => a.order - b.order);
  const out = [];
  const visit = (item, depth) => {
    out.push({ doc: item, depth, type: item.type });
    if (item.type === 'folder') childrenOf(item.id).forEach(k => visit(k, depth + 1));
  };
  S.state.documents
    .filter(d => !d.deleted && d.category === 'manuscript' && d.parentId === null)
    .sort((a, b) => a.order - b.order)
    .forEach(d => visit(d, 0));
  return out;
}

export function getCollectionDocs(col) {
  if (!col) return [];
  return getManuscriptScenes().filter(d => {
    if (col.status && d.status !== col.status) return false;
    if (col.pov && !(d.pov || '').toLowerCase().includes(col.pov.toLowerCase())) return false;
    if (col.hasTkOnly && !(ManuscriptIndexer.get(d.id)?.tkOffsets.length > 0)) return false;
    if (col.label && d.label !== col.label) return false;
    // A custom field: pick-lists must match exactly, other fields contain the text.
    if (col.fieldId && col.fieldValue) {
      const v = String(d.cf?.[col.fieldId] ?? ''), want = String(col.fieldValue);
      const f = (S.state.meta.customFields || []).find(x => x.id === col.fieldId);
      if (f?.type === 'choice' ? v !== want : !v.toLowerCase().includes(want.toLowerCase())) return false;
    }
    // Every tag the collection names must be on the scene, ignoring case.
    if (col.tags?.length) {
      const have = new Set((d.tags || []).map(t => t.toLowerCase()));
      if (!col.tags.every(t => have.has(t.toLowerCase()))) return false;
    }
    return true;
  });
}

// Every tag used anywhere in the project, most-used first, keeping the spelling of its first
// use. Offered as suggestions so "Flashback" and "flashback" don't become two tags.
export function getAllTags() {
  const counts = new Map();
  S.state.documents.forEach(d => {
    if (d.deleted) return;
    (d.tags || []).forEach(t => {
      const k = t.toLowerCase(), e = counts.get(k);
      if (e) e.n++; else counts.set(k, { tag: t, n: 1 });
    });
  });
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map(e => e.tag);
}
