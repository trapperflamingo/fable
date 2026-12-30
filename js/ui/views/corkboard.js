// Corkboard view.
import { drawPicks } from '../../core/calls.js';
import { $, announce } from '../../core/dom.js';
import { labelOf, statusTone, toneVar } from '../../core/customize.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { S, getCollectionDocs, getDoc, getManuscriptScenes, markDoc } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { createDoc, selectDoc, setView } from '../actions.js';
import { bindDocMenu } from '../doc-menu.js';
import { bindPicking, bindSelectButton, countDragged, dragIdsFor } from '../multi-select.js';
import { moveDocStep, placementText, reorderDocs } from '../book.js';

/* Corkboard */
export function renderCorkboard(root) {
  const col = S.state.meta.activeCollectionId ? S.state.meta.smartCollections.find(c => c.id === S.state.meta.activeCollectionId) : null;
  const docs = col ? getCollectionDocs(col) : getManuscriptScenes();
  root.innerHTML = `<div class="view-scroll">
      <div class="flex justify-between items-center mb-4">
        <div><h2 class="m-0 fs-lg">${col ? esc(col.name) : 'Corkboard'}</h2>
          <div class="muted fs-sm"><span class="mouse-only">Drag to reorder · Right-click for more · Ctrl/⌘ or Shift + click to select
          several</span><span class="touch-only">Use ↑ and ↓ to reorder · Tap a title to open</span></div></div>
        <span class="flex gap-2 shrink-0"><button id="cork-select" class="btn btn-surface touch-only"
          aria-pressed="false">Select</button><button id="cork-add" class="btn btn-pink rail-hide">+ New Scene</button></span>
      </div>
      <div class="cork-grid">${docs.map(d => {
      const wc = ManuscriptIndexer.get(d.id)?.wordCount || 0;
      const lab = labelOf(S.state.meta, d);
      return `<div class="index-card" style="--st:${toneVar(statusTone(S.state.meta, d.status))};" draggable="true" data-card-id="${d.id}">
          <div class="flex justify-between items-center gap-2">
            <button class="cyan truncate font-bold fs-md" data-open-doc="${d.id}">${esc(d.title)}</button>
            <div class="flex items-center gap-1 shrink-0">
              <span class="touch-reorder-btns">
                <button class="touch-move-btn" data-card-up="${d.id}" aria-label="Move Earlier">↑</button>
                <button class="touch-move-btn" data-card-down="${d.id}" aria-label="Move Later">↓</button>
              </span>
              <span class="pill shrink-0 status-pill" style="--tone:${toneVar(statusTone(S.state.meta, d.status))};">${esc(d.status)}</span>
            </div>
          </div>
          <textarea class="textarea bg-transparent border-transparent fs-base text-1 p-1 resize-none" data-card-syn="${d.id}" rows="3" placeholder="Synopsis...">${esc(d.synopsis)}</textarea>
          ${lab ? `<div><span class="label-chip" style="--tone:${toneVar(lab.tone)};">${esc(lab.name)}</span></div>` : ''}
          ${(d.tags || []).length ? `<div class="flex wrap gap-1">${d.tags.map(t => `<span class="pill tag-pill">${esc(t)}</span>`).join('')}</div>` : ''}
          <div class="flex justify-between muted fs-sm border-t pt-2">
            <span>${esc(d.pov || 'No POV')}</span><span class="mono">${wc} words</span>
          </div>
        </div>`;
    }).join('')}</div>
    </div>`;
  $('cork-add').onclick = () => createDoc('manuscript', 'scene');
  root.querySelectorAll('[data-open-doc]').forEach(b => b.onclick = () => { selectDoc(b.dataset.openDoc); setView('editor'); });
  root.querySelectorAll('[data-card-up]').forEach(b => b.onclick = (e) => { e.stopPropagation(); moveDocStep(b.dataset.cardUp, -1); });
  root.querySelectorAll('[data-card-down]').forEach(b => b.onclick = (e) => { e.stopPropagation(); moveDocStep(b.dataset.cardDown, 1); });
  root.querySelectorAll('[data-card-syn]').forEach(ta => ta.oninput = () => { const d = getDoc(ta.dataset.cardSyn); if (d) { d.synopsis = ta.value; markDoc(d.id); } });
  // Alt + arrows on a card (its title or synopsis focused) move it earlier or later.
  root.querySelector('.cork-grid')?.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || !e.key.startsWith('Arrow')) return;
    // In the synopsis box, Alt + arrows belongs to the text (it moves by word on a Mac).
    const card = e.target.closest('.index-card'); if (!card || e.target.closest('textarea')) return;
    e.preventDefault();
    const id = card.dataset.cardId, d = getDoc(id), dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    const moved = moveDocStep(id, dir);
    document.querySelector(`[data-open-doc="${CSS.escape(id)}"]`)?.focus();
    announce(moved ? `Moved “${d.title}” to ${placementText(id)}` : `“${d.title}” is already ${dir < 0 ? 'first' : 'last'}`);
  });
  const grid = root.querySelector('.cork-grid');
  if (grid) { bindPicking(grid); bindCardDrag(grid); bindDocMenu(grid, 'cork'); bindSelectButton(); drawPicks(); }
}

// Dragging a card: the one being moved fades, and a bar shows the gap it will land in, on
// the side of a card nearest the pointer (above or below when there's one column). Where a
// drop would change nothing no bar shows, and the browser shows its "can't drop" cursor.
function bindCardDrag(grid) {
  let at = null; // { id, pos } of the gap being shown
  const clear = () => { grid.querySelectorAll('.drop-before, .drop-after').forEach(c => c.classList.remove('drop-before', 'drop-after')); at = null; };
  const gapFor = (card, e) => {
    const r = card.getBoundingClientRect();
    const oneCol = getComputedStyle(grid).gridTemplateColumns.split(' ').length < 2;
    grid.classList.toggle('one-col', oneCol);
    const pos = (oneCol ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2) ? 'before' : 'after';
    const id = card.dataset.cardId, moving = getDoc(S.dragCardId), target = getDoc(id);
    if (!moving || !target || S.dragIds.includes(id)) return null;
    const beside = pos === 'before' ? card.previousElementSibling : card.nextElementSibling;
    return S.dragIds.length === 1 && beside?.dataset.cardId === S.dragCardId && moving.parentId === target.parentId ? null : { id, pos, card };
  };
  grid.addEventListener('dragstart', (e) => {
    const card = e.target.closest?.('.index-card'); if (!card) return;
    S.dragCardId = card.dataset.cardId; S.dragIds = dragIdsFor(S.dragCardId);
    countDragged(e);
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => grid.querySelectorAll('.index-card').forEach(c => c.classList.toggle('is-dragging', S.dragIds.includes(c.dataset.cardId))));
  });
  grid.addEventListener('dragover', (e) => {
    if (!S.dragCardId) return;
    const card = e.target.closest('.index-card');
    // Over the space between cards, the last gap shown stays the target.
    if (card) {
      const g = gapFor(card, e);
      if (g?.id !== at?.id || g?.pos !== at?.pos) { clear(); at = g; g?.card.classList.add(`drop-${g.pos}`); }
    }
    if (at) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
  });
  grid.addEventListener('dragleave', (e) => { if (!grid.contains(e.relatedTarget)) clear(); });
  grid.addEventListener('drop', (e) => {
    if (!S.dragCardId || !at) return;
    e.preventDefault();
    const { id, pos } = at, moving = S.dragIds;
    clear(); S.dragCardId = null; S.dragIds = [];
    reorderDocs(moving, id, pos);
  });
  grid.addEventListener('dragend', () => {
    clear(); S.dragCardId = null; S.dragIds = [];
    grid.querySelectorAll('.is-dragging').forEach(c => c.classList.remove('is-dragging'));
  });
}
