// Core actions: views, panes, selection, documents, snapshots, theme.
import { renderInspector, renderWorkspace } from '../core/calls.js';
import { newDoc } from '../core/documents.js';
import { craftOf } from '../core/craft.js';
import { $, fitTitleInput, isCompactViewport, toast } from '../core/dom.js';
import { setInspectorOpen } from './layout.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S, delta, getActiveDoc, getDoc, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { countWords, uid } from '../core/utils.js';
import { markBookActive, renderBook } from './book.js';
import { stopTTS } from './tts.js';
import { FONTS, itemNameOf } from '../core/customize.js';
import { scopedValue, setScopedValue } from '../core/prefs.js';
import { setPersonalLenses } from '../core/prose.js';

/* ==========================================================================
   14. CORE ACTIONS & GLOBAL EVENT WIRING
   ========================================================================== */
export function syncDrawerScrim() {
  const scrim = $('drawer-scrim');
  if (!scrim) return;
  if (!isCompactViewport()) { scrim.classList.add('hidden'); return; }
  const bookOpen = !$('book-pane').classList.contains('hidden');
  const inspOpen = !$('inspector-pane').classList.contains('hidden');
  scrim.classList.toggle('hidden', !(bookOpen || inspOpen));
}

export function closeDrawers() {
  if (!isCompactViewport()) return;
  $('book-pane').classList.add('hidden');
  $('inspector-pane').classList.add('hidden');
  syncDrawerScrim();
}

export function setView(v) { S.state.meta.activeView = v; markMeta(); renderWorkspace(); closeDrawers(); }

export function toggleBookPane() {
  const book = $('book-pane'), insp = $('inspector-pane');
  if (isCompactViewport()) {
    const opening = book.classList.contains('hidden');
    book.classList.toggle('hidden', !opening);
    if (opening) insp.classList.add('hidden');
    syncDrawerScrim();
    return;
  }
  S.state.meta.settings.showBook = S.state.meta.settings.showBook === false;
  book.classList.toggle('hidden', !S.state.meta.settings.showBook);
  markMeta();
}

export function toggleInspectorPane() {
  const book = $('book-pane'), insp = $('inspector-pane');
  const opening = insp.classList.contains('hidden');
  if (!isCompactViewport()) { setInspectorOpen(opening); return; }
  insp.classList.toggle('hidden', !opening);
  if (opening) book.classList.add('hidden');
  syncDrawerScrim();
}

export function selectDoc(id) {
  S.state.meta.activeDocId = id; S.state.meta.activeCollectionId = null;
  if (S.state.meta.activeView === 'trash') S.state.meta.activeView = 'editor';
  markMeta(); stopTTS();
  if (!markBookActive()) renderBook();
  renderWorkspace(); renderInspector();
  if (isCompactViewport()) closeDrawers();
}

export function jumpToOffset(docId, start, len) {
  if (S.state.meta.activeDocId !== docId || S.state.meta.activeView !== 'editor') {
    S.state.meta.activeDocId = docId;
    S.state.meta.activeCollectionId = null;
    S.state.meta.activeView = 'editor';
    markMeta();
    if (!markBookActive()) renderBook();
    renderWorkspace(); renderInspector();
    if (isCompactViewport()) closeDrawers();
  }
  setTimeout(() => {
    const ta = $('mirror-textarea');
    if (!ta) return;
    ta.focus();
    const s = Math.max(0, Math.min(ta.value.length, start || 0));
    const e = Math.max(s, Math.min(ta.value.length, s + (len || 0)));
    ta.setSelectionRange(s, e);
    const lines = ta.value.slice(0, s).split('\n').length;
    ta.scrollTop = Math.max(0, lines * 28 - ta.clientHeight * 0.4);
  }, 30);
}

// Static chrome that names what a project writes. Called at boot and whenever the active
// project changes, since a poetry collection adds Poems where a novel adds Scenes.
export function relabelForCraft() {
  const c = craftOf(S.state.meta.projectType);
  // Changing the kind of project renames one that has no name of its own yet.
  const title = $('proj-title-input');
  title.value = S.state.meta.title || 'Fable'; fitTitleInput(title);
  $('pane-name').textContent = c.pane;
  const toggle = $('btn-toggle-book');
  toggle.title = `Toggle ${c.pane}`; toggle.setAttribute('aria-label', toggle.title);
  document.querySelector('.pane-resizer-book')?.setAttribute('aria-label', `Resize ${c.thePane}`);
  const folder = $('btn-add-folder');
  if (folder) { folder.title = `New ${c.folderNoun}`; }
  const railNew = $('rail-new');
  if (railNew) { railNew.title = `New ${c.docNoun}`; railNew.setAttribute('aria-label', `New ${c.docNoun}`); }
  const beats = $('btn-beats');
  if (beats) beats.title = c.structureLabel;
}

// Re-index and redraw everything after a structural change (documents added, removed,
// reparented or rewritten). Shared by the undo entries so a reversal leaves the Book,
// workspace and Inspector consistent.
export function refreshAll() {
  ManuscriptIndexer.indexAll(S.state.documents);
  renderBook(); renderWorkspace(); renderInspector();
}

// init fills in a new document from a template: its title, text, synopsis, tags and beat.
export function createDoc(cat, type, init = null) {
  const active = getActiveDoc();
  const parentId = (cat === 'manuscript' && type === 'scene' && active?.category === 'manuscript') ? (active.type === 'folder' ? active.id : active.parentId) : null;
  const id = uid(type);
  const c = craftOf(S.state.meta.projectType);
  const title = type === 'folder' ? c.newFolderTitle : cat !== 'manuscript' ? `New ${itemNameOf(S.state.meta, cat)}` : c.newDocTitle;
  const doc = newDoc({ id, title, category: cat, type, parentId, order: S.state.documents.length });
  if (init) {
    if (init.title) doc.title = init.title;
    ['content', 'synopsis', 'beatLabel'].forEach(k => { if (init[k]) doc[k] = init[k]; });
    if (Array.isArray(init.tags)) doc.tags = [...init.tags];
  }
  const prevActive = S.state.meta.activeDocId;
  S.state.documents.push(doc);
  if (cat !== 'manuscript') ManuscriptIndexer.indexAll(S.state.documents); else ManuscriptIndexer.indexDoc(getDoc(id));
  markDoc(id); selectDoc(id);
  UndoStack.push({
    label: `add "${doc.title}"`,
    undo: () => {
      S.state.documents = S.state.documents.filter(d => d.id !== id);
      delta.deletedDocIds.add(id);
      S.state.meta.activeDocId = prevActive; markMeta(); scheduleSave();
      refreshAll();
    },
    redo: () => { S.state.documents.push(doc); markDoc(id); selectDoc(id); refreshAll(); }
  });
  return id;
}

// opts.content: the text to keep, when the document hasn't caught up with the editor yet
// (a paste is snapshotted before it lands). opts.auto: taken by Fable itself, before a
// large paste, a Find & Replace or a restore. The newest AUTO_KEEP automatic snapshots of
// each document are kept, and one identical to the newest snapshot isn't taken twice.
export const AUTO_KEEP = 10;
export function createSnapshot(docId, title, opts = {}) {
  const d = getDoc(docId); if (!d) return null;
  const content = typeof opts.content === 'string' ? opts.content : d.content;
  const mine = S.state.snapshots.filter(x => x.docId === docId);
  if (opts.auto && mine[0] && mine[0].content === content) return mine[0];
  const s = { id: uid('snap'), docId,
    title: title || `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, content,
    wordCount: countWords(content), createdAt: new Date().toISOString() };
  if (opts.auto) s.auto = true;
  S.state.snapshots.unshift(s); delta.dirtySnapshotIds.add(s.id);
  if (opts.auto) {
    mine.filter(x => x.auto).slice(AUTO_KEEP - 1).forEach(old => {
      S.state.snapshots = S.state.snapshots.filter(x => x.id !== old.id);
      delta.dirtySnapshotIds.delete(old.id); delta.deletedSnapshotIds.add(old.id);
    });
  }
  scheduleSave();
  return s;
}

export const THEME_COLORS = { 'vice-night': '#0b0a14', 'sunset-drive': '#170d1d', 'miami-daylight': '#f6f3ee' };

export function setTheme(t) {
  S.state.meta.settings.theme = t;
  document.documentElement.setAttribute('data-theme', t);
  const metaTheme = $('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', THEME_COLORS[t] || '#0b0a14');
  markMeta();
}

// Text appearance for this project (Customize › Text). The four variables it sets are the
// ones the editor, its highlight layer, Preview and Read Through all read, so the text and
// its highlighting stay aligned at any setting.
export function applyTypography() {
  const t = scopedValue(S.state.meta, 'typography'), root = document.documentElement;
  // iOS zooms the whole page when a text box under 16px gets focus.
  const size = window.matchMedia('(pointer: coarse)').matches ? Math.max(16, t.sizePx) : t.sizePx;
  root.style.setProperty('--editor-font', FONTS[t.font].stack);
  root.style.setProperty('--editor-size', `${size}px`);
  root.style.setProperty('--measure-k', String(t.measure));
  root.style.setProperty('--editor-line', String(t.lineHeight));
  root.setAttribute('data-para', t.paraStyle);
  // The Studio menu's one-line summary of the text settings.
  const now = $('m-text-now'); if (now) now.textContent = `${FONTS[t.font].name} · ${t.sizePx}px`;
}
// The writer's lens words and echo distance, from this project or from all projects.
export function applyLensPrefs() { setPersonalLenses(scopedValue(S.state.meta, 'lenses')); }

// Writes to this project or to all projects, wherever the text setting lives now.
export function setTypography(patch) {
  const meta = S.state.meta;
  const saved = setScopedValue(meta, 'typography', { ...scopedValue(meta, 'typography'), ...patch });
  if (!saved) toast('Couldn’t save to all projects: this device’s storage is full');
  markMeta(); applyTypography();
}

export function setSize(sz) { setTypography({ sizePx: { sm: 15, md: 17, lg: 20 }[sz] || 17 }); }
