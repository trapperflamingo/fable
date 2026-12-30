// The Loose Notes page: every note that belongs to no project, with search, sorting, pins and
// changes to several at once. It lies over Home or the studio and goes back to whichever
// it was opened from. The notes themselves are in core/loose-notes.js.
//
// Wide screens show the list beside the open note. Narrow ones show one or the other: the
// "reading" class on the page says which.
import { redrawHome } from '../core/calls.js';
import { $, announce, atHome, isCoarsePointer, toast } from '../core/dom.js';
import { NOTES_MAX, NOTE_MAX_CHARS, deletedNotes, destroyNote, getNote, loadNotes, looseNotes, onNoteSplit, onNotesChanged, pinNotes,
  restoreNotes, saveNote, sortNotes, stashNote, trashNotes } from '../core/loose-notes.js';
import { NOTE_SORTS, prefs, savePrefs } from '../core/prefs.js';
import { esc, relTime, uid } from '../core/utils.js';
import { finishDraft, growNote, noteLines, openSendNotes } from '../features/loose-notes-ui.js';
import { closeDrawers } from './actions.js';
import { icon } from './icons.js';
import { closeModal, closePopovers } from './modal.js';

const STEP = 200; // rows drawn at a time
const wide = () => window.matchMedia('(min-width: 841px)').matches;
const plural = (n) => `${n.toLocaleString()} note${n === 1 ? '' : 's'}`;
let page = null; // { query, limit, picks: Set | null, last, from, direct } while the page is open
let open = null; // { id, area, timer, first, saved, was } the note being written; was: its text as last stored

export const atNotes = () => !!page;

/* ---- Writing: the text is kept from the first pause ---- */
function keep() {
  if (!open) return;
  clearTimeout(open.timer); open.timer = null;
  if (open.area.value.trim()) {
    const n = saveNote(open.id, open.area.value, open.was), ok = !!n;
    if (n) {
      open.was = open.area.value;
      if (n.id !== open.id) goApart(n.id);
    }
    if (!ok && !open.warned) { open.warned = true; toast(`Fable keeps up to ${NOTES_MAX.toLocaleString()} loose notes. Delete some to save this one.`); }
    open.saved ||= ok;
  }
}
// The open note was changed in another tab as well, so what's here has become its own note.
function goApart(id) {
  open.id = id; open.first = '';
  toast('This note was also changed in another tab, so yours is kept as a separate note'); paint();
}
// Finishes with the open note. One that's been emptied goes to Recently deleted, as it was
// when it was opened; a new one that was never written in leaves nothing.
function finishNote() {
  if (!open) return;
  keep();
  const { id, area, first, saved } = open; open = null;
  if (area.value.trim() || !saved) return;
  if (!first) { destroyNote(id); return; }
  saveNote(id, first); trashNotes([id]);
  toast('Empty note deleted', 'Undo', () => restoreNotes([id]));
}
function showNote(id, { focus = false, reading = true } = {}) {
  if (open?.id !== id) finishNote();
  const note = getNote(id), text = note?.text || '';
  $('notes-page').classList.toggle('reading', reading);
  if (open?.id !== id) {
    $('np-note').innerHTML = `<div class="np-tools">
        <button id="ln-pin" class="btn btn-surface" title="Keep at the top"></button>
        <button id="ln-send-to" class="btn btn-surface"><span>Send<span class="np-long"> to Project</span>…</span></button>
        <button id="ln-grow" class="btn btn-surface">New Project…</button>
        <button id="ln-del" class="btn danger ml-auto" title="Delete" aria-label="Delete">${icon('trash')}</button>
      </div>
      <textarea id="ln-edit" class="textarea np-edit" maxlength="${NOTE_MAX_CHARS}" placeholder="A line, an image, a what-if…" aria-label="Note"></textarea>
      <div id="np-when" class="muted fs-sm"></div>`;
    const area = $('ln-edit'); area.value = text;
    open = { id, area, timer: null, first: text, saved: !!note, was: note ? text : undefined };
    area.oninput = () => { if (!open) return; clearTimeout(open.timer); open.timer = setTimeout(keep, 400); };
    // Each of these needs a note with something in it.
    const act = (el, fn) => { $(el).onclick = () => { keep(); if (getNote(open.id) && area.value.trim()) fn(open.id); else area.focus(); }; };
    act('ln-pin', (n) => pinNotes([n], !getNote(n).pinned));
    act('ln-send-to', (n) => openSendNotes([n]));
    act('ln-grow', (n) => growNote(n));
    $('ln-del').onclick = () => { if (open?.saved && area.value.trim()) { keep(); trash([open.id]); } else { finishNote(); closeNote(); } };
  }
  paint();
  if (focus) { const a = open.area; a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
}
// Back to the list. Wide screens go on to the next note, so there's one to read.
function closeNote() {
  finishNote();
  $('notes-page').classList.remove('reading');
  $('np-note').innerHTML = `<div class="np-empty muted">${looseNotes().length ? 'Pick a note to read it here.' : 'Notes you write open here.'}</div>`;
  const next = wide() && !page.picks && matches()[0];
  if (next) showNote(next.id, { reading: false }); else paint();
}
function newNote() {
  if (page.picks) page.picks = null;
  page.query = ''; $('np-find').value = ''; page.direct = false;
  showNote(uid('ln'), { focus: true });
}
function trash(ids) {
  trashNotes(ids);
  toast(ids.length === 1 ? 'Note deleted' : `${plural(ids.length)} deleted`, 'Undo', () => restoreNotes(ids));
}

/* ---- The list ---- */
const matches = () => {
  const q = page.query.toLowerCase(), list = sortNotes(looseNotes(), prefs().layout.noteSort);
  return q ? list.filter(n => n.text.toLowerCase().includes(q)) : list;
};
// The second line of a row. When searching, it's the part of the note that matched.
function excerpt(n, head, rest) {
  const q = page.query.toLowerCase(), flat = n.text.replace(/\s+/g, ' ').trim(), at = q ? flat.toLowerCase().indexOf(q) : -1;
  if (at < 0 || head.toLowerCase().includes(q)) return rest;
  return `${at > 30 ? '…' : ''}${flat.slice(Math.max(0, at - 30), at + 130)}`;
}
function row(n) {
  const [head, rest] = noteLines(n.text), more = excerpt(n, head, rest), picking = !!page.picks, on = picking ? page.picks.has(n.id) : open?.id === n.id;
  const when = prefs().layout.noteSort === 'newest' ? n.createdAt : n.updatedAt;
  return `<button class="ln-row np-row${on ? ' is-on' : ''}" data-ln="${esc(n.id)}" ${picking ? `role="checkbox" aria-checked="${on}"` : on ? 'aria-current="true"' : ''}>
      ${picking ? `<span class="np-check" aria-hidden="true">${on ? '✓' : ''}</span>` : ''}
      <span class="ln-head truncate">${n.pinned
        ? `<span class="np-pin" title="Pinned">${icon('tack')}<span class="sr-only">Pinned: </span></span>`
        : ''}${esc(head)}</span><span class="ln-when">${esc(relTime(when))}</span>${more
        ? `<span class="ln-rest truncate">${esc(more)}</span>` : ''}</button>`;
}
function paint() {
  if (!page) return;
  const total = looseNotes().length, hits = matches(), gone = deletedNotes(), list = $('np-list');
  const held = list.contains(document.activeElement) ? document.activeElement.dataset.ln : null, wasOpen = list.querySelector('details')?.open;
  const reading = $('notes-page').classList.contains('reading') && !wide();
  $('np-back').lastElementChild.textContent = reading && !page.direct ? 'All notes' : atHome() ? 'Home' : 'Studio';
  $('np-count').textContent = total ? total.toLocaleString() : '';
  $('np-pick').textContent = page.picks ? 'Done' : 'Select';
  $('np-pick').disabled = !total;
  $('notes-page').classList.toggle('picking', !!page.picks);
  list.innerHTML = (hits.length ? hits.slice(0, page.limit).map(row).join('')
    : `<div class="muted fs-sm ln-none">${page.query ? 'No notes match that.'
      : 'No loose notes yet. They’re for anything that doesn’t belong to a project, and you can send them to one later.'}</div>`)
    + (hits.length > page.limit ? `<button class="btn btn-surface" data-np-more>Show more (${(hits.length - page.limit).toLocaleString()})</button>` : '')
    + (gone.length && !page.picks && !page.query
      ? `<details class="ln-gone"${wasOpen ? ' open' : ''}><summary>Recently deleted (${gone.length})</summary>
      <div class="muted fs-sm">Kept for 30 days.</div>${gone.map(n => {
      const head = esc(noteLines(n.text)[0]);
      return `<div class="ln-gone-row"><span class="truncate">${head}</span><button class="btn btn-surface" data-ln-back="${esc(n.id)}"
        aria-label="Restore “${head.slice(0, 40)}”">Restore</button><button class="btn danger" data-ln-destroy="${esc(n.id)}"
        aria-label="Delete “${head.slice(0, 40)}” for good">Delete</button></div>`;
    }).join('')}</details>` : '');
  if (held) list.querySelector(`[data-ln="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  if (open && $('ln-pin')) {
    const n = getNote(open.id);
    $('ln-pin').innerHTML = `${icon('tack')} <span>${n?.pinned ? 'Unpin' : 'Pin'}</span>`; $('ln-pin').setAttribute('aria-label', n?.pinned ? 'Unpin' : 'Pin');
    $('np-when').textContent = n
      ? `Written ${new Date(n.createdAt).toLocaleDateString(undefined,
      { day: 'numeric', month: 'long', year: 'numeric' })} · Changed ${relTime(n.updatedAt)}` : 'Kept as you type';
  }
  paintBar(hits);
}

/* ---- Several at once ---- */
function paintBar(hits) {
  const bar = $('np-bar'), n = page.picks?.size || 0;
  bar.classList.toggle('hidden', !page.picks);
  if (!page.picks) return;
  const all = n > 0 && hits.every(x => page.picks.has(x.id)), pinned = n > 0 && [...page.picks].every(id => getNote(id)?.pinned);
  bar.innerHTML = `<span class="np-picked">${n ? `${n.toLocaleString()} selected` : 'Pick the notes you want'}</span>
    <button class="btn btn-surface" data-np="all">${all ? 'Select None' : 'Select All'}</button>
    <button class="btn btn-surface" data-np="pin" ${n ? '' : 'disabled'}>${pinned ? 'Unpin' : 'Pin'}</button>
    <button class="btn btn-surface" data-np="send" ${n ? '' : 'disabled'}>Send…</button>
    <button class="btn danger" data-np="del" ${n ? '' : 'disabled'}>Delete</button>`;
}
function setPicking(on) {
  if (on) keep();
  page.picks = on ? new Set() : null; page.last = null;
  paint();
}
function pick(id, range) {
  const ids = matches().map(n => n.id), a = ids.indexOf(page.last), b = ids.indexOf(id);
  if (range && a >= 0 && b >= 0) ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => page.picks.add(x));
  else if (!page.picks.delete(id)) page.picks.add(id);
  page.last = id; paint();
  announce(`${page.picks.size} selected`);
}
function bulk(what) {
  // In the order they're listed.
  const ids = matches().map(n => n.id).filter(id => page.picks.has(id));
  page.picks.forEach(id => { if (!ids.includes(id)) ids.push(id); });
  if (what === 'all') {
    const seen = matches().map(n => n.id), all = ids.length && seen.every(id => page.picks.has(id));
    page.picks = new Set(all ? [] : seen);
    paint();
    announce(`${page.picks.size} selected`);
    return;
  }
  if (!ids.length) return;
  if (what === 'pin') pinNotes(ids, !ids.every(id => getNote(id).pinned));
  else if (what === 'send') openSendNotes(ids, () => setPicking(false));
  else if (what === 'del') { setPicking(false); trash(ids); }
}

/* ---- Coming and going ---- */
onNoteSplit((id, copy) => { if (open?.id === id) goApart(copy); });
onNotesChanged(() => {
  if (!page) return;
  if (page.picks) page.picks.forEach(id => { const n = getNote(id); if (!n || n.deletedAt) page.picks.delete(id); });
  // The open note was deleted or sent away.
  const n = open && getNote(open.id);
  const writing = open && open.area.value.trim() && open.area.value !== open.was; // since the last pause
  if (open?.saved && !writing && (!n || n.deletedAt)) { clearTimeout(open.timer); open = null; const direct = page.direct; if (direct && !wide()) { closeNotesPage(); return; } closeNote(); return; }
  // It was changed in another tab, and not here. If it was changed here too, keep() sees to it.
  if (n && !writing && n.text !== open.area.value && n.text !== open.was) {
    const { area } = open, at = [area.selectionStart, area.selectionEnd];
    area.value = open.was = n.text; area.setSelectionRange(...at);
  }
  paint();
});
// On an iPhone the keyboard covers the foot of the page instead of shrinking it.
const vv = window.visualViewport;
function fit() { const el = $('notes-page'); if (page && vv) Object.assign(el.style, { top: `${vv.offsetTop}px`, bottom: 'auto', height: `${vv.height}px` }); }

// id: a note to open straight away. fresh: start a new one.
export function openNotesPage({ id = null, fresh = false } = {}) {
  if (page) { if (id) showNote(id, { focus: true }); else if (fresh) newNote(); return; }
  closePopovers(); closeModal(); closeDrawers();
  if (atHome()) finishDraft();
  const el = $('notes-page'), sort = prefs().layout.noteSort;
  page = { query: '', limit: STEP, picks: null, last: null, from: document.activeElement, direct: !!id };
  el.innerHTML = `<header class="np-top">
      <button id="np-back" class="btn np-back"><span aria-hidden="true">‹</span> <span></span></button>
      <h1>Loose notes <span id="np-count" class="muted"></span></h1>
      <button id="np-new" class="btn btn-pink">New Note</button>
    </header>
    <div class="np-cols">
      <section class="np-side" aria-label="Notes">
        <input id="np-find" class="input" type="search" placeholder="Find in loose notes" aria-label="Find in loose notes" />
        <div class="np-sortrow"><select id="np-sort" class="select" aria-label="Sort by">${Object.entries(NOTE_SORTS)
          .map(([k, label]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${label}</option>`)
          .join('')}</select><button id="np-pick" class="btn btn-surface">Select</button></div>
        <div id="np-list" class="ln-list np-list"></div>
        <div id="np-bar" class="np-bar hidden" role="toolbar" aria-label="Selected notes"></div>
      </section>
      <section id="np-note" class="np-note" aria-label="Open note"></section>
    </div>`;
  el.classList.remove('hidden', 'reading');
  document.body.classList.add('at-notes');
  document.querySelector('.app-shell').inert = true; $('home').inert = true;
  $('np-back').onclick = goBack;
  $('np-new').onclick = newNote;
  $('np-find').oninput = () => { page.query = $('np-find').value.trim(); page.limit = STEP; paint(); };
  $('np-sort').onchange = (e) => { prefs().layout.noteSort = e.target.value; savePrefs(); paint(); };
  $('np-pick').onclick = () => setPicking(!page.picks);
  $('np-bar').onclick = (e) => { const b = e.target.closest('[data-np]'); if (b) bulk(b.dataset.np); };
  const list = $('np-list');
  list.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ln) {
      const more = e.ctrlKey || e.metaKey || e.shiftKey;
      // As in the Book, the open note counts as the first one chosen.
      if (more && !page.picks) { keep(); page.picks = new Set(open?.saved ? [open.id] : []); page.last = open?.id || null; if (b.dataset.ln === page.last) { paint(); return; } }
      if (page.picks) pick(b.dataset.ln, e.shiftKey); else { page.direct = false; showNote(b.dataset.ln, { focus: wide() && !isCoarsePointer() }); }
    } else if ('npMore' in b.dataset) { page.limit += STEP; paint(); }
    else if (b.dataset.lnBack) restoreNotes([b.dataset.lnBack]);
    else if (b.dataset.lnDestroy) destroyNote(b.dataset.lnDestroy);
  };
  list.onkeydown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...list.querySelectorAll('[data-ln]')], to = rows[rows.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (to) { e.preventDefault(); to.focus(); }
  };
  if (vv && isCoarsePointer()) { fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
  if (id && getNote(id)) showNote(id, { focus: !isCoarsePointer() });
  else if (fresh) newNote();
  else { closeNote(); (isCoarsePointer() ? $('np-back') : $('np-find')).focus({ preventScroll: true }); }
}
export const openLooseNotes = () => openNotesPage();

export function closeNotesPage() {
  if (!page) return;
  finishNote();
  const { from } = page, el = $('notes-page'); page = null;
  vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit);
  Object.assign(el.style, { top: '', bottom: '', height: '' });
  el.classList.add('hidden'); el.classList.remove('reading', 'picking'); el.innerHTML = '';
  document.body.classList.remove('at-notes');
  $('home').inert = false; document.querySelector('.app-shell').inert = atHome();
  if (atHome()) redrawHome(); else if (from?.isConnected) from.focus({ preventScroll: true });
}
function goBack() {
  if (!wide() && $('notes-page').classList.contains('reading') && !page.direct) { const id = open?.id; closeNote(); $('np-list').querySelector(`[data-ln="${CSS.escape(id || '')}"]`)?.focus(); }
  else closeNotesPage();
}
// Escape and the quick note shortcut, from the app's key handler (events.js).
export function notesKey(e, act) {
  if (act === 'idea') { e.preventDefault(); newNote(); }
  else if (e.key === 'Escape') {
    if (e.target.id === 'np-find' && e.target.value) { e.preventDefault(); e.target.value = ''; e.target.oninput(); }
    else if (page.picks) setPicking(false);
    else goBack();
  }
}
window.matchMedia('(min-width: 841px)').addEventListener('change', () => paint());

// Leaving part-way through keeps what's written. Coming back, another tab may have changed it.
document.addEventListener('visibilitychange', async () => {
  if (!page) return;
  if (document.visibilityState === 'hidden') { keep(); return; }
  await loadNotes();
});
window.addEventListener('pagehide', () => { if (open?.area.value.trim()) { keep(); stashNote(open.id, open.area.value); } });
