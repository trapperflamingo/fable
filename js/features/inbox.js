// Idea inbox: somewhere to drop a thought without leaving what you're writing.
//
// Ideas belong to the project, so they're in its saves, backups and .fable files. Each can
// later become a scene (the idea as its synopsis or, in a script, on its page if the writer
// prefers), become a research note (the idea as its text), or be deleted. All three are undoable, and turning an idea into a document takes it out
// of the inbox.
import { craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { prefs } from '../core/prefs.js';
import { S, delta, getActiveDoc, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, relTime, uid } from '../core/utils.js';
import { refreshAll } from '../ui/actions.js';
import { openModal } from '../ui/modal.js';
import { openLooseNotes } from '../ui/notes-page.js';
import { renderTome } from '../ui/tome.js';
import { placeSelect, rememberPlace } from './loose-notes-ui.js';

export const INBOX_MAX = 500;
export const IDEA_MAX_CHARS = 4000;

const inbox = () => (S.state.meta.inbox = Array.isArray(S.state.meta.inbox) ? S.state.meta.inbox : []);

// A title from the idea's first line: whole words, at most about 48 characters.
export function titleFromIdea(text) {
  const line = String(text).split('\n').find(l => l.trim()) || 'Idea';
  const clean = line.replace(/\s+/g, ' ').trim();
  if (clean.length <= 48) return clean.replace(/[.,;:]$/, '');
  const cut = clean.slice(0, 48);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 48).replace(/[.,;:]$/, '')}…`;
}

export function addIdea(text) {
  const t = String(text || '').trim().slice(0, IDEA_MAX_CHARS);
  if (!t) return null;
  if (inbox().length >= INBOX_MAX) { toast(`The inbox holds ${INBOX_MAX} ideas; clear some first`); return null; }
  const idea = { id: uid('idea'), text: t, createdAt: new Date().toISOString() };
  inbox().unshift(idea);
  markMeta(); renderTome();
  return idea;
}

// For writing that's saved as it's typed (quick-capture.js): the first call adds the idea,
// later ones change it. Returns null if the inbox is full.
export function keepIdea(id, text) {
  const t = String(text || '').trim().slice(0, IDEA_MAX_CHARS), had = inbox().find(x => x.id === id);
  if (!t) return null;
  if (had) { if (had.text !== t) { had.text = t; markMeta(); } return had; }
  if (inbox().length >= INBOX_MAX) { toast(`The inbox holds ${INBOX_MAX} ideas; clear some first`); return null; }
  const idea = { id, text: t, createdAt: new Date().toISOString() };
  inbox().unshift(idea); markMeta(); renderTome();
  return idea;
}
export function dropIdea(id) { if (removeIdea(id)) renderTome(); }

function removeIdea(id) {
  const list = inbox(), at = list.findIndex(x => x.id === id);
  if (at < 0) return null;
  const [idea] = list.splice(at, 1);
  markMeta();
  return { idea, at };
}

function putBack({ idea, at }) {
  inbox().splice(Math.min(at, inbox().length), 0, idea);
  markMeta();
}

// Turns an idea into a scene or research note. The scene goes where a new scene would: in
// the chapter of whatever is open.
function promote(id, kind) {
  const taken = removeIdea(id);
  if (!taken) return;
  const c = craftOf(S.state.meta.projectType), active = getActiveDoc();
  const isScene = kind === 'scene', onPage = isScene && c.script && prefs().layout.noteIn === 'page', text = taken.idea.text;
  const parentId = isScene && active?.category === 'manuscript' ? (active.type === 'folder' ? active.id : active.parentId) : null;
  const doc = {
    id: uid(isScene ? 'scene' : 'note'), title: titleFromIdea(taken.idea.text),
    category: isScene ? 'manuscript' : 'research', type: isScene ? 'scene' : 'note', parentId,
    order: S.state.documents.length, content: isScene && !onPage ? '' : text,
    synopsis: isScene && !onPage ? text : '', status: isScene && !onPage ? 'Outline' : 'Draft',
    pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {}, updatedAt: new Date().toISOString()
  };
  const add = () => {
    S.state.documents.push(doc); markDoc(doc.id);
    ManuscriptIndexer.indexAll(S.state.documents);
    refreshAll(); redrawIfOpen();
  };
  const undo = () => {
    S.state.documents = S.state.documents.filter(d => d.id !== doc.id);
    delta.deletedDocIds.add(doc.id); scheduleSave();
    putBack(taken); refreshAll(); redrawIfOpen();
  };
  add();
  UndoStack.push({ label: `make ${isScene ? c.docNoun.toLowerCase() : 'note'} from idea`, undo, redo: () => { removeIdea(id); delta.deletedDocIds.delete(doc.id); add(); } });
  toast(`Added “${doc.title}” to ${isScene ? (parentId ? 'this ' + c.folderNoun.toLowerCase() : 'the manuscript') : 'Research'}${isScene && c.script ? (onPage ? ', on the script page' : ', in the synopsis') : ''}`, 'Undo', () => UndoStack.undo());
}

function deleteIdea(id) {
  const taken = removeIdea(id);
  if (!taken) return;
  renderTome(); redrawIfOpen();
  UndoStack.push({ label: 'delete idea', undo: () => { putBack(taken); renderTome(); redrawIfOpen(); }, redo: () => { removeIdea(id); renderTome(); redrawIfOpen(); } });
  toast('Idea deleted', 'Undo', () => UndoStack.undo());
}

let drawList = null;
function redrawIfOpen() { if (drawList && document.getElementById('inbox-list')) drawList(); else drawList = null; }

export function openInboxModal() {
  const c = craftOf(S.state.meta.projectType);
  openModal(`<div class="modal-head"><strong>Idea Inbox</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted fs-sm">For this project. Something that belongs nowhere yet can go in <button id="inbox-loose" class="cyan">Loose Notes</button>.</div>
        <textarea id="inbox-in" class="textarea" rows="3" maxlength="${IDEA_MAX_CHARS}" placeholder="Jot down an idea… (Enter to save, Shift+Enter for a new line)"></textarea>
        <div class="flex justify-between items-center"><span id="inbox-count" class="label-xs"></span><button id="inbox-save" class="btn btn-pink btn-sm">Save Idea</button></div>
        ${c.script ? `<div id="inbox-place" class="np-extra"><span class="muted fs-sm">Put scene text</span>${placeSelect('inbox-where')}</div>` : ''}
        <div id="inbox-list" class="flex flex-col gap-2"></div>
      </div>`, { onClose: () => { save(); drawList = null; } });
  drawList = () => {
    const list = inbox();
    $('inbox-place')?.classList.toggle('hidden', !list.length);
    $('inbox-count').textContent = list.length ? `${list.length} idea${list.length === 1 ? '' : 's'}` : '';
    $('inbox-list').innerHTML = list.length ? list.map(x => `<div class="card bg-0 idea-card">
        <div class="idea-text">${esc(x.text)}</div>
        <div class="flex items-center gap-3 fs-xs wrap mt-2">
          <span class="muted">${esc(relTime(x.createdAt))}</span>
          <button class="cyan" data-idea-scene="${x.id}">→ New ${esc(c.docNoun)}</button>
          <button class="gold" data-idea-note="${x.id}">→ Research Note</button>
          <button class="pink ml-auto" data-idea-del="${x.id}">Delete</button>
        </div></div>`).join('')
      : '<div class="muted fs-sm">Nothing here yet. Ideas you jot down wait here until you’re ready for them.</div>';
    $('inbox-list').querySelectorAll('[data-idea-scene]').forEach(b => b.onclick = () => promote(b.dataset.ideaScene, 'scene'));
    $('inbox-list').querySelectorAll('[data-idea-note]').forEach(b => b.onclick = () => promote(b.dataset.ideaNote, 'note'));
    $('inbox-list').querySelectorAll('[data-idea-del]').forEach(b => b.onclick = () => deleteIdea(b.dataset.ideaDel));
  };
  const save = () => {
    const box = $('inbox-in');
    const idea = addIdea(box.value);
    if (!idea) return;
    box.value = ''; drawList(); box.focus();
    UndoStack.push({ label: 'add idea', undo: () => { removeIdea(idea.id); renderTome(); redrawIfOpen(); }, redo: () => { inbox().unshift(idea); markMeta(); renderTome(); redrawIfOpen(); } });
  };
  $('inbox-in').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } };
  $('inbox-save').onclick = save;
  if (c.script) $('inbox-where').onchange = rememberPlace;
  // Closing the window, or going to Loose Notes, keeps what's in the box.
  $('inbox-loose').onclick = () => { save(); openLooseNotes(); };
  drawList();
  $('inbox-in').focus();
}

