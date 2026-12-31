// Editor view, split view, and markdown preview.
import { renderInspector, renderWorkspace } from '../../core/calls.js';
import { $, toast } from '../../core/dom.js';
import { bindStarter, starterHtml } from '../starter.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { paintMirror } from '../../core/prose.js';
import { SoundEngine } from '../../core/sound.js';
import { countFieldFor, craftOf, maskLenses } from '../../core/craft.js';
import { attachVerseHelp, openRhymes, verseHelpOn } from '../verse-help.js';
import { currentTakeName, openTakes, takeCount } from '../takes.js';
import { currentPass, isDone, toggleDone } from '../passes.js';
import { isAVScript, isScriptProject } from '../script-stats.js';
import { mountScriptEditor, scriptToolbarHtml, wireScriptToolbar } from './script-editor.js';
import { mountAVEditor } from './av-editor.js';
import { handleImagePaste } from '../images-ui.js';
import { Dictation, bindDictationUi } from '../dictation.js';
import { bindWritingMode } from '../writing-mode.js';
import { openToolsSheet } from '../tools-sheet.js';
import { bindTitleSwipe } from '../title-swipe.js';
import { S, getActiveDoc, getCollectionDocs, getDoc, markDoc, markMeta, recordWordDelta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { createSnapshot, selectDoc } from '../actions.js';
import { openCompare } from '../compare.js';
import { openCommentModal, openLensesPopover } from '../dialogs.js';
import { renderBook, updateInPlaceMetrics } from '../book.js';
import { stopTTS, wireTTSControls } from '../tts.js';
import { checkWikiAutocomplete, handleWikiKey } from '../wiki-links.js';
import { icon } from '../icons.js';

// How much pasted text (or how long a selection being pasted over) earns an automatic
// snapshot: about a hundred words, or half that being replaced.
const PASTE_SNAPSHOT_CHARS = 600, REPLACE_SNAPSHOT_CHARS = 300;

export function renderEditor(root) {
  const s = S.state.meta.settings;
  const col = S.state.meta.activeCollectionId ? S.state.meta.smartCollections.find(c => c.id === S.state.meta.activeCollectionId) : null;
  const doc = getActiveDoc();
  const isScrivenings = Boolean(col || (doc && doc.type === 'folder'));

  if (isScrivenings) {
    const docs = col ? getCollectionDocs(col) : S.state.documents.filter(d => !d.deleted && d.parentId === doc.id && d.type !== 'folder').sort((a, b) => a.order - b.order);
    const heading = col ? `Collection: ${col.name}` : doc.title;
    root.innerHTML = `<div class="scriv-wrap">
        <div class="flex justify-between items-center mb-4">
          <h2 class="m-0">${esc(heading)}</h2>
          <span class="pill cyan">${docs.length} scene(s)</span>
        </div>
        ${docs.length ? docs.map(d => `<div class="scriv-card">
          <div class="flex justify-between items-center mb-2">
            <button class="cyan fs-input font-bold" data-jump-doc="${d.id}">${esc(d.title)}</button>
            <span class="mono muted fs-sm">${ManuscriptIndexer.get(d.id)?.wordCount || 0} words</span>
          </div>
          <div class="text-1 whitespace-pre-wrap">${esc(d.content || 'Empty scene.')}</div>
        </div>`).join('') : '<div class="muted">No scenes match this view.</div>'}
      </div>`;
    root.querySelectorAll('[data-jump-doc]').forEach(b => b.onclick = () => selectDoc(b.dataset.jumpDoc));
    return;
  }

  if (!doc) {
    root.innerHTML = `<div class="view-scroll muted">Select or create a ${craftOf(S.state.meta.projectType).docNoun.toLowerCase()} in ${craftOf(S.state.meta.projectType).thePane}.</div>`;
    return;
  }
  // Lenses the craft doesn't support are forced off here rather than rewritten in storage,
  // so switching a novel to poetry stops running the prose lenses and switching back
  // restores whatever was on before.
  const lensSettings = { ...s, lenses: maskLenses(s.lenses, S.state.meta.projectType) };
  const anyLens = lensSettings.lenses.adverbs || lensSettings.lenses.passive || lensSettings.lenses.filterWords || lensSettings.lenses.echoWords || lensSettings.lenses.watchWords;

  // Screenplays get the page-layout script editor (or the two-column AV editor) in place
  // of the text editor, with their own toolbar; the title row and status bar are shared.
  const script = isScriptProject() && doc.category === 'manuscript';
  const av = script && isAVScript();

  root.innerHTML = `
      ${script ? scriptToolbarHtml() : `<div class="editor-toolbar">
        <div class="flex items-center gap-1 wrap">
          <button id="ed-tw" class="btn ${s.typewriter ? 'btn-cyan' : 'btn-surface'}">Typewriter</button>
          <button id="ed-focus" class="btn ${s.focusMode !== 'off' ? 'btn-cyan' : 'btn-surface'}">Focus: ${esc(s.focusMode)}</button>
          <button id="ed-dlg" class="btn ${s.dialogueMode !== 'off' ? 'btn-cyan' : 'btn-surface'}">Dialogue: ${esc(s.dialogueMode)}</button>
          <button id="ed-lenses" class="btn ${anyLens ? 'btn-cyan' : 'btn-surface'}">Lenses</button>
          <button id="ed-cmt" class="btn btn-surface">+ Comment</button>
          <button id="ed-tts" class="btn ${S.ttsBarOpen ? 'btn-cyan' : 'btn-surface'}">Read Aloud</button>
        </div>
        <div class="flex items-center gap-1">
          <button id="ed-md" class="btn ${s.markdownPreview ? 'btn-cyan' : 'btn-surface'}">Preview</button>
          <button id="ed-split" class="btn ${s.splitScreen ? 'btn-cyan' : 'btn-surface'}">Split</button>
        </div>
      </div>`}

      <div id="tts-bar" class="${S.ttsBarOpen && !script ? 'flex' : 'hidden'} items-center justify-between gap-2 wrap bg-2 border-b fs-base py-2 px-4">
        <div class="flex items-center gap-2 wrap">
          <button id="tts-play" class="btn btn-pink">${S.ttsPlaying ? `${icon('pause')} Pause` : `${icon('play')} Play`}</button>
          <button id="tts-stop" class="btn btn-surface">■ Stop</button>
          <select id="tts-rate" class="select w-auto py-1 px-2">
            <option value="0.85" ${S.ttsRate === 0.85 ? 'selected' : ''}>0.85x</option>
            <option value="1" ${S.ttsRate === 1 ? 'selected' : ''}>1.0x</option>
            <option value="1.25" ${S.ttsRate === 1.25 ? 'selected' : ''}>1.25x</option>
            <option value="1.5" ${S.ttsRate === 1.5 ? 'selected' : ''}>1.5x</option>
            <option value="1.6" ${S.ttsRate === 1.6 ? 'selected' : ''}>1.6x</option>
          </select>
          <select id="tts-voice" class="select py-1 px-2"></select>
          <label class="flex items-center gap-1 text-1"><input id="tts-from-cur" type="checkbox" /> From cursor</label>
        </div>
        <button id="tts-close" class="btn">✕</button>
      </div>

      <div class="editor-split-wrap">
        <div class="editor-col">
          <div class="editor-head-strip">
            <div class="ed-title-row">
              <input id="ed-title" class="doc-title-input" value="${esc(doc.title)}" placeholder="Untitled..." />
              ${doc.category !== 'manuscript' ? ''
                : `<button id="ed-takes" class="ed-takes-btn${takeCount(doc) > 1 ? ' has-takes' : ''}" aria-haspopup="dialog"
                title="Alternate takes of this ${esc(craftOf(S.state.meta.projectType).docNoun.toLowerCase())}">${icon('layers')}<span
                class="ed-takes-label">${takeCount(doc) > 1 ? `${esc(currentTakeName(doc))} <span class="muted">· ${takeCount(doc)}</span>`
                : 'Takes'}</span></button>`}
              ${craftOf(S.state.meta.projectType).reflow ? '' : `<button id="ed-rhymes" class="ed-rhymes-btn" aria-haspopup="dialog" title="Rhymes for the word at the cursor">Rhymes</button>`}
              ${script ? '' : `<button id="ed-tools" class="ed-tools-btn" aria-label="Writing tools" aria-haspopup="dialog" title="Writing tools">${icon('type')}</button>`}
            </div>
            <div id="ed-linked-strip" class="flex items-center gap-1 wrap hidden"></div>
          </div>
          ${script ? `<div id="script-host" class="script-host${av ? ' av-host' : ''}"></div>` : s.markdownPreview
          ? `<div class="md-preview" tabindex="0" role="region" aria-label="Preview">${renderMd(doc.content)}</div>`
          : `<div id="mirror-host" class="mirror-host ${s.typewriter ? 'typewriter-on' : ''}">
                <div id="mirror-backdrop" class="mirror-backdrop" aria-hidden="true"></div>
                <textarea id="mirror-textarea" class="mirror-textarea" spellcheck="true" placeholder="Start writing…"></textarea>
                ${starterHtml(doc)}
              </div>`
        }
        </div>
        ${s.splitScreen && !script ? renderSplitCol(doc) : ''}
      </div>

      <div id="dict-bar" class="${Dictation.active ? '' : 'hidden'} dict-bar">
        <span class="dict-dot" aria-hidden="true"></span><span class="label-xs pink">Dictating</span>
        <span id="dict-live" class="dict-live" aria-live="polite">Listening…</span>
        <button id="dict-stop" class="btn btn-surface btn-sm">Stop</button>
      </div>
      <div class="editor-statusbar">
        <span id="ed-stat-words" class="mono"></span>
        <span class="flex items-center gap-2 min-w-0">
          ${Dictation.available && !script
            ? `<button id="ed-dict" class="stat-btn${Dictation.active ? ' is-on' : ''}" aria-pressed="${Dictation.active}"
            title="Dictate into this ${esc(
            craftOf(S.state.meta.projectType).docNoun.toLowerCase())}">${Dictation.active ? '● Dictating' : `${icon('mic')} Dictate`}</button>` : ''}
          ${doc.category === 'manuscript' && currentPass()
            ? `<button id="ed-pass" class="stat-btn st-extra ed-pass${isDone(doc, currentPass().id) ? ' is-on' : ''}"
            aria-pressed="${isDone(doc, currentPass().id)}"
            title="Tick this ${esc(craftOf(S.state.meta.projectType).docNoun.toLowerCase())} off for the ${esc(currentPass()
            .name)} pass">${isDone(doc, currentPass().id) ? '✓' : '○'} ${esc(currentPass().name)}</button>` : ''}
          <span class="muted truncate ed-stat-meta">${esc(doc.status)} ${doc.pov ? '· POV: ' + esc(doc.pov) : ''}</span>
          <button id="ed-done" class="stat-btn stat-done" aria-label="Done writing, hide the keyboard">Done</button>
        </span>
      </div>`;

  bindStarter(root);

  // Populate textarea & initial mirror
  const ta = $('mirror-textarea'), bd = $('mirror-backdrop');
  if (ta && bd) {
    const renderDocId = doc.id;
    ta.value = doc.content;
    paintMirror(bd, doc.content, 0, lensSettings, true, S.ttsRange);
    ta.addEventListener('scroll', () => { bd.scrollTop = ta.scrollTop; bd.scrollLeft = ta.scrollLeft; });
    // Poetry and songs: rhyme letters and syllable counts in a margin beside the lines.
    S.verseHelp = verseHelpOn() ? attachVerseHelp($('mirror-host'), ta, bd) : null;
    if ($('ed-pass')) $('ed-pass').onclick = () => toggleDone(doc, currentPass().id);
    if ($('ed-takes')) {
      $('ed-takes').addEventListener('pointerdown', (e) => { if (document.activeElement === ta) e.preventDefault(); });
      $('ed-takes').onclick = () => openTakes(doc.id);
    }
    if ($('ed-rhymes')) {
      // Pressing the button mustn't take focus from the text: on a phone that would drop the
      // keyboard and move the screen under the finger before the tap lands.
      $('ed-rhymes').addEventListener('pointerdown', (e) => { if (document.activeElement === ta) e.preventDefault(); });
      $('ed-rhymes').onclick = () => openRhymes(ta);
    }

    if (typeof ResizeObserver !== 'undefined') {
      S.activeResizeObs = new ResizeObserver(() => {
        if (bd.isConnected && ta.isConnected) { bd.scrollTop = ta.scrollTop; bd.scrollLeft = ta.scrollLeft; }
      });
      S.activeResizeObs.observe(ta);
    }

    const syncMirror = (heavy) => {
      if (S.rafMirror) cancelAnimationFrame(S.rafMirror);
      S.rafMirror = requestAnimationFrame(() => {
        S.rafMirror = null;
        if (!bd.isConnected || !ta.isConnected || S.state.meta.activeDocId !== renderDocId) return;
        paintMirror(bd, ta.value, ta.selectionStart || 0, { ...S.state.meta.settings, lenses: maskLenses(S.state.meta.settings.lenses, S.state.meta.projectType) }, heavy, S.ttsRange);
        bd.scrollTop = ta.scrollTop;
        if (heavy) S.verseHelp?.schedule();
      });
    };

    // An image pasted into a character, location or research note goes to its images.
    ta.addEventListener('paste', (e) => handleImagePaste(e, doc));
    // A large paste, or one that replaces a long selection, gets a snapshot first, so the
    // text as it was is one click away in Compare. The paste itself is untouched.
    ta.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text/plain') || '';
      const replacing = Math.abs((ta.selectionEnd || 0) - (ta.selectionStart || 0));
      if (pasted.length < PASTE_SNAPSHOT_CHARS && replacing < REPLACE_SNAPSHOT_CHARS) return;
      if (!ta.value.trim()) return;
      const snap = createSnapshot(doc.id, replacing >= REPLACE_SNAPSHOT_CHARS ? 'Before replacing a passage' : 'Before a large paste', { auto: true, content: ta.value });
      if (snap) toast('Saved a snapshot before the paste', 'Compare', () => openCompare(doc.id, snap.id));
    });
    ta.addEventListener('input', () => {
      // The daily log counts in the project's unit: words for prose, lines for verse.
      const unitField = countFieldFor(S.state.meta.projectType);
      const prevW = ManuscriptIndexer.get(doc.id)?.[unitField] || 0;
      doc.content = ta.value;
      doc.updatedAt = new Date().toISOString();
      const entry = ManuscriptIndexer.indexDoc(doc);
      recordWordDelta(doc, prevW, entry[unitField] || 0);
      markDoc(doc.id);

      // Immediate lightweight mirror sync via rAF; debounce heavy prose lenses by 180ms
      syncMirror(false);
      clearTimeout(S.lensTimer);
      S.lensTimer = setTimeout(() => syncMirror(true), 180);

      updateInPlaceMetrics(doc);
      checkWikiAutocomplete(ta);
      if (S.state.meta.settings.typewriter) {
        const linesBefore = ta.value.slice(0, ta.selectionStart).split('\n').length;
        ta.scrollTop = Math.max(0, linesBefore * 28 - ta.clientHeight * 0.42);
      }
    });

    ta.addEventListener('keyup', () => {
      if (S.state.meta.settings.focusMode !== 'off') syncMirror(true);
    });
    ta.addEventListener('click', () => {
      if (S.state.meta.settings.focusMode !== 'off') syncMirror(true);
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key.length === 1) SoundEngine.clickKey();
      if (S.wikiState) handleWikiKey(e, ta);
    });
  }

  // Renaming used to re-index the whole manuscript and rebuild the Book on every keystroke;
  // on a full-length project that meant a complete entity re-scan per character typed.
  // The title itself and its Book label update immediately, and the expensive work is
  // deferred until typing pauses.
  $('ed-title').addEventListener('input', (e) => {
    const isEntity = doc.category !== 'manuscript';
    doc.title = e.target.value;
    markDoc(doc.id);
    const label = document.querySelector(`[data-title-for="${doc.id}"]`);
    if (label) label.textContent = doc.title;
    clearTimeout(S.titleTimer);
    S.titleTimer = setTimeout(() => {
      S.titleTimer = null;
      if (isEntity) {
        // Entity titles feed the wiki-link regex, so every document has to be re-scanned.
        ManuscriptIndexer.indexAll(S.state.documents);
        if (S.activeInspTab === 'details') renderInspector();
      }
      renderBook();
    }, 300);
  });

  if (script) {
    wireScriptToolbar();
    if (av) mountAVEditor($('script-host'), doc); else mountScriptEditor($('script-host'), doc);
    if ($('ed-takes')) $('ed-takes').onclick = () => openTakes(doc.id);
    if ($('ed-pass')) $('ed-pass').onclick = () => toggleDone(doc, currentPass().id);
    bindDictationUi();
    bindWritingMode();
    bindTitleSwipe();
    updateInPlaceMetrics(doc);
    return;
  }

  // Toolbar buttons
  $('ed-tw').onclick = () => { s.typewriter = !s.typewriter; markMeta(); renderWorkspace(); };
  $('ed-focus').onclick = () => { const m = ['off','sentence','paragraph']; s.focusMode = m[(m.indexOf(s.focusMode) + 1) % 3]; markMeta(); renderWorkspace(); };
  $('ed-dlg').onclick = () => { const m = ['off','focus','dim']; s.dialogueMode = m[(m.indexOf(s.dialogueMode) + 1) % 3]; markMeta(); renderWorkspace(); };
  $('ed-md').onclick = () => { s.markdownPreview = !s.markdownPreview; markMeta(); renderWorkspace(); };
  $('ed-split').onclick = () => { s.splitScreen = !s.splitScreen; markMeta(); renderWorkspace(); };
  $('ed-lenses').onclick = (e) => { e.stopPropagation(); openLensesPopover(e.currentTarget); };
  $('ed-cmt').onclick = () => openCommentModal();
  $('ed-tts').onclick = () => { S.ttsBarOpen = !S.ttsBarOpen; if (!S.ttsBarOpen) stopTTS(); renderWorkspace(); };
  bindDictationUi();
  $('ed-tools').onclick = () => openToolsSheet();
  bindWritingMode();
  bindTitleSwipe();
  if (S.ttsBarOpen) wireTTSControls();

  // Split screen wiring
  const splitSel = $('split-doc-sel'), splitTa = $('split-textarea');
  if (splitSel) splitSel.onchange = () => { s.secondaryDocId = splitSel.value; markMeta(); renderWorkspace(); };
  if (splitTa) splitTa.oninput = () => {
    const sec = getDoc(s.secondaryDocId);
    if (!sec) return;
    // Words written in the split pane count toward the day the same as the main editor.
    const unitField = countFieldFor(S.state.meta.projectType);
    const prevW = ManuscriptIndexer.get(sec.id)?.[unitField] || 0;
    sec.content = splitTa.value;
    sec.updatedAt = new Date().toISOString();
    recordWordDelta(sec, prevW, ManuscriptIndexer.indexDoc(sec)[unitField] || 0);
    markDoc(sec.id);
    updateInPlaceMetrics(getActiveDoc());
  };

  updateInPlaceMetrics(doc);
}

export function renderSplitCol(activeDoc) {
  const docs = S.state.documents.filter(d => !d.deleted && d.type !== 'folder');
  const secId = S.state.meta.settings.secondaryDocId || docs.find(d => d.id !== activeDoc.id)?.id || activeDoc.id;
  S.state.meta.settings.secondaryDocId = secId;
  const sec = getDoc(secId);
  return `<div class="editor-col secondary">
      <div class="flex items-center justify-between gap-2 py-2 px-3 border-b">
        <select id="split-doc-sel" class="select py-1 px-2"
          aria-label="Page on the right">${docs.map(d =>
          `<option value="${d.id}" ${d.id === secId ? 'selected' : ''}>${esc(d.title)}</option>`).join('')}</select>
      </div>
      <textarea id="split-textarea" aria-label="${esc(sec ? sec.title : 'Page on the right')}" class="flex-1 w-full bg-transparent border-0 p-4 fs-md text-1">${esc(sec ? sec.content : '')}</textarea>
    </div>`;
}

export function renderMd(md) {
  return esc(md || '').split(/\n\n+/).map(b => {
    if (b.startsWith('### ')) return `<h3>${b.slice(4)}</h3>`;
    if (b.startsWith('## ')) return `<h2>${b.slice(3)}</h2>`;
    if (b.startsWith('# ')) return `<h1>${b.slice(2)}</h1>`;
    return `<p>${b.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/\[\[([^\]]+)\]\]/g,
      '<span class="hl-wiki">$1</span>').replace(/\[TK[^\]]*\]/gi, m => `<span class="hl-tk">${m}</span>`).replace(/\n/g, '<br/>')}</p>`;
  }).join('');
}
