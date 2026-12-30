// Outliner view.
import { FIELDS, countFieldFor, craftOf } from '../../core/craft.js';
import { customFieldsOf, labelOf, statusNames, statusTone, toneVar } from '../../core/customize.js';
import { $ } from '../../core/dom.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { S, getDoc, getManuscriptScenes, markDoc } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { createDoc, selectDoc, setView } from '../actions.js';
import { renderBook } from '../book.js';
import { currentPass, isDone, setDone } from '../passes.js';
import { isAVScript, isScriptProject, sceneLength, sceneMinutes } from '../script-stats.js';

/* Outliner */
export function renderOutliner(root) {
  const docs = getManuscriptScenes();
  const statuses = statusNames(S.state.meta);
  // Columns follow the project's craft, the same fields the Inspector shows.
  const c = craftOf(S.state.meta.projectType), field = countFieldFor(S.state.meta.projectType);
  const cols = [
    ...c.fields.map(k => ({ k, label: k === 'beatLabel' ? c.beatLabel : FIELDS[k].label, mono: FIELDS[k].mono || FIELDS[k].number, nowrap: !!FIELDS[k].nowrap, get: (d) => d[k] })),
    // The writer's own manuscript fields, after the type's.
    ...customFieldsOf(S.state.meta).filter(f => f.scope !== 'notes')
      .map(f => ({ k: `cf:${f.id}`, label: f.name, mono: f.type === 'number' || f.type === 'date',
      nowrap: f.type === 'number' || f.type === 'date', get: (d) => d.cf?.[f.id] }))
  ];
  // Column classes: short values (a date, a tempo) never wrap; free text wraps.
  const colCls = (col) => `ol-col ${col.nowrap ? 'ol-short' : 'ol-field'}${col.mono ? ' mono muted fs-sm' : ''}${col.k === 'beatLabel' ? ' gold' : ''}`;
  const unitLabel = c.unit.charAt(0).toUpperCase() + c.unit.slice(1);
  const cp = currentPass();
  // Scripts list each scene's length in pages (eighths) and screen time; AV in seconds.
  const script = isScriptProject(), av = isAVScript();
  root.innerHTML = `<div class="view-scroll">
      <div class="flex justify-between items-center mb-4"><h2 class="m-0 fs-lg">Outliner</h2><button id="out-add" class="btn btn-cyan rail-hide">+ ${esc(c.docNoun)}</button></div>
      <div class="card p-0 overflow-x-auto ol-card">
        <table class="studio-table">
          <thead><tr><th class="ol-title">Title &amp;
            Synopsis</th><th>Status</th>${cols.map(col =>
            `<th class="ol-col ${col.nowrap ? 'ol-short' : 'ol-field'}">${esc(col.label)}</th>`).join('')}${cp
            ? `<th class="ol-pass" title="${esc(cp.name)} pass">${esc(cp.name)}</th>` : ''}${script
            ? `<th class="text-right ol-num">${av ? 'Runs' : 'Pages'}</th>${av ? '' : '<th class="text-right ol-num">Screen time</th>'}`
            : `<th class="text-right ol-num">${unitLabel}</th>`}<th class="text-right ol-num">[TK]</th></tr></thead>
          <tbody>${docs.map(d => {
          const e = ManuscriptIndexer.get(d.id), n = e?.[field] || 0;
          return `<tr>
              <td class="ol-title" data-label="${esc(c.docNoun)}"><button class="cyan font-bold"
                data-open-doc="${d.id}">${esc(d.title)}</button>${labelOf(S.state.meta, d)
                ? ` <span class="label-chip" style="--tone:${toneVar(labelOf(S.state.meta, d).tone)};">${esc(labelOf(S.state.meta, d)
                .name)}</span>` : ''}<div class="muted fs-sm ol-synopsis">${esc(d.synopsis)}</div>${(() => {
                const set = cols.filter(col => col.get(d));
                return set.length ? `<div class="ol-meta fs-sm">${set.map(col =>
                  `<span><span class="muted">${esc(col.label)}</span>
                  <span class="${col.k === 'beatLabel' ? 'gold' : 'text-1'}${col.mono ? ' mono' : ''}${col.nowrap ? ' ol-nowrap'
                  : ''}">${esc(col.get(d))}</span></span>`).join('<span class="muted"> · </span>')}</div>` : '';
              })()}${(d.tags || []).length ? `<div class="flex wrap gap-1 mt-1">${d.tags.map(t => `<span class="pill tag-pill">${esc(t)}</span>`).join('')}</div>` : ''}</td>
              <td data-label="Status">${statusButton(d)}</td>
              ${cols.map(col => `<td data-label="${esc(col.label)}" class="${colCls(col)}">${esc(col.get(d) || '—')}</td>`).join('')}
              ${cp ? `<td data-label="${esc(cp.name)}" class="ol-pass"><label class="ol-pass-box"><input type="checkbox"
                data-pass-doc="${d.id}" ${isDone(d, cp.id) ? 'checked' : ''}
                aria-label="${esc(cp.name)} done for ${esc(d.title)}"/></label></td>` : ''}
              ${script ? `<td data-label="${av ? 'Runs' : 'Pages'}" class="ol-num mono text-right">${esc(sceneLength(d))}</td>${av ? ''
                : `<td data-label="Screen time" class="ol-num mono text-right">${esc(sceneMinutes(d))}</td>`}`
                : `<td data-label="${unitLabel}"
                class="ol-num mono text-right${d.target && n >= d.target ? ' green' : ''}">${n.toLocaleString()}${d.target
                ? `<span class="muted"> / ${d.target.toLocaleString()}</span>` : ''}</td>`}
              <td data-label="[TK]" class="ol-num mono ${e?.tkOffsets.length ? 'pink' : 'muted'} text-right">${e?.tkOffsets.length || 0}</td>
            </tr>`;
        }).join('')}</tbody>
        </table>
      </div>
    </div>`;
  $('out-add').onclick = () => createDoc('manuscript', 'scene');
  root.querySelectorAll('[data-open-doc]').forEach(b => b.onclick = () => { selectDoc(b.dataset.openDoc); setView('editor'); });
  // A status shows as a button; choosing it puts a real dropdown in its place and opens it
  // (on iPhone, which can't open one from code, the next tap does). The dropdown turns
  // back into a button once a status is picked or it loses focus.
  const tbody = root.querySelector('tbody');
  tbody.addEventListener('change', (e) => {
    const box = e.target.closest('[data-pass-doc]'); if (!box || !cp) return;
    setDone(getDoc(box.dataset.passDoc), cp.id, box.checked);
  });
  // It's a span acting as a button (a real one costs noticeably more across a long book),
  // so Enter and Space are handled here.
  tbody.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-out-st][role="button"]')) { e.preventDefault(); e.target.click(); }
  });
  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-out-st][role="button"]'); if (!btn) return;
    const d = getDoc(btn.dataset.outSt); if (!d) return;
    const statuses = statusNames(S.state.meta);
    const sel = document.createElement('select');
    sel.className = 'select w-auto py-1 px-2 status-select';
    sel.style.setProperty('--tone', toneVar(statusTone(S.state.meta, d.status)));
    sel.setAttribute('aria-label', `Status of ${d.title}`);
    sel.innerHTML = statuses.map(st => `<option ${d.status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')
      + (d.status && !statuses.includes(d.status) ? `<option selected>${esc(d.status)}</option>` : '');
    btn.replaceWith(sel);
    let done = false;
    const back = () => {
      if (done) return; done = true;
      const tpl = document.createElement('template'); tpl.innerHTML = statusButton(getDoc(d.id) || d);
      const nb = tpl.content.firstElementChild;
      if (sel.isConnected) { const hadFocus = document.activeElement === sel; sel.replaceWith(nb); if (hadFocus) nb.focus(); }
    };
    sel.onchange = () => {
      const doc = getDoc(d.id); if (!doc) return;
      doc.status = sel.value; markDoc(doc.id); renderBook(); back();
    };
    sel.onblur = () => setTimeout(back, 0);
    sel.onkeydown = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); back(); } };
    sel.focus();
    try { sel.showPicker?.(); } catch (_) { /* not allowed here; the next tap opens it */ }
  });
}

// The status cell's button: looks like the dropdown it becomes, at half the cost (a page of
// real dropdowns was most of the time the Outliner took to open). The chevron is drawn in
// CSS, which is cheaper than an icon in every row.
function statusButton(d) {
  return `<span role="button" tabindex="0" class="select w-auto py-1 px-2 status-select status-pick"
    style="--tone:${toneVar(statusTone(S.state.meta, d.status))};" data-out-st="${d.id}" aria-haspopup="listbox"
    aria-label="Status: ${esc(d.status || 'none')}. Change status of ${esc(d.title)}">${esc(d.status || '—')}</span>`;
}
