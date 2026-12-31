// Selecting several documents at once, in the Book and on the Corkboard, and changing them
// together: status, label, tags, moving and the Trash. Each change is a single undo.
//
//   Mouse     Ctrl/⌘+click adds or removes one; Shift+click takes everything in between.
//   Keyboard  Shift+Space picks the focused item, Shift+arrows extend, Ctrl/⌘+A takes the
//             section, Escape lets go.
//   Touch     Tap items while the Book is in Edit mode, or after Select on the Corkboard.
//
// S.picked holds the ids. A range skips folders, because moving a folder moves everything
// in it, including scenes that weren't chosen; a folder is only picked by clicking it.
import { newDoc } from '../core/documents.js';
import { $, announce, toast } from '../core/dom.js';
import { craftOf } from '../core/craft.js';
import { cleanTags } from '../core/sanitize.js';
import { labelsOf, sectionOf, statusNames, statusTone, toneVar } from '../core/customize.js';
import { S, delta, getDoc, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { refreshAll } from './actions.js';
import { openMenu } from './menu.js';
import { closeModal, openModal } from './modal.js';
import { reorderDocs } from './book.js';

let anchor = null; // where a Shift+click range starts
const BOOK = '#book-tree .book-row[data-doc-id]', CARD = '.index-card[data-card-id]';
const idOf = (el) => el.dataset.docId || el.dataset.cardId;
const itemsIn = (root) => [...root.querySelectorAll('.book-row[data-doc-id], .index-card[data-card-id]')];

export const isPicked = (id) => S.picked.has(id);

// The chosen documents in outline order. Anything inside a chosen folder goes with it, so
// for moving and the Trash it's left out of the list (whole = true).
function chosen(whole = false) {
  const inside = (d) => { let p = d.parentId && getDoc(d.parentId); while (p) { if (S.picked.has(p.id)) return true; p = p.parentId && getDoc(p.parentId); } return false; };
  const out = [];
  const visit = (list) => list.sort((a, b) => a.order - b.order).forEach(d => {
    if (S.picked.has(d.id) && !(whole && inside(d))) out.push(d);
    if (d.type === 'folder') visit(S.state.documents.filter(k => !k.deleted && k.parentId === d.id));
  });
  [...new Set(S.state.documents.map(d => d.category))].forEach(c => visit(S.state.documents.filter(d => !d.deleted && d.category === c && d.parentId === null)));
  return out;
}
// What a drag that starts on this item carries.
export function dragIdsFor(id) {
  if (!S.picked.has(id)) { clearPicks(); return [id]; }
  return chosen(true).map(d => d.id);
}

// With several in hand, the picture under the pointer says how many.
export function countDragged(e) {
  if (S.dragIds.length < 2) return;
  const chip = document.createElement('div');
  chip.className = 'drag-chip'; chip.textContent = `Moving ${countText(S.dragIds.map(getDoc))}`;
  document.body.appendChild(chip);
  e.dataTransfer.setDragImage(chip, 12, 12);
  setTimeout(() => chip.remove());
}

export function countText(docs = chosen()) {
  const c = craftOf(S.state.meta.projectType), n = docs.length;
  const scenes = docs.every(d => d.category === 'manuscript' && d.type !== 'folder');
  return `${n} ${(scenes ? (n === 1 ? c.docNoun : c.docPlural) : (n === 1 ? 'item' : 'items')).toLowerCase()}`;
}

/* ---- Choosing ---- */

export function clearPicks() {
  anchor = null;
  if (!S.picked.size) return;
  S.picked.clear(); drawPicks();
}
export function pick(id, on = !S.picked.has(id)) {
  if (on) S.picked.add(id); else S.picked.delete(id);
  anchor = id; changed();
}
function pickRange(root, from, to) {
  const all = itemsIn(root), a = all.findIndex(el => idOf(el) === from), b = all.findIndex(el => idOf(el) === to);
  if (a < 0 || b < 0) { pick(to, true); return; }
  all.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(el => {
    const id = idOf(el);
    if (id === from || id === to || getDoc(id)?.type !== 'folder') S.picked.add(id);
  });
  anchor = from; changed();
}
function changed() { drawPicks(); announce(S.picked.size ? `${countText()} selected` : 'Nothing selected'); }

// Repaints the highlights and the bar. The Book and Corkboard call it after they redraw.
export function drawPicks() {
  S.picked.forEach(id => { const d = getDoc(id); if (!d || d.deleted) S.picked.delete(id); });
  document.querySelectorAll(`${BOOK}, ${CARD}`).forEach(el => {
    const on = S.picked.has(idOf(el));
    if (el.classList.contains('is-picked') === on) return;
    el.classList.toggle('is-picked', on);
    const btn = el.matches('.index-card') ? el.querySelector('[data-open-doc]') : el;
    const says = btn === el ? 'aria-selected' : 'aria-pressed'; // a row is selected, a card's title is pressed
    if (on) btn?.setAttribute(says, 'true'); else btn?.removeAttribute(says);
  });
  const bar = $('pick-bar'), n = S.picked.size;
  bar.classList.toggle('hidden', !n);
  document.body.classList.toggle('has-picks', !!n);
  if (n) $('pick-count').textContent = `${countText()} selected`;
}

export function bindPicking(root) {
  const modified = (e) => e.ctrlKey || e.metaKey || e.shiftKey;
  const itemAt = (e) => e.target.closest('.book-row[data-doc-id], .index-card[data-card-id]');
  // On touch screens: the Book's Edit mode, or Select on the Corkboard.
  const tapMode = () => root.closest('.book-editing, .is-selecting');
  // Without this a Shift+click would also select the text in between.
  root.addEventListener('mousedown', (e) => { if (modified(e) && itemAt(e) && !e.target.closest('textarea, input')) e.preventDefault(); });
  // Ahead of the items' own click handlers, which would open the document.
  root.addEventListener('click', (e) => {
    const el = itemAt(e);
    if (e.target.closest('textarea, input, .del-btn, .touch-move-btn')) return;
    if (el && (modified(e) || tapMode())) {
      e.preventDefault(); e.stopPropagation();
      const id = idOf(el), card = el.matches('.index-card');
      // In the Book the open document is already highlighted, so it counts as the first one.
      const start = !card && !tapMode() && !S.picked.size && el.closest('#book-tree')?.querySelector('.book-row.active[data-doc-id]')?.dataset.docId;
      if (e.shiftKey && (anchor || start)) pickRange(root, anchor || start, id);
      else { if (start && start !== id && getDoc(start)?.type !== 'folder') S.picked.add(start); pick(id); }
      return;
    }
    clearPicks();
  }, true);
  root.addEventListener('keydown', (e) => {
    if (e.altKey || e.target.closest('textarea, input')) return;
    const el = itemAt(e); if (!el) return;
    const mod = e.ctrlKey || e.metaKey, id = idOf(el);
    if (e.shiftKey && !mod && e.key === ' ') pick(id);
    else if (e.shiftKey && !mod && /^Arrow/.test(e.key)) {
      const all = itemsIn(root), next = all[all.indexOf(el) + (e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1)];
      if (next) {
        const from = S.picked.size && anchor ? anchor : id;
        // The range is redrawn from its start each time, so going back lets items go.
        S.picked.clear(); pickRange(root, from, idOf(next));
        (next.matches('.index-card') ? next.querySelector('[data-open-doc]') : next).focus();
      }
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'a') {
      const cat = getDoc(id)?.category;
      itemsIn(root).forEach(x => { const d = getDoc(idOf(x)); if (d && d.category === cat && d.type !== 'folder') S.picked.add(d.id); });
      anchor = id; changed();
    } else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
}

/* ---- Changing ---- */

// change(doc) edits a document in place; only the fields named are remembered for undo.
// label is for the undo list (“undo tag 3 scenes”), said is the message shown.
function changeAll(docs, fields, change, label, said) {
  const grab = () => docs.map(d => [d.id, Object.fromEntries(fields.map(f => [f, Array.isArray(d[f]) ? [...d[f]] : d[f]]))]);
  const put = (rows) => { rows.forEach(([id, v]) => { const d = getDoc(id); if (!d) return; Object.assign(d, structuredClone(v)); markDoc(id); }); refreshAll(); };
  const before = grab();
  docs.forEach(d => { change(d); markDoc(d.id); });
  const after = grab();
  refreshAll();
  UndoStack.push({ label, undo: () => put(before), redo: () => put(after) });
  toast(said, 'Undo', () => UndoStack.undo());
}
const plain = () => chosen().filter(d => d.type !== 'folder'); // folders have no status or tags

function trashChosen() {
  const docs = chosen(true); if (!docs.length) return;
  const text = countText(docs), prevActive = S.state.meta.activeDocId;
  const apply = () => {
    docs.forEach(d => { d.deleted = true; d.originalParentId = d.parentId; markDoc(d.id); });
    if (docs.some(d => d.id === S.state.meta.activeDocId)) {
      S.state.meta.activeDocId = S.state.documents.find(x => !x.deleted && x.type !== 'folder')?.id || null; markMeta();
    }
    refreshAll();
  };
  apply();
  UndoStack.push({ label: `move ${text} to Trash`, redo: apply, undo: () => {
    docs.forEach(d => { d.deleted = false; markDoc(d.id); });
    S.state.meta.activeDocId = prevActive; markMeta(); refreshAll();
  } });
  toast(`Moved ${text} to Trash`, 'Undo', () => UndoStack.undo());
}

function tagWith(tag, on) {
  const docs = plain(), low = tag.toLowerCase();
  changeAll(docs, ['tags'], (d) => {
    const rest = (d.tags || []).filter(t => t.toLowerCase() !== low);
    d.tags = on ? cleanTags((d.tags || []).length === rest.length ? [...rest, tag] : d.tags) : rest;
  }, `${on ? 'tag' : 'untag'} ${countText(docs)}`, on ? `Tagged ${countText(docs)} “${tag}”` : `Took “${tag}” off ${countText(docs)}`);
}
function askNewTag() {
  openModal(`<div class="modal-head"><strong>Tag ${esc(countText(plain()))}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body"><label class="flex flex-col gap-1"><span class="label-xs">Tag</span><input id="pick-tag" class="input" maxlength="40" autocomplete="off" /></label></div>
    <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="pick-tag-ok" class="btn btn-pink">Add Tag</button></div>`);
  const ok = () => { const t = cleanTags([$('pick-tag').value])[0]; if (!t) { $('pick-tag').focus(); return; } closeModal(); tagWith(t, true); };
  $('pick-tag-ok').onclick = ok;
  $('pick-tag').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
  $('pick-tag').focus();
}

// Puts everything chosen in a new folder, where the first of them was.
function groupChosen() {
  const docs = chosen(true), first = docs[0]; if (!first) return;
  const c = craftOf(S.state.meta.projectType), sec = sectionOf(S.state.meta, first.category);
  const folder = newDoc({ id: uid('folder'),
    title: first.category === 'manuscript' ? c.newFolderTitle : `New ${sec?.item || 'Item'} Folder`, category: first.category,
    type: 'folder', parentId: first.parentId, status: statusNames(S.state.meta)[0] });
  reorderDocs(docs.map(d => d.id), folder.id, 'inside', {
    add: () => {
      const sibs = S.state.documents.filter(d => !d.deleted && d.category === folder.category && d.parentId === folder.parentId).sort((a, b) => a.order - b.order);
      sibs.splice(Math.max(0, sibs.indexOf(first)), 0, folder);
      sibs.forEach((d, i) => { d.order = i; markDoc(d.id); });
      S.state.documents.push(folder); delta.deletedDocIds.delete(folder.id); markDoc(folder.id);
    },
    remove: () => { S.state.documents = S.state.documents.filter(d => d.id !== folder.id); delta.dirtyDocIds.delete(folder.id); delta.deletedDocIds.add(folder.id); scheduleSave(); }
  });
  toast(`Moved ${countText(docs)} into “${folder.title}”`, 'Undo', () => UndoStack.undo());
}
function moveChosen(targetId) {
  const docs = chosen(true), text = countText(docs);
  if (targetId) {
    if (reorderDocs(docs.map(d => d.id), targetId, 'inside')) toast(`Moved ${text} into “${getDoc(targetId).title}”`, 'Undo', () => UndoStack.undo());
    return;
  }
  // Out of every folder: after the last thing at the top of the section.
  const last = S.state.documents.filter(d => !d.deleted && d.category === docs[0].category && d.parentId === null && !docs.includes(d)).sort((a, b) => b.order - a.order)[0];
  if (last && reorderDocs(docs.map(d => d.id), last.id, 'after')) toast(`Moved ${text} out of folders`, 'Undo', () => UndoStack.undo());
}

const MENUS = {
  status: () => statusNames(S.state.meta).map(st => ({
    l: st, tone: toneVar(statusTone(S.state.meta, st)), on: plain().every(d => d.status === st),
    fn: () => changeAll(plain(), ['status'], (d) => { d.status = st; }, `change status of ${countText(plain())}`, `Marked ${countText(plain())} “${st}”`)
  })),
  label: () => [{ id: '', name: 'None' }, ...labelsOf(S.state.meta)].map(lab => ({
    l: lab.name, tone: lab.id && toneVar(lab.tone), on: plain().every(d => (d.label || '') === lab.id),
    fn: () => changeAll(plain(), ['label'], (d) => { d.label = lab.id; }, `label ${countText(plain())}`,
      lab.id ? `Labelled ${countText(plain())} “${lab.name}”` : `Cleared the label on ${countText(plain())}`)
  })),
  // A tick means all of them have the tag, and choosing it takes it off.
  tags: () => {
    const seen = new Map();
    S.state.documents.filter(d => !d.deleted).forEach(d => (d.tags || []).forEach(t => { const k = t.toLowerCase(); seen.set(k, { t: seen.get(k)?.t || t, n: (seen.get(k)?.n || 0) + 1 }); }));
    const has = (d, k) => (d.tags || []).some(t => t.toLowerCase() === k);
    return [{ l: 'New tag…', fn: askNewTag }, ...(seen.size ? ['line'] : []),
      ...[...seen].sort((a, b) => b[1].n - a[1].n).slice(0, 40).map(([k, { t }]) => {
        const on = plain().every(d => has(d, k));
        return { l: t, on, fn: () => tagWith(t, !on) };
      })];
  },
  move: () => {
    const docs = chosen(true), cats = new Set(docs.map(d => d.category)), out = [{ l: 'New folder', fn: groupChosen, off: cats.size > 1 }];
    if (cats.size > 1) return [...out, { l: 'Choose items from one section', off: true }];
    const gone = new Set(docs.map(d => d.id));
    const walk = (parentId, depth) => S.state.documents.filter(d => !d.deleted && d.type === 'folder' && d.category === docs[0].category && d.parentId === parentId && !gone.has(d.id))
      .sort((a, b) => a.order - b.order).flatMap(f => [{ l: f.title, depth, off: docs.every(d => d.parentId === f.id), fn: () => moveChosen(f.id) }, ...walk(f.id, depth + 1)]);
    const folders = walk(null, 0);
    return [...out, ...(folders.length ? ['line', ...folders] : []), ...(docs.some(d => d.parentId) ? ['line', { l: 'Out of folders', fn: () => moveChosen(null) }] : [])];
  }
};

// The right-click menu when several things are chosen.
export function openPickMenu(x, y, back) {
  const none = !plain().length;
  openMenu(`${countText()} selected`, [
    { l: 'Status', sub: MENUS.status, off: none }, { l: 'Label', sub: MENUS.label, off: none }, { l: 'Tags', sub: MENUS.tags, off: none },
    'line', { l: 'Move to', sub: MENUS.move },
    'line', { l: 'Move to Trash', bad: true, fn: trashChosen }
  ], x, y, back);
}

export function bindPickBar() {
  const bar = $('pick-bar');
  bar.innerHTML = `<strong id="pick-count"></strong>
    <span class="pick-acts">
      <button class="btn" data-pick="status" aria-haspopup="menu">Status</button><button class="btn" data-pick="label"
        aria-haspopup="menu">Label</button><button class="btn" data-pick="tags" aria-haspopup="menu">Tags</button><button class="btn"
        data-pick="move" aria-haspopup="menu">Move to</button><button class="btn danger" data-pick="trash">Trash</button>
    </span>
    <button class="btn" data-pick="clear" aria-label="Clear selection" title="Clear selection (Esc)">✕</button>`;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    const what = b.dataset.pick;
    if (what === 'clear') { clearPicks(); setSelecting(false); return; }
    if (what === 'trash') { trashChosen(); return; }
    if (what !== 'move' && !plain().length) { toast('Folders don’t have a status, label or tags'); return; }
    const r = b.getBoundingClientRect();
    openMenu(b.textContent, MENUS[what](), r.left, r.top - 8, () => b.focus(), true);
  });
  // Going back to the page to write, or clicking an empty part of a view, lets go.
  $('workspace-pane').addEventListener('click', (e) => {
    if (S.state.meta.activeView === 'editor' || !(selecting || e.target.closest('.index-card, button'))) clearPicks();
  });
}

/* ---- Select mode on the Corkboard, for touch screens ---- */
let selecting = false;
export function setSelecting(on) {
  selecting = on;
  document.querySelector('.cork-grid')?.classList.toggle('is-selecting', on);
  const b = $('cork-select');
  if (b) { b.textContent = on ? 'Done' : 'Select'; b.setAttribute('aria-pressed', String(on)); }
}
export function bindSelectButton() {
  setSelecting(selecting);
  $('cork-select').onclick = () => { if (selecting) clearPicks(); setSelecting(!selecting); };
}
