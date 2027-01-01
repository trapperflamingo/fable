// Entry point: lifecycle listeners and startup.
//
// Fable, a writing studio. Copyright (C) 2026 Trapper Flamingo.
// SPDX-License-Identifier: AGPL-3.0-only, with the additional permissions in LICENSE-EXCEPTIONS.txt.
import './connect.js';
import { FableDB, LEGACY_DB, StorageHealth } from './core/db.js';
import { ManuscriptIndexer } from './core/indexer.js';
import { migrateProjectData } from './core/project-factory.js';
import { startErrorLog } from './core/error-log.js';
import { logged } from './core/problems.js';
import { Projects, REGISTRY_KEY } from './core/registry.js';
import { S, flushSaves, haltSaving, keepLastWords, markDoc, markMeta, savedLabel } from './core/state.js';
import { inMemory } from './core/storage.js';
import { $, toast } from './core/dom.js';
import { AutoBackup } from './features/auto-backup.js';
import { maybeRemindBackup } from './features/backup.js';
import { FileLink } from './features/file-link.js';
import { handleLaunchAction, launchAction } from './features/launch-actions.js';
import { loadNotes, takeStash } from './core/loose-notes.js';
import { drawUpdates, coverWithHome, goHome, opensHome } from './ui/home.js';
import { bootUI } from './ui/boot.js';
import { bindGlobalEvents } from './ui/events.js';
import { applyLayout, initPaneResizers } from './ui/layout.js';
import { initCalmWriting } from './ui/calm-writing.js';
import { followPrefs, loadLibrary, onLibraryError } from './core/prefs.js';
import { renderStaticPopovers } from './ui/static-popovers.js';
import { lastHere, showInUse, takeRequest } from './ui/other-tab.js';
import { showMemoryNotice, showUnreadable } from './ui/startup-problem.js';
import { claim, takeOver } from './core/tabs.js';
import { redrawHome } from './core/calls.js';
import { offerTourOnce } from './ui/tour.js';
import { offerReports } from './ui/report-problem.js';
import { startUpdates } from './ui/updates.js';

startErrorLog(); offerReports();
// Something is on screen, so js/early.js needn't say Fable couldn't start.
function shown() { document.documentElement.dataset.shown = ''; $('start-failed')?.remove(); }

// The open project, with a second try, because a database can be briefly out of reach just
// after a phone wakes up. Undefined means it's there but can't be read.
async function openLast(entry) {
  for (const wait of [400, 1200, 0]) {
    try { return await FableDB.load(entry.dbName); }
    catch (err) { logged('couldn’t read the project')(err); if (wait) await new Promise(r => setTimeout(r, wait)); }
  }
  return undefined;
}
// Stores a project that has never been stored. If that fails, all of it stays marked as
// unsaved, so the Book's foot says so and the next change tries again.
async function saveNew() {
  try { await FableDB.saveFull(S.state); }
  catch (err) { logged('couldn’t save a new project')(err); markMeta(); S.state.documents.forEach(d => markDoc(d.id)); }
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepLastWords(); });

window.addEventListener('pagehide', keepLastWords);

window.addEventListener('beforeunload', keepLastWords);

document.addEventListener('DOMContentLoaded', async () => {
  // Home covers the studio from the first moment, unless Fable was opened for a purpose or
  // the writer has asked for their last project.
  const action = launchAction(), take = takeRequest(), home = action ? action === 'note' : take ? take.home : opensHome();
  if (home) coverWithHome();
  renderStaticPopovers();
  applyLayout(); initPaneResizers(); initCalmWriting();
  bindGlobalEvents();
  await Projects.ensure();
  window.addEventListener('storage', (e) => { if (e.key === REGISTRY_KEY) { Projects.follow(); redrawHome(); } });
  followPrefs(applyLayout);
  // Templates and presets, from their own database, before anything lists them.
  await loadLibrary();
  onLibraryError(() => toast('Couldn’t save your templates and presets: this device’s storage may be full'));
  if (await loadNotes()) await takeStash();
  else toast('Couldn’t read your loose notes. They’re still on this device: reload to try again.');
  let entry = Projects.active();
  if (entry && take?.db === entry.dbName) await takeOver(entry.dbName);
  else if (entry && !await claim(entry.dbName)) {
    // With a different project in each tab, reloading one brings back its own.
    const own = lastHere();
    if (own && own.id !== entry.id && await claim(own.dbName)) { entry = own; Projects.data.activeId = own.id; }
    else { showInUse(entry); shown(); document.documentElement.dataset.ready = ''; return; }
  }
  if (entry) {
    const loaded = await openLast(entry);
    // Stop here: carrying on would show an empty project and save it over the writer's work.
    if (loaded === undefined) { haltSaving(); showUnreadable(entry); shown(); document.documentElement.dataset.ready = ''; return; }
    if (FableDB.tookLast(entry.dbName) && entry.file) entry.file.dirty = true; // its file hasn't had them either
    FableDB.useDb(entry.dbName);
    if (loaded) S.state = migrateProjectData(loaded);
    else await saveNew();
  } else {
    // First run: a blank project to write in, which goes if it's never used (projects.js).
    await claim(LEGACY_DB);
    FableDB.useDb(LEGACY_DB);
    await saveNew();
    const starter = Projects.add(LEGACY_DB, S.state); starter.starter = true;
    Projects.data.activeId = starter.id;
    Projects.write();
  }
  try { ManuscriptIndexer.indexAll(S.state.documents); bootUI(); shown(); }
  catch (err) { // damaged in a way nothing repaired: say so, and offer the other projects
    logged('couldn’t show the project')(err);
    haltSaving(); showUnreadable(Projects.active(), S.state); shown(); document.documentElement.dataset.ready = ''; return;
  }
  if (inMemory) { showMemoryNotice(inMemory); $('save-pill').textContent = savedLabel(); }
  // First visit: offer the one-minute tour (once, as a toast), when the studio is in view.
  if (home) { goHome({ focusNote: action === 'note' }); document.addEventListener('fable:studio', () => offerTourOnce(), { once: true }); }
  else offerTourOnce();
  // Opened from a home-screen shortcut or a share from another app.
  const launched = handleLaunchAction();
  // Ask the browser not to evict the manuscript under disk pressure. Fire and forget: the
  // answer only affects what the Projects dialog reports, never whether Fable runs.
  void StorageHealth.request();
  await AutoBackup.init();
  // Desktop: finish saving linked files and the final automatic backup before the window closes.
  const life = window.fableDesktop?.lifecycle;
  if (life) {
    life.onBeforeQuit(async () => {
      try { await flushSaves(); await FileLink.flush(); await AutoBackup.beforeQuit(); }
      catch (err) { logged('couldn’t finish saving')(err); } finally { life.quitReady(); }
    });
    life.enableQuitHook();
  }
  await FileLink.init();
  if (!(AutoBackup.settings?.enabled && AutoBackup.settings?.folderOk)) setTimeout(maybeRemindBackup, 4000);
  startUpdates(drawUpdates);
  await launched;
  document.documentElement.dataset.ready = ''; // the tests wait for this
});

// Offline and installable on the web. The desktop app serves files locally and skips this, and
// sandboxed preview frames refuse service workers, where registration simply rejects and Fable
// carries on online-only. Asking for it at all throws in the strictest frames.
let workers = null;
try { workers = navigator.serviceWorker; } catch (_) { /* no offline copy here */ }
if (location.protocol.startsWith('http') && !window.fableDesktop && workers) {
  window.addEventListener('load', () => { workers.register('sw.js').catch(() => { /* online only */ }); });
}
