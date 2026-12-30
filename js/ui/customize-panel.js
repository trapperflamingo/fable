// Customize: everything a writer can set up for themselves, in four groups.
//   This project — statuses, labels, fields and Book sections (js/core/customize.js).
//     They belong to the open project and travel with its backups and .fable files.
//   Writing — text, lens words and goals. Each applies to all projects unless this
//     project is given its own (js/core/prefs.js, "scoped" settings).
//   Library — templates and export presets, kept for all projects or for this one.
//   This device — layout and controls, and the settings file.
// The groups after the first live in js/ui/cz/. Changes apply as they're made. Anything that touches
// documents (renaming or deleting a status, deleting a label, field or section, resetting)
// goes through withUndo, which records the definitions and the affected document values
// before and after, so one Undo puts it all back exactly.
import {
  DEFAULT_STATUSES, FIELD_SCOPES, FIELD_TYPES, FONTS, SECTION_ICONS, TONES, TONE_NAMES, TYPE_DEFAULTS, TYPE_LIMITS,
  customFieldsOf, labelsOf, noteSections, sectionsOf, statusesOf, toneVar
} from '../core/customize.js';
import { scopedValue, setScopedValue } from '../core/prefs.js';
import { bindScope, scopeBar } from './cz/common.js';
import { bindExporting, exportingHtml, resetExportingUi } from './cz/exporting.js';
import { bindGoals, goalsHtml } from './cz/goals.js';
import { bindLayout, layoutHtml, resetLayoutUi } from './cz/layout.js';
import { bindSettingsFile, resetSettingsFileUi, settingsFileHtml } from './cz/settings-file.js';
import { bindLenses, lensesHtml } from './cz/lenses.js';
import { bindTemplates, resetTemplatesUi, templatesHtml } from './cz/templates.js';
import { craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { S, markDoc, markMeta } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { applyTypography, refreshAll, setTypography } from './actions.js';
import { icon } from './icons.js';
import { openModal } from './modal.js';

const GROUPS = [
  ['This project', [['statuses', 'Statuses & Labels'], ['fields', 'Fields'], ['sections', 'Sections']]],
  ['Writing', [['text', 'Text'], ['lenses', 'Lenses'], ['goals', 'Goals']]],
  ['Library', [['templates', 'Templates'], ['export', 'Export']]],
  ['This device', [['layout', 'Layout & Controls'], ['backup', 'Settings File']]]
];
const TABS = GROUPS.flatMap(([, tabs]) => tabs);
let tab = 'statuses';
let pendingDelete = null; // { kind, key } while a delete waits for a choice

const docs = () => S.state.documents.filter(d => !d.deleted);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- undo ---------- */
function capture() {
  const m = S.state.meta;
  return {
    meta: JSON.parse(JSON.stringify({ statuses: m.statuses, labels: m.labels, customFields: m.customFields, sections: m.sections, collections: m.smartCollections })),
    docs: S.state.documents.map(d => [d.id, { status: d.status, label: d.label, cf: d.cf ? { ...d.cf } : undefined, category: d.category }])
  };
}
function restore(snap) {
  const m = S.state.meta;
  ['statuses', 'labels', 'customFields', 'sections'].forEach(k => { if (snap.meta[k] === undefined) delete m[k]; else m[k] = JSON.parse(JSON.stringify(snap.meta[k])); });
  m.smartCollections = JSON.parse(JSON.stringify(snap.meta.collections || []));
  const byId = new Map(snap.docs);
  S.state.documents.forEach(d => {
    const v = byId.get(d.id); if (!v) return;
    const changed = d.status !== v.status || d.label !== v.label || d.category !== v.category || JSON.stringify(d.cf) !== JSON.stringify(v.cf);
    if (!changed) return;
    d.status = v.status; d.category = v.category;
    if (v.label) d.label = v.label; else delete d.label;
    if (v.cf) d.cf = { ...v.cf }; else delete d.cf;
    markDoc(d.id);
  });
  markMeta(); refreshAll(); redraw();
}
function withUndo(label, mutate) {
  const before = capture();
  mutate();
  const after = capture();
  // Record the step before redrawing, so a display problem can never lose the writer's Undo.
  UndoStack.push({ label, undo: () => restore(before), redo: () => restore(after) });
  markMeta(); refreshAll(); redraw();
}

/* ---------- small pieces ---------- */
const toneSelect = (attr, value) =>
  `<span class="tone-dot" style="--tone:${toneVar(value)};"></span><select class="select tone-select" ${attr}
  aria-label="Colour">${TONES.map(t => `<option value="${t}" ${t === value ? 'selected' : ''}>${TONE_NAMES[t]}</option>`).join('')}</select>`;
const moveBtns = (attr, i, n) =>
  `<span class="cz-move"><button class="touch-move-btn" ${attr}="${i}" data-dir="-1"
  aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="touch-move-btn" ${attr}="${i}" data-dir="1"
  aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>↓</button></span>`;
const swap = (list, i, dir) => { const j = i + dir; if (j < 0 || j >= list.length) return list; const out = [...list]; [out[i], out[j]] = [out[j], out[i]]; return out; };

/* ---------- Statuses & Labels ---------- */
function statusesHtml() {
  const list = statusesOf(S.state.meta), noun = craftOf(S.state.meta.projectType);
  const count = (name) => docs().filter(d => d.status === name).length;
  const labels = labelsOf(S.state.meta), lcount = (id) => docs().filter(d => d.label === id).length;
  const delRow = (kind, key, uses, others) => pendingDelete?.kind === kind && pendingDelete.key === key ? `<div class="cz-confirm">
      ${kind === 'status' && uses ? `<span>${esc(plural(uses, 'document uses', 'documents use'))} it. Move ${uses === 1 ? 'it' : 'them'} to</span>
        <select class="select" id="cz-move-to">${others.map(o => `<option>${esc(o)}</option>`).join('')}</select>`
          : `<span>${uses ? `Remove it from ${esc(plural(uses, 'document', 'documents'))}?` : 'Delete it?'}</span>`}
      <button class="btn danger" data-confirm-del="1">Delete</button><button class="btn btn-surface" data-cancel-del="1">Keep</button></div>` : '';
  return `<section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Statuses</div>
        <div class="cz-hint">How far along a document is. The first one means not started yet. Renaming one renames it on every document.</div></div>
        <button class="btn btn-cyan btn-sm" id="cz-add-status">+ Status</button></div>
      <div class="cz-list">${list.map((st, i) => `<div class="cz-row">
          ${moveBtns('data-st-move', i, list.length)}
          ${toneSelect(`data-st-tone="${i}"`, st.tone)}
          <input class="input cz-name" data-st-name="${i}" value="${esc(st.name)}" maxlength="40" aria-label="Status name" />
          <span class="cz-count mono">${count(st.name)}</span>
          <button class="del-btn cz-del" data-st-del="${i}" aria-label="Delete ${esc(st.name)}" ${list.length < 2 ? 'disabled title="A project needs at least one status"' : ''}>✕</button>
        </div>${delRow('status', st.name, count(st.name), list.filter(x => x.name !== st.name).map(x => x.name))}`).join('')}</div>
      <button class="btn btn-surface btn-sm" id="cz-reset-status">Reset statuses to default</button>
    </section>
    <section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Labels</div>
        <div class="cz-hint">A second coloured marker, separate from status, such as “Needs research” or “Cut candidate”. One per
        document.</div></div>
        <button class="btn btn-cyan btn-sm" id="cz-add-label">+ Label</button></div>
      <div class="cz-list">${labels.length ? labels.map((l, i) => `<div class="cz-row">
          ${moveBtns('data-lb-move', i, labels.length)}
          ${toneSelect(`data-lb-tone="${i}"`, l.tone)}
          <input class="input cz-name" data-lb-name="${i}" value="${esc(l.name)}" maxlength="40" aria-label="Label name" />
          <span class="cz-count mono">${lcount(l.id)}</span>
          <button class="del-btn cz-del" data-lb-del="${i}" aria-label="Delete ${esc(l.name)}">✕</button>
        </div>${delRow('label', l.id, lcount(l.id), [])}`).join('') : `<div class="muted fs-sm">No labels yet. ${esc(noun.docPlural)} can carry one once you add some.</div>`}</div>
    </section>`;
}

function bindStatuses(body) {
  const meta = S.state.meta;
  const list = () => statusesOf(meta).map(x => ({ ...x }));
  $('cz-add-status').onclick = () => {
    const names = new Set(list().map(x => x.name.toLowerCase()));
    let n = 'New Status', k = 2; while (names.has(n.toLowerCase())) n = `New Status ${k++}`;
    meta.statuses = [...list(), { name: n, tone: 'slate' }]; markMeta(); redraw(`[data-st-name="${meta.statuses.length - 1}"]`);
  };
  body.querySelectorAll('[data-st-tone]').forEach(sel => sel.onchange = () => { const l = list(); l[+sel.dataset.stTone].tone = sel.value; meta.statuses = l; markMeta(); refreshAll(); redraw(); });
  body.querySelectorAll('[data-st-move]').forEach(b => b.onclick = () => { meta.statuses = swap(list(), +b.dataset.stMove, +b.dataset.dir); markMeta(); refreshAll(); redraw(); });
  body.querySelectorAll('[data-st-name]').forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.stName, l = list(), old = l[i].name, next = inp.value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!next || next === old) { inp.value = old; return; }
    if (l.some((x, j) => j !== i && x.name.toLowerCase() === next.toLowerCase())) { toast(`There's already a status called “${next}”`); inp.value = old; return; }
    withUndo(`rename status “${old}”`, () => {
      l[i].name = next; meta.statuses = l;
      docs().forEach(d => { if (d.status === old) { d.status = next; markDoc(d.id); } });
      meta.smartCollections.forEach(c => { if (c.status === old) c.status = next; });
    });
  });
  body.querySelectorAll('[data-st-del]').forEach(b => b.onclick = () => { pendingDelete = { kind: 'status', key: list()[+b.dataset.stDel].name }; redraw(); });
  $('cz-reset-status').onclick = () => withUndo('reset statuses', () => {
    const names = DEFAULT_STATUSES.map(x => x.name);
    delete meta.statuses;
    docs().forEach(d => { if (d.status && !names.includes(d.status)) { d.status = names[0]; markDoc(d.id); } });
    meta.smartCollections.forEach(c => { if (c.status && !names.includes(c.status)) c.status = ''; });
    toast('Statuses reset. Any document on a removed status is now at the first one.', 'Undo', () => UndoStack.undo());
  });

  const labels = () => labelsOf(meta).map(x => ({ ...x }));
  $('cz-add-label').onclick = () => {
    const names = new Set(labels().map(x => x.name.toLowerCase()));
    let n = 'New Label', k = 2; while (names.has(n.toLowerCase())) n = `New Label ${k++}`;
    meta.labels = [...labels(), { id: uid('lb'), name: n, tone: TONES[labels().length % TONES.length] }]; markMeta(); redraw(`[data-lb-name="${meta.labels.length - 1}"]`);
  };
  body.querySelectorAll('[data-lb-tone]').forEach(sel => sel.onchange = () => { const l = labels(); l[+sel.dataset.lbTone].tone = sel.value; meta.labels = l; markMeta(); refreshAll(); redraw(); });
  body.querySelectorAll('[data-lb-move]').forEach(b => b.onclick = () => { meta.labels = swap(labels(), +b.dataset.lbMove, +b.dataset.dir); markMeta(); redraw(); });
  body.querySelectorAll('[data-lb-name]').forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.lbName, l = labels(), next = inp.value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!next) { inp.value = l[i].name; return; }
    if (l.some((x, j) => j !== i && x.name.toLowerCase() === next.toLowerCase())) { toast(`There's already a label called “${next}”`); inp.value = l[i].name; return; }
    l[i].name = next; meta.labels = l; markMeta(); refreshAll();
  });
  body.querySelectorAll('[data-lb-del]').forEach(b => b.onclick = () => { pendingDelete = { kind: 'label', key: labels()[+b.dataset.lbDel].id }; redraw(); });

  const confirm = body.querySelector('[data-confirm-del]');
  if (confirm) confirm.onclick = () => {
    const pd = pendingDelete; pendingDelete = null;
    if (pd.kind === 'status') {
      const to = $('cz-move-to')?.value || list().find(x => x.name !== pd.key)?.name;
      withUndo(`delete status “${pd.key}”`, () => {
        meta.statuses = list().filter(x => x.name !== pd.key);
        docs().forEach(d => { if (d.status === pd.key) { d.status = to; markDoc(d.id); } });
        meta.smartCollections.forEach(c => { if (c.status === pd.key) c.status = ''; });
      });
    } else {
      const name = labels().find(x => x.id === pd.key)?.name;
      withUndo(`delete label “${name}”`, () => {
        meta.labels = labels().filter(x => x.id !== pd.key);
        docs().forEach(d => { if (d.label === pd.key) { delete d.label; markDoc(d.id); } });
        meta.smartCollections.forEach(c => { if (c.label === pd.key) delete c.label; });
      });
    }
    toast('Deleted', 'Undo', () => UndoStack.undo());
  };
  const cancel = body.querySelector('[data-cancel-del]');
  if (cancel) cancel.onclick = () => { pendingDelete = null; redraw(); };
}

/* ---------- Fields ---------- */
function fieldsHtml() {
  const list = customFieldsOf(S.state.meta), c = craftOf(S.state.meta.projectType);
  const used = (id) => docs().filter(d => d.cf?.[id]).length;
  return `<section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Your fields</div>
        <div class="cz-hint">Extra fields in the Inspector, beside the ones every ${esc(c.label.toLowerCase())} project has. Fields shown
        on ${c.docPlural.toLowerCase()} also appear as Outliner columns and can filter smart collections.</div></div>
        <button class="btn btn-cyan btn-sm" id="cz-add-field">+ Field</button></div>
      <div class="cz-list">${list.length ? list.map((f, i) => `<div class="cz-field">
          <div class="cz-row">
            ${moveBtns('data-f-move', i, list.length)}
            <input class="input cz-name" data-f-name="${i}" value="${esc(f.name)}" maxlength="40" aria-label="Field name" />
            <select class="select cz-small" data-f-type="${i}" aria-label="Kind of field">${Object.entries(FIELD_TYPES)
              .map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <select class="select cz-small" data-f-scope="${i}" aria-label="Shown on">${Object.entries(FIELD_SCOPES)
              .map(([k, v]) => `<option value="${k}" ${f.scope === k ? 'selected' : ''}>${k === 'manuscript' ? c.section : v}</option>`)
              .join('')}</select>
            <button class="del-btn cz-del" data-f-del="${i}" aria-label="Delete ${esc(f.name)}">✕</button>
          </div>
          ${f.type === 'choice' ? `<input class="input cz-options" data-f-opts="${i}" value="${esc(f.options.join(', '))}"
            placeholder="Choices, separated by commas: Spring, Summer, Autumn, Winter" />` : ''}
          ${pendingDelete?.kind === 'field' && pendingDelete.key === f.id
            ? `<div class="cz-confirm"><span>${used(f.id)
            ? `Its values on ${esc(plural(used(f.id), 'document', 'documents'))} will be removed.`
            : 'Delete it?'}</span><button class="btn danger" data-confirm-del="1">Delete</button><button class="btn btn-surface"
            data-cancel-del="1">Keep</button></div>` : ''}
        </div>`).join('') : '<div class="muted fs-sm">No fields of your own yet. Try “Season”, “Tension (1–5)” or “Draft owner”.</div>'}</div>
    </section>`;
}

function bindFields(body) {
  const meta = S.state.meta;
  const list = () => customFieldsOf(meta).map(x => ({ ...x, options: [...(x.options || [])] }));
  const save = (l) => { meta.customFields = l; markMeta(); refreshAll(); };
  $('cz-add-field').onclick = () => {
    save([...list(), { id: uid('cf'), name: 'New Field', type: 'text', scope: 'manuscript', options: [] }]);
    redraw(`[data-f-name="${meta.customFields.length - 1}"]`);
  };
  body.querySelectorAll('[data-f-name]').forEach(inp => inp.onchange = () => {
    const l = list(), v = inp.value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!v) { inp.value = l[+inp.dataset.fName].name; return; }
    l[+inp.dataset.fName].name = v;
    save(l);
  });
  body.querySelectorAll('[data-f-type]').forEach(sel => sel.onchange = () => { const l = list(); l[+sel.dataset.fType].type = sel.value; save(l); redraw(); });
  body.querySelectorAll('[data-f-scope]').forEach(sel => sel.onchange = () => { const l = list(); l[+sel.dataset.fScope].scope = sel.value; save(l); });
  body.querySelectorAll('[data-f-move]').forEach(b => b.onclick = () => { save(swap(list(), +b.dataset.fMove, +b.dataset.dir)); redraw(); });
  body.querySelectorAll('[data-f-opts]').forEach(inp => inp.onchange = () => {
    const l = list(); l[+inp.dataset.fOpts].options = [...new Set(inp.value.split(',').map(o => o.replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 30); save(l); redraw();
  });
  body.querySelectorAll('[data-f-del]').forEach(b => b.onclick = () => { pendingDelete = { kind: 'field', key: list()[+b.dataset.fDel].id }; redraw(); });
  const confirm = body.querySelector('[data-confirm-del]');
  if (confirm) confirm.onclick = () => {
    const id = pendingDelete.key, name = list().find(f => f.id === id)?.name; pendingDelete = null;
    withUndo(`delete field “${name}”`, () => {
      meta.customFields = list().filter(f => f.id !== id);
      docs().forEach(d => { if (d.cf?.[id] != null) { delete d.cf[id]; if (!Object.keys(d.cf).length) delete d.cf; markDoc(d.id); } });
      meta.smartCollections.forEach(c => { if (c.fieldId === id) { delete c.fieldId; delete c.fieldValue; } });
    });
    toast('Field deleted', 'Undo', () => UndoStack.undo());
  };
  const cancel = body.querySelector('[data-cancel-del]');
  if (cancel) cancel.onclick = () => { pendingDelete = null; redraw(); };
}

/* ---------- Sections ---------- */
function sectionsHtml() {
  const list = noteSections(S.state.meta);
  const count = (key) => docs().filter(d => d.category === key && d.type !== 'folder').length;
  return `<section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Sections</div>
        <div class="cz-hint">Where notes live in ${craftOf(S.state.meta.projectType).thePane}. Anything in a section can be linked with
        [[double brackets]]; tick “Track” to follow it in Who Appears Where.</div></div>
        <button class="btn btn-cyan btn-sm" id="cz-add-sec">+ Section</button></div>
      <div class="cz-list">${list.map((sec, i) => `<div class="cz-field">
          <div class="cz-row">
            ${moveBtns('data-s-move', i, list.length)}
            <span class="cz-icon">${icon(sec.icon)}</span>
            <select class="select cz-small" data-s-icon="${i}"
              aria-label="Icon">${SECTION_ICONS.map(ic =>
              `<option value="${ic}" ${sec.icon === ic ? 'selected' : ''}>${ic[0].toUpperCase() + ic.slice(1)}</option>`).join('')}</select>
            <input class="input cz-name" data-s-label="${i}" value="${esc(sec.label)}" maxlength="40" aria-label="Section name" />
            <span class="cz-count mono">${count(sec.key)}</span>
            ${sec.builtin ? '<span class="cz-del"></span>' : `<button class="del-btn cz-del" data-s-del="${i}" aria-label="Delete ${esc(sec.label)}">✕</button>`}
          </div>
          <div class="cz-row cz-sub">
            <label class="cz-inline">One item is called <input class="input cz-item" data-s-item="${i}" value="${esc(sec.item)}" maxlength="40" aria-label="Name for one item" /></label>
            <label class="cz-inline"><input type="checkbox" data-s-presence="${i}" ${sec.presence ? 'checked' : ''} /> Track in Who Appears Where</label>
          </div>
          ${pendingDelete?.kind === 'section' && pendingDelete.key === sec.key
            ? `<div class="cz-confirm"><span>${count(sec.key)
            ? `Its ${esc(plural(count(sec.key), 'note moves', 'notes move'))} to Research.`
            : 'Delete this empty section?'}</span><button class="btn danger"
            data-confirm-del="1">Delete</button><button class="btn btn-surface" data-cancel-del="1">Keep</button></div>` : ''}
        </div>`).join('')}</div>
    </section>`;
}

function bindSections(body) {
  const meta = S.state.meta;
  const full = () => sectionsOf(meta).map(({ builtin, ...x }) => ({ ...x }));
  const notes = () => full().filter(s => s.key !== 'manuscript');
  const save = (noteList) => { meta.sections = [full().find(s => s.key === 'manuscript'), ...noteList]; markMeta(); refreshAll(); };
  $('cz-add-sec').onclick = () => {
    const key = `sec-${Date.now().toString(36)}`;
    save([...notes(), { key, label: 'New Section', item: 'Note', icon: 'flag', presence: true }]); redraw(`[data-s-label="${notes().length - 1}"]`);
  };
  body.querySelectorAll('[data-s-icon]').forEach(sel => sel.onchange = () => { const l = notes(); l[+sel.dataset.sIcon].icon = sel.value; save(l); redraw(); });
  body.querySelectorAll('[data-s-label]').forEach(inp => inp.onchange = () => {
    const l = notes(), v = inp.value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!v) { inp.value = l[+inp.dataset.sLabel].label; return; }
    l[+inp.dataset.sLabel].label = v;
    save(l);
  });
  body.querySelectorAll('[data-s-item]').forEach(inp => inp.onchange = () => {
    const l = notes(), v = inp.value.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!v) { inp.value = l[+inp.dataset.sItem].item; return; }
    l[+inp.dataset.sItem].item = v;
    save(l);
  });
  body.querySelectorAll('[data-s-presence]').forEach(cb => cb.onchange = () => { const l = notes(); l[+cb.dataset.sPresence].presence = cb.checked; save(l); });
  body.querySelectorAll('[data-s-move]').forEach(b => b.onclick = () => { save(swap(notes(), +b.dataset.sMove, +b.dataset.dir)); redraw(); });
  body.querySelectorAll('[data-s-del]').forEach(b => b.onclick = () => { pendingDelete = { kind: 'section', key: notes()[+b.dataset.sDel].key }; redraw(); });
  const confirm = body.querySelector('[data-confirm-del]');
  if (confirm) confirm.onclick = () => {
    const key = pendingDelete.key, name = notes().find(s => s.key === key)?.label; pendingDelete = null;
    withUndo(`delete section “${name}”`, () => {
      meta.sections = full().filter(s => s.key !== key);
      S.state.documents.forEach(d => { if (d.category === key) { d.category = 'research'; markDoc(d.id); } });
    });
    toast(`Deleted “${name}”`, 'Undo', () => UndoStack.undo());
  };
  const cancel = body.querySelector('[data-cancel-del]');
  if (cancel) cancel.onclick = () => { pendingDelete = null; redraw(); };
}

/* ---------- Text ---------- */
const SAMPLE = 'The last ferry had gone by the time she reached the pier, so she sat on her suitcase and watched its lights grow small. '
  + 'Somewhere behind her a radio was playing a song she almost knew.';
const SAMPLE2 = '“There’s always tomorrow’s,” said the man coiling rope, as if tomorrow were a place nearby.';

function textHtml() {
  const t = scopedValue(S.state.meta, 'typography');
  const chars = Math.round(t.measure * 2.05);
  const slider = (key, label, [min, max], step, value, shown) =>
    `<label class="cz-slider"><span class="cz-slider-head"><span>${label}</span><span class="mono cyan" id="cz-v-${key}">${shown}</span></span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-type-key="${key}" aria-label="${label}" /></label>`;
  // The preview stays pinned at the top while the controls scroll beneath it.
  return `<div class="cz-preview-wrap"><div class="cz-preview" id="cz-preview"><p>${esc(SAMPLE)}</p><p>${esc(SAMPLE2)}</p></div></div>
    ${scopeBar('typography')}
    <section class="cz-sec">
      <div class="cz-title">Font</div>
      <div class="cz-fonts">${Object.entries(FONTS)
        .map(([k, f]) => `<button class="cz-font${t.font === k ? ' active' : ''}" data-font="${k}" aria-pressed="${t.font === k}"
        style="font-family:${f.stack};"><span class="cz-font-name">${esc(f.name)}</span><span class="cz-font-sample">The rain kept
        on.</span></button>`).join('')}</div>
      <div class="cz-hint">Fable uses fonts already on your device, so it works offline. Where a font isn’t installed, the closest one is used.</div>
    </section>
    <section class="cz-sec cz-sliders">
      ${slider('sizePx', 'Text size', TYPE_LIMITS.sizePx, 1, t.sizePx, `${t.sizePx}px`)}
      ${slider('measure', 'Line width', TYPE_LIMITS.measure, 1, t.measure, `≈${chars} characters`)}
      ${slider('lineHeight', 'Line spacing', TYPE_LIMITS.lineHeight, 0.02, t.lineHeight, t.lineHeight.toFixed(2))}
    </section>
    <section class="cz-sec">
      <div class="cz-title">Paragraphs in Read Through and Preview</div>
      <div class="seg" role="radiogroup"
        aria-label="Paragraph style">${[['spaced', 'Space between'],
        ['indented', 'Indented, like a book']].map(([v, l]) =>
        `<button class="seg-btn${t.paraStyle === v ? ' active' : ''}" role="radio" aria-checked="${t.paraStyle === v}"
        data-para="${v}">${l}</button>`).join('')}</div>
      <div class="cz-hint">The editor always shows the blank lines you type between paragraphs.</div>
    </section>
    <div class="flex wrap gap-2">
      <button class="btn btn-surface btn-sm" id="cz-type-reset">Reset text to default</button>
    </div>`;
}

function paintPreview() {
  const t = scopedValue(S.state.meta, 'typography'), el = $('cz-preview'); if (!el) return;
  Object.assign(el.style, { fontFamily: FONTS[t.font].stack, fontSize: `${t.sizePx}px`, lineHeight: String(t.lineHeight), maxWidth: `${t.measure * t.sizePx}px` });
  el.classList.toggle('indented', t.paraStyle === 'indented');
}

function bindText(body) {
  paintPreview();
  body.querySelectorAll('[data-font]').forEach(b => b.onclick = () => {
    setTypography({ font: b.dataset.font });
    body.querySelectorAll('[data-font]').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    paintPreview();
  });
  body.querySelectorAll('[data-type-key]').forEach(r => r.oninput = () => {
    const k = r.dataset.typeKey, v = +r.value;
    setTypography({ [k]: v });
    $(`cz-v-${k}`).textContent = k === 'sizePx' ? `${v}px` : k === 'measure' ? `≈${Math.round(v * 2.05)} characters` : v.toFixed(2);
    paintPreview();
  });
  body.querySelectorAll('[data-para]').forEach(b => b.onclick = () => { setTypography({ paraStyle: b.dataset.para }); redraw(); });
  bindScope(body, 'typography', () => { applyTypography(); redraw(); });
  $('cz-type-reset').onclick = () => {
    if (!setScopedValue(S.state.meta, 'typography', { ...TYPE_DEFAULTS })) toast('Couldn’t save: this device’s storage is full');
    markMeta(); applyTypography(); redraw();
  };
}

/* ---------- panel ---------- */
let open = false;
function redraw(focusSel) {
  if (!open || $('modal-bg').classList.contains('hidden') || !$('cz-body')) { open = false; return; }
  draw(focusSel);
}

const VIEWS = {
  statuses: [() => statusesHtml(), bindStatuses], fields: [() => fieldsHtml(), bindFields], sections: [() => sectionsHtml(), bindSections],
  text: [() => textHtml(), bindText], lenses: [lensesHtml, bindLenses], goals: [goalsHtml, bindGoals], templates: [templatesHtml, bindTemplates], export: [exportingHtml, bindExporting],
  layout: [layoutHtml, bindLayout], backup: [settingsFileHtml, bindSettingsFile]
};
// One line under each tab saying where its settings are kept.
function footFor(t) {
  const group = GROUPS.find(([, tabs]) => tabs.some(([k]) => k === t))?.[0];
  if (group === 'This project') return `These belong to “${esc(S.state.meta.title || 'this project')}” and travel with its backups and files.`;
  if (group === 'Library') return 'Items marked “This project” travel with its files. The rest stay on this device for all your projects.';
  if (group === 'This device') return 'These apply to every project on this device. Use the settings file to take them to another device.';
  return '';
}

function draw(focusSel) {
  const scroll = $('cz-body')?.scrollTop || 0;
  const [html, bind] = VIEWS[tab];
  const foot = footFor(tab);
  openModal(`<div class="modal-head"><strong class="flex items-center gap-2">${icon('sliders')} Customize</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="cz-shell">
        <nav class="cz-nav" aria-label="Customize sections">${GROUPS.map(([g, tabs]) => `<div class="cz-nav-group"><div class="cz-nav-head">${esc(g)}</div>
          ${tabs.map(([k, l]) => `<button class="cz-tab${tab === k ? ' active' : ''}" aria-current="${tab === k ? 'page' : 'false'}"
            data-cz-tab="${k}">${esc(l)}</button>`).join('')}</div>`).join('')}</nav>
        <div class="modal-body cz-body" id="cz-body">${html()}
          ${foot ? `<div class="cz-hint cz-foot">${foot}</div>` : ''}
        </div>
      </div>`, { large: true, onClose: () => { open = false; pendingDelete = null; resetTemplatesUi(); resetExportingUi(); resetLayoutUi(); resetSettingsFileUi(); } });
  open = true;
  const body = $('cz-body');
  body.scrollTop = scroll;
  $('modal-bg').querySelectorAll('[data-cz-tab]').forEach(b => b.onclick = () => {
    if (tab === b.dataset.czTab) return;
    tab = b.dataset.czTab; pendingDelete = null; resetTemplatesUi(); resetExportingUi(); resetLayoutUi(); resetSettingsFileUi(); draw(); $('cz-body').scrollTop = 0;
    // On a phone the menu scrolls sideways; keep the chosen tab in view.
    $('modal-bg').querySelector('.cz-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  bind(body, { redraw });
  if (focusSel) { const el = body.querySelector(focusSel); if (el) { el.focus(); el.select?.(); } }
}

export function openCustomize(which) {
  if (which && TABS.some(([k]) => k === which)) tab = which;
  pendingDelete = null;
  draw();
}
