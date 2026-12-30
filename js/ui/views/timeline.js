// Timeline view.
import { craftOf } from '../../core/craft.js';
import { renderWorkspace } from '../../core/calls.js';
import { $ } from '../../core/dom.js';
import { S, getManuscriptScenes } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { selectDoc, setView } from '../actions.js';
import { icon } from '../icons.js';

/* Chronology Timeline */
export function renderTimeline(root) {
  const scenes = getManuscriptScenes();
  const annotated = scenes.map((d, i) => ({
    d,
    nIdx: i,
    // A date with no time is midnight on the same clock as the dates that have one.
    ts: d.storyDate ? Date.parse(d.storyDate.trim().replace(' ', 'T').replace(/^(\d{4}-\d{2}-\d{2})$/, '$1T00:00')) : NaN
  }));
  const chrono = [...annotated].sort((a, b) =>
    isNaN(a.ts) && isNaN(b.ts) ? a.nIdx - b.nIdx : isNaN(a.ts) ? 1 : isNaN(b.ts) ? -1 : a.ts - b.ts
  );
  chrono.forEach((x, i) => { x.cIdx = i; });
  const list = S.timelineOrder === 'chronological' ? chrono : annotated;

  root.innerHTML = `<div class="view-scroll">
      <div class="mx-auto container">
        <div class="flex justify-between items-center wrap gap-2 mb-4">
          <div>
            <h2 class="m-0 fs-lg">Chronology &amp; Timeline</h2>
            <div class="muted fs-sm">Compare in-universe story dates against narrative order to spot flashbacks.</div>
          </div>
          <div class="tab-bar">
            <button id="tl-btn-chrono" class="tab-btn ${S.timelineOrder === 'chronological' ? 'active' : ''}">Chronological</button>
            <button id="tl-btn-narr" class="tab-btn ${S.timelineOrder === 'narrative' ? 'active' : ''}">Narrative</button>
          </div>
        </div>
        <div class="flex flex-col gap-2">
          ${list.length ? list.map(e => {
          const d = e.d;
          let badge = '';
          if (!isNaN(e.ts) && e.cIdx < e.nIdx) badge = `<span class="pill pink border-transparent bg-pink-soft">${icon('rewind')} Flashback</span>`;
          else if (!isNaN(e.ts) && e.cIdx > e.nIdx) badge = `<span class="pill cyan border-transparent bg-cyan-soft">${icon('forward')} Flash-Forward</span>`;
          return `<div class="timeline-row">
              <div>
                <div class="mono cyan fs-sm font-semibold">${esc(d.storyDate || 'Unscheduled')}</div>
                <div class="muted fs-xs mt-1">Narrative #${e.nIdx + 1}</div>
              </div>
              <div>
                <div class="flex items-center gap-2 wrap"><strong>${esc(d.title)}</strong>${badge}</div>
                <div class="text-1 fs-base mt-1">${esc(d.synopsis || 'No synopsis.')}</div>
              </div>
              <button class="btn btn-cyan shrink-0" data-open-doc="${d.id}">Open →</button>
            </div>`;
        }).join('') : `<div class="muted">No ${craftOf(S.state.meta.projectType).docPlural.toLowerCase()} yet.</div>`}
        </div>
      </div>
    </div>`;

  $('tl-btn-chrono').onclick = () => { S.timelineOrder = 'chronological'; renderWorkspace(); };
  $('tl-btn-narr').onclick = () => { S.timelineOrder = 'narrative'; renderWorkspace(); };
  root.querySelectorAll('[data-open-doc]').forEach(b => b.onclick = () => { selectDoc(b.dataset.openDoc); setView('editor'); });
}
