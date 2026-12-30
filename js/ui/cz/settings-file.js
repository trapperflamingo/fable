// Customize › Settings File: take your setup to another device, or share it.
//
// The file holds your all-projects settings (text, lens words, goals, templates, beat
// sheets, export presets, project templates, layout) and, if you choose, this project's
// setup (statuses, labels, fields and Book sections). Importing shows what the file holds
// and lets you choose which parts to bring in. Library items and this project's setup are
// added alongside what's already there, never replacing it; text, lens words, goals and
// layout replace your current ones. Everything read from a file is cleaned first
// (js/core/prefs.js, sanitize rules), and the whole import can be undone in one step.
import { $, downloadBlob, toast } from '../../core/dom.js';
import { SETTINGS_FORMAT } from '../../features/backup.js';
import { customFieldsOf, labelsOf, sectionsOf, statusesOf } from '../../core/customize.js';
import { cleanPrefs, mergeImportedPrefs, prefs, prefsForExport, replacePrefs } from '../../core/prefs.js';
import { sanitizeProject } from '../../core/sanitize.js';
import { S, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { applyLensPrefs, applyTypography, refreshAll } from '../actions.js';
import { applyLayout } from '../layout.js';
import { renderMixes } from '../sound-mixes.js';
import { plural } from './common.js';

export { SETTINGS_FORMAT };
const MAX_FILE = 4 * 1024 * 1024;
let pending = null; // { prefs, setup, name } while an import waits for a choice

const PARTS = [
  ['typography', 'Text'], ['lenses', 'Lens words'], ['goals', 'Writing days and goal type'],
  ['templates', 'Scene templates and beat sheets'], ['presets', 'Export presets'], ['projects', 'Project templates'], ['layout', 'Layout, shortcuts and sound mixes']
];

function setupOf(meta) {
  return { statuses: meta.statuses, labels: meta.labels, customFields: meta.customFields, sections: meta.sections };
}
function describe(p, setup) {
  const lib = p.library, out = [];
  out.push(['typography', 'Text settings']);
  out.push(['lenses', plural(p.lenses.watchWords.length, 'lens word', 'lens words')]);
  out.push(['goals', `${p.goals.days.filter(Boolean).length} writing days a week`]);
  out.push(['templates', `${plural(lib.sceneTemplates.length, 'template', 'templates')}, ${plural(lib.beatSheets.length, 'beat sheet', 'beat sheets')}`]);
  out.push(['presets', plural(lib.exportPresets.length, 'export preset', 'export presets')]);
  out.push(['projects', plural(lib.projectTemplates.length, 'project template', 'project templates')]);
  out.push(['layout', `Layout, ${plural(Object.keys(p.layout.shortcuts).length, 'changed shortcut', 'changed shortcuts')}, ${plural(p.layout.soundMixes.length, 'sound mix', 'sound mixes')}`]);
  if (setup) {
    const n = (k) => (Array.isArray(setup[k]) ? setup[k].length : 0);
    out.push(['setup', `Project setup: ${plural(n('statuses'), 'status', 'statuses')}, ${plural(n('labels'), 'label', 'labels')}, ${plural(
      n('customFields'), 'field', 'fields')}, ${plural(n('sections'), 'section', 'sections')}`]);
  }
  return out;
}

export function settingsFileHtml() {
  if (pending) {
    const rows = describe(pending.prefs, pending.setup);
    return `<section class="cz-sec">
        <div class="cz-title">Import “${esc(pending.name)}”</div>
        <div class="cz-hint">Choose what to bring in. Templates, presets and project setup are added beside what you have. Text, lens
          words, goals and layout replace your current ones. One Undo puts everything back.</div>
        <div class="cz-import-list">${rows.map(([k, label]) =>
          `<label class="flex items-center gap-2"><input type="checkbox"
          data-imp="${k}" ${k === 'setup' ? '' : 'checked'} /> ${esc(label)}${k === 'setup'
          ? ' <span class="cz-hint">(added to this project)</span>' : ''}</label>`).join('')}</div>
        <div class="flex gap-2 justify-end"><button class="btn btn-surface" id="sf-cancel">Cancel</button><button class="btn btn-pink" id="sf-apply">Import</button></div>
      </section>`;
  }
  const p = prefs(), lib = p.library;
  return `<section class="cz-sec">
      <div class="cz-title">Export my settings</div>
      <div class="cz-hint">A small file with your settings for all projects: ${plural(lib.sceneTemplates.length + lib.beatSheets.length,
        'template', 'templates')}, ${plural(lib.exportPresets.length, 'export preset',
        'export presets')}, ${plural(lib.projectTemplates.length, 'project template',
        'project templates')}, your text, lens words, goals and layout. It holds none of your writing unless a project template was saved
        with it.</div>
      <label class="flex items-center gap-2"><input type="checkbox" id="sf-setup" /> Include this project’s statuses, labels, fields and sections</label>
      <label class="flex items-center gap-2"><input type="checkbox" id="sf-projects" checked /> Include project templates</label>
      <div><button class="btn btn-cyan" id="sf-export">Export Settings File</button></div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Import settings</div>
      <div class="cz-hint">Open a Fable settings file. You’ll see what it holds and choose what to bring in before anything changes.</div>
      <div><button class="btn btn-surface" id="sf-import">Choose a Settings File…</button></div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Start over</div>
      <div class="cz-hint">Puts text, lens words, goals and layout back to how Fable comes. Your templates, presets and sound mixes are kept, and so is anything a project keeps for itself.</div>
      <div><button class="btn btn-surface" id="sf-reset">Reset settings to default</button></div>
    </section>`;
}

function readFile(file, ctx) {
  if (file.size > MAX_FILE) { toast('That file is too large to be a settings file'); return; }
  const r = new FileReader();
  r.onload = () => {
    let raw;
    try { raw = JSON.parse(String(r.result)); } catch (_) { toast('That file isn’t a Fable settings file'); return; }
    if (!raw || raw.format !== SETTINGS_FORMAT || typeof raw.prefs !== 'object') { toast('That file isn’t a Fable settings file'); return; }
    let setup = null;
    if (raw.project && typeof raw.project === 'object') {
      // The project setup goes through the same check as an imported project.
      const res = sanitizeProject({ meta: { ...raw.project, settings: {} }, documents: [] });
      if (res.ok) {
        const m = res.project.meta;
        setup = setupOf(m);
        if (![setup.statuses, setup.labels, setup.customFields, setup.sections].some(x => Array.isArray(x) && x.length)) setup = null;
      }
    }
    pending = { prefs: cleanPrefs(raw.prefs), setup, name: file.name.slice(0, 80) };
    ctx.redraw();
  };
  r.onerror = () => toast('That file couldn’t be read');
  r.readAsText(file);
}

// Adds whatever the current project doesn't already have, matched by name (or key).
function mergeSetup(meta, setup) {
  const byName = (list) => new Set((list || []).map(x => String(x.name || x.key).toLowerCase()));
  const add = (key, items, keyOf = (x) => x.name) => {
    if (!Array.isArray(items) || !items.length) return 0;
    const have = byName(meta[key]);
    const fresh = items.filter(x => !have.has(String(keyOf(x)).toLowerCase()));
    if (fresh.length) meta[key] = [...(meta[key] || []), ...fresh];
    return fresh.length;
  };
  let n = 0;
  if (Array.isArray(setup.statuses) && setup.statuses.length) {
    if (!meta.statuses) meta.statuses = [{ name: 'Outline', tone: 'gold' }, { name: 'Draft', tone: 'pink' },
      { name: 'Needs Revision', tone: 'violet' }, { name: 'Revised', tone: 'cyan' }, { name: 'Final', tone: 'green' }];
    n += add('statuses', setup.statuses);
  }
  n += add('labels', setup.labels);
  n += add('customFields', setup.customFields);
  n += add('sections', (setup.sections || []).filter(s => s.key !== 'manuscript'), (s) => s.key);
  return n;
}

export function bindSettingsFile(body, ctx) {
  if (pending) {
    $('sf-cancel').onclick = () => { pending = null; ctx.redraw(); };
    $('sf-apply').onclick = () => {
      const pick = new Set([...body.querySelectorAll('[data-imp]')].filter(x => x.checked).map(x => x.dataset.imp));
      if (!pick.size) { toast('Choose at least one thing to import'); return; }
      const metaBefore = JSON.parse(JSON.stringify(setupOf(S.state.meta)));
      const before = mergeImportedPrefs(pending.prefs, [...pick].filter(k => k !== 'setup'));
      if (!before) { toast('Couldn’t import: this device’s storage is full'); return; }
      let added = 0;
      if (pick.has('setup') && pending.setup) { added = mergeSetup(S.state.meta, pending.setup); markMeta(); }
      const apply = () => { applyTypography(); applyLensPrefs(); applyLayout(); renderMixes(); refreshAll(); };
      apply();
      pending = null; ctx.redraw();
      toast(`Imported settings${added ? ` and ${plural(added, 'project item', 'project items')}` : ''}`, 'Undo', () => {
        replacePrefs(before);
        Object.entries(metaBefore).forEach(([k, v]) => { if (v === undefined) delete S.state.meta[k]; else S.state.meta[k] = v; });
        markMeta(); apply(); ctx.redraw();
      });
    };
    return;
  }
  $('sf-export').onclick = () => {
    const p = prefsForExport();
    if (!$('sf-projects').checked) p.library.projectTemplates = [];
    const file = { format: SETTINGS_FORMAT, version: 1, exportedAt: new Date().toISOString(), prefs: p };
    // The setup as the project uses it, defaults included, so it can be rebuilt elsewhere.
    if ($('sf-setup').checked) {
      const m = S.state.meta;
      file.project = { title: m.title, statuses: statusesOf(m), labels: labelsOf(m), customFields: customFieldsOf(m), sections: sectionsOf(m).map(({ builtin, ...x }) => x) };
    }
    downloadBlob(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }), 'Fable settings.json');
    toast('Exported your settings');
  };
  $('sf-import').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => { const f = inp.files?.[0]; if (f) readFile(f, ctx); };
    inp.click();
  };
  $('sf-reset').onclick = () => {
    const before = JSON.parse(JSON.stringify(prefs()));
    const fresh = cleanPrefs({ library: before.library, layout: { soundMixes: before.layout.soundMixes } });
    if (!replacePrefs(fresh)) { toast('Couldn’t save: this device’s storage is full'); return; }
    applyTypography(); applyLensPrefs(); applyLayout(); renderMixes(); refreshAll(); ctx.redraw();
    toast('Settings reset', 'Undo', () => { replacePrefs(before); applyTypography(); applyLensPrefs(); applyLayout(); renderMixes(); refreshAll(); ctx.redraw(); });
  };
}

export function resetSettingsFileUi() { pending = null; }
// For tests: the same path as choosing a file.
export function importSettingsText(text, name, ctx) { readFile(new File([text], name || 'settings.json', { type: 'application/json' }), ctx); }
