// Multiple projects: switch, create, duplicate, export, delete, manager UI.
import { openHere } from '../ui/open-here.js';
import { claim, holds, inUse, release, releaseOthers } from '../core/tabs.js';
import { leaveHome, refreshHome } from '../core/calls.js';
import { FableDB, StorageHealth } from '../core/db.js';
import { $, downloadBlob, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { logged } from '../core/problems.js';
import { CRAFTS, DEFAULT_CRAFT, craftOf, untitled } from '../core/craft.js';
import { DEFAULT_FORMAT, FORMATS, formatOf } from '../core/screenplay.js';
import { createBlankProject, isUntouched, migrateProjectData } from '../core/project-factory.js';
import { Projects } from '../core/registry.js';
import { prefs } from '../core/prefs.js';
import { projectFromTemplate } from '../ui/templates-ui.js';
import { S, flushSaves } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, fmtBytes, relTime, uid } from '../core/utils.js';
import { AutoBackup, openAutoBackupModal } from './auto-backup.js';
import { backupAllProjects } from './backup.js';
import { FileLink, displayPath, fileName, openFileDialog } from './file-link.js';
import { bootUI } from '../ui/boot.js';
import { closeModal, closePopovers, openModal } from '../ui/modal.js';
import { openProjectTypeModal } from './project-type.js';
import { stopTTS } from '../ui/tts.js';

/* ==========================================================================
   PROJECTS: SWITCH / CREATE / DUPLICATE / DELETE / EXPORT
   ========================================================================== */
export function resetTransientState() {
  if (S.ttsPlaying) stopTTS();
  clearTimeout(S.titleTimer); S.titleTimer = null;
  // Undo entries hold references to the outgoing project's documents.
  UndoStack.clear();
  S.wikiState = null; S.dragDocId = null; S.dragCardId = null; S.dragIds = []; S.picked.clear();
  S.webConnectMode = false; S.webConnectSrc = null; S.webZoom = 1; S.webView = null;
  closePopovers();
}

// Opening a project leaves Home; stay keeps Home up (the open project was replaced under it).
export async function activate(entry, proj, { stay = false } = {}) {
  await claim(entry.dbName); // already ours, if it had to be asked for
  if (FableDB.tookLast(entry.dbName) && entry.file) entry.file.dirty = true; // last words its file hasn't had
  // Finish writing the project being left to its file before switching.
  if (Projects.data.activeId !== entry.id) await FileLink.flush();
  const left = Projects.active(), unused = left && left.id !== entry.id && left.starter && !left.file && holds(left.dbName) && isUntouched(S.state);
  const was = S.state;
  const show = (dbName, state, id) => {
    resetTransientState();
    FableDB.useDb(dbName);
    S.state = state;
    Projects.data.activeId = id;
    ManuscriptIndexer.sig = ''; ManuscriptIndexer.indexAll(S.state.documents);
    bootUI();
  };
  // The new project is only remembered as the open one after it has been shown, so one that
  // can't be shown never gets in the way of the others.
  try { show(entry.dbName, migrateProjectData(proj), entry.id); }
  catch (err) {
    logged('couldn’t show a project')(err);
    if (left && left.id !== entry.id) { show(left.dbName, was, left.id); releaseOthers(left.dbName); }
    throw err;
  }
  Projects.write();
  if (stay) refreshHome(); else leaveHome();
  FileLink.onActivated();
  // The blank project Fable starts a new writer with goes once there's a real one.
  if (unused) { await S.saveChain; await FableDB.deleteDb(left.dbName); Projects.remove(left.id); refreshHome(); }
  await S.saveChain; releaseOthers(entry.dbName);
}

export async function openProject(id) {
  const entry = Projects.get(id);
  if (!entry || id === Projects.data.activeId) { closeModal(); leaveHome(); return; }
  await flushSaves();
  if (!await openHere(entry)) return;
  const proj = await FableDB.tryLoad(entry.dbName);
  if (!proj?.meta) { release(entry.dbName); toast(`Couldn't open "${entry.title}"`); return; }
  closeModal();
  try { await activate(entry, proj); }
  catch (_) { toast(`“${entry.title}” is damaged and couldn’t be opened. It’s still on this device.`); return; }
  toast(`Opened "${S.state.meta.title || 'Untitled'}"`);
}

export async function createProject(proj, { file = null } = {}) {
  await flushSaves();
  const dbName = Projects.newDbName();
  proj.meta.id = uid('proj');
  await FableDB.saveFull(proj, dbName);
  const entry = Projects.add(dbName, proj);
  if (file) { entry.file = file; Projects.write(); }
  closeModal();
  try { await activate(entry, proj); }
  catch (err) { // nothing half-added is left behind
    Projects.remove(entry.id); await FableDB.deleteDb(dbName);
    throw err;
  }
  return entry;
}

export async function loadProjectData(id) {
  if (id === Projects.data.activeId) { await flushSaves(); return S.state; }
  const e = Projects.get(id); return e ? FableDB.tryLoad(e.dbName) : null;
}

export async function duplicateProject(id) {
  const src = await loadProjectData(id); if (!src) { toast('Couldn’t read that project, so it wasn’t copied'); return; }
  const copy = JSON.parse(JSON.stringify(src));
  copy.meta.title = `${src.meta.title || 'Untitled'} (Copy)`;
  copy.meta.updatedAt = new Date().toISOString();
  await createProject(migrateProjectData(copy));
  toast(`Duplicated as "${copy.meta.title}"`);
}

export async function exportProject(id) {
  const p = await loadProjectData(id); if (!p) { toast('Couldn’t read that project, so it wasn’t exported'); return; }
  void downloadBlob(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }), `${p.meta.title || 'fable'}.fable`, 'Exported .fable archive');
}

export async function deleteProject(id) {
  const entry = Projects.get(id); if (!entry) return;
  if (await inUse(entry.dbName)) { toast(`“${entry.title}” is open in another tab. Close it there before deleting it.`); return; }
  if (id === Projects.data.activeId) {
    await flushSaves();
    let next = null;
    for (const p of Projects.list()) if (p.id !== id && !await inUse(p.dbName)) { next = p; break; }
    if (next) {
      const proj = await FableDB.tryLoad(next.dbName);
      // Something has to be open, so if the next one won't open, nothing is deleted.
      if (!proj?.meta) { toast(`“${entry.title}” wasn’t deleted, because “${next.title}” couldn’t be opened in its place`); return; }
      await activate(next, proj, { stay: true });
    } else {
      // Deleting the only project: replace it with a fresh blank one.
      const dbName = Projects.newDbName(), blank = createBlankProject();
      await FableDB.saveFull(blank, dbName);
      const next = Projects.add(dbName, blank); next.starter = true;
      await activate(next, blank, { stay: true });
    }
  }
  await FableDB.deleteDb(entry.dbName);
  Projects.remove(id); refreshHome();
  toast(`Deleted "${entry.title}"`);
  openProjectsModal();
}

// Whether this browser has agreed to keep Fable's storage, and how much room it has.
// Without persistence a browser may clear the site under disk pressure, taking the
// manuscripts with it, so it is worth saying out loud next to the backup controls.
async function renderStorageHealth() {
  const el = $('pj-storage'); if (!el) return;
  const [persisted, estimate] = await Promise.all([StorageHealth.persisted(), StorageHealth.estimate()]);
  const room = estimate?.usage != null && estimate?.quota
    ? ` · ${fmtBytes(estimate.usage)} used of ${fmtBytes(estimate.quota)} available`
    : '';
  if (!$('pj-storage')) return;
  el.innerHTML = persisted
    ? `<span class="green">●</span> Storage is persistent — this browser won't clear your projects to free space${esc(room)}`
    : `<span class="gold">●</span> Storage is best-effort — this browser may clear your projects if it runs low on space. Keep a backup${esc(room)}`;
}

// A new project picks its craft up front, because the choice decides what it counts, what
// its documents are called, which lenses run and how it exports. Changing it later is
// possible but means re-reading a project built around different assumptions.
// craft: the kind chosen to begin with. from: { label, prepare, done } for a project that
// starts with something: prepare changes it before it's saved, done runs once it is, and
// script { html, bind } is a choice shown only for scripts.
export function openNewProjectModal({ craft = DEFAULT_CRAFT, from = null } = {}) {
  let picked = craft, format = DEFAULT_FORMAT;
  const card = (c) => `<button class="card craft-card ${c.id === picked ? 'active' : ''} text-left w-full" data-craft="${c.id}">
      <div class="font-bold mb-1">${esc(c.label)}</div>
      <div class="muted fs-sm">${esc(c.blurb)}</div>
      <div class="label-xs mt-2">${c.script ? 'Pages and screen time · adds scenes' : `Counts ${esc(c.unit)} · adds ${esc(c.docPlural.toLowerCase())}`}</div>
    </button>${c.script ? `<fieldset id="np-formats"
      class="np-formats ${picked === c.id ? '' : 'hidden'}"><legend class="label-xs">Format</legend>${Object.values(FORMATS)
      .map(f => `<label class="np-format"><input type="radio" name="np-format"
      value="${f.id}" ${f.id === format ? 'checked' : ''}/><span><span class="font-semibold">${esc(f.label)}</span><span
      class="muted fs-sm"> · ${esc(f.blurb)}</span></span></label>`).join('')}</fieldset>` : ''}`;
  // The writer's own project templates come after the blank kinds of project.
  const tpls = prefs().library.projectTemplates;
  const tplCard = (t) => `<button class="card craft-card text-left w-full" data-craft="tpl:${esc(t.id)}">
      <div class="flex justify-between gap-2"><span class="font-bold mb-1">${esc(t.name)}</span><span class="label-xs">${esc(craftOf(t.craft).label)}</span></div>
      ${t.desc ? `<div class="muted fs-sm">${esc(t.desc)}</div>` : ''}
      <div class="label-xs mt-2">${t.docCount.toLocaleString()} documents${t.withText ? ' · with text' : ''}</div>
    </button>`;
  openModal(`<div class="modal-head"><strong>New Project</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted fs-base">What kind of writing is this?${from ? ` ${esc(from.label)}` : ''}</div>
        <div id="craft-cards" class="flex flex-col gap-2">${Object.values(CRAFTS).map(card).join('')}
          ${tpls.length ? `<div class="label-xs mt-2">Your templates</div>${tpls.map(tplCard).join('')}` : ''}</div>
      </div>
      <div class="modal-foot wrap">
        ${from?.script ? `<div id="np-extra" class="np-extra hidden">${from.script.html}</div>` : ''}
        <button data-close-modal class="btn btn-surface">Cancel</button>
        <button id="craft-go" class="btn btn-cyan">Create Project</button>
      </div>`);
  const paint = () => {
    $('craft-cards').querySelectorAll('[data-craft]').forEach(el => el.classList.toggle('active', el.dataset.craft === picked));
    $('np-formats')?.classList.toggle('hidden', !craftOf(picked).script || picked.startsWith('tpl:'));
    $('np-extra')?.classList.toggle('hidden', !craftOf(tpls.find(t => `tpl:${t.id}` === picked)?.craft || picked).script);
  };
  from?.script?.bind(); paint();
  $('craft-cards').querySelectorAll('[name="np-format"]').forEach(r => r.onchange = () => { format = r.value; });
  $('craft-cards').querySelectorAll('[data-craft]').forEach(el => el.onclick = () => { picked = el.dataset.craft; paint(); });
  $('craft-go').onclick = async () => {
    if (picked.startsWith('tpl:')) {
      const t = tpls.find(x => `tpl:${x.id}` === picked);
      const proj = t && projectFromTemplate(t);
      if (!proj) { toast('That template couldn’t be read'); return; }
      closeModal(); from?.prepare(proj);
      await createProject(proj); from?.done();
      toast(`Created a project from “${t.name}”`);
      return;
    }
    closeModal();
    const proj = createBlankProject(picked, { scriptFormat: format });
    from?.prepare(proj);
    await createProject(proj); from?.done();
    toast(craftOf(picked).script ? `Created a new ${formatOf(format).label.toLowerCase()} script` : `Created a new ${craftOf(picked).label.toLowerCase()} project`);
  };
}

export function openProjectsModal() {
  const activeId = Projects.data.activeId;
  const rows = Projects.list().map(p => `
      <div class="card project-row ${p.id === activeId ? 'is-active' : ''}" data-pid="${esc(p.id)}">
        <div class="project-row-main" data-open="${esc(p.id)}" role="button" tabindex="0">
          <div class="flex items-center gap-2 min-w-0">
            <strong class="project-row-title">${esc(p.title || untitled(p.craft))}</strong>
            ${p.id === activeId ? '<span class="pill cyan">Current</span>' : ''}
          </div>
          <div class="muted project-row-meta">${p.author ? esc(p.author) + ' · ' : ''}${(p.words || 0).toLocaleString()} word${p.words === 1 ? '' : 's'} · Edited ${esc(relTime(p.updatedAt))}</div>
        ${p.file?.path ? `<div class="muted project-row-meta project-row-file mono" title="${esc(displayPath(p.file.path))}">${esc(displayPath(p.file.path))}</div>` : ''}
        </div>
        <div class="project-row-actions flex gap-1">
          ${p.id === activeId ? '' : `<button class="btn btn-cyan" data-open="${esc(p.id)}">Open</button>`}
          <button class="btn btn-surface" data-ctype="${esc(p.id)}" title="Change between novel, poetry, songs and screenplay">Change Type…</button>
          <button class="btn btn-surface" data-dup="${esc(p.id)}" title="Duplicate">Duplicate</button>
          <button class="btn btn-surface" data-exp="${esc(p.id)}" title="Export .fable archive">Export</button>
          <button class="btn btn-surface danger" data-del="${esc(p.id)}" title="Delete project" aria-label="Delete ${esc(p.title)}">Delete</button>
        </div>
        <div class="project-row-confirm hidden">
          <span>Delete <strong>${esc(p.title)}</strong> from Fable permanently? This can't be undone.${p.file?.path ? ` The file ${esc(fileName(p.file.path))} stays where it is.` : ''}</span>
          <div class="flex gap-1">
            <button class="btn btn-surface" data-exp="${esc(p.id)}">Export first</button>
            <button class="btn btn-surface" data-cancel-del>Cancel</button>
            <button class="btn btn-pink" data-confirm-del="${esc(p.id)}">Delete</button>
          </div>
        </div>
      </div>`).join('');
  openModal(`<div class="modal-head"><strong>Projects</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="flex gap-1 wrap">
          <button id="pj-new" class="btn btn-pink">+ New Blank Project</button>
          ${FileLink.available ? `<button id="pj-open-file" class="btn btn-surface"
            title="Open a .fable file and keep saving to it">${FileLink.both ? 'Open File…' : FileLink.words.open}</button>` : ''}
          ${FileLink.both ? '<button id="pj-open-drive" class="btn btn-surface" title="Open a .fable file from Google Drive and keep saving to it">Open from Drive…</button>' : ''}
        <button id="pj-import" class="btn btn-surface" title="Copy a .fable file into Fable as a new project">${FileLink.available ? 'Import a Copy…' : 'Import .fable…'}</button>
        </div>
        <div class="card backup-bar flex items-center justify-between gap-2 wrap">
          <div class="fs-base">${Projects.data.lastBackupAt
          ? `<span class="green">●</span> Last full backup ${esc(relTime(Projects.data.lastBackupAt))}`
          : '<span class="gold">●</span> No full backup yet'}${AutoBackup.available
          ? ` · Auto-backup ${!(AutoBackup.settings?.enabled && AutoBackup.settings?.folder) ? '<span class="muted">off</span>'
              : AutoBackup.settings.folderOk && !AutoBackup.settings.lastError ? '<span class="green">on</span>' : '<span class="pink">needs attention</span>'}` : ''}</div>
          <div class="flex gap-1 wrap">
            ${AutoBackup.available ? '<button id="pj-auto" class="btn btn-surface">Auto-Backup…</button>' : ''}
            <button id="pj-backup" class="btn btn-cyan">Back Up All Projects</button>
            <button id="pj-restore" class="btn btn-surface">Restore…</button>
          </div>
        </div>
        <div id="pj-storage" class="muted fs-sm"></div>
        <div class="flex flex-col gap-2 project-list">${rows}</div>
        <div class="muted fs-sm">Projects are saved on this device.${FileLink.available
          ? ' A project can also be saved to a .fable file (Save As, Ctrl/Cmd+Shift+S), which Fable keeps up to date.'
          : ''} A full backup saves every project, with snapshots and settings, in one .fablebackup file you can restore here or on another
          device.</div>
      </div>`);
  const bg = $('modal-bg');
  bg.querySelectorAll('[data-open]').forEach(el => {
    el.onclick = () => openProject(el.dataset.open);
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProject(el.dataset.open); } };
  });
  // Changing a project's type works on the open project, so another project is opened first.
  bg.querySelectorAll('[data-ctype]').forEach(b => b.onclick = async () => {
    if (b.dataset.ctype !== Projects.data.activeId) await openProject(b.dataset.ctype);
    openProjectTypeModal();
  });
  bg.querySelectorAll('[data-dup]').forEach(b => b.onclick = () => duplicateProject(b.dataset.dup));
  bg.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => exportProject(b.dataset.exp));
  bg.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const row = b.closest('.project-row');
    row.querySelector('.project-row-actions').classList.add('hidden');
    row.querySelector('.project-row-confirm').classList.remove('hidden');
  });
  bg.querySelectorAll('[data-cancel-del]').forEach(b => b.onclick = () => {
    const row = b.closest('.project-row');
    row.querySelector('.project-row-actions').classList.remove('hidden');
    row.querySelector('.project-row-confirm').classList.add('hidden');
  });
  bg.querySelectorAll('[data-confirm-del]').forEach(b => b.onclick = () => deleteProject(b.dataset.confirmDel));
  $('pj-new').onclick = () => openNewProjectModal();
  $('pj-import').onclick = () => $('file-import').click();
  if ($('pj-open-file')) $('pj-open-file').onclick = () => openFileDialog();
  if ($('pj-open-drive')) $('pj-open-drive').onclick = () => openFileDialog('drive');
  void renderStorageHealth();
  $('pj-backup').onclick = () => backupAllProjects();
  if ($('pj-auto')) $('pj-auto').onclick = () => openAutoBackupModal();
  $('pj-restore').onclick = () => $('file-restore').click();
}
