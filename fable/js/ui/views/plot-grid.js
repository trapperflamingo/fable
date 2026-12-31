// 2D plot grid view.
import { $ } from '../../core/dom.js';
import { S, getDoc, getManuscriptScenes, markDoc } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { selectDoc, setView } from '../actions.js';
import { openPlotlineModal } from '../dialogs.js';

/* 2D Plot Grid */
export function renderPlotGrid(root) {
  const scenes = getManuscriptScenes(), pls = S.state.meta.plotlines;
  root.innerHTML = `<div class="view-scroll">
      <div class="flex justify-between items-center wrap gap-2 mb-4">
        <div><h2 class="m-0 fs-lg">2D Plot Grid</h2><div class="muted fs-sm">Swipe sideways through scenes · Edit subplot beats directly inside any cell.</div></div>
        <button id="pg-add-pl" class="btn btn-pink">+ Add Plotline</button>
      </div>
      <div class="overflow-x-auto touch-scroll">
        <table class="plot-table">
          <thead><tr><th class="plot-sticky-col text-left p-2 rounded-sm border plot-th-line">Plotlines</th>${scenes.map((s, i) =>
            `<th class="bg-1 border rounded-sm text-left p-3 plot-th-scene">
            <div class="muted fs-xs">Scene #${i + 1}</div><button class="cyan font-bold"
            data-open-doc="${s.id}">${esc(s.title)}</button></th>`).join('')}</tr></thead>
          <tbody>${pls.length ? '' : `<tr><td class="muted fs-sm p-3" colspan="${scenes.length + 1}">No plotlines yet. Add one to track a subplot across scenes.</td></tr>`}${pls.map(pl => `<tr>
            <td class="plot-sticky-col rounded-sm font-bold p-3 plot-sticky-shadow"
              style="border-left:4px solid ${esc(pl.color)};"><button class="plotline-name" data-edit-pl="${pl.id}"
              title="Rename, recolour or delete">${esc(pl.name)}<span class="plotline-edit" aria-hidden="true">✎</span></button></td>
            ${scenes.map(s => `<td class="plotgrid-cell"><textarea class="textarea bg-transparent border-0 p-0 fs-base"
              data-pg-doc="${s.id}" data-pg-pl="${pl.id}" rows="3"
              placeholder="Add beat…">${esc(s.plotNotes?.[pl.id] || '')}</textarea></td>`).join('')}
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>`;
  $('pg-add-pl').onclick = () => openPlotlineModal();
  root.querySelectorAll('[data-edit-pl]').forEach(b => b.onclick = () => openPlotlineModal(b.dataset.editPl));
  root.querySelectorAll('[data-open-doc]').forEach(b => b.onclick = () => { selectDoc(b.dataset.openDoc); setView('editor'); });
  root.querySelectorAll('[data-pg-doc]').forEach(ta => ta.oninput = () => {
    const d = getDoc(ta.dataset.pgDoc);
    if (d) { d.plotNotes = d.plotNotes || {}; d.plotNotes[ta.dataset.pgPl] = ta.value; markDoc(d.id); }
  });
}
