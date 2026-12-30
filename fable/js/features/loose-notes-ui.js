// Loose notes on screen: the box and latest notes on Home, and sending notes to a project or
// starting one from a note. The page that lists them all is ui/notes-page.js.
import { claim, inUse, release } from '../core/tabs.js';
import { IDEA_MAX_CHARS, INBOX_MAX, titleFromIdea } from '../core/ideas.js';
import { openNotesPage } from '../core/calls.js';
import { craftOf, untitled } from '../core/craft.js';
import { newDoc } from '../core/documents.js';
import { FableDB } from '../core/db.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { NOTE_MAX_CHARS, destroyNote, getNote, loadNotes, looseNotes, onNotesChanged, onNotesError, restoreNotes, saveNote, sortNotes, stashNote, trashNotes } from '../core/loose-notes.js';
import { migrateProjectData } from '../core/project-factory.js';
import { prefs, savePrefs } from '../core/prefs.js';
import { Projects } from '../core/registry.js';
import { S, delta, getActiveDoc, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { esc, relTime, uid } from '../core/utils.js';
import { refreshAll } from '../ui/actions.js';
import { icon } from '../ui/icons.js';
import { closeModal, openModal } from '../ui/modal.js';
import { openNewProjectModal } from './projects.js';

/* ---- The box: text is a real note from the first pause in typing, so it can't be lost ---- */
let draftId = null, draftTimer = null, box = null;
function keepDraft() {
  clearTimeout(draftTimer); draftTimer = null;
  if (!box) return;
  // The id is settled first, so the list below knows to leave out the note being written.
  if (box.value.trim()) { draftId ||= uid('ln'); saveNote(draftId, box.value); }
  else if (draftId) { destroyNote(draftId); draftId = null; }
}
// Finishes with the box: what's in it stays as a note.
export function finishDraft() { keepDraft(); draftId = null; if (box) box.value = ''; }
export function closeNotesPanel() { finishDraft(); box = null; drawPanel = null; }

let drawPanel = null;
onNotesChanged(() => drawPanel?.());
onNotesError(() => toast('Couldn’t save that note: this device’s storage may be full'));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') keepDraft();
  // Coming back, another tab may have changed the notes.
  else if (box && !box.value) void loadNotes();
});
window.addEventListener('pagehide', () => {
  keepDraft();
  if (box?.value.trim()) stashNote(draftId, box.value);
});

// A note's first line, and the start of the rest.
export const noteLines = (text) => { const t = text.trim(), first = t.split('\n')[0].trim(); return [first.slice(0, 120), t.slice(first.length).replace(/\s+/g, ' ').trim().slice(0, 160)]; };

// Up to two pinned notes and the latest others, three in all, so a new note always shows.
const FEW = 3;
function fewNotes() {
  const list = sortNotes(looseNotes().filter(n => n.id !== draftId)), pinned = list.filter(n => n.pinned), rest = list.filter(n => !n.pinned);
  const top = pinned.slice(0, Math.max(2, FEW - rest.length));
  return [...top, ...rest].slice(0, FEW);
}

// The panel on Home. allBtn opens the page and shows how many notes there are.
export function mountNotesPanel(el, allBtn, { focus = false } = {}) {
  closeNotesPanel();
  el.innerHTML = `<textarea id="ln-in" class="textarea ln-in" rows="3" maxlength="${NOTE_MAX_CHARS}" placeholder="A line, an image, a what-if…" aria-label="New loose note"></textarea>
    <div class="flex justify-between items-center gap-2"><span class="muted fs-sm">Kept as you type</span><button id="ln-save" class="btn btn-cyan">Add Note</button></div>
    <div id="ln-list" class="ln-list"></div>`;
  box = $('ln-in');
  const list = $('ln-list');
  const draw = () => {
    if (!list.isConnected) { drawPanel = null; return; }
    const shown = fewNotes(), total = looseNotes().length;
    allBtn.textContent = total ? `All notes (${total.toLocaleString()})` : 'All notes';
    list.innerHTML = shown.length ? shown.map(n => {
      const [head, rest] = noteLines(n.text);
      return `<button class="ln-row" data-ln="${esc(n.id)}"><span class="ln-head truncate">${n.pinned
        ? `<span class="np-pin" title="Pinned">${icon('tack')}<span class="sr-only">Pinned: </span></span>` : ''}${esc(head)}</span>${rest
        ? `<span class="ln-rest truncate">${esc(rest)}</span>` : ''}<span class="ln-when">${esc(relTime(n.updatedAt))}</span></button>`;
    }).join('') : '<div class="muted fs-sm ln-none">No loose notes yet. They’re for anything that doesn’t belong to a project, and you can send one to a project later.</div>';
  };
  const add = () => { if (!box.value.trim()) { box.focus(); return; } finishDraft(); draw(); box.focus(); };
  box.oninput = () => { clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, 400); };
  box.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); add(); } };
  $('ln-save').onclick = add;
  allBtn.onclick = () => openNotesPage();
  list.onclick = (e) => { const b = e.target.closest('[data-ln]'); if (b) openNotesPage({ id: b.dataset.ln }); };
  drawPanel = draw; draw();
  if (focus) box.focus();
}

/* ---- Where a note goes in a script's scene: the synopsis or the script page ---- */
const isScript = (pid) => craftOf(pid === Projects.data.activeId ? S.state.meta.projectType : Projects.get(pid)?.craft).script;
export const placeSelect = (id) =>
  `<select id="${id}" class="select"
  aria-label="Where in the script">${[['synopsis', 'in the synopsis'],
  ['page', 'on the script page']].map(([k, label]) =>
  `<option value="${k}" ${prefs().layout.noteIn === k ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
// The last choice is offered first next time.
export const rememberPlace = (e) => { prefs().layout.noteIn = e.target.value; savePrefs(); };

/* ---- Sending ---- */
const KIND_LABELS = { idea: ['as an idea', 'as ideas'], scene: ['as a scene', 'as scenes'], note: ['as a research note', 'as research notes'] };
// Asks where one note or several should go. done runs once they've gone.
export function openSendNotes(ids, done) {
  const n = ids.length, one = n === 1, active = Projects.data.activeId;
  const projects = Projects.list().sort((a, b) => (b.id === active) - (a.id === active));
  openModal(`<div class="modal-head"><strong>Send ${one ? 'Note' : `${n.toLocaleString()} Notes`} to a Project</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">
      <div class="muted fs-sm">${one ? 'It moves' : 'They move'} out of Loose Notes and into the project.</div>
      <div class="ln-send">
        <select id="ln-project" class="select" aria-label="Project">${projects.map(p => `<option value="${esc(p.id)}">${esc(p.title || untitled(p.craft))}</option>`).join('')}</select>
        <select id="ln-kind" class="select" aria-label="What ${one ? 'it becomes' : 'they become'}">${Object.entries(KIND_LABELS)
          .map(([k, l]) => `<option value="${k}">${l[one ? 0 : 1]}</option>`).join('')}</select>
        ${placeSelect('ln-where')}
      </div>
    </div>
    <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="ln-send" class="btn btn-cyan">Send</button></div>`, { sheet: true });
  const showPlace = () => $('ln-where').classList.toggle('hidden', $('ln-kind').value !== 'scene' || !isScript($('ln-project').value));
  $('ln-project').onchange = $('ln-kind').onchange = showPlace;
  $('ln-where').onchange = rememberPlace;
  showPlace();
  $('ln-project').focus();
  $('ln-send').onclick = async () => {
    const btn = $('ln-send'), kind = $('ln-kind').value, pid = $('ln-project').value;
    btn.disabled = true;
    const place = kind === 'scene' && isScript(pid) ? $('ln-where').value : '';
    const sent = await sendNotes(ids.map(getNote).filter(Boolean), pid, kind, place);
    if (!sent.ok) { toast(sent.error); btn.disabled = false; return; }
    closeModal(); trashNotes(ids); done?.();
    toast(`Sent ${one ? '' : `${n.toLocaleString()} notes `}to “${sent.title}” ${KIND_LABELS[kind][one ? 0
      : 1]}${{ page: ', on the script page', synopsis: ', in the synopsis' }[place] || ''}`, 'Undo', async () => {
      restoreNotes(ids);
      await sent.undo();
    });
  };
}
// A new project that starts with a note.
export function growNote(id) {
  const { text } = getNote(id);
  openNewProjectModal({ from: {
    label: 'It will start with your note.',
    script: { html: `<span class="label-xs">Put the note</span>${placeSelect('ln-new-where')}`, bind: () => { $('ln-new-where').onchange = rememberPlace; } },
    prepare: (proj) => startWith(proj, text), done: () => trashNotes([id])
  } });
}

/* ---- Into a project ---- */
// Changes a project whether or not it's the open one. change(project, open) does the work
// and returns what it touched: { docs, gone, meta }.
async function changeProject(pid, change) {
  if (pid === Projects.data.activeId) {
    const t = change(S.state, true);
    (t.gone || []).forEach(id => { delta.dirtyDocIds.delete(id); delta.deletedDocIds.add(id); });
    (t.docs || []).forEach(id => { delta.deletedDocIds.delete(id); markDoc(id); });
    if (t.meta) markMeta();
    scheduleSave();
    ManuscriptIndexer.indexAll(S.state.documents); refreshAll();
    return true;
  }
  const entry = Projects.get(pid); if (!entry || !await claim(entry.dbName)) return false;
  try {
    const raw = await FableDB.tryLoad(entry.dbName); if (!raw?.meta) return false;
    const proj = migrateProjectData(raw);
    change(proj, false);
    await FableDB.saveFull(proj, entry.dbName);
    Object.assign(entry, Projects.summarize(proj));
    if (entry.file) entry.file.dirty = true; // a linked file catches up when the project is next open
    Projects.write();
    return true;
  } finally { release(entry.dbName); }
}

// Sends notes to a project in one go: all of them or, if something's in the way, none.
// place: 'synopsis' or 'page', for scenes in a script.
export async function sendNotes(notes, pid, kind, place = prefs().layout.noteIn) {
  const entry = Projects.get(pid);
  if (!notes.length || !entry) return { ok: false, error: 'That project couldn’t be found' };
  const long = kind === 'idea' ? notes.filter(n => n.text.trim().length > IDEA_MAX_CHARS).length : 0;
  if (long) return { ok: false,
    error: notes.length === 1 ? 'That’s too long for the Idea Inbox. Send it as a scene or a research note.'
    : `${long} of these ${long === 1 ? 'is' : 'are'} too long for the Idea Inbox. Send them as scenes or research notes.` };
  const made = notes.map(n => ({ id: uid(kind), text: n.text.trim(), createdAt: n.createdAt })), ids = new Set(made.map(m => m.id));
  if (await inUse(entry.dbName)) return { ok: false, error: `“${entry.title}” is open in another tab. Send it from there, or close that tab first.` };
  let room = INBOX_MAX;
  try {
    const ok = await changeProject(pid, (proj, open) => {
      if (kind === 'idea') {
        const list = proj.meta.inbox = Array.isArray(proj.meta.inbox) ? proj.meta.inbox : [];
        room = INBOX_MAX - list.length;
        if (room < made.length) return {};
        list.unshift(...made);
        return { meta: true };
      }
      const scene = kind === 'scene', at = open ? getActiveDoc() : proj.documents.find(d => d.id === proj.meta.activeDocId && !d.deleted);
      const parentId = scene && at?.category === 'manuscript' ? (at.type === 'folder' ? at.id : at.parentId) : null;
      const outlined = scene && craftOf(proj.meta.projectType).script && place !== 'page';
      made.forEach(({ id, text }) =>
        proj.documents.push({ id,
        ...newDoc({ title: titleFromIdea(text), category: scene ? 'manuscript' : 'research', type: scene ? 'scene' : 'note', parentId,
        order: proj.documents.length, content: outlined ? '' : text, synopsis: outlined ? text : '' }) }));
      return { docs: [...ids] };
    });
    if (!ok) return { ok: false, error: `Couldn’t open “${entry.title}”` };
    if (room < made.length) return { ok: false, error: room > 0 ? `That project’s Idea Inbox has room for ${room} more` : `That project’s Idea Inbox is full (${INBOX_MAX})` };
  } catch (_) { return { ok: false, error: 'Couldn’t save to that project: this device’s storage may be full' }; }
  return {
    ok: true, title: entry.title || untitled(entry.craft),
    undo: () => changeProject(pid, (proj) => {
      if (kind === 'idea') { proj.meta.inbox = (proj.meta.inbox || []).filter(x => !ids.has(x.id)); return { meta: true }; }
      proj.documents = proj.documents.filter(d => !ids.has(d.id));
      if (ids.has(proj.meta.activeDocId)) proj.meta.activeDocId = proj.documents.find(d => !d.deleted && d.type !== 'folder')?.id || null;
      return { gone: [...ids], meta: true };
    }).catch(() => false).then(ok => { if (!ok) toast('Couldn’t take that back out of the project'); })
  };
}

// A new project that begins with a note: on its first page if that's empty, otherwise (a
// template with text) as a research note.
function startWith(proj, text) {
  const t = text.trim(), outlined = craftOf(proj.meta.projectType).script && prefs().layout.noteIn !== 'page';
  const page = proj.documents.find(d => !d.deleted && d.category === 'manuscript' && d.type !== 'folder');
  proj.meta.title = titleFromIdea(t);
  if (page && !page.content.trim() && !(outlined && page.synopsis)) { if (outlined) page.synopsis = t; else page.content = t; }
  else proj.documents.push({ id: uid('note'), ...newDoc({ title: titleFromIdea(t), category: 'research', type: 'note', order: proj.documents.length, content: t }) });
}
