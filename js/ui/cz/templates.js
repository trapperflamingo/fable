// Customize › Templates: scene templates, the writer's own beat sheets, and project
// templates. Deleting any of them can be undone from the message that follows.
import { CRAFTS, craftOf, isUntitled } from '../../core/craft.js';
import { sectionOf } from '../../core/customize.js';
import { $, toast } from '../../core/dom.js';
import { addLibraryItem, cleanBeatSheet, libraryItems, prefs, projectLibrary, removeLibraryItem, savePrefs, updateLibraryItem } from '../../core/prefs.js';
import { S, getActiveDoc, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { beatsFromOutline, beatsToText, openNewFromTemplateModal, openSaveTemplateModal, parseBeats, saveProjectTemplate } from '../templates-ui.js';
import { homeTag, plural, seg } from './common.js';

let editing = null;   // beat sheet being edited: { id|null, name, desc, craft, text, home }
let projForm = false; // the "save this project" form is open

function removeWithUndo(kind, item, ctx, what) {
  const home = item.home;
  const where = home === 'project' ? S.state.meta.library[kind] : prefs().library[kind];
  const index = where.findIndex(x => x.id === item.id);
  const res = removeLibraryItem(S.state.meta, kind, item.id); if (!res) return;
  if (home === 'project') markMeta();
  ctx.redraw();
  const { home: _h, ...clean } = item;
  toast(`Deleted ${what} “${item.name}”`, 'Undo', () => {
    const list = home === 'project' ? projectLibrary(S.state.meta)[kind] : prefs().library[kind];
    list.splice(Math.max(0, Math.min(index, list.length)), 0, clean);
    if (home === 'project') markMeta(); else savePrefs();
    ctx.redraw();
  });
}

export function templatesHtml() {
  const meta = S.state.meta, craft = craftOf(meta.projectType);
  const scenes = libraryItems(meta, 'sceneTemplates');
  const sheets = libraryItems(meta, 'beatSheets');
  const projs = prefs().library.projectTemplates;
  const active = getActiveDoc();
  const sheetRow = (b) => `<div class="cz-row cz-tpl-row">
      <span class="cz-tpl-main"><strong>${esc(b.name)}</strong><span class="cz-hint">${esc(craftOf(b.craft)
        .label)} · ${plural(b.beats.length, 'beat', 'beats')}${b.desc ? ` · ${esc(b.desc)}` : ''}</span></span>
      ${homeTag(b.home)}
      <button class="btn btn-surface btn-sm" data-bs-edit="${esc(b.id)}">Edit</button>
      <button class="del-btn cz-del" data-bs-del="${esc(b.id)}" aria-label="Delete ${esc(b.name)}">✕</button>
    </div>`;
  const editor = editing ? `<div class="cz-field cz-editor">
      <div class="grid-2">
        <label class="flex flex-col gap-1"><span class="label-xs">Name</span><input id="bs-name" class="input" maxlength="60"
          value="${esc(editing.name)}" placeholder="e.g. Cozy Mystery in 24 Beats" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">For</span><select id="bs-craft" class="select">${Object.values(CRAFTS)
          .map(c => `<option value="${c.id}" ${editing.craft === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
      </div>
      <label class="flex flex-col gap-1"><span class="label-xs">Description</span><input id="bs-desc" class="input" maxlength="160"
        value="${esc(editing.desc)}" placeholder="One line on what it’s for" /></label>
      <label class="flex flex-col gap-1"><span class="label-xs">Beats, one per line: Name — what happens</span>
        <textarea id="bs-beats" class="textarea mono cz-beats" rows="9"
          placeholder="The Body — Open on the crime, or the moment before it.\nThe Sleuth Engages — Why this case, why now?">${esc(
          editing.text)}</textarea></label>
      <div class="flex wrap gap-2 items-center">
        <button class="btn btn-surface btn-sm" id="bs-outline">Fill from this project’s outline</button>
        ${editing.id ? '' : `<span class="cz-hint">Keep it for</span>${seg('Keep it for', editing.home, [['all', 'All my projects'], ['project', 'Just this project']], 'data-bs-home')}`}
      </div>
      <div class="flex gap-2 justify-end"><button class="btn btn-surface" id="bs-cancel">Cancel</button><button class="btn btn-pink"
        id="bs-save">${editing.id ? 'Save Changes' : 'Add Beat Sheet'}</button></div>
    </div>` : '';
  return `<section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Scene and note templates</div>
        <div class="cz-hint">Start a document with a title, synopsis, starting text, tags and beat already in place, such as a chapter
        opener with its prompts.</div></div></div>
      <div class="flex wrap gap-2">
        <button class="btn btn-cyan btn-sm"
          id="tp-save" ${active && active.type !== 'folder' ? '' : 'disabled'}>Save
          “${esc((active?.title || 'the open document').slice(0, 40))}” as a template</button>
        <button class="btn btn-surface btn-sm" id="tp-new" ${scenes.length ? '' : 'disabled'}>New from a template…</button>
      </div>
      <div class="cz-list">${scenes.length ? scenes.map(t => `<div class="cz-row cz-tpl-row">
          <input class="input cz-name" data-st-tname="${esc(t.id)}" value="${esc(t.name)}" maxlength="60" aria-label="Template name" />
          <span class="cz-hint cz-where">${esc(sectionOf(meta, t.category)?.label || 'Research')}</span>
          ${homeTag(t.home)}
          <button class="del-btn cz-del" data-st-tdel="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">✕</button>
        </div>`).join('') : '<div class="muted fs-sm">None yet.</div>'}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Your beat sheets</div>
        <div class="cz-hint">Your own structures, offered in Story Beat Templates (✦) beside the built-in ones for the same kind of
        project.</div></div>
        ${editing ? '' : '<button class="btn btn-cyan btn-sm" id="bs-add">+ Beat Sheet</button>'}</div>
      ${editor}
      <div class="cz-list">${sheets.length ? sheets.map(sheetRow).join('') : (editing ? '' : '<div class="muted fs-sm">None yet.</div>')}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Project templates</div>
        <div class="cz-hint">Keep this project’s shape (folders, scenes, synopses, sections, statuses, fields and settings) to start new
        projects from in Projects › New Project.</div></div>
        ${projForm ? '' : '<button class="btn btn-cyan btn-sm" id="pt-open">Save this project as a template</button>'}</div>
      ${projForm ? `<div class="cz-field cz-editor">
        <label class="flex flex-col gap-1"><span class="label-xs">Name</span><input id="pt-name" class="input" maxlength="60"
          value="${esc(isUntitled(meta.title) ? '' : `${meta.title} template`)}" placeholder="e.g. Series book" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Description</span><input id="pt-desc" class="input" maxlength="160" placeholder="Optional" /></label>
        <label class="flex items-center gap-2"><input id="pt-notes" type="checkbox" checked /> Keep the text of notes (characters, places, research)</label>
        <label class="flex items-center gap-2"><input id="pt-text" type="checkbox" /> Keep the text of ${craftOf(S.state.meta.projectType).docPlural.toLowerCase()} too</label>
        <div class="cz-hint">History, comments, snapshots and images are never copied. The template stays on this device for all your projects, and goes into your backups.</div>
        <div class="flex gap-2 justify-end"><button class="btn btn-surface" id="pt-cancel">Cancel</button><button class="btn btn-pink" id="pt-save">Save Template</button></div>
      </div>` : ''}
      <div class="cz-list">${projs.length ? projs.map(t => `<div class="cz-row cz-tpl-row">
          <span class="cz-tpl-main"><strong>${esc(t.name)}</strong><span class="cz-hint">${esc(craftOf(t.craft)
            .label)} · ${plural(t.docCount, 'document', 'documents')}${t.withText ? ' · with text' : ''}${t.desc ? ` · ${esc(
            t.desc)}` : ''}</span></span>
          <button class="del-btn cz-del" data-pt-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">✕</button>
        </div>`).join('') : '<div class="muted fs-sm">None yet.</div>'}</div>
    </section>`;
}

export function bindTemplates(body, ctx) {
  const meta = S.state.meta;
  const saveBtn = $('tp-save');
  if (saveBtn) saveBtn.onclick = () => openSaveTemplateModal();
  const newBtn = $('tp-new');
  if (newBtn) newBtn.onclick = () => openNewFromTemplateModal();
  body.querySelectorAll('[data-st-tname]').forEach(inp => inp.onchange = () => {
    const id = inp.dataset.stTname, v = inp.value.trim();
    const t = libraryItems(meta, 'sceneTemplates').find(x => x.id === id);
    if (!v || !t) { if (t) inp.value = t.name; return; }
    updateLibraryItem(meta, 'sceneTemplates', id, { name: v });
    if (t.home === 'project') markMeta();
  });
  body.querySelectorAll('[data-st-tdel]').forEach(b => b.onclick = () => {
    const t = libraryItems(meta, 'sceneTemplates').find(x => x.id === b.dataset.stTdel);
    if (t) removeWithUndo('sceneTemplates', t, ctx, 'template');
  });

  // Beat sheets
  const add = $('bs-add');
  if (add) add.onclick = () => { editing = { id: null, name: '', desc: '', craft: craftOf(meta.projectType).id, text: '', home: 'all' }; ctx.redraw('#bs-name'); };
  body.querySelectorAll('[data-bs-edit]').forEach(b => b.onclick = () => {
    const s = libraryItems(meta, 'beatSheets').find(x => x.id === b.dataset.bsEdit); if (!s) return;
    editing = { id: s.id, name: s.name, desc: s.desc, craft: s.craft, text: beatsToText(s.beats), home: s.home };
    ctx.redraw('#bs-name');
  });
  body.querySelectorAll('[data-bs-del]').forEach(b => b.onclick = () => {
    const s = libraryItems(meta, 'beatSheets').find(x => x.id === b.dataset.bsDel);
    if (s) removeWithUndo('beatSheets', s, ctx, 'beat sheet');
  });
  if (editing) {
    const keep = () => { editing.name = $('bs-name').value; editing.desc = $('bs-desc').value; editing.craft = $('bs-craft').value; editing.text = $('bs-beats').value; };
    body.querySelectorAll('[data-bs-home]').forEach(b => b.onclick = () => { keep(); editing.home = b.dataset.bsHome; ctx.redraw(); });
    $('bs-outline').onclick = () => {
      const beats = beatsFromOutline();
      if (!beats.length) { toast(`There are no ${craftOf(S.state.meta.projectType).docPlural.toLowerCase()} yet`); return; }
      keep(); editing.text = beatsToText(beats);
      if (!editing.name) editing.name = `${meta.title || 'My'} structure`.slice(0, 60);
      ctx.redraw();
    };
    $('bs-cancel').onclick = () => { editing = null; ctx.redraw(); };
    $('bs-save').onclick = () => {
      keep();
      const draft = { name: editing.name, desc: editing.desc, craft: editing.craft, beats: parseBeats(editing.text) };
      if (!draft.name.trim()) { $('bs-name').focus(); toast('Give the beat sheet a name'); return; }
      if (!cleanBeatSheet(draft)) { $('bs-beats').focus(); toast('Add at least one beat'); return; }
      let ok;
      if (editing.id) { ok = updateLibraryItem(meta, 'beatSheets', editing.id, draft); if (editing.home === 'project') markMeta(); }
      else { const res = addLibraryItem(meta, 'beatSheets', draft, editing.home); ok = res?.saved; if (editing.home === 'project') markMeta(); }
      if (!ok) { toast('Couldn’t save: this device’s storage is full'); return; }
      toast(`Saved “${draft.name.trim()}”`);
      editing = null; ctx.redraw();
    };
  }

  // Project templates
  const open = $('pt-open');
  if (open) open.onclick = () => { projForm = true; ctx.redraw('#pt-name'); };
  if (projForm) {
    $('pt-cancel').onclick = () => { projForm = false; ctx.redraw(); };
    $('pt-save').onclick = async () => {
      const name = $('pt-name').value.trim();
      if (!name) { $('pt-name').focus(); toast('Give the template a name'); return; }
      $('pt-save').disabled = true;
      const res = await saveProjectTemplate({ name, desc: $('pt-desc').value, withText: $('pt-text').checked, withNotes: $('pt-notes').checked });
      if (!res.ok) { toast(res.error); $('pt-save').disabled = false; return; }
      projForm = false; ctx.redraw();
      toast(`Saved project template “${res.template.name}”`);
    };
  }
  body.querySelectorAll('[data-pt-del]').forEach(b => b.onclick = () => {
    const t = prefs().library.projectTemplates.find(x => x.id === b.dataset.ptDel);
    if (t) removeWithUndo('projectTemplates', { ...t, home: 'all' }, ctx, 'project template');
  });
}

export function resetTemplatesUi() { editing = null; projForm = false; }
