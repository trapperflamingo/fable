// Full backup and restore of all projects, and of the writer's own settings: templates,
// beat sheets, export presets, project templates, text, lens words, goals and layout
// (js/core/prefs.js). Older backups without settings restore exactly as before, and older
// versions of Fable ignore the settings section.
import { inUse } from '../core/tabs.js';
import { activate, openProjectsModal, refreshHome } from '../core/calls.js';
import { FableDB } from '../core/db.js';
import { $, downloadBlob, toast } from '../core/dom.js';
import { Projects } from '../core/registry.js';
import { BACKUP_FORMAT, BACKUP_VERSION, SAFE_ID, sanitizeProject } from '../core/sanitize.js';
import { S, flushSaves } from '../core/state.js';
import { esc, relTime, todayKey, uid } from '../core/utils.js';
import { closeModal, openModal } from '../ui/modal.js';
import { SETTINGS_PARTS, cleanPrefs, describePrefs, libraryInDatabase, mergeImportedPrefs, prefsForExport, replacePrefs } from '../core/prefs.js';
import { applyLensPrefs, applyTypography } from '../ui/actions.js';
import { applyLayout } from '../ui/layout.js';
import { renderMixes } from '../ui/sound-mixes.js';
import { mergeNotes, notesForBackup, notesUnread, readNotesSection } from '../core/loose-notes.js';

export const SETTINGS_FORMAT = 'fable-settings';

export async function buildBackupFile() {
  await flushSaves();
  const items = [], missed = [];
  for (const e of Projects.list()) {
    const proj = e.id === Projects.data.activeId ? S.state : await FableDB.tryLoad(e.dbName);
    if (proj?.meta) items.push({ registryId: e.id, createdAt: e.createdAt || null, project: proj }); else missed.push(e.title);
  }
  if (notesUnread()) missed.push('your loose notes');
  if (!libraryInDatabase()) missed.push('your templates and presets');
  return {
    format: BACKUP_FORMAT, formatVersion: BACKUP_VERSION, app: 'Fable', deviceId: Projects.deviceId(), createdAt: new Date().toISOString(),
      projectCount: items.length, projects: items, ...(missed.length ? { missed } : {}),
    settings: { format: SETTINGS_FORMAT, version: 1, prefs: prefsForExport() },
    looseNotes: notesForBackup()
  };
}

const noteCount = (n) => `${n.toLocaleString()} loose note${n === 1 ? '' : 's'}`;

export async function backupAllProjects() {
  const file = await buildBackupFile(), items = file.projects;
  if (!await downloadBlob(new Blob([JSON.stringify(file)], { type: 'application/json' }), `Fable Backup ${todayKey()}.fablebackup`)) return;
  Projects.data.lastBackupAt = file.createdAt; Projects.write();
  const notes = file.looseNotes.notes.length;
  toast(`Backed up ${items.length} project${items.length === 1 ? '' : 's'}${notes ? `, ${noteCount(notes)}` : ''} and your settings`);
  if (file.missed) toast(`Not in this backup, because Fable couldn’t read it: ${file.missed.join(', ')}`);
  if (!$('modal-bg').classList.contains('hidden') && $('pj-backup')) openProjectsModal();
}

export function readBackupFile(text) {
  let data;
  try { data = JSON.parse(text); } catch (_) { return { ok: false, error: "This file isn't a Fable backup or project." }; }
  // A single-project .fable archive is accepted too and restored as one project.
  if (data?.meta && Array.isArray(data.documents)) data = { format: BACKUP_FORMAT, formatVersion: 1, createdAt: null, projects: [{ registryId: null, project: data }] };
  if (data?.format !== BACKUP_FORMAT || !Array.isArray(data.projects)) return { ok: false, error: "This file isn't a Fable backup or project." };
  if (data.formatVersion > BACKUP_VERSION) return { ok: false, error: 'This backup was made by a newer version of Fable. Update Fable and try again.' };
  // Only offer "replace" for backups made on this device; project IDs are local to each device.
  const sameDevice = typeof data.deviceId === 'string' && data.deviceId === Projects.deviceId();
  const items = data.projects.map((it, i) => {
    const r = sanitizeProject(it?.project);
    const registryId = sameDevice && typeof it?.registryId === 'string' && SAFE_ID.test(it.registryId) ? it.registryId : null;
    return r.ok
      ? { idx: i, ok: true, registryId, createdAt: it.createdAt, project: r.project, summary: Projects.summarize(r.project) }
      : { idx: i, ok: false, error: r.error, title: String(it?.project?.meta?.title || `Project ${i + 1}`) };
  });
  // The settings section is cleaned like a settings file; a damaged one is simply left out.
  let settings = null;
  if (data.settings && data.settings.format === SETTINGS_FORMAT && data.settings.prefs && typeof data.settings.prefs === 'object') {
    try { settings = cleanPrefs(data.settings.prefs); } catch (_) { settings = null; }
  }
  return { ok: true, createdAt: data.createdAt, items, settings, notes: readNotesSection(data.looseNotes) };
}

export function openRestoreModal(parsed, fileName) {
  const notes = parsed.notes || [], extras = !!(parsed.settings || notes.length);
  const good = parsed.items.filter(i => i.ok), bad = parsed.items.filter(i => !i.ok);
  const rows = good.map(it => {
    const existing = it.registryId ? Projects.get(it.registryId) : null;
    const snaps = it.project.snapshots.length;
    return `<label class="card project-row restore-row" data-ri="${it.idx}">
        <input type="checkbox" data-rcheck="${it.idx}" checked aria-label="Restore ${esc(it.summary.title)}" />
        <div class="project-row-main">
          <strong class="project-row-title">${esc(it.summary.title)}</strong>
          <div class="muted project-row-meta">${it.summary.author ? esc(
            it.summary.author) + ' · '
            : ''}${it.summary.words.toLocaleString()} word${it.summary.words === 1 ? '' : 's'} · ${snaps} snapshot${snaps === 1 ? ''
            : 's'} · Edited ${esc(relTime(it.summary.updatedAt))}</div>
        </div>
        ${existing
        ? `<select class="input restore-mode" data-rmode="${it.idx}" aria-label="How to restore ${esc(it.summary.title)}">
               <option value="copy">Add as a copy</option>
               <option value="replace">Replace "${esc(existing.title)}" on this device</option>
             </select>`
        : '<span class="pill green">New</span>'}
      </label>`;
  }).join('');
  const badHtml = bad.length ? `<div class="card bg-0 fs-base border-danger">
        <strong class="pink">${bad.length} project${bad.length === 1 ? '' : 's'} can't be restored</strong>
        ${bad.map(b => `<div class="muted mt-1">${esc(b.title)}: ${esc(b.error)}</div>`).join('')}
      </div>` : '';
  openModal(`<div class="modal-head"><strong>Restore from Backup</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted fs-base">${esc(fileName || 'Backup')}${parsed.createdAt
          ? ` · made ${esc(new Date(parsed.createdAt).toLocaleString())}` : ''} · ${good.length} project${good.length === 1 ? '' : 's'}</div>
        ${good.length ? `<div class="flex flex-col gap-2 project-list">${rows}</div>` : extras ? '' : '<div class="muted">Nothing in this file can be restored.</div>'}
        ${notes.length ? `<label class="card project-row restore-row">
            <input type="checkbox" id="rs-notes" checked aria-label="Restore loose notes" />
            <div class="project-row-main">
              <strong class="project-row-title">Loose notes</strong>
              <div class="muted project-row-meta">${noteCount(notes.length)}, added beside yours. Any you already have aren’t doubled.</div>
            </div>
          </label>` : ''}
        ${parsed.settings ? `<label class="card project-row restore-row">
            <input type="checkbox" id="rs-settings" checked aria-label="Restore your settings" />
            <div class="project-row-main">
              <strong class="project-row-title">Your settings</strong>
              <div class="muted project-row-meta">${esc(describePrefs(parsed.settings))}</div>
            </div>
            <select class="input restore-mode" id="rs-settings-mode" aria-label="How to restore your settings">
              <option value="add">Add its templates and presets</option>
              <option value="all">Use all its settings</option>
            </select>
          </label>` : ''}
        ${badHtml}
        <div id="restore-warn" class="hidden fs-base danger">Replacing overwrites that project on this device, including its snapshots. Consider backing up first.</div>
        <div id="restore-settings-note" class="hidden fs-base muted">Your text, lens words, goals and layout will be replaced by the backup’s. Templates and presets are added beside yours.</div>
      </div>
      <div class="modal-foot flex justify-between gap-1 wrap">
        <button id="rs-backup-first" class="btn btn-surface">Back up current projects first</button>
        <div class="flex gap-1"><button data-close-modal class="btn btn-surface">Cancel</button><button id="rs-go"
          class="btn btn-cyan" ${good.length || extras ? '' : 'disabled'}>Restore</button></div>
      </div>`, true);
  const bg = $('modal-bg');
  const settingsMode = () => (parsed.settings && $('rs-settings').checked ? $('rs-settings-mode').value : null);
  const notesOn = () => !!(notes.length && $('rs-notes').checked);
  const update = () => {
    const chosen = good.filter(it => bg.querySelector(`[data-rcheck="${it.idx}"]`).checked);
    const replacing = chosen.filter(it => bg.querySelector(`[data-rmode="${it.idx}"]`)?.value === 'replace').length;
    const sm = settingsMode();
    $('restore-warn').classList.toggle('hidden', !replacing);
    $('restore-settings-note').classList.toggle('hidden', sm !== 'all');
    $('rs-go').disabled = !chosen.length && !sm && !notesOn();
    const what = [chosen.length ? `${chosen.length} project${chosen.length === 1 ? '' : 's'}${replacing ? ` (${replacing} replaced)` : ''}`
      : '', notesOn() ? 'loose notes' : '', sm ? 'settings' : ''].filter(Boolean).join(' and ');
    $('rs-go').textContent = what ? `Restore ${what}` : 'Restore';
    $('rs-go').className = `btn ${replacing ? 'btn-pink' : 'btn-cyan'}`;
  };
  bg.querySelectorAll('[data-rcheck],[data-rmode],#rs-settings,#rs-settings-mode,#rs-notes').forEach(el => el.onchange = update);
  update();
  $('rs-backup-first').onclick = () => backupAllProjects();
  $('rs-go').onclick = async () => {
    const chosen = good.filter(it => bg.querySelector(`[data-rcheck="${it.idx}"]`).checked)
      .map(it => ({ it, mode: bg.querySelector(`[data-rmode="${it.idx}"]`)?.value || 'copy' }));
    const sm = settingsMode();
    $('rs-go').disabled = true; $('rs-go').textContent = 'Restoring…';
    await restoreProjects(chosen, sm ? { prefs: parsed.settings, mode: sm } : null, notesOn() ? notes : null);
  };
}

// settings: { prefs, mode } — "add" brings in templates, presets and project templates;
// "all" also replaces text, lens words, goals and layout. Undo is offered for either.
export function restoreSettings({ prefs: incoming, mode }) {
  const parts = mode === 'all' ? SETTINGS_PARTS : ['templates', 'presets', 'projects'];
  const before = mergeImportedPrefs(incoming, parts);
  if (!before) { toast('Couldn’t restore your settings: this device’s storage is full'); return null; }
  const apply = () => { applyTypography(); applyLensPrefs(); applyLayout(); renderMixes(); };
  apply();
  return () => { replacePrefs(before); apply(); };
}

export async function restoreProjects(chosen, settings = null, notes = null) {
  await flushSaves();
  let restored = 0, lastEntry = null, lastProj = null, reloadActive = null;
  for (const { it, mode } of chosen) {
    const proj = JSON.parse(JSON.stringify(it.project));
    try {
      const existing = mode === 'replace' && it.registryId ? Projects.get(it.registryId) : null;
      if (existing && await inUse(existing.dbName)) { toast(`“${existing.title}” is open in another tab, so it wasn’t replaced`); continue; }
      if (existing) {
        await FableDB.saveFull(proj, existing.dbName);
        Object.assign(existing, Projects.summarize(proj));
        // A linked file gets the restored version the next time this project is open.
        if (existing.file) existing.file.dirty = true;
        Projects.write();
        if (existing.id === Projects.data.activeId) reloadActive = { entry: existing, proj };
        lastEntry = existing; lastProj = proj;
      } else {
        const dbName = Projects.newDbName();
        if (it.registryId && Projects.get(it.registryId)) proj.meta.title = `${proj.meta.title || 'Untitled'} (Restored)`;
        proj.meta.id = uid('proj');
        await FableDB.saveFull(proj, dbName);
        lastEntry = Projects.add(dbName, proj); lastProj = proj;
      }
      restored++;
    } catch (err) {
      toast(`Couldn't restore "${it.summary.title}"`);
    }
  }
  const undoSettings = settings ? restoreSettings(settings) : null;
  const added = notes ? mergeNotes(notes) : 0;
  closeModal();
  try {
    if (reloadActive) await activate(reloadActive.entry, reloadActive.proj);
    else if (restored === 1 && lastEntry) await activate(lastEntry, lastProj);
  } catch (_) { toast(`“${lastEntry.title}” was restored, but it’s damaged and couldn’t be opened`); return; }
  const msg = [chosen.length ? `${restored} project${restored === 1 ? '' : 's'}` : '',
    notes ? (added ? noteCount(added) : 'no loose notes you didn’t already have') : '', undoSettings ? 'your settings' : ''].filter(Boolean)
    .join(' and ');
  if (undoSettings) toast(`Restored ${msg}`, 'Undo settings', () => { undoSettings(); toast('Settings put back as they were'); });
  else toast(`Restored ${msg || 'nothing'}`);
  if (restored > 1) openProjectsModal();
  refreshHome();
}

export function handleBackupFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    const parsed = readBackupFile(String(r.result || ''));
    if (!parsed.ok) { toast(parsed.error); return; }
    openRestoreModal(parsed, file.name);
  };
  r.onerror = () => toast("Couldn't read that file");
  r.readAsText(file);
}

// Gentle reminder when there has been no full backup for a week.
export function maybeRemindBackup() {
  const d = Projects.data, now = Date.now(), DAY = 86400000;
  const oldest = Math.min(...Projects.list().map(p => Date.parse(p.createdAt || '') || now));
  const last = Date.parse(d.lastBackupAt || '') || 0;
  const due = last ? now - last > 7 * DAY : now - oldest > DAY;
  if (!due || now - (Date.parse(d.lastBackupReminderAt || '') || 0) < DAY) return;
  d.lastBackupReminderAt = new Date().toISOString(); Projects.write();
  toast(last ? `Last full backup was ${relTime(d.lastBackupAt)}` : "You haven't backed up your projects yet", 'Back up now', () => backupAllProjects());
}
