// What an empty page offers: a hint, and a few ways to begin. It's drawn over the page and
// hidden by CSS as soon as there's any text (.ed-starter in styles.css), so nothing here
// has to follow the typing, dictation or undo that might fill or empty the page.
import { esc } from '../core/utils.js';
import { craftOf } from '../core/craft.js';
import { libraryItems } from '../core/prefs.js';
import { S, getDoc, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { toast } from '../core/dom.js';
import { refreshAll } from './actions.js';
import { openBeatModal } from './dialogs.js';
import { closeModal, openModal } from './modal.js';

const templatesFor = (doc) => libraryItems(S.state.meta, 'sceneTemplates').filter(t => t.category === doc.category && t.content);

export function starterHtml(doc, script = false) {
  const main = doc.category === 'manuscript';
  const btns = [
    templatesFor(doc).length ? '<button class="btn btn-surface" data-start="template">Use a template</button>' : '',
    main ? `<button class="btn btn-surface" data-start="beats">${esc(craftOf(S.state.meta.projectType).reflow || script ? 'Browse story beats' : 'Browse structures')}</button>` : ''
  ].join('');
  // The script page has its own hint, a grey scene heading on its first line.
  const hint = script ? '' : '<div class="muted fs-sm">Type [[ to link a character, place or note.</div>';
  return `<div class="ed-starter">${hint}${btns ? `<div class="flex gap-2 wrap">${btns}</div>` : ''}</div>`;
}

export function bindStarter(root) {
  root.querySelectorAll('.ed-starter').forEach(el => el.onclick = (e) => {
    const what = e.target.closest('[data-start]')?.dataset.start;
    if (what === 'beats') openBeatModal();
    else if (what === 'template') pickTemplate(S.state.meta.activeDocId);
  });
}

// Fills the empty page itself, rather than making another document beside it. The title
// stays; the synopsis, beat and tags are only filled in where there were none.
function pickTemplate(id) {
  const doc = getDoc(id); if (!doc) return;
  const items = templatesFor(doc);
  openModal(`<div class="modal-head"><strong>Use a Template</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body"><div class="flex flex-col gap-2">${items.map((t, i) => `<button class="card tpl-pick text-left" data-i="${i}">
      <strong>${esc(t.name)}</strong><span class="muted fs-sm">${esc(t.content.slice(0, 90).replace(/\s+/g, ' '))}…</span></button>`).join('')}</div></div>`);
  document.querySelectorAll('#modal-bg [data-i]').forEach(b => b.onclick = () => {
    const t = items[+b.dataset.i];
    const keys = ['content', 'synopsis', 'beatLabel', 'tags'], before = Object.fromEntries(keys.map(k => [k, doc[k]]));
    const after = { content: t.content, synopsis: doc.synopsis || t.synopsis || '', beatLabel: doc.beatLabel || t.beatLabel || '', tags: doc.tags?.length ? doc.tags : [...(t.tags || [])] };
    const put = (v) => { const d = getDoc(id); if (!d) return; Object.assign(d, v); markDoc(id); refreshAll(); };
    closeModal(); put(after);
    UndoStack.push({ label: `use template "${t.name}"`, undo: () => put(before), redo: () => put(after) });
    toast(`Started from “${t.name}”`, 'Undo', () => UndoStack.undo());
  });
}
