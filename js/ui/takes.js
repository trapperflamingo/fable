// Alternate takes of a scene: a different opening, another point of view, the version
// you're not sure about yet, kept side by side instead of lost in snapshots.
//
// The take you're working on is always the scene's own text, so the manuscript, Compile,
// word counts, goals and search all see exactly one take: the current one. The others wait
// in doc.takes. Switching swaps them; nothing is ever merged or thrown away by switching.
// "Keep this one" deletes the other takes once you've chosen. Every change can be undone,
// and switching never counts as words written.
//
// Compare (js/ui/compare.js) lists takes beside snapshots, so "Put back" can bring a
// paragraph from one take into another.
import { renderInspector, renderWorkspace } from '../core/calls.js';
import { craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S, getDoc, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { countWords, countLines, esc, relTime, uid } from '../core/utils.js';
import { openCompare } from './compare.js';
import { closeModal, openModal } from './modal.js';
import { renderBook } from './book.js';

export const MAX_TAKES = 12;
export const takeCount = (doc) => 1 + (doc?.takes?.length || 0);
export const currentTakeName = (doc) => doc?.takeName || 'Take 1';

const clone = (doc) => ({ content: doc.content, takeName: doc.takeName, takes: (doc.takes || []).map(t => ({ ...t })) });
function restore(docId, state) {
  const doc = getDoc(docId); if (!doc) return;
  doc.content = state.content;
  if (state.takeName) doc.takeName = state.takeName; else delete doc.takeName;
  if (state.takes.length) doc.takes = state.takes.map(t => ({ ...t })); else delete doc.takes;
  doc.updatedAt = new Date().toISOString();
  ManuscriptIndexer.indexDoc(doc); markDoc(docId);
  renderWorkspace(); renderBook(); renderInspector();
  if ($('tk-list') && view.docId === docId) draw();
}

// One undoable change to a scene's takes.
function change(doc, label, mutate) {
  const before = clone(doc);
  const draft = clone(doc);
  mutate(draft);
  restore(doc.id, draft);
  const after = clone(getDoc(doc.id));
  UndoStack.push({ label, undo: () => restore(doc.id, before), redo: () => restore(doc.id, after) });
}

const nextName = (doc) => {
  const used = new Set([currentTakeName(doc), ...(doc.takes || []).map(t => t.name)]);
  let n = takeCount(doc) + 1; while (used.has(`Take ${n}`)) n++;
  return `Take ${n}`;
};

export function newTake(doc, { blank = false } = {}) {
  if (takeCount(doc) >= MAX_TAKES) { toast(`A scene can hold ${MAX_TAKES} takes. Delete one first.`); return; }
  const name = nextName(doc);
  change(doc, `new take`, d => {
    d.takes.push({ id: uid('take'), name: d.takeName || 'Take 1', content: d.content, updatedAt: new Date().toISOString() });
    d.takeName = name;
    if (blank) d.content = '';
  });
  toast(`Now writing ${name}`, 'Undo', () => UndoStack.undo());
}

export function switchTake(doc, takeId) {
  const t = (doc.takes || []).find(x => x.id === takeId); if (!t) return;
  change(doc, `switch to ${t.name}`, d => {
    const i = d.takes.findIndex(x => x.id === takeId);
    const target = d.takes[i];
    d.takes[i] = { id: uid('take'), name: d.takeName || 'Take 1', content: d.content, updatedAt: new Date().toISOString() };
    d.content = target.content; d.takeName = target.name;
  });
}

export function renameTake(doc, takeId, name) {
  name = String(name || '').trim().slice(0, 80);
  if (!name) return;
  change(doc, 'rename take', d => {
    if (takeId === 'current') d.takeName = name;
    else { const t = d.takes.find(x => x.id === takeId); if (t) t.name = name; }
  });
}

export function deleteTake(doc, takeId) {
  const t = (doc.takes || []).find(x => x.id === takeId); if (!t) return;
  change(doc, `delete ${t.name}`, d => { d.takes = d.takes.filter(x => x.id !== takeId); if (!d.takes.length) d.takeName = ''; });
  toast(`Deleted ${t.name}`, 'Undo', () => UndoStack.undo());
}

export function keepOnlyCurrent(doc) {
  const n = doc.takes?.length || 0; if (!n) return;
  const kept = currentTakeName(doc);
  change(doc, 'keep one take', d => { d.takes = []; d.takeName = ''; });
  toast(`Kept ${kept}; deleted ${n} other ${n === 1 ? 'take' : 'takes'}`, 'Undo', () => UndoStack.undo());
}

// ---------------------------------------------------------------------------------------

const view = { docId: null };

export function openTakes(docId = S.state.meta.activeDocId) {
  const doc = getDoc(docId);
  if (!doc || doc.type === 'folder') { toast('Open a scene to work with takes'); return; }
  view.docId = doc.id;
  openModal(`<div class="modal-head"><strong>Takes · ${esc(doc.title)}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-2"><div id="tk-list" class="flex flex-col gap-2"></div></div>
    <div class="modal-foot tk-foot"><button id="tk-new" class="btn btn-cyan">New take (copy of this one)</button><button id="tk-blank"
      class="btn btn-surface">New blank take</button></div>`, { sheet: true });
  draw();
  $('tk-new').onclick = () => newTake(getDoc(view.docId));
  $('tk-blank').onclick = () => newTake(getDoc(view.docId), { blank: true });
}

function draw() {
  const doc = getDoc(view.docId); if (!doc) return;
  const verse = !craftOf(S.state.meta.projectType).reflow;
  const size = (t) => verse ? `${countLines(t).toLocaleString()} lines` : `${countWords(t).toLocaleString()} words`;
  const first = (t) => { const s = String(t || '').trim().replace(/\s+/g, ' '); return s ? (s.length > 120 ? `${s.slice(0, 120)}…` : s) : 'Empty'; };
  const others = doc.takes || [];
  $('tk-list').innerHTML = `
    <div class="card bg-0 p-3 tk-card is-current">
      <div class="flex items-center justify-between gap-2"><strong class="cyan">${esc(currentTakeName(doc))}</strong><span class="pill cyan">Writing now</span></div>
      <div class="muted fs-xs mt-1">${size(doc.content)}</div>
      <div class="fs-sm text-1 mt-1 tk-first">${esc(first(doc.content))}</div>
      <div class="flex gap-3 fs-sm mt-2 wrap">
        <button class="cyan" data-tk-rename="current">Rename</button>
        ${others.length ? `<button class="gold" id="tk-keep">Keep this one, delete the others</button>` : ''}
      </div>
    </div>
    ${others.map(t => `<div class="card bg-0 p-3 tk-card">
      <div class="flex items-center justify-between gap-2"><strong>${esc(t.name)}</strong><span class="muted fs-xs">${t.updatedAt ? esc(relTime(t.updatedAt)) : ''}</span></div>
      <div class="muted fs-xs mt-1">${size(t.content)}</div>
      <div class="fs-sm text-1 mt-1 tk-first">${esc(first(t.content))}</div>
      <div class="flex gap-3 fs-sm mt-2 wrap">
        <button class="btn btn-cyan btn-sm" data-tk-switch="${esc(t.id)}">Switch to this take</button>
        <button class="cyan" data-tk-cmp="${esc(t.id)}">Compare</button>
        <button class="cyan" data-tk-rename="${esc(t.id)}">Rename</button>
        <button class="pink" data-tk-del="${esc(t.id)}">Delete</button>
      </div>
    </div>`).join('')}
    ${others.length ? '' : `<div class="muted fs-sm">Start another take to try
      this ${esc(craftOf(S.state.meta.projectType).docNoun.toLowerCase())} a different way. You can switch between takes at any time and
      keep the one you like.</div>`}`;
  const list = $('tk-list');
  list.querySelectorAll('[data-tk-switch]').forEach(b => b.onclick = () => {
    switchTake(getDoc(view.docId), b.dataset.tkSwitch);
    closeModal();
    toast(`Now writing ${currentTakeName(getDoc(view.docId))}`, 'Undo', () => UndoStack.undo());
  });
  list.querySelectorAll('[data-tk-cmp]').forEach(b => b.onclick = () => openCompare(view.docId, `take:${b.dataset.tkCmp}`, 'current'));
  list.querySelectorAll('[data-tk-del]').forEach(b => b.onclick = () => deleteTake(getDoc(view.docId), b.dataset.tkDel));
  list.querySelectorAll('[data-tk-rename]').forEach(b => b.onclick = () => {
    const card = b.closest('.tk-card'), strong = card.querySelector('strong');
    if (!strong) return; // it's being renamed already
    const id = b.dataset.tkRename, d = getDoc(view.docId);
    const old = id === 'current' ? currentTakeName(d) : d.takes.find(t => t.id === id)?.name || '';
    strong.outerHTML = `<input class="input tk-name" maxlength="80" value="${esc(old)}" aria-label="Take name">`;
    const input = card.querySelector('.tk-name');
    input.focus(); input.select();
    let done = false;
    const finish = (save) => { if (done) return; done = true; if (save && input.value.trim() && input.value.trim() !== old) renameTake(getDoc(view.docId), id, input.value); else draw(); };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
    input.onblur = () => finish(true);
  });
  const keep = $('tk-keep');
  if (keep) keep.onclick = () => keepOnlyCurrent(getDoc(view.docId));
}
