// Revision passes: "Dialogue", "Cut 10%", "Timeline check". A pass is a named sweep through
// the manuscript; each scene gets a tick once it's been through it.
//
// The project keeps its passes in meta.passes and which one you're on in meta.currentPass;
// each scene keeps the passes it has been through in doc.passesDone. The current pass shows
// its progress at the foot of the Book, ticks beside the scenes it's done for, a column in
// the Outliner and a button in the editor's status bar, so ticking a scene off happens
// where you're working. The Inspector lists every pass for the open scene.
import { craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { S, getDoc, markDoc, markMeta } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { openModal } from './modal.js';

export const MAX_PASSES = 30;

const SUGGEST = {
  prose: ['Structure', 'Dialogue', 'Character voice', 'Cut 10%', 'Timeline & continuity', 'Sensory detail', 'Line edit', 'Proofread'],
  poetry: ['Line breaks', 'Sound & rhythm', 'Imagery', 'Cut', 'Titles', 'Proofread'],
  songwriting: ['Rhymes', 'Singability', 'Hook', 'Structure', 'Proofread']
};

export const passesOf = (meta = S.state.meta) => Array.isArray(meta.passes) ? meta.passes : [];
export const currentPass = (meta = S.state.meta) => passesOf(meta).find(p => p.id === meta.currentPass) || null;
export const isDone = (doc, passId) => !!doc?.passesDone?.includes(passId);
const scenes = () => S.state.documents.filter(d => !d.deleted && d.category === 'manuscript' && d.type !== 'folder');
export function progressOf(passId) {
  const all = scenes();
  return { done: all.filter(d => isDone(d, passId)).length, total: all.length };
}

// Everything that shows a pass redraws through this, set up by boot (avoids import loops).
let refresh = () => {};
export function onPassesChanged(fn) { refresh = fn; }

export function setDone(doc, passId, done) {
  if (!doc || !passesOf().some(p => p.id === passId)) return;
  const has = isDone(doc, passId);
  if (has === done) return;
  doc.passesDone = done ? [...(doc.passesDone || []), passId] : (doc.passesDone || []).filter(id => id !== passId);
  if (!doc.passesDone.length) delete doc.passesDone;
  markDoc(doc.id);
  refresh();
}
export const toggleDone = (doc, passId) => setDone(doc, passId, !isDone(doc, passId));

function addPass(name) {
  name = String(name || '').trim().slice(0, 60);
  if (!name) return null;
  const m = S.state.meta;
  if (passesOf(m).length >= MAX_PASSES) { toast(`A project can hold ${MAX_PASSES} passes`); return null; }
  const p = { id: uid('pass'), name, createdAt: new Date().toISOString() };
  m.passes = [...passesOf(m), p];
  m.currentPass = p.id;
  markMeta(); refresh();
  return p;
}

function deletePass(passId) {
  const m = S.state.meta, p = passesOf(m).find(x => x.id === passId); if (!p) return;
  const index = passesOf(m).indexOf(p), wasCurrent = m.currentPass === passId;
  const ticked = scenes().filter(d => isDone(d, passId)).map(d => d.id);
  const take = () => {
    m.passes = passesOf(m).filter(x => x.id !== passId);
    if (m.currentPass === passId) m.currentPass = m.passes[0]?.id || null;
    ticked.forEach(id => { const d = getDoc(id); if (d) { d.passesDone = (d.passesDone || []).filter(x => x !== passId); if (!d.passesDone.length) delete d.passesDone; markDoc(id); } });
    markMeta(); refresh(); if ($('ps-list')) draw();
  };
  const put = () => {
    const list = passesOf(m).slice(); list.splice(Math.min(index, list.length), 0, p); m.passes = list;
    if (wasCurrent) m.currentPass = passId;
    ticked.forEach(id => { const d = getDoc(id); if (d && !isDone(d, passId)) { d.passesDone = [...(d.passesDone || []), passId]; markDoc(id); } });
    markMeta(); refresh(); if ($('ps-list')) draw();
  };
  take();
  UndoStack.push({ label: `delete pass ${p.name}`, undo: put, redo: take });
  toast(`Deleted the ${p.name} pass`, 'Undo', () => UndoStack.undo());
}

// ---------------------------------------------------------------------------------------

export function openPasses() {
  openModal(`<div class="modal-head"><strong>Revision Passes</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-3">
      <div class="muted fs-sm">A pass is one sweep through the ${craftOf(S.state.meta.projectType).work.toLowerCase()} with one job in
        mind. Tick each ${esc(craftOf(S.state.meta.projectType).docNoun.toLowerCase())} off as you finish it; the current pass shows its
        progress in ${craftOf(S.state.meta.projectType).thePane}, the Outliner and the editor.</div>
      <div id="ps-list" class="flex flex-col gap-2"></div>
      <form id="ps-add" class="flex gap-2"><label class="sr-only" for="ps-name">New pass</label><input id="ps-name" class="input"
        maxlength="60" placeholder="New pass, e.g. Dialogue" autocomplete="off"><button class="btn btn-cyan shrink-0"
        type="submit">Add Pass</button></form>
      <div id="ps-suggest" class="flex wrap gap-1"></div>
    </div>`, { sheet: true });
  $('ps-add').onsubmit = (e) => { e.preventDefault(); if (addPass($('ps-name').value)) { $('ps-name').value = ''; draw(); } };
  draw();
}

function draw() {
  const m = S.state.meta, list = passesOf(m);
  const c = craftOf(m.projectType);
  $('ps-list').innerHTML = list.length ? list.map(p => {
    const { done, total } = progressOf(p.id), cur = m.currentPass === p.id, pct = total ? Math.round(done / total * 100) : 0;
    return `<div class="card bg-0 p-3 ps-card${cur ? ' is-current' : ''}">
      <div class="flex items-center justify-between gap-2"><strong class="${cur ? 'cyan' : ''}">${esc(p.name)}</strong>${cur ? '<span class="pill cyan">Current</span>' : ''}</div>
      <div class="progress-track ps-track mt-2" role="progressbar" aria-label="${esc(p.name)} progress" aria-valuemin="0"
        aria-valuemax="${total}" aria-valuenow="${done}" aria-valuetext="${done} of ${total} ${esc(c.docPlural.toLowerCase())}">
        <div class="progress-fill ps-fill" style="width:${pct}%"></div></div>
      <div class="flex items-center justify-between gap-2 mt-2 fs-sm wrap">
        <span class="muted">${done} of ${total} ${esc((total === 1 ? c.docNoun : c.docPlural).toLowerCase())}${done === total && total ? ' · <span class="green">done</span>' : ''}</span>
        <span class="flex gap-3">${cur ? `<button class="muted" data-ps-cur="">Stop following</button>`
          : `<button class="cyan" data-ps-cur="${esc(p.id)}">Make current</button>`}<button class="pink"
          data-ps-del="${esc(p.id)}">Delete</button></span>
      </div></div>`;
  }).join('') : '<div class="muted fs-sm">No passes yet.</div>';
  const have = new Set(list.map(p => p.name.toLowerCase()));
  const sug = (SUGGEST[c.id] || SUGGEST[c.reflow ? 'prose' : 'poetry'] || SUGGEST.prose).filter(s => !have.has(s.toLowerCase()));
  $('ps-suggest').innerHTML = sug.length
    ? `<span class="label-xs w-full">Ideas</span>${sug.map(s =>
    `<button class="btn btn-surface btn-sm" data-ps-sug="${esc(s)}">+ ${esc(s)}</button>`).join('')}` : '';
  $('ps-list').querySelectorAll('[data-ps-cur]').forEach(b => b.onclick = () => { m.currentPass = b.dataset.psCur || null; markMeta(); refresh(); draw(); });
  $('ps-list').querySelectorAll('[data-ps-del]').forEach(b => b.onclick = () => deletePass(b.dataset.psDel));
  $('ps-suggest').querySelectorAll('[data-ps-sug]').forEach(b => b.onclick = () => { addPass(b.dataset.psSug); draw(); });
}

