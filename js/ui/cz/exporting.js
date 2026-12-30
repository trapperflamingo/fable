// Customize › Export: named export presets. The two built-in ones can be copied, not
// changed, so there's always a known-good way to export. Presets can also be saved from
// the Compile dialog, and each one appears in the command palette as "Export: <name>".
import { CHAPTER_STYLES, EXPORT_FONTS, EXPORT_FORMATS, PRESET_DEFAULTS, SEPARATORS, addLibraryItem, cleanPreset, prefs, projectLibrary,
  removeLibraryItem, savePrefs, updateLibraryItem } from '../../core/prefs.js';
import { $, toast } from '../../core/dom.js';
import { S, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { allPresets, exportWithPreset } from '../compile.js';
import { homeTag } from './common.js';

let editing = null; // { id|null (new), home, draft }

const sel = (attr, value, entries) => `<select class="select" ${attr}>${entries.map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
const chk = (k, on, label) => `<label class="flex items-center gap-2"><input type="checkbox" data-xp-chk="${k}" ${on ? 'checked' : ''} /> ${label}</label>`;
function summary(p) {
  const bits = [EXPORT_FORMATS[p.format]];
  if (p.smf) bits.push('manuscript format');
  if (p.chapterStyle !== 'title') bits.push(CHAPTER_STYLES[p.chapterStyle].replace('Chapter', p.chapterWord || 'Chapter'));
  if (p.separator !== 'auto') bits.push(`breaks: ${p.separator === 'custom' ? p.customSep : SEPARATORS[p.separator]}`);
  if (p.font !== 'auto') bits.push(EXPORT_FONTS[p.font].name);
  if (p.contact || p.wordCount) bits.push('submission title page');
  return bits.join(' · ');
}

export function exportingHtml() {
  const list = allPresets();
  const d = editing?.draft;
  const form = d ? `<div class="cz-field cz-editor">
      <div class="grid-2">
        <label class="flex flex-col gap-1"><span class="label-xs">Name</span><input id="xp-name" class="input" maxlength="60" value="${esc(d.name)}" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Format</span>${sel('data-xp="format"', d.format, Object.entries(EXPORT_FORMATS))}</label>
        <label class="flex flex-col gap-1"><span class="label-xs">Chapter headings</span>${sel('data-xp="chapterStyle"', d.chapterStyle, Object.entries(CHAPTER_STYLES))}</label>
        <label class="flex flex-col gap-1"><span class="label-xs">Word for “Chapter”</span><input class="input" data-xp="chapterWord" maxlength="20" value="${esc(d.chapterWord)}" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Scene break</span>${sel('data-xp="separator"', d.separator, Object.entries(SEPARATORS))}</label>
        <label class="flex flex-col gap-1${d.separator === 'custom' ? '' : ' hidden'}"
          id="xp-sepc-wrap"><span class="label-xs">Your break</span><input class="input" data-xp="customSep" maxlength="12"
          value="${esc(d.customSep)}" placeholder="e.g. ❦" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Font</span>${sel('data-xp="font"', d.font, Object.entries(EXPORT_FONTS).map(([k, f]) => [k, f.name]))}</label>
      </div>
      <div class="flex wrap gap-3 fs-sm">
        ${chk('smf', d.smf, 'Standard Manuscript Format')}${chk('title', d.title, 'Title page')}${chk('ded', d.ded, 'Dedication')}${chk('copy', d.copy, 'Copyright')}${chk('bio', d.bio, 'Author bio')}
        ${chk('chapters', d.chapters, 'Chapter headings')}${chk('scenes', d.scenes, 'Scene titles')}${chk('wordCount', d.wordCount, 'Length on the title page')}
      </div>
      <label class="flex flex-col gap-1"><span class="label-xs">Contact block (top left of the title page)</span><textarea class="textarea"
        data-xp="contact" rows="3" maxlength="400">${esc(d.contact)}</textarea></label>
      ${editing.id ? '' : `<label class="flex items-center gap-2 fs-sm"><span class="label-xs">Keep it
        for</span><select class="select w-auto"
        id="xp-home"><option value="all" ${editing.home === 'all' ? 'selected' : ''}>All my
        projects</option><option value="project" ${editing.home === 'project' ? 'selected' : ''}>Just this project</option></select></label>`}
      <div class="cz-hint">Manuscript format applies only where the project supports it: poetry and song lyrics always keep their line breaks.</div>
      <div class="flex gap-2 justify-end"><button class="btn btn-surface" id="xp-cancel">Cancel</button><button class="btn btn-pink"
        id="xp-save">${editing.id ? 'Save Changes' : 'Add Preset'}</button></div>
    </div>` : '';
  return `<section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Export presets</div>
        <div class="cz-hint">Saved export settings, so a submission or a reading copy is one click: from Compile &amp; Publish, or type
        “Export:” in the command palette (⌘K).</div></div>
        ${editing ? '' : '<button class="btn btn-cyan btn-sm" id="xp-add">+ Preset</button>'}</div>
      ${form}
      <div class="cz-list">${list.map(p => `<div class="cz-row cz-tpl-row">
          <span class="cz-tpl-main"><strong>${esc(p.name)}</strong><span class="cz-hint">${esc(summary(p))}</span></span>
          ${p.home === 'starter' ? '<span class="cz-home">Built in</span>' : homeTag(p.home)}
          <button class="btn btn-surface btn-sm" data-xp-run="${esc(p.id)}" title="Export now with this preset">Export</button>
          ${p.home === 'starter'
            ? `<button class="btn btn-surface btn-sm" data-xp-copy="${esc(p.id)}">Copy</button><span class="cz-del"></span>`
            : `<button class="btn btn-surface btn-sm" data-xp-edit="${esc(p.id)}">Edit</button><button class="del-btn cz-del" data-xp-del="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">✕</button>`}
        </div>`).join('')}</div>
    </section>`;
}

export function bindExporting(body, ctx) {
  const meta = S.state.meta, list = allPresets();
  const find = (id) => list.find(p => p.id === id);
  const add = $('xp-add');
  if (add) add.onclick = () => { editing = { id: null, home: 'all', draft: { ...PRESET_DEFAULTS, name: '' } }; ctx.redraw('#xp-name'); };
  body.querySelectorAll('[data-xp-copy]').forEach(b => b.onclick = () => {
    const p = find(b.dataset.xpCopy); if (!p) return;
    const { id: _i, home: _h, ...rest } = p;
    editing = { id: null, home: 'all', draft: { ...rest, name: `${p.name} (mine)` } }; ctx.redraw('#xp-name');
  });
  body.querySelectorAll('[data-xp-edit]').forEach(b => b.onclick = () => {
    const p = find(b.dataset.xpEdit); if (!p) return;
    const { home, ...draft } = p;
    editing = { id: p.id, home, draft }; ctx.redraw('#xp-name');
  });
  body.querySelectorAll('[data-xp-run]').forEach(b => b.onclick = () => { const p = find(b.dataset.xpRun); if (p) exportWithPreset(p); });
  body.querySelectorAll('[data-xp-del]').forEach(b => b.onclick = () => {
    const p = find(b.dataset.xpDel); if (!p) return;
    const store = p.home === 'project' ? meta.library.exportPresets : prefs().library.exportPresets;
    const index = store.findIndex(x => x.id === p.id);
    removeLibraryItem(meta, 'exportPresets', p.id);
    if (p.home === 'project') markMeta();
    ctx.redraw();
    const { home, ...clean } = p;
    toast(`Deleted preset “${p.name}”`, 'Undo', () => {
      const to = home === 'project' ? projectLibrary(meta).exportPresets : prefs().library.exportPresets;
      to.splice(Math.min(index, to.length), 0, clean);
      if (home === 'project') markMeta(); else savePrefs();
      ctx.redraw();
    });
  });
  if (!editing) return;
  const read = () => {
    const d = editing.draft;
    d.name = $('xp-name').value;
    body.querySelectorAll('[data-xp]').forEach(el => { d[el.dataset.xp] = el.value; });
    body.querySelectorAll('[data-xp-chk]').forEach(el => { d[el.dataset.xpChk] = el.checked; });
    const h = $('xp-home'); if (h) editing.home = h.value;
  };
  const sep = body.querySelector('[data-xp="separator"]');
  sep.onchange = () => { read(); $('xp-sepc-wrap').classList.toggle('hidden', sep.value !== 'custom'); };
  $('xp-cancel').onclick = () => { editing = null; ctx.redraw(); };
  $('xp-save').onclick = () => {
    read();
    const clean = cleanPreset({ ...editing.draft, id: editing.id || undefined });
    if (!clean) { $('xp-name').focus(); toast('Give the preset a name'); return; }
    let ok;
    if (editing.id) { ok = updateLibraryItem(meta, 'exportPresets', editing.id, clean); if (editing.home === 'project') markMeta(); }
    else { const res = addLibraryItem(meta, 'exportPresets', clean, editing.home); ok = res?.saved; if (editing.home === 'project') markMeta(); }
    if (!ok) { toast('Couldn’t save: this device’s storage is full'); return; }
    toast(`Saved preset “${clean.name}”`);
    editing = null; ctx.redraw();
  };
}

export function resetExportingUi() { editing = null; }
