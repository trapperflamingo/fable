// The quick note: the phone's + button, the "Jot an idea" shortcut and the "New idea"
// home-screen shortcut. One box, saved as it's typed, and a choice of where it belongs:
// this project's Idea Inbox, or Loose Notes.
//
// It always starts on this project. Remembering the last choice would sooner or later file
// an idea for the book in Loose Notes without the writer noticing. Changing the choice
// moves what's been written, so nothing is typed twice or left behind.
import { untitled } from '../core/craft.js';
import { IDEA_MAX_CHARS } from '../core/ideas.js';
import { $, isCoarsePointer, toast } from '../core/dom.js';
import { NOTE_MAX_CHARS, destroyNote, saveNote, stashNote } from '../core/loose-notes.js';
import { S, flushSaves } from '../core/state.js';
import { esc, uid } from '../core/utils.js';
import { openModal, closeModal } from '../ui/modal.js';
import { dropIdea, keepIdea, openInboxModal } from './inbox.js';
import { openLooseNotes } from '../ui/notes-page.js';

const KINDS = {
  project: { max: IDEA_MAX_CHARS, id: () => uid('idea'), keep: keepIdea, drop: dropIdea, where: 'the Idea Inbox', all: openInboxModal },
  loose: { max: NOTE_MAX_CHARS, id: () => uid('ln'), keep: saveNote, drop: destroyNote, where: 'Loose Notes', all: openLooseNotes }
};
let now = null; // { to, id, area, timer, kept }

function keep() {
  if (!now) return;
  clearTimeout(now.timer);
  const k = KINDS[now.to];
  if (now.area.value.trim()) {
    now.kept = !!k.keep(now.id, now.area.value);
    // A full Idea Inbox has said so; the note goes to Loose Notes instead of being lost.
    if (!now.kept && now.to === 'project') {
      Object.assign(now, { to: 'loose', id: KINDS.loose.id() });
      now.kept = !!saveNote(now.id, now.area.value);
      now.area.maxLength = NOTE_MAX_CHARS; paint();
    }
  }
  else if (now.kept) { k.drop(now.id); now.kept = false; }
}
function choose(to) {
  if (!now || to === now.to) return;
  if (now.area.value.trim().length > KINDS[to].max) { toast('That’s too long for the Idea Inbox, so it stays in Loose Notes'); return; }
  const from = now;
  clearTimeout(from.timer);
  // Into the new place first, then out of the old one, so it's never in neither.
  now = { ...from, to, id: KINDS[to].id(), kept: false };
  now.area.maxLength = KINDS[to].max;
  keep();
  if (from.kept && (now.kept || !now.area.value.trim())) KINDS[from.to].drop(from.id);
  paint(); now.area.focus();
}
function paint() {
  document.querySelectorAll('[data-qc]').forEach(b => { const on = b.dataset.qc === now.to; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  $('qc-all').textContent = now.to === 'project' ? 'See the Idea Inbox' : 'See all Loose Notes';
}
// Finishes, keeping what's written, and says where it went.
function finish() {
  if (!now) return;
  keep();
  const { to, id, kept, area } = now, text = area.value; now = null;
  unfit();
  if (!kept) return;
  const k = KINDS[to];
  toast(`Kept in ${k.where}`, 'Undo', () => { k.drop(id); toast('Taken out', 'Put back', () => k.keep(id, text)); });
}

// On an iPhone the keyboard covers the foot of the page instead of shrinking it, so the
// sheet is fitted to the part that can be seen.
const vv = window.visualViewport;
function fit() { const bg = $('modal-bg'); if (now && vv) Object.assign(bg.style, { top: `${vv.offsetTop}px`, bottom: 'auto', height: `${vv.height}px` }); }
function unfit() { vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); Object.assign($('modal-bg').style, { top: '', bottom: '', height: '' }); }

export function openQuickCapture() {
  if (now) { now.area.focus(); return; }
  const title = S.state.meta.title || untitled(S.state.meta.projectType), touch = isCoarsePointer();
  openModal(`<div class="modal-head"><strong>Quick Note</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">
      <textarea id="qc-in" class="textarea ln-in" rows="4" maxlength="${IDEA_MAX_CHARS}" placeholder="What’s on your mind?" aria-label="Quick note"></textarea>
      <div class="seg" role="radiogroup" aria-label="Keep it in">
        <button class="seg-btn qc-to" role="radio" data-qc="project"><span>This project</span><span class="qc-name truncate">${esc(title)}</span></button>
        <button class="seg-btn qc-to" role="radio" data-qc="loose"><span>Loose Notes</span><span class="qc-name truncate">Outside any project</span></button>
      </div>
    </div>
    <div class="modal-foot flex justify-between items-center gap-2"><button id="qc-all" class="btn cyan"></button><button id="qc-save" class="btn btn-pink">Save</button></div>`,
  { sheet: true, onClose: finish });
  const area = $('qc-in');
  now = { to: 'project', id: KINDS.project.id(), area, timer: null, kept: false };
  paint();
  area.oninput = () => { clearTimeout(now.timer); now.timer = setTimeout(keep, 400); };
  // With a keyboard Enter saves, as it does in the Idea Inbox. On a phone it's a new line.
  area.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey || (!e.shiftKey && !touch))) { e.preventDefault(); closeModal(); } };
  document.querySelectorAll('[data-qc]').forEach(b => {
    b.onclick = () => choose(b.dataset.qc);
    b.onkeydown = (e) => { if (/^Arrow/.test(e.key)) { e.preventDefault(); choose(now.to === 'project' ? 'loose' : 'project'); document.querySelector(`[data-qc="${now.to}"]`).focus(); } };
  });
  $('qc-save').onclick = () => { if (area.value.trim()) closeModal(); else area.focus(); };
  $('qc-all').onclick = () => { const all = KINDS[now.to].all; closeModal(); all(); };
  if (vv && touch) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
  area.focus();
}

// Leaving the page part-way through keeps it too.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keep(); });
window.addEventListener('pagehide', () => {
  if (!now) return;
  keep();
  if (now.to === 'loose' && now.kept) stashNote(now.id, now.area.value); else void flushSaves();
});
