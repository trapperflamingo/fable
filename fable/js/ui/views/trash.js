// Trash view.
import { renderWorkspace } from '../../core/calls.js';
import { $, toast } from '../../core/dom.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { S, delta, getDoc, markDoc, scheduleSave } from '../../core/state.js';
import { UndoStack } from '../../core/undo.js';
import { esc } from '../../core/utils.js';
import { renderBook } from '../book.js';

/* Trash */
export function renderTrash(root) {
  const items = S.state.documents.filter(d => d.deleted);
  root.innerHTML = `<div class="view-scroll">
      <div class="flex justify-between items-center mb-4 container-narrow">
        <div><h2 class="m-0 fs-lg">Trash Bin</h2><div class="muted fs-sm">Restore soft-deleted documents or empty permanently.</div></div>
        <button id="trash-empty" class="btn btn-pink-soft">Empty Trash</button>
      </div>
      <div class="flex flex-col gap-2 container-narrow">
        ${items.length ? items.map(d => `<div class="card flex justify-between items-center">
          <div><strong>${esc(d.title)}</strong><div class="muted fs-sm">${esc(d.category)} · ${esc(d.type)}</div></div>
          <button class="btn btn-cyan" data-restore="${d.id}">Restore</button>
        </div>`).join('') : '<div class="muted">Trash bin is empty.</div>'}
      </div>
    </div>`;
  $('trash-empty').onclick = () => {
    if (!items.length) { toast('Trash bin is already empty'); return; }
    // The documents themselves are kept in the undo entry, so emptying the trash is no
    // longer the one irreversible action in the app.
    const removed = items.slice();
    const drop = () => {
      removed.forEach(d => delta.deletedDocIds.add(d.id));
      const gone = new Set(removed.map(d => d.id));
      S.state.documents = S.state.documents.filter(d => !gone.has(d.id));
      scheduleSave(); renderBook(); renderWorkspace();
    };
    drop();
    UndoStack.push({
      label: `empty trash (${removed.length} item${removed.length === 1 ? '' : 's'})`,
      undo: () => { removed.forEach(d => { S.state.documents.push(d); markDoc(d.id); }); renderBook(); renderWorkspace(); },
      redo: drop
    });
    toast(`Trash emptied · ${removed.length} item${removed.length === 1 ? '' : 's'}`, 'Undo', () => UndoStack.undo());
  };
  root.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => {
    const d = getDoc(b.dataset.restore);
    if (d) {
      d.deleted = false;
      d.parentId = S.state.documents.some(p => p.id === d.originalParentId && !p.deleted) ? d.originalParentId : null;
      markDoc(d.id);
      ManuscriptIndexer.indexAll(S.state.documents);
      renderBook();
      renderWorkspace();
      toast(`Restored "${d.title}"`);
    }
  });
}
