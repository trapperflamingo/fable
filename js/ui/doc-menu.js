// The right-click menu for documents in the Tome and on the Corkboard, and the actions
// behind it: rename in place, duplicate, status, move, Trash. Each one can be undone.
//
// It opens with a right-click, or with the Menu key or Shift+F10 on a focused item. Text
// boxes keep the browser's own menu (spelling, paste), and so does Shift+right-click. On
// touch screens a long press stays free for dragging; duplicate is in the command palette.
import { announce, toast } from '../core/dom.js';
import { statusNames, statusTone, toneVar } from '../core/customize.js';
import { S, delta, getDoc, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { refreshAll, selectDoc, setView } from './actions.js';
import { clearPicks, isPicked, openPickMenu, pick } from './multi-select.js';
import { moveDocIn, moveDocOut, moveDocStep, placementText } from './tome.js';

/* ---- Actions ---- */

export function trashDoc(id) {
  const d = getDoc(id); if (!d) return;
  const prevActive = S.state.meta.activeDocId;
  const apply = () => {
    d.deleted = true; d.originalParentId = d.parentId; markDoc(id);
    if (S.state.meta.activeDocId === id) {
      S.state.meta.activeDocId = S.state.documents.find(x => !x.deleted && x.type !== 'folder')?.id || null;
      markMeta();
    }
    refreshAll();
  };
  const revert = () => {
    d.deleted = false; markDoc(id);
    S.state.meta.activeDocId = prevActive; markMeta();
    refreshAll();
  };
  apply();
  UndoStack.push({ label: `delete "${d.title}"`, undo: revert, redo: apply });
  toast(`Moved "${d.title}" to Trash`, 'Undo', () => UndoStack.undo());
}

function setField(id, field, value, label) {
  const d = getDoc(id); if (!d || d[field] === value) return;
  const before = d[field];
  const put = (v) => { const x = getDoc(id); if (!x) return; x[field] = v; markDoc(id); refreshAll(); };
  put(value);
  UndoStack.push({ label, undo: () => put(before), redo: () => put(value) });
}

const siblingsOf = (d) => S.state.documents
  .filter(x => !x.deleted && x.category === d.category && x.parentId === d.parentId)
  .sort((a, b) => a.order - b.order);

// A copy sits right after the original. A folder brings everything in it. Snapshots stay
// with the original; comments are copied but no longer tied to a beta reader's file, so
// importing that reader's notes again still updates the original only.
export function duplicateDoc(id) {
  const src = getDoc(id); if (!src) return null;
  const copies = [];
  const clone = (d, parentId) => {
    const c = JSON.parse(JSON.stringify(d));
    c.id = uid(d.type); c.parentId = parentId;
    (c.comments || []).forEach(m => { m.id = uid('c'); delete m.betaId; });
    copies.push(c);
    if (d.type === 'folder') S.state.documents.filter(x => !x.deleted && x.parentId === d.id).forEach(k => clone(k, c.id));
    return c;
  };
  const top = clone(src, src.parentId);
  top.title = `${src.title} copy`;
  const ids = new Set(copies.map(c => c.id));
  const place = () => {
    const sibs = siblingsOf(src).filter(d => d.id !== top.id);
    sibs.splice(sibs.indexOf(src) + 1, 0, top);
    sibs.forEach((d, i) => { if (d.order !== i) { d.order = i; markDoc(d.id); } });
  };
  const add = () => {
    S.state.documents.push(...copies);
    copies.forEach(c => { delta.deletedDocIds.delete(c.id); markDoc(c.id); });
    place(); refreshAll();
  };
  const remove = () => {
    S.state.documents = S.state.documents.filter(d => !ids.has(d.id));
    ids.forEach(x => { delta.dirtyDocIds.delete(x); delta.deletedDocIds.add(x); });
    if (ids.has(S.state.meta.activeDocId)) { S.state.meta.activeDocId = src.id; markMeta(); }
    scheduleSave(); refreshAll();
  };
  add();
  UndoStack.push({ label: `duplicate "${src.title}"`, undo: remove, redo: add });
  toast(`Duplicated "${src.title}"`, 'Undo', () => UndoStack.undo());
  return top.id;
}

// Swaps a title for a text box where it stands. Enter or clicking away keeps the new name,
// Escape puts the old one back.
function renameInPlace(id, titleEl, after) {
  const d = getDoc(id); if (!d || !titleEl) return;
  const holder = titleEl.closest('[draggable]');
  const input = document.createElement('input');
  input.className = 'input rename-in'; input.value = d.title;
  input.setAttribute('aria-label', `Rename ${d.title}`);
  titleEl.replaceWith(input);
  if (holder) holder.draggable = false;
  let done = false;
  const finish = (keep, refocus) => {
    if (done) return; done = true;
    const name = input.value.trim();
    if (input.isConnected) input.replaceWith(titleEl);
    if (holder) holder.draggable = true;
    if (keep && name && name !== d.title) setField(id, 'title', name, `rename "${d.title}"`);
    if (refocus) after();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true, true); }
    else if (e.key === 'Escape') finish(false, true);
    // The row and the page have their own uses for Enter, Space, Escape and the arrows.
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  });
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('blur', () => finish(true, false));
  input.focus(); input.select();
}

/* ---- The menu ---- */

let menu = null, closeFn = null;
export function closeDocMenu(refocus = false) {
  if (!menu) return;
  const el = menu, back = closeFn; menu = null; closeFn = null;
  el.remove();
  ['pointerdown', 'scroll', 'wheel'].forEach(t => document.removeEventListener(t, outside, true));
  window.removeEventListener('resize', dismiss); window.removeEventListener('blur', dismiss);
  if (refocus) back?.();
}
const dismiss = () => closeDocMenu();
const outside = (e) => { if (menu && !menu.contains(e.target)) closeDocMenu(); };

// where: 'tome' or 'cork'. x and y are where the pointer is.
function openDocMenu(id, where, x, y) {
  closeDocMenu();
  const d = getDoc(id); if (!d) return;
  const cork = where === 'cork', sel = CSS.escape(id);
  const titleEl = () => document.querySelector(cork ? `[data-card-id="${sel}"] [data-open-doc]` : `.tome-row [data-title-for="${sel}"]`);
  const focusItem = () => (cork ? titleEl() : document.querySelector(`.tome-row[data-doc-id="${sel}"]`))?.focus();
  const move = (fn) => () => {
    const ok = fn(); focusItem();
    if (ok) announce(`Moved “${d.title}” to ${placementText(id)}`);
  };
  const sibs = siblingsOf(d), at = sibs.indexOf(d);
  const statuses = () => statusNames(S.state.meta).map(st => ({
    l: st, tone: toneVar(statusTone(S.state.meta, st)), on: st === d.status,
    fn: () => { setField(id, 'status', st, `change status of "${d.title}"`); focusItem(); }
  }));
  const main = [
    d.type !== 'folder' && { l: 'Open', fn: () => { selectDoc(id); setView('editor'); } },
    { l: 'Rename', fn: () => renameInPlace(id, titleEl(), focusItem) },
    { l: 'Duplicate', fn: () => { duplicateDoc(id); focusItem(); } },
    d.type !== 'folder' && { l: 'Status', sub: statuses, note: d.status },
    { l: 'Select', fn: () => { pick(id, true); focusItem(); } },
    'line',
    { l: cork ? 'Move earlier' : 'Move up', off: at <= 0, fn: move(() => moveDocStep(id, -1)) },
    { l: cork ? 'Move later' : 'Move down', off: at < 0 || at >= sibs.length - 1, fn: move(() => moveDocStep(id, 1)) },
    !cork && sibs[at - 1]?.type === 'folder' && { l: `Move into ${sibs[at - 1].title}`, fn: move(() => moveDocIn(id)) },
    !cork && d.parentId && { l: `Move out of ${getDoc(d.parentId)?.title || 'folder'}`, fn: move(() => moveDocOut(id)) },
    'line',
    { l: 'Move to Trash', bad: true, fn: () => trashDoc(id) }
  ].filter(Boolean);
  openMenu(d.title, main, x, y, focusItem);
}

// Shows a menu at x, y; with above, its bottom edge sits at y. Items: { l: label, fn }, or
// 'line'. Also off (greyed out), bad (red), on (ticked or not), tone (a coloured dot), note,
// depth (indent), and sub, which returns the items of a second page.
export function openMenu(label, main, x, y, back, above = false) {
  closeDocMenu();
  menu = document.createElement('div');
  menu.className = 'doc-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', label);
  document.body.appendChild(menu);
  closeFn = back;
  let paged = false;

  function fill(items, focusOn) {
    menu.innerHTML = items.map((it, i) => it === 'line' ? '<div class="doc-menu-line" role="separator"></div>'
      : `<button tabindex="-1" data-mi="${i}" role="${'on' in it ? 'menuitemradio' : 'menuitem'}"${'on' in it ? ` aria-checked="${it.on}"` : ''}${it.sub && !it.back ? ' aria-haspopup="menu"' : ''}${it.off ? ' disabled' : ''}${it.bad ? ' class="danger"' : ''}${it.depth ? ` style="padding-left:${10 + it.depth * 14}px"` : ''}>${it.tone ? `<span class="label-dot" style="--tone:${it.tone};"></span>` : ''}<span class="truncate">${esc(it.l)}</span>${it.sub && !it.back ? `<span class="doc-menu-note">${esc(it.note || '')} ›</span>` : it.on ? '<span class="doc-menu-note" aria-hidden="true">✓</span>' : ''}</button>`).join('');
    menu.querySelectorAll('[data-mi]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const it = items[+b.dataset.mi];
      if (it.back) { paged = false; fill(main, it.back); return; }
      if (it.sub) { const sub = it.sub(); paged = true; fill([{ l: `‹ ${it.l}`, back: it.l }, 'line', ...sub], sub.find(s => s.on)?.l); return; }
      closeDocMenu(); it.fn();
    });
    // Kept on screen, whichever corner it was opened in.
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(above ? y - r.height : y, innerHeight - r.height - 8))}px`;
    const i = items.findIndex(it => it.l === focusOn);
    (menu.querySelector(`[data-mi="${i}"]`) || menu.querySelector('button:not(:disabled)')).focus({ preventScroll: true });
  }
  fill(main);

  menu.addEventListener('contextmenu', (e) => e.preventDefault());
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    const go = (n) => all[(n + all.length) % all.length].focus();
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'ArrowRight' && all[i]?.getAttribute('aria-haspopup')) all[i].click();
    else if (e.key === 'ArrowLeft' && paged) all[0].click();
    else if (e.key === 'Escape' || e.key === 'Tab') closeDocMenu(true);
    else if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase(), hit = [...all.slice(i + 1), ...all.slice(0, i + 1)].find(b => b.textContent.trim().toLowerCase().startsWith(k));
      hit?.focus();
    } else return;
    e.preventDefault(); e.stopPropagation();
  });
  ['pointerdown', 'scroll', 'wheel'].forEach(t => document.addEventListener(t, outside, true));
  window.addEventListener('resize', dismiss); window.addEventListener('blur', dismiss);
}

// Listens on a container for right-clicks and the Menu key on the items inside it.
export function bindDocMenu(root, where) {
  const itemOf = (e) => e.target.closest(where === 'cork' ? '[data-card-id]' : '.tome-row[data-doc-id]');
  const idOf = (el) => where === 'cork' ? el.dataset.cardId : el.dataset.docId;
  // On one of several chosen items the menu is about all of them; anywhere else it's about
  // the item under the pointer, and the selection is let go.
  const open = (el, x, y) => {
    const id = idOf(el);
    if (isPicked(id) && S.picked.size > 1) openPickMenu(x, y, () => (where === 'cork' ? el.querySelector('[data-open-doc]') : el)?.focus());
    else { if (!isPicked(id)) clearPicks(); openDocMenu(id, where, x, y); }
  };
  root.addEventListener('contextmenu', (e) => {
    const el = itemOf(e);
    if (!el || e.shiftKey || e.pointerType === 'touch' || e.target.closest('textarea, input')) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    open(el, e.clientX || r.left + 24, e.clientY || r.bottom);
  });
  // Browsers on a Mac don't turn Shift+F10 into a menu request by themselves.
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'F10' || !e.shiftKey || e.target.closest('textarea, input')) return;
    const el = itemOf(e); if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    open(el, r.left + 24, r.top + Math.min(r.height, 34));
  });
}
