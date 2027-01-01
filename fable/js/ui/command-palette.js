// Command palette (Ctrl/Cmd+K).
import { createProject, openProjectsModal, renderWorkspace } from '../core/calls.js';
import { $ } from '../core/dom.js';
import { createBlankProject } from '../core/project-factory.js';
import { Projects } from '../core/registry.js';
import { SoundEngine } from '../core/sound.js';
import { S, getActiveDoc, markMeta } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { openReadThrough } from './read-through.js';
import { esc } from '../core/utils.js';
import { AutoBackup, openAutoBackupModal } from '../features/auto-backup.js';
import { backupAllProjects } from '../features/backup.js';
import { FileLink, openFileDialog, openFileModal, saveProjectAs } from '../features/file-link.js';
import { openProject } from '../features/projects.js';
import { openProjectTypeModal } from '../features/project-type.js';
import { jumpToOffset, selectDoc, setTheme, setView, toggleBookPane } from './actions.js';
import { allPresets, exportWithPreset, openCompileModal } from './compile.js';
import { openBetaReadersModal, pickNotesFile } from '../features/beta-copy.js';
import { openRhymes } from './verse-help.js';
import { newTake, openTakes } from './takes.js';
import { currentPass, isDone, openPasses, toggleDone } from './passes.js';
import { startTour } from './tour.js';
import { pickScriptFile } from '../features/script-export.js';
import { craftOf } from '../core/craft.js';
import { sectionOf } from '../core/customize.js';
import { openNewFromTemplateModal, openSaveTemplateModal } from './templates-ui.js';
import { openCompare } from './compare.js';
import { openBeatModal, openCollectionModal, openPlotlineModal } from './dialogs.js';
import { openFindModal } from './find-replace.js';
import { closeModal, openModal } from './modal.js';
import { openShortcutsModal } from './shortcuts.js';
import { openAboutModal } from './about.js';
import { openReportProblem } from './report-problem.js';
import { canUpdate, openUpdates } from './updates.js';
import { openCustomize } from './customize-panel.js';
import { openInboxModal } from '../features/inbox.js';
import { openQuickCapture } from '../features/quick-capture.js';
import { Dictation, toggleDictation } from './dictation.js';
import { renderBook } from './book.js';
import { duplicateDoc } from './doc-menu.js';
import { prefs } from '../core/prefs.js';
import { toggleCalm } from './calm-writing.js';
import { goHome } from './home.js';
import { openLooseNotes } from './notes-page.js';

// Same as clicking the collection in the Book.
function openCollection(id) {
  S.state.meta.activeCollectionId = id;
  if (S.state.meta.activeView === 'trash') S.state.meta.activeView = 'editor';
  markMeta(); renderBook(); renderWorkspace();
}

export function openCommandPalette() {
  openModal(`<input id="cmd-in" class="input border-0 border-b fs-md p-4"
    placeholder="Jump to a document, view or action, or search the text…" role="combobox" aria-expanded="true" aria-controls="cmd-list"
    aria-autocomplete="list" /><div id="cmd-list" class="overflow-y-auto p-2" role="listbox"></div>`);
  // Lower-cased once per opening, so searching the text on each keystroke is a plain scan.
  const corpus = S.state.documents.filter(d => !d.deleted && d.type !== 'folder' && d.content).map(d => ({ d, lc: d.content.toLowerCase() }));
  let shown = [], sel = 0;
  const highlight = (i) => {
    sel = Math.max(0, Math.min(shown.length - 1, i));
    $('cmd-list').querySelectorAll('[data-ci]').forEach(el => {
      const on = +el.dataset.ci === sel;
      el.classList.toggle('active', on); el.setAttribute('aria-selected', String(on));
      if (on) el.scrollIntoView({ block: 'nearest' });
    });
  };
  const run = (i) => { const a = shown[i]; if (a) { closeModal(); a.fn(); } };
  const render = () => {
    const raw = ($('cmd-in').value || '').trim(), q = raw.toLowerCase();
    const acts = [
      ...S.state.documents.filter(d => !d.deleted && d.type !== 'folder').map(d => ({ l: d.title, m: sectionOf(S.state.meta, d.category)?.label || 'Notes', fn: () => {
        selectDoc(d.id);
        setView('editor');
      } })),
      { l: 'View: Editor', m: 'View', fn: () => setView('editor') },
      { l: 'View: Corkboard', m: 'View', fn: () => setView('corkboard') },
      { l: 'View: Outliner', m: 'View', fn: () => setView('outliner') },
      { l: 'View: 2D Plot Grid', m: 'View', fn: () => setView('plotgrid') },
      { l: 'View: Timeline', m: 'View', fn: () => setView('timeline') },
      { l: 'View: Relationship Web', m: 'View', fn: () => setView('web') },
      { l: 'View: Analytics & Heatmap', m: 'View', fn: () => setView('analytics') },
      { l: `Fade Panes While Typing: ${prefs().layout.calm ? 'Turn Off' : 'Turn On'}`, m: 'Writing', fn: toggleCalm },
      ...(getActiveDoc() ? [{ l: `Duplicate “${getActiveDoc().title}”`, m: 'Document', fn: () => duplicateDoc(getActiveDoc().id) }] : []),
      { l: 'Home', m: 'View', fn: () => goHome() },
      { l: 'Loose Notes…', m: 'Notes', fn: openLooseNotes },
      { l: 'Projects: Manage & Switch…', m: 'Project', fn: openProjectsModal },
      { l: 'Projects: New Blank Project', m: 'Project', fn: () => createProject(createBlankProject()) },
      { l: 'Projects: Change Project Type…', m: 'Project', fn: openProjectTypeModal },
      ...(FileLink.available ? [
        { l: !FileLink.both && FileLink.hasDrive ? 'File: Open from Google Drive…' : 'File: Open…', m: 'File', fn: () => openFileDialog() },
        { l: 'File: Save As…', m: 'File', fn: () => saveProjectAs() },
        ...(FileLink.both ? [
          { l: 'File: Open from Google Drive…', m: 'File', fn: () => openFileDialog('drive') },
          { l: 'File: Save to Google Drive…', m: 'File', fn: () => saveProjectAs('drive') }
        ] : []),
        { l: 'File: Project File Settings…', m: 'File', fn: openFileModal },
        ...(FileLink.hasDrive ? [{ l: 'File: Google Drive Settings…', m: 'File', fn: () => FileLink.api.openSettings() }] : [])
      ] : []),
      { l: 'Back Up All Projects', m: 'Backup', fn: backupAllProjects },
      { l: 'Restore from Backup…', m: 'Backup', fn: () => $('file-restore').click() },
      ...(AutoBackup.available ? [{ l: 'Automatic Backups…', m: 'Backup', fn: openAutoBackupModal }] : []),
      ...Projects.list().filter(p => p.id !== Projects.data.activeId).map(p => ({ l: `Open Project: ${p.title}`, m: 'Project', fn: () => openProject(p.id) })),
      { l: `Undo${UndoStack.canUndo() ? `: ${UndoStack.peekUndo().label}` : ''}`, m: 'Edit', fn: () => UndoStack.undo() },
      { l: `Redo${UndoStack.canRedo() ? `: ${UndoStack.peekRedo().label}` : ''}`, m: 'Edit', fn: () => UndoStack.redo() },
      { l: `Read Through the ${craftOf(S.state.meta.projectType).work}`, m: 'View', fn: () => openReadThrough() },
      { l: `Toggle ${craftOf(S.state.meta.projectType).pane}`, m: 'View', fn: () => toggleBookPane() },
      { l: 'Compile & Publish (.docx / .epub)', m: 'Export', fn: openCompileModal },
      { l: 'Beta Readers: Make a Reader Copy…', m: 'Export', fn: openBetaReadersModal },
      ...(craftOf(S.state.meta.projectType).script ? [{ l: 'Import Script (Fountain or Final Draft)…', m: 'Import', fn: pickScriptFile }] : []),
      { l: 'Import Writing (Word, Markdown or Text)…', m: 'Import', fn: () => $('file-import').click() },
      { l: 'Beta Readers: Import Reader Notes…', m: 'Import', fn: pickNotesFile },
      { l: 'Project Find & Replace (Web Worker)', m: 'Search', fn: openFindModal },
      { l: 'Story Beat Templates', m: 'Plot', fn: openBeatModal },
      { l: 'Takes of This Scene…', m: 'Scene', fn: () => openTakes() },
      { l: 'Revision Passes…', m: 'Revision', fn: openPasses },
      ...(currentPass() && getActiveDoc()?.category === 'manuscript'
        ? [{ l: `${isDone(getActiveDoc(), currentPass().id) ? 'Untick'
        : 'Tick'} This ${craftOf(S.state.meta.projectType).docNoun} for the ${currentPass().name} Pass`, m: 'Revision',
        fn: () => toggleDone(getActiveDoc(), currentPass().id) }] : []),
      { l: 'New Take of This Scene', m: 'Scene', fn: () => { const d = getActiveDoc(); if (d && d.type !== 'folder') newTake(d); } },
      ...(craftOf(S.state.meta.projectType).reflow ? [] : [{ l: 'Rhymes for the Word at the Cursor', m: 'Verse', fn: () => openRhymes() }]),
      { l: 'Add Plotline…', m: 'Plot', fn: () => openPlotlineModal() },
      { l: 'New Smart Collection…', m: 'Collection', fn: () => openCollectionModal() },
      ...S.state.meta.smartCollections.map(c => ({ l: `Collection: ${c.name}`, m: 'Collection', fn: () => openCollection(c.id) })),
      { l: 'Keyboard Shortcuts', m: 'Help', fn: openShortcutsModal },
      { l: 'Quick Tour of Fable', m: 'Help', fn: () => startTour() },
      ...(canUpdate() ? [{ l: 'Updates…', m: 'Help', fn: () => openUpdates() }] : []),
      { l: 'Report a Problem…', m: 'Help', fn: () => openReportProblem() },
      { l: 'About Fable and Its Licence', m: 'Help', fn: openAboutModal },
      { l: 'Customize…', m: 'Settings', fn: () => openCustomize() },
      { l: 'Customize: Statuses & Labels', m: 'Settings', fn: () => openCustomize('statuses') },
      { l: 'Customize: Fields', m: 'Settings', fn: () => openCustomize('fields') },
      { l: 'Customize: Sections', m: 'Settings', fn: () => openCustomize('sections') },
      { l: 'Customize: Text', m: 'Settings', fn: () => openCustomize('text') },
      { l: 'Customize: Lenses (My Words)', m: 'Settings', fn: () => openCustomize('lenses') },
      { l: 'Customize: Goals & Writing Days', m: 'Settings', fn: () => openCustomize('goals') },
      { l: 'Customize: Templates & Beat Sheets', m: 'Settings', fn: () => openCustomize('templates') },
      { l: 'Customize: Export Presets', m: 'Settings', fn: () => openCustomize('export') },
      { l: 'Customize: Layout, Buttons & Shortcuts', m: 'Settings', fn: () => openCustomize('layout') },
      { l: 'Customize: Export or Import My Settings', m: 'Settings', fn: () => openCustomize('backup') },
      { l: 'New from Template…', m: 'Template', fn: openNewFromTemplateModal },
      { l: 'Compare with Snapshot…', m: 'Snapshots', fn: () => { const d = getActiveDoc(); if (d) openCompare(d.id); } },
      { l: 'Save as Template…', m: 'Template', fn: () => openSaveTemplateModal() },
      ...allPresets().map(p => ({ l: `Export: ${p.name}`, m: 'Export', fn: () => exportWithPreset(p) })),
      { l: 'Quick Note…', m: 'Ideas', fn: openQuickCapture },
      { l: `Idea Inbox${(S.state.meta.inbox || []).length ? ` (${S.state.meta.inbox.length})` : ''}`, m: 'Ideas', fn: openInboxModal },
      ...(Dictation.available ? [{ l: Dictation.active ? 'Dictation: Stop' : 'Dictation: Start', m: 'Voice', fn: toggleDictation }] : []),
      { l: 'Toggle Ambient Soundscapes', m: 'Audio', fn: () => SoundEngine.setPlaying(!SoundEngine.playing) },
      { l: 'Theme: Vice Night', m: 'Theme', fn: () => setTheme('vice-night') },
      { l: 'Theme: Sunset Drive', m: 'Theme', fn: () => setTheme('sunset-drive') },
      { l: 'Theme: Miami Daylight', m: 'Theme', fn: () => setTheme('miami-daylight') }
    ].filter(a => !q || a.l.toLowerCase().includes(q) || a.m.toLowerCase().includes(q));

    // Text matches: from three letters, so a single keystroke doesn't flood the list.
    // Up to three per document and eight in all, each with a little context either side.
    const hits = [];
    if (q.length >= 3) {
      for (const { d, lc } of corpus) {
        let i = lc.indexOf(q), n = 0;
        while (i >= 0 && n < 3 && hits.length < 8) {
          const from = Math.max(0, i - 36), to = Math.min(d.content.length, i + q.length + 48);
          const before = d.content.slice(from, i), match = d.content.slice(i, i + q.length), after = d.content.slice(i + q.length, to);
          const at = i;
          hits.push({ html: `<span
            class="cmd-snippet">${from > 0 ? '…' : ''}${esc(before)}<mark>${esc(match)}</mark>${esc(
            after)}${to < d.content.length ? '…' : ''}</span>`, m: d.title, fn: () => jumpToOffset(d.id, at, q.length) });
          i = lc.indexOf(q, i + q.length); n++;
        }
        if (hits.length >= 8) break;
      }
    }
    const top = acts.slice(0, hits.length ? 6 : 12);
    shown = [...top, ...hits];
    const row = (a, i) => `<div class="book-row cmd-row" role="option"
      data-ci="${i}">${a.html || `<span class="truncate">${esc(a.l)}</span>`}<span
      class="label-xs shrink-0 truncate cmd-meta">${esc(a.m)}</span></div>`;
    $('cmd-list').innerHTML = top.map(row).join('')
      + (hits.length ? `<div class="label-xs muted px-3 pt-3 pb-1">In the text</div>${hits.map((h, k) => row(h, top.length + k)).join('')}` : '')
      + (!shown.length ? `<div class="muted fs-sm p-3">${q.length < 3 ? 'No matching document or action.' : `Nothing matches “${esc(raw)}”.`}</div>` : '');
    $('cmd-list').querySelectorAll('[data-ci]').forEach(el => {
      el.onclick = () => run(+el.dataset.ci);
      el.onmousemove = () => { if (+el.dataset.ci !== sel) highlight(+el.dataset.ci); };
    });
    highlight(0);
  };
  $('cmd-in').oninput = render;
  $('cmd-in').onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  };
  render(); $('cmd-in').focus();
}
