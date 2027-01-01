// Global event wiring.
import { untitled } from '../core/craft.js';
import { createProject, openProjectsModal, renderInspector, renderWorkspace } from '../core/calls.js';
import { $, announce, atHome, downloadBlob, fitTitleInput, isCoarsePointer, isCompactViewport, showOwnFiles, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { BACKUP_FORMAT, sanitizeProject } from '../core/sanitize.js';
import { SoundEngine } from '../core/sound.js';
import { S, getDoc, markMeta } from '../core/state.js';
import { esc } from '../core/utils.js';
import { Projects } from '../core/registry.js';
import { applyInspector } from './layout.js';
import { AutoBackup, openAutoBackupModal } from '../features/auto-backup.js';
import { backupAllProjects, handleBackupFile } from '../features/backup.js';
import { FileLink, openFileDialog, openFileModal, saveNow, saveProjectAs, showFileInFolder } from '../features/file-link.js';
import { openNewProjectModal, openProject } from '../features/projects.js';
import { UndoStack } from '../core/undo.js';
import { openReadThrough } from './read-through.js';
import { closeDrawers, createDoc, relabelForCraft, selectDoc, setTheme, setView, syncDrawerScrim, toggleInspectorPane, toggleBookPane } from './actions.js';
import { openCommandPalette } from './command-palette.js';
import { openCompileModal } from './compile.js';
import { openBetaReadersModal } from '../features/beta-copy.js';
import { openPasses } from './passes.js';
import { startTour } from './tour.js';
import { openBeatModal, openCollectionModal, openCommentModal } from './dialogs.js';
import { openShortcutsModal } from './shortcuts.js';
import { openAboutModal } from './about.js';
import { actionFor, capture as keyCapture } from './keymap.js';
import { openCustomize } from './customize-panel.js';
import { bindBookSwipe } from './book-swipe.js';
import { toggleCalm } from './calm-writing.js';
import { goHome } from './home.js';
import { atNotes, notesKey, openLooseNotes } from './notes-page.js';
import { bindDocMenu, trashDoc } from './doc-menu.js';
import { bindPickBar, bindPicking, clearPicks, countDragged, dragIdsFor } from './multi-select.js';
import { openInboxModal } from '../features/inbox.js';
import { openQuickCapture } from '../features/quick-capture.js';
import { openFindModal } from './find-replace.js';
import { closeModal, closePopovers } from './modal.js';
import { openImportWriting } from './import-writing.js';
import { openReportProblem } from './report-problem.js';
import { runSelfCheckModal } from './self-check.js';
import { openUpdates } from './updates.js';
import { moveDocIn, moveDocOut, moveDocStep, placementText, renderBook, reorderDocs } from './book.js';
import { lastPlanView } from './workspace.js';

const isTextField = (el) => !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable);

// The project menu opens with the last few other projects, so switching takes two clicks.
function drawRecentProjects() {
  const others = Projects.list().filter(p => p.id !== Projects.data.activeId).slice(0, 4);
  $('project-recent').className = others.length ? 'flex flex-col gap-1 mb-2 pb-2 border-b' : 'hidden';
  $('project-recent').innerHTML = others.length ? `<div class="label-xs mb-1">Switch to</div>${others.map(p =>
    `<button class="btn" data-switch="${esc(p.id)}"><span class="truncate">${esc(p.title || untitled(p.craft))}</span></button>`).join('')}` : '';
  $('project-recent').querySelectorAll('[data-switch]').forEach(b => b.onclick = () => { closePopovers(); openProject(b.dataset.switch); });
}

export function bindGlobalEvents() {
  $('proj-title-input').oninput = (e) => { S.state.meta.title = e.target.value; fitTitleInput(e.target); markMeta(); };
  $('btn-toggle-book').onclick = toggleBookPane;
  $('btn-toggle-insp').onclick = toggleInspectorPane;
  $('drawer-scrim').onclick = closeDrawers;
  $('btn-close-insp-sheet').onclick = closeDrawers;
  $('btn-zen').onclick = () => document.body.classList.toggle('zen-mode');
  $('zen-exit').onclick = () => document.body.classList.remove('zen-mode');
  $('btn-cmd').onclick = openCommandPalette;
  $('btn-find').onclick = openFindModal;
  $('btn-beats').onclick = openBeatModal;
  $('rail-new').onclick = () => createDoc('manuscript', 'scene');
  $('btn-add-folder').onclick = () => createDoc('manuscript', 'folder');

  document.querySelectorAll('.tab-btn[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
  // The phone's tabs are chosen in Customize › Layout and redrawn when they change, so
  // their clicks are handled once, on the bar itself.
  document.querySelector('.mobile-bottom-nav').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'mnav-idea') openQuickCapture();
    else if (b.id === 'mnav-plan') setView(lastPlanView);
    else if (b.dataset.view) setView(b.dataset.view);
  });
  // The Plan switcher is redrawn with each view, so its clicks are handled here.
  $('workspace-pane').addEventListener('click', (e) => {
    const t = e.target.closest('[data-plan-view]');
    if (t) setView(t.dataset.planView);
  });
  document.querySelectorAll('.insp-tab').forEach(b => b.onclick = () => { S.activeInspTab = b.dataset.insp; renderInspector(); });

  const togglePop = (id) => (e) => {
    e.stopPropagation();
    const el = $(id), h = el.classList.contains('hidden');
    closePopovers();
    if (h) { el.classList.remove('hidden'); e.currentTarget.setAttribute('aria-expanded', 'true'); }
  };
  $('btn-studio').onclick = togglePop('studio-pop');
  $('btn-projects').onclick = (e) => {
    togglePop('project-pop')(e);
    if ($('project-pop').classList.contains('hidden')) return;
    drawRecentProjects();
    const r = $('btn-projects').getBoundingClientRect();
    $('project-pop').style.left = `${Math.max(12, Math.min(r.left - 8, innerWidth - 260))}px`;
  };
  $('btn-compile').onclick = () => { closePopovers(); openCompileModal(); };
  $('btn-sound').onclick = togglePop('sound-pop');
  $('btn-sprint').onclick = togglePop('sprint-pop');

  // Studio Menu actions (including mobile quick-tool shortcuts)
  $('studio-pop').querySelectorAll('[data-th]').forEach(b => b.onclick = () => { setTheme(b.dataset.th); closePopovers(); });
  $('m-text').onclick = () => { closePopovers(); openCustomize('text'); };
  $('m-cmd').onclick = () => { closePopovers(); openCommandPalette(); };
  $('m-beats').onclick = () => { closePopovers(); openBeatModal(); };
  $('m-sprint').onclick = (e) => { e.stopPropagation(); closePopovers(); $('sprint-pop').classList.remove('hidden'); };
  $('m-sound').onclick = (e) => { e.stopPropagation(); closePopovers(); $('sound-pop').classList.remove('hidden'); };
  $('m-zen').onclick = () => { closePopovers(); document.body.classList.toggle('zen-mode'); };
  $('btn-home').onclick = () => goHome();
  $('m-home').onclick = () => goHome();
  $('m-notes').onclick = () => { closePopovers(); openLooseNotes(); };
  $('m-calm').onclick = () => { closePopovers(); toggleCalm(); };
  $('m-compile').onclick = () => { closePopovers(); openCompileModal(); };
  $('m-selfcheck').onclick = () => { closePopovers(); runSelfCheckModal(); };
  $('m-report').onclick = () => { closePopovers(); openReportProblem(); };
  $('m-exp').onclick = () => {
    closePopovers();
    void downloadBlob(new Blob([JSON.stringify(S.state, null, 2)], { type: 'application/json' }), `${S.state.meta.title || 'fable'}.fable`, 'Exported .fable archive');
  };
  showOwnFiles($('file-import')); showOwnFiles($('file-restore'));
  $('m-imp').onclick = () => { closePopovers(); $('file-import').click(); };
  $('file-import').onchange = (e) => {
    const picked = [...(e.target.files || [])], f = picked[0]; if (!f) return;
    if (!/\.(fable|fablebackup|json)$/i.test(f.name)) {
      if (/\.(fdx|fountain|spmd)$/i.test(f.name)) toast('That’s a script. Start a screenplay, then choose Import in Compile.');
      else void openImportWriting(picked.filter(x => !/\.(fable|fablebackup|json)$/i.test(x.name)));
      e.target.value = ''; return;
    }
    const r = new FileReader();
    r.onload = async () => {
      try {
        const p = JSON.parse(r.result);
        if (p?.format === BACKUP_FORMAT) { handleBackupFile(f); e.target.value = ''; return; }
        const clean = sanitizeProject(p);
        if (clean.ok) {
          clean.project.meta.updatedAt = new Date().toISOString();
          await createProject(clean.project);
          toast(`Imported "${clean.project.meta.title || 'Untitled'}" as a new project`);
        } else toast(`Invalid .fable archive: ${clean.error}`);
      } catch (_) { toast('That file is damaged or isn’t a Fable project, so nothing was added'); }
      e.target.value = '';
    };
    r.readAsText(f);
  };
  $('m-projects').onclick = () => { closePopovers(); openProjectsModal(); };
  $('m-backup').onclick = () => { closePopovers(); backupAllProjects(); };
  // Shown wherever backups can actually be written: a folder on the desktop, the browser's
  // private storage on the web.
  $('m-read').onclick = () => { closePopovers(); openReadThrough(); };
  $('m-beta').onclick = () => { closePopovers(); openBetaReadersModal(); };
  $('m-passes').onclick = () => { closePopovers(); openPasses(); };
  $('m-tour').onclick = () => { closePopovers(); startTour(); };
  $('pass-line').onclick = () => openPasses();
  $('m-about').onclick = () => { closePopovers(); openAboutModal(); };
  $('m-keys').onclick = () => { closePopovers(); openShortcutsModal(); };
  $('m-customize').onclick = () => { closePopovers(); openCustomize(); };
  $('m-autobackup').classList.toggle('hidden', !AutoBackup.available);
  // The Book's add buttons name whatever this project writes — Scene, Poem or Song.
  relabelForCraft();
  $('m-autobackup').onclick = () => { closePopovers(); openAutoBackupModal(); };
  if (window.fableDesktop?.onMenu) window.fableDesktop.onMenu((a) => {
    closePopovers();
    if (a === 'projects') openProjectsModal();
    else if (a === 'file-open') openFileDialog('disk');
    else if (a === 'file-save') saveNow();
    else if (a === 'file-save-as') saveProjectAs();
    else if (a === 'file-show') showFileInFolder();
    else if (a === 'drive-open') openFileDialog('drive');
    else if (a === 'drive-save') saveProjectAs('drive');
    else if (a === 'drive-settings') FileLink.api?.openSettings?.();
    else if (a === 'auto-backup') openAutoBackupModal();
    else if (a === 'restore') $('file-restore').click();
    else if (a === 'updates') void openUpdates({ now: true });
    else if (a === 'backup-now') {
      if (AutoBackup.settings?.folder) { AutoBackup.markDirty(); AutoBackup.run().then(r => r.ok && toast('Backup saved to your backup folder')); }
      else backupAllProjects();
    }
  });
  $('m-restore').onclick = () => { closePopovers(); $('file-restore').click(); };
  $('file-restore').onchange = (e) => { handleBackupFile(e.target.files?.[0]); e.target.value = ''; };
  $('btn-file').onclick = () => { closePopovers(); openFileModal(); };
  // Narrow windows hide the file chip; the project menu offers the same thing.
  $('m-file').classList.toggle('hidden', !FileLink.available);
  $('m-file').onclick = () => { closePopovers(); openFileModal(); };
  $('m-blank').onclick = () => { closePopovers(); openNewProjectModal(); };

  // Soundscapes wiring
  $('snd-toggle').onclick = async () => { await SoundEngine.setPlaying(!SoundEngine.playing); $('snd-toggle').textContent = SoundEngine.playing ? 'Mute' : 'Play'; };
  $('snd-rain').oninput = (e) => { SoundEngine.rain = e.target.value / 100; SoundEngine.applyGains(); };
  $('snd-ocean').oninput = (e) => { SoundEngine.ocean = e.target.value / 100; SoundEngine.applyGains(); };
  $('snd-synth').oninput = (e) => { SoundEngine.synth = e.target.value / 100; SoundEngine.applyGains(); };
  $('snd-keys').onchange = (e) => { SoundEngine.keyclicks = e.target.checked; };
  $('snd-sync').onchange = (e) => { SoundEngine.syncSprint = e.target.checked; };

  // Sprint timer
  const updSp = () => { $('sprint-label').textContent = `${String(Math.floor(S.sprintSec / 60)).padStart(2, '0')}:${String(S.sprintSec % 60).padStart(2, '0')}`; };
  $('sp-start').onclick = () => {
    if (S.sprintRun) { clearInterval(S.sprintTimer); S.sprintRun = false; $('sp-start').textContent = 'Resume'; if (SoundEngine.syncSprint) void SoundEngine.setPlaying(false); }
    else {
      S.sprintRun = true; $('sp-start').textContent = 'Pause';
      if (SoundEngine.syncSprint) { void SoundEngine.setPlaying(true); $('snd-toggle').textContent = 'Mute'; }
      S.sprintTimer = setInterval(() => {
        S.sprintSec--; updSp();
        if (S.sprintSec <= 0) {
          clearInterval(S.sprintTimer);
          S.sprintRun = false;
          $('sp-start').textContent = 'Start';
          if (SoundEngine.syncSprint) void SoundEngine.setPlaying(false);
          toast('Writing Sprint Complete!');
        }
      }, 1000);
    }
  };
  const resetSp = () => {
    clearInterval(S.sprintTimer); S.sprintRun = false;
    S.sprintSec = Math.max(1, parseInt($('sp-mins').value, 10) || 15) * 60;
    $('sp-start').textContent = 'Start'; updSp();
  };
  $('sp-reset').onclick = resetSp;
  $('sp-mins').onchange = resetSp;

  // Delegated Book events (click, touch reorder, delete, DnD)
  const tree = $('book-tree');
  // Touch screens: reorder and delete buttons appear only in Edit mode, and a row can be
  // swiped left to move it to the Trash.
  $('btn-book-edit').onclick = () => {
    const on = !$('book-pane').classList.contains('book-editing');
    $('book-pane').classList.toggle('book-editing', on);
    $('btn-book-edit').setAttribute('aria-pressed', String(on));
    $('btn-book-edit').textContent = on ? 'Done' : 'Edit';
    if (!on) clearPicks();
  };
  bindBookSwipe(tree);
  bindDocMenu(tree, 'book');
  bindPicking(tree); bindPickBar();
  tree.addEventListener('click', (e) => {
    const mvUp = e.target.closest('[data-move-up]');
    if (mvUp) { e.stopPropagation(); moveDocStep(mvUp.dataset.moveUp, -1); return; }
    const mvDown = e.target.closest('[data-move-down]');
    if (mvDown) { e.stopPropagation(); moveDocStep(mvDown.dataset.moveDown, 1); return; }
    const addCat = e.target.closest('[data-add-cat]');
    if (addCat) { createDoc(addCat.dataset.addCat, addCat.dataset.addCat === 'manuscript' ? 'scene' : 'note'); return; }
    if (e.target.closest('#btn-new-col')) { openCollectionModal(); return; }
    const del = e.target.closest('[data-del-id]');
    if (del) { e.stopPropagation(); trashDoc(del.dataset.delId); return; }
    const editCol = e.target.closest('[data-edit-col]');
    if (editCol) { e.stopPropagation(); openCollectionModal(editCol.dataset.editCol); return; }
    const colEl = e.target.closest('[data-col-id]');
    if (colEl) {
      S.state.meta.activeCollectionId = colEl.dataset.colId;
      if (S.state.meta.activeView === 'trash') S.state.meta.activeView = 'editor';
      markMeta(); renderBook(); renderWorkspace(); closeDrawers(); return;
    }
    if (e.target.closest('[data-open-inbox]')) { openInboxModal(); return; }
    if (e.target.closest('[data-open-trash]')) { setView('trash'); renderBook(); return; }
    const row = e.target.closest('[data-doc-id]');
    if (row) selectDoc(row.dataset.docId);
  });
  // Book rows are reachable by Tab; Enter and Space open them.
  tree.addEventListener('keydown', (e) => {
    // Alt + arrows: move the focused item without dragging.
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.startsWith('Arrow')) {
      const row = e.target.closest('.book-row[data-doc-id]'); if (!row) return;
      e.preventDefault();
      const id = row.dataset.docId, d = getDoc(id);
      const moved = e.key === 'ArrowUp' ? moveDocStep(id, -1) : e.key === 'ArrowDown' ? moveDocStep(id, 1)
        : e.key === 'ArrowRight' ? moveDocIn(id) : moveDocOut(id);
      const again = tree.querySelector(`.book-row[data-doc-id="${CSS.escape(id)}"]`);
      again?.focus();
      announce(moved ? `Moved “${d.title}” to ${placementText(id)}`
        : `“${d.title}” can’t move ${{ ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'into a folder from here',
        ArrowLeft: 'out of a folder from here' }[e.key]}`);
      return;
    }
    // Up, Down, Home and End go from row to row.
    if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) && !e.shiftKey && !e.ctrlKey && !e.metaKey && e.target.matches('.book-row')) {
      const all = [...tree.querySelectorAll('.book-row')], at = all.indexOf(e.target);
      e.preventDefault();
      all[{ ArrowUp: Math.max(0, at - 1), ArrowDown: Math.min(all.length - 1, at + 1), Home: 0, End: all.length - 1 }[e.key]].focus();
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.closest('button')) return; // buttons already handle both keys natively
    const row = e.target.closest('.book-row');
    if (!row) return;
    e.preventDefault();
    row.click();
  });
  tree.addEventListener('dragstart', (e) => {
    const row = e.target.closest('[data-doc-id]');
    if (!row) return;
    S.dragDocId = row.dataset.docId; S.dragIds = dragIdsFor(S.dragDocId);
    countDragged(e);
    // After the browser has taken its picture of the row, fade what's being moved.
    setTimeout(() => tree.querySelectorAll('.book-row[data-doc-id]').forEach(r => r.classList.toggle('is-dragging', S.dragIds.includes(r.dataset.docId))));
  });
  tree.addEventListener('dragend', () => {
    S.dragDocId = null; S.dragIds = [];
    tree.querySelectorAll('.is-dragging, .drop-before, .drop-after, .drop-inside').forEach(r => r.classList.remove('is-dragging', 'drop-before', 'drop-after', 'drop-inside'));
  });
  tree.addEventListener('dragover', (e) => {
    const row = e.target.closest('[data-doc-id]');
    if (!row || !S.dragDocId || S.dragIds.includes(row.dataset.docId)) return;
    e.preventDefault();
    row.classList.remove('drop-before', 'drop-after', 'drop-inside');
    const r = row.getBoundingClientRect(), y = e.clientY - r.top;
    if (row.dataset.type === 'folder' && y > r.height * 0.25 && y < r.height * 0.75) row.classList.add('drop-inside');
    else if (y < r.height / 2) row.classList.add('drop-before');
    else row.classList.add('drop-after');
  });
  tree.addEventListener('dragleave', (e) => {
    const row = e.target.closest('[data-doc-id]');
    if (row) row.classList.remove('drop-before', 'drop-after', 'drop-inside');
  });
  tree.addEventListener('drop', (e) => {
    const row = e.target.closest('[data-doc-id]');
    if (!row || !S.dragDocId) return;
    e.preventDefault();
    const pos = row.classList.contains('drop-inside') ? 'inside' : row.classList.contains('drop-before') ? 'before' : 'after';
    row.classList.remove('drop-before', 'drop-after', 'drop-inside');
    const ids = S.dragIds;
    S.dragDocId = null; S.dragIds = [];
    reorderDocs(ids, row.dataset.docId, pos);
  });
  // Delegated Linked-Entity Quick-Peek (Hover on desktop, Tap-to-Peek on touch)
  const ws = $('workspace-pane'), qp = $('quick-peek');
  const showQuickPeek = (pill) => {
    const ent = getDoc(pill.dataset.eid); if (!ent) return;
    const bl = ManuscriptIndexer.getBacklinks(ent.id, S.state.documents);
    qp.innerHTML = `<div class="flex justify-between items-center mb-1"><strong>${esc(ent.title)}</strong><span class="pill cyan">${esc(ent.category)}</span></div>
        <div class="gold fs-sm mb-1">${esc(ent.role || ent.atmosphere || '')}</div>
        <div class="text-1 fs-sm mb-2">${esc(ent.synopsis || ent.content.slice(0, 110))}</div>
        <div class="flex justify-between items-center border-t pt-2">
          <span class="mono muted fs-xs">In ${bl.length} scene(s)</span>
          <button id="qp-open-btn" class="btn btn-cyan btn-sm">Open Profile →</button>
        </div>`;
    const r = pill.getBoundingClientRect();
    qp.style.left = Math.min(window.innerWidth - 285, Math.max(12, r.left)) + 'px';
    qp.style.top = Math.min(window.innerHeight - 175, Math.max(56, r.bottom + 8)) + 'px';
    qp.classList.remove('hidden');
    const openBtn = $('qp-open-btn');
    if (openBtn) openBtn.onclick = () => { qp.classList.add('hidden'); selectDoc(ent.id); };
  };
  ws.addEventListener('click', (e) => {
    const pill = e.target.closest('.linked-pill');
    if (!pill) return;
    e.stopPropagation();
    if (isCoarsePointer()) { showQuickPeek(pill); }
    else { qp.classList.add('hidden'); selectDoc(pill.dataset.eid); }
  });
  ws.addEventListener('mouseover', (e) => {
    if (isCoarsePointer()) return;
    const pill = e.target.closest('.linked-pill');
    if (pill) showQuickPeek(pill);
  });
  ws.addEventListener('mouseout', (e) => {
    if (isCoarsePointer()) return;
    if (e.target.closest('.linked-pill') && !e.relatedTarget?.closest('#quick-peek')) qp.classList.add('hidden');
  });
  qp.addEventListener('mouseleave', () => { if (!isCoarsePointer()) qp.classList.add('hidden'); });

  // Virtual Keyboard & Viewport Resize Adaptation
  if (window.visualViewport) {
    const onVvResize = () => {
      const shell = document.querySelector('.app-shell');
      if (!isCompactViewport()) {
        document.body.classList.remove('kbd-open');
        if (shell) shell.style.height = '';
        return;
      }
      const kbdLikely = window.innerHeight - window.visualViewport.height > 140;
      document.body.classList.toggle('kbd-open', kbdLikely);
      if (shell) shell.style.height = `${window.visualViewport.height}px`;
    };
    window.visualViewport.addEventListener('resize', onVvResize);
  }
  window.addEventListener('resize', () => {
    const shell = document.querySelector('.app-shell');
    if (!isCompactViewport()) {
      document.body.classList.remove('kbd-open');
      if (shell) shell.style.height = '';
      $('book-pane').classList.toggle('hidden', S.state.meta.settings.showBook === false);
      applyInspector();
      $('drawer-scrim').classList.add('hidden');
    } else {
      syncDrawerScrim();
    }
  });

  // Close popovers on outside click & Global Shortcuts
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.popover,#btn-studio,#btn-projects,#btn-sound,#btn-sprint,#ed-lenses,.linked-pill')) {
      closePopovers();
      qp.classList.add('hidden');
    }
  });
  // Reassignable shortcuts come from the key map (Customize › Layout); undo, redo and
  // Escape are fixed.
  const RUN = {
    palette: () => openCommandPalette(), shortcuts: () => openShortcutsModal(), find: () => openFindModal(),
    comment: () => openCommentModal(), idea: () => openQuickCapture(),
    save: () => { void saveNow(); },
    saveAs: () => { if (FileLink.available) void saveProjectAs(); else void saveNow(); },
    open: () => { if (FileLink.available) void openFileDialog(); },
    zen: () => document.body.classList.toggle('zen-mode'),
    readThrough: () => openReadThrough(), compile: () => openCompileModal(), customize: () => openCustomize()
  };
  document.addEventListener('keydown', (e) => {
    if (keyCapture.on) return;
    const m = e.metaKey || e.ctrlKey;
    const act = actionFor(e);
    // On Home the studio's shortcuts have nothing to act on.
    if (atHome() || atNotes()) {
      if (act === 'open' && FileLink.available) { e.preventDefault(); RUN.open(); }
      else if (atNotes() && $('modal-bg').classList.contains('hidden')) { if (act) e.preventDefault(); notesKey(e, act); }
      else if (act) e.preventDefault();
      else if (e.key === 'Escape') closeModal();
      return;
    }
    if (act && (act !== 'open' || FileLink.available)) { e.preventDefault(); RUN[act](); }
    else if (e.key === '?' && !m && !e.altKey && !isTextField(e.target)) { e.preventDefault(); openShortcutsModal(); }
    // Inside a text field the browser's own undo handles typing, which is finer-grained
    // than anything this stack holds, so it is left to it.
    else if (m && e.key.toLowerCase() === 'z' && !isTextField(e.target)) {
      e.preventDefault();
      if (e.shiftKey) UndoStack.redo(); else UndoStack.undo();
    }
    else if (e.key === 'Escape') {
      document.body.classList.remove('zen-mode');
      if ($('modal-bg').classList.contains('hidden')) clearPicks();
      closePopovers();
      closeModal();
      closeDrawers();
      qp.classList.add('hidden');
    }
  });
}
