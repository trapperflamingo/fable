// Changing a project's type (novel, poetry, songs) after it was created.
//
// The writing itself never changes: words and lines are both counted from the text, and
// the fields one type shows and another hides stay on every document. What does change:
//
//  - Goals. 60,000 words is not any number of lines, so the new type's defaults are offered
//    and can be edited before switching.
//  - Per-document targets. Cleared, because they were set in the old unit. They're kept in
//    the project's change record, so switching back offers to restore them.
//  - The daily log. It counts in the project's unit, so today's count restarts in the new
//    unit. The day still counts toward the streak, and the heatmap marks it.
//
// The dialog lists exactly which of these apply before anything happens, and one Undo
// reverses the whole switch.
import { CRAFTS, FIELDS, craftOf, isUntitled, untitled } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { S, delta, markDoc, markMeta } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, todayKey } from '../core/utils.js';
import { refreshAll, relabelForCraft } from '../ui/actions.js';
import { closeModal, openModal } from '../ui/modal.js';
import { DEFAULT_FORMAT, FORMATS } from '../core/screenplay.js';

const LENS_NAMES = { adverbs: 'Adverbs', passive: 'Passive Voice', filterWords: 'Filter Words', echoWords: 'Echo Words', watchWords: 'My Words', wikiLinks: 'Wiki-Links' };
const fieldName = (c, k) => (k === 'beatLabel' ? c.beatLabel : FIELDS[k].label);
const list = (items) => items.length <= 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

// The most recent switch away from `type`, whose cleared targets can be offered back.
function lastLeft(type) {
  const changes = S.state.meta.typeChanges || [];
  for (let i = changes.length - 1; i >= 0; i--) if (changes[i].from === type) return changes[i];
  return null;
}

// Everything that would change, in plain words, for the dialog.
function preview(from, to) {
  const docs = S.state.documents.filter(d => !d.deleted && d.type !== 'folder');
  const scenes = docs.filter(d => d.category === 'manuscript');
  const notes = [];

  if (from.unit !== to.unit) notes.push(`Counted in <strong>${to.unit}</strong> instead of ${from.unit}. Your text doesn't change.`);

  const targets = scenes.filter(d => d.target);
  if (targets.length) notes.push(
    `<strong>${targets.length === 1 ? 'The' : `All ${targets.length}`} ${from.docNoun.toLowerCase()} target${targets.length === 1 ? ''
    : 's'}</strong> (set in ${from.unit}) will be cleared. They're remembered, so switching back can restore them.`);

  const hidden = from.fields.filter(k => !to.fields.includes(k) && k !== 'beatLabel' && scenes.some(d => (d[k] || '').trim()));
  if (hidden.length) notes.push(`${list(hidden.map(k =>
    fieldName(from, k)))} ${hidden.length === 1 ? 'is' : 'are'} kept but hidden, and come${hidden.length === 1 ? 's' : ''} back if you switch back.`);
  const shown = to.fields.filter(k => !from.fields.includes(k) && k !== 'beatLabel');
  if (shown.length) notes.push(`New fields: ${list(shown.map(k => fieldName(to, k)))}.`);
  if (from.beatLabel !== to.beatLabel && scenes.some(d => (d.beatLabel || '').trim())) notes.push(`${from.beatLabel} labels stay, shown as <strong>${to.beatLabel}</strong>.`);

  const lenses = S.state.meta.settings.lenses || {};
  const off = from.lenses.filter(k => !to.lenses.includes(k) && lenses[k]);
  if (off.length) notes.push(`${list(off.map(k => LENS_NAMES[k]))} ${off.length === 1 ? 'lens is' : 'lenses are'} not used for ${to.docPlural.toLowerCase()} and will be off.`);

  if (from.reflow && !to.reflow) notes.push('Export will keep every line break exactly as written.');
  if (to.script) notes.push('Each scene opens as screenplay pages. Text already written becomes action lines; scene headings and dialogue in screenplay form are recognised.');
  if (from.script) notes.push('Scripts are kept as plain text, so scene headings and dialogue stay readable, without the page layout.');
  if (!from.reflow && to.reflow && !to.script)
    notes.push('<span class="gold">Export will use Standard Manuscript Format, which joins lines into paragraphs.</span> Line breaks stay '
    + 'as you wrote them in the editor.');

  const today = S.state.writingLog[todayKey()] || 0;
  notes.push(`Your writing history stays. From today it counts ${to.unit}${today
    ? ` (today's ${today.toLocaleString()} ${from.unit} still count toward your streak)` : ''}, and the heatmap marks the change.`);
  return { notes, targets: targets.length };
}

export function openProjectTypeModal() {
  const from = craftOf(S.state.meta.projectType);
  let picked = Object.values(CRAFTS).find(c => c.id !== from.id).id;

  const draw = () => {
    const to = craftOf(picked);
    const back = lastLeft(to.id);
    const restorable = back ? Object.keys(back.cleared || {}).filter(id => S.state.documents.some(d => d.id === id && !d.deleted)).length : 0;
    const p = preview(from, to);
    // Goals: if this type was used before, offer the goals it had; otherwise its defaults.
    const goal = back?.prevGoal || to.goal, daily = back?.prevDaily || to.daily;
    openModal(`<div class="modal-head"><strong>Change Project Type</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted fs-base">“${esc(S.state.meta.title || 'Untitled')}” is currently a <strong class="text-1">${esc(from.short)}</strong>. Change it to:</div>
        <div id="pt-cards" class="flex flex-col gap-2">${Object.values(CRAFTS).filter(c => c.id !== from.id)
          .map(c => `<button class="card craft-card ${c.id === picked ? 'active' : ''} text-left w-full" data-pt="${c.id}"
          aria-pressed="${c.id === picked}">
          <div class="font-bold mb-1">${esc(c.label)}</div><div class="muted fs-sm">${esc(c.blurb)}</div></button>`).join('')}</div>
        ${to.script ? `<div><div class="label-xs mb-1"><label for="pt-format">Format</label></div><select id="pt-format"
          class="select">${Object.values(FORMATS)
          .map(f => `<option value="${f.id}" ${f.id === (S.state.meta.scriptFormat || DEFAULT_FORMAT) ? 'selected'
          : ''}>${esc(f.label)}</option>`).join('')}</select></div>` : ''}
        <div class="grid-2">
          <div><label class="label-xs mb-1" for="pt-goal">Project goal (${esc(to.unit)})</label><input id="pt-goal" class="input mono" inputmode="numeric" value="${goal}" /></div>
          <div><label class="label-xs mb-1" for="pt-daily">Daily goal (${esc(to.unit)})</label><input id="pt-daily" class="input mono" inputmode="numeric" value="${daily}" /></div>
        </div>
        ${restorable ? `<label class="flex items-center gap-2 fs-base"><input id="pt-restore" type="checkbox"
          checked /> Restore ${restorable === 1 ? `the ${esc(to.docNoun.toLowerCase())} target`
          : `the ${restorable} ${esc(to.docNoun.toLowerCase())} targets`} you had when this was a ${esc(to.short)}</label>` : ''}
        <div class="card bg-0 flex flex-col gap-2">
          <div class="label-xs">What changes</div>
          <ul class="pt-notes">${p.notes.map(n => `<li>${n}</li>`).join('')}</ul>
        </div>
        <div class="muted fs-sm">Undo reverses the whole change.</div>
      </div>
      <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="pt-go" class="btn btn-cyan">Change to ${esc(to.label)}</button></div>`);
    $('pt-cards').querySelectorAll('[data-pt]').forEach(el => el.onclick = () => { picked = el.dataset.pt; draw(); });
    $('pt-go').onclick = () => {
      const num = (id, fallback) => { const n = parseInt(($(id).value || '').replace(/\D/g, ''), 10); return n > 0 ? Math.min(n, 9999999) : fallback; };
      const g = num('pt-goal', to.goal), dl = num('pt-daily', to.daily);
      const restore = !!$('pt-restore')?.checked;
      const scriptFormat = $('pt-format')?.value;
      closeModal();
      changeProjectType(to.id, { goal: g, daily: dl, restore, scriptFormat });
    };
  };
  draw();
}

// Applies the switch. Exported for tests; the dialog is the way in.
export function changeProjectType(type, { goal, daily, restore = false, scriptFormat } = {}) {
  const meta = S.state.meta, from = craftOf(meta.projectType), to = craftOf(type);
  if (from.id === to.id) return;
  const day = todayKey();
  const before = {
    type: meta.projectType, title: meta.title, goal: meta.wordGoal, daily: meta.dailyGoal, scriptFormat: meta.scriptFormat,
    changes: (meta.typeChanges || []).map(x => ({ ...x })),
    logToday: S.state.writingLog[day],
    targets: S.state.documents.filter(d => d.target).map(d => [d.id, d.target])
  };
  const back = restore ? lastLeft(to.id) : null;

  const apply = () => {
    const cleared = {};
    S.state.documents.forEach(d => { if (d.target) { cleared[d.id] = d.target; delete d.target; markDoc(d.id); } });
    if (back) Object.entries(back.cleared || {}).forEach(([id, n]) => {
      const d = S.state.documents.find(x => x.id === id && !x.deleted);
      if (d) { d.target = n; markDoc(id); }
    });
    meta.typeChanges = [...before.changes, {
      date: day, from: from.id, to: to.id,
      prevGoal: before.goal, prevDaily: before.daily, cleared,
      dayBefore: before.logToday || 0
    }];
    meta.projectType = to.id;
    if (isUntitled(before.title)) meta.title = untitled(to.id);
    if (to.script) meta.scriptFormat = FORMATS[scriptFormat] ? scriptFormat : (meta.scriptFormat || DEFAULT_FORMAT);
    meta.wordGoal = goal || to.goal;
    meta.dailyGoal = daily || to.daily;
    // Today restarts in the new unit; dayBefore keeps the day in the streak.
    S.state.writingLog[day] = 0; delta.dirtyLogDates.add(day);
    markMeta(); relabelForCraft(); refreshAll();
  };
  const revert = () => {
    S.state.documents.forEach(d => { if (d.target) { delete d.target; markDoc(d.id); } });
    before.targets.forEach(([id, n]) => { const d = S.state.documents.find(x => x.id === id); if (d) { d.target = n; markDoc(id); } });
    if (isUntitled(meta.title)) meta.title = before.title;
    meta.projectType = before.type; meta.wordGoal = before.goal; meta.dailyGoal = before.daily;
    if (before.scriptFormat) meta.scriptFormat = before.scriptFormat; else delete meta.scriptFormat;
    meta.typeChanges = before.changes;
    if (before.logToday == null) delete S.state.writingLog[day]; else S.state.writingLog[day] = before.logToday;
    delta.dirtyLogDates.add(day);
    markMeta(); relabelForCraft(); refreshAll();
  };
  apply();
  UndoStack.push({ label: `change to ${to.short}`, undo: revert, redo: apply });
  toast(`Changed to ${to.label}`, 'Undo', () => UndoStack.undo());
}
