// Read Through — the whole manuscript as one continuous piece.
//
// Every other view treats the manuscript as a list: the Book, Corkboard, Outliner, Timeline
// and Plot Grid all show documents side by side, and the editor shows one at a time.
// Selecting a chapter folder gives a continuous read of that chapter, but nothing reads the
// book end to end — which is what revision actually consists of. Pacing drag, a voice
// slipping, a chapter that ends twice: none of it is visible one scene at a time.
//
// Italics and bold typed as *this* and **this** show as formatting, the same as in an
// export (js/core/inline-format.js).
//
// It opens over everything, with no editing chrome, at a comfortable measure. Clicking any
// heading drops into the editor at that document.
import { craftOf } from '../core/craft.js';
import { $ } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S, getManuscriptOutline } from '../core/state.js';
import { esc, verseBlocks } from '../core/utils.js';
import { selectDoc, setView } from './actions.js';
import { bindReadThroughComments, markExistingComments } from './rt-comment.js';
import { emphasisHtml, stripLinks } from '../core/inline-format.js';
import { parseAV, parseFountain } from '../core/screenplay.js';
import { scriptElementsHtml } from '../features/script-export.js';


export function closeReadThrough() {
  const el = $('read-through');
  if (el) el.remove();
  document.body.classList.remove('reading');
  if (S.readKeyHandler) { document.removeEventListener('keydown', S.readKeyHandler, true); S.readKeyHandler = null; }
}

export function openReadThrough() {
  closeReadThrough();
  const c = craftOf(S.state.meta.projectType);
  const items = getManuscriptOutline();
  const scenes = items.filter(i => i.type !== 'folder');
  const words = scenes.reduce((n, i) => n + (ManuscriptIndexer.get(i.doc.id)?.wordCount || 0), 0);

  const body = items.map(it => {
    const d = it.doc;
    if (it.type === 'folder') {
      return `<h2 class="rt-chapter"><button data-rt-open="${d.id}">${esc(d.title)}</button></h2>`;
    }
    const text = stripLinks(d.content);
    let prose;
    if (!text.trim()) {
      prose = `<p class="rt-empty">This ${esc(c.docNoun.toLowerCase())} is still empty.</p>`;
    } else if (c.script) {
      // Scripts read as scripts: two-column AV rows, or elements at their screenplay indents.
      prose = S.state.meta.scriptFormat === 'av'
        ? `<div class="rt-av">${parseAV(d.content).map(r => `<p class="rt-av-row"><span>${esc(stripLinks(r.v))}</span><span>${esc(stripLinks(r.a))}</span></p>`).join('')}</div>`
        : `<div class="rt-script">${scriptElementsHtml(parseFountain(d.content))}</div>`;
    } else if (c.reflow) {
      prose = text.split(/\n\n+/).map(p => p.trim()).filter(Boolean).map(p => `<p>${emphasisHtml(p, esc)}</p>`).join('');
    } else {
      // Verse keeps every line break; reflowing it into paragraphs would destroy the form.
      prose = verseBlocks(text).map(lines => `<p class="rt-verse">${lines.map(l => emphasisHtml(l, esc)).join('<br/>')}</p>`).join('');
    }
    return `<section class="rt-scene" data-rt-doc="${d.id}"><h3 class="rt-title"><button data-rt-open="${d.id}">${esc(d.title)}</button></h3>${prose}</section>`;
  }).join('');

  const el = document.createElement('div');
  el.id = 'read-through';
  el.className = 'read-through';
  el.innerHTML = `
      <header class="rt-bar">
        <div class="rt-bar-in">
          <div class="min-w-0">
            <div class="rt-head-title">${esc(S.state.meta.title || craftOf(S.state.meta.projectType).work)}</div>
            <div class="muted fs-sm rt-hold-hint">Press and hold a sentence to comment on it</div>
            <div class="muted fs-sm">${scenes.length} ${esc(scenes.length === 1 ? c.docNoun.toLowerCase()
              : c.docPlural.toLowerCase())} · ${words.toLocaleString()} words · about ${Math.max(1, Math.round(words / 230))} min</div>
          </div>
          <div class="flex gap-1 items-center shrink-0">
            <span class="muted mono fs-sm rt-esc">Esc</span>
            <button id="rt-close" class="btn btn-surface">Close</button>
          </div>
        </div>
        <div class="rt-progress"><span id="rt-progress-fill"></span></div>
      </header>
      <div class="rt-scroll" id="rt-scroll">
        <article class="rt-body">${body || `<p class="rt-empty">There is nothing in the ${craftOf(S.state.meta.projectType).work.toLowerCase()} yet.</p>`}</article>
      </div>`;
  document.body.appendChild(el);
  document.body.classList.add('reading');

  el.querySelectorAll('[data-rt-open]').forEach(b => b.onclick = () => {
    const id = b.dataset.rtOpen;
    closeReadThrough();
    selectDoc(id);
    setView('editor');
  });
  $('rt-close').onclick = closeReadThrough;
  markExistingComments(el);
  bindReadThroughComments($('rt-scroll'));

  // How far through the book you are, which is the one piece of chrome worth keeping.
  const scroll = $('rt-scroll'), fill = $('rt-progress-fill');
  scroll.addEventListener('scroll', () => {
    const max = scroll.scrollHeight - scroll.clientHeight;
    fill.style.width = `${max > 0 ? Math.min(100, (scroll.scrollTop / max) * 100) : 0}%`;
  });

  // Escape closes an open comment box first, and only then the reading view.
  S.readKeyHandler = (e) => { if (e.key === 'Escape' && $('modal-bg').classList.contains('hidden')) { e.preventDefault(); closeReadThrough(); } };
  // Capture phase: runs before the app's own Escape handler closes the comment box.
  document.addEventListener('keydown', S.readKeyHandler, true);
  scroll.focus();
}
