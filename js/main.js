// Entry point: lifecycle listeners and startup.
import { FableDB, LEGACY_DB, StorageHealth } from './core/db.js';
import { ManuscriptIndexer } from './core/indexer.js';
import { migrateProjectData } from './core/project-factory.js';
import { Projects } from './core/registry.js';
import { S, flushSaves } from './core/state.js';
import { toast } from './core/dom.js';
import { AutoBackup } from './features/auto-backup.js';
import { maybeRemindBackup } from './features/backup.js';
import { FileLink } from './features/file-link.js';
import { handleLaunchAction, launchAction } from './features/launch-actions.js';
import { loadNotes, takeStash } from './core/loose-notes.js';
import { coverWithHome, goHome, opensHome, setFirstRun } from './ui/home.js';
import { bootUI } from './ui/boot.js';
import { bindGlobalEvents } from './ui/events.js';
import { applyLayout, initPaneResizers } from './ui/layout.js';
import { initCalmWriting } from './ui/calm-writing.js';
import { loadLibrary, onLibraryError } from './core/prefs.js';
import { renderStaticPopovers } from './ui/static-popovers.js';
import { offerTourOnce } from './ui/tour.js';

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushSaves(); });

window.addEventListener('pagehide', () => { void flushSaves(); });

window.addEventListener('beforeunload', () => { void flushSaves(); });

document.addEventListener('DOMContentLoaded', async () => {
  // Home covers the studio from the first moment, unless Fable was opened for a purpose or
  // the writer has asked for their last project.
  const action = launchAction(), home = action ? action === 'note' : opensHome();
  if (home) coverWithHome();
  renderStaticPopovers();
  applyLayout(); initPaneResizers(); initCalmWriting();
  bindGlobalEvents();
  await Projects.ensure();
  // Templates and presets, from their own database, before anything lists them.
  await loadLibrary();
  onLibraryError(() => toast('Couldn’t save your templates and presets: this device’s storage may be full'));
  if (await loadNotes()) await takeStash();
  const entry = Projects.active();
  if (entry) {
    FableDB.useDb(entry.dbName);
    const loaded = await FableDB.load();
    if (loaded) S.state = migrateProjectData(loaded);
    else await FableDB.saveFull(S.state).catch(() => {});
  } else {
    // First run: start with the "Neon Tide" sample in the original database.
    FableDB.useDb(LEGACY_DB);
    await FableDB.saveFull(S.state).catch(() => {});
    Projects.data.activeId = Projects.add(LEGACY_DB, S.state).id;
    Projects.write();
    setFirstRun();
  }
  ManuscriptIndexer.indexAll(S.state.documents);
  bootUI();
  // First visit: offer the one-minute tour (once, as a toast), when the studio is in view.
  if (home) { goHome({ focusNote: action === 'note' }); document.addEventListener('fable:studio', () => offerTourOnce(), { once: true }); }
  else offerTourOnce();
  // Opened from a home-screen shortcut or a share from another app.
  void handleLaunchAction();
  // Ask the browser not to evict the manuscript under disk pressure. Fire and forget: the
  // answer only affects what the Projects dialog reports, never whether Fable runs.
  void StorageHealth.request();
  await AutoBackup.init();
  // Desktop: finish saving linked files and the final automatic backup before the window closes.
  const life = window.fableDesktop?.lifecycle;
  if (life) {
    life.onBeforeQuit(async () => {
      try { await flushSaves(); await FileLink.flush(); await AutoBackup.beforeQuit(); }
      catch (_) {} finally { life.quitReady(); }
    });
    life.enableQuitHook();
  }
  await FileLink.init();
  if (!(AutoBackup.settings?.enabled && AutoBackup.settings?.folderOk)) setTimeout(maybeRemindBackup, 4000);
});
