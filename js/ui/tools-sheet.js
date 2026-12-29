// Writing tools for phones, behind the Aa button beside the scene title. Holds what the
// desktop toolbar shows in a row: typewriter scrolling, focus, dialogue, lenses, preview,
// comments and read-aloud. Settings apply straight away, so the effect shows in the text
// behind the sheet.
import { craftOf } from '../core/craft.js';
import { $ } from '../core/dom.js';
import { S, markMeta } from '../core/state.js';
import { esc } from '../core/utils.js';
import { openCommentModal } from './dialogs.js';
import { icon } from './icons.js';
import { renderInspector } from './inspector.js';
import { closeModal, openModal } from './modal.js';
import { stopTTS } from './tts.js';
import { renderWorkspace } from './workspace.js';

const LENS_LABELS = { adverbs: ['Adverbs', 'gold'], passive: ['Passive Voice', 'pink'], filterWords: ['Filter Words', 'cyan'], echoWords: ['Echo Words', 'violet'], watchWords: ['My Words', 'green'], wikiLinks: ['Wiki-Links', 'cyan'] };

function seg(name, value, options) {
  return `<div class="seg" role="radiogroup" aria-label="${esc(name)}">${options.map(([v, label]) =>
    `<button class="seg-btn${v === value ? ' active' : ''}" role="radio" aria-checked="${v === value}" data-seg="${esc(name)}" data-val="${v}">${label}</button>`).join('')}</div>`;
}

function toggle(id, on, label, hint) {
  return `<button class="tool-row" role="switch" aria-checked="${on}" data-tool="${id}" data-ts="${id}">
      <span class="tool-text"><span class="tool-label">${label}</span><span class="tool-hint">${hint}</span></span>
      <span class="switch${on ? ' on' : ''}" aria-hidden="true"></span>
    </button>`;
}

export function openToolsSheet() {
  const s = S.state.meta.settings, c = craftOf(S.state.meta.projectType);
  const apply = () => { markMeta(); renderWorkspace(); if (S.activeInspTab === 'insights') renderInspector(); draw(); };
  const draw = () => {
    const lensKeys = c.lenses.filter(k => LENS_LABELS[k]);
    openModal(`<div class="modal-head"><strong>Writing Tools</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body tools-sheet">
        ${toggle('typewriter', !!s.typewriter, 'Typewriter scrolling', 'Keeps the line you’re writing near the middle')}
        <div class="tool-block" data-ts="focus"><div class="tool-label">Focus</div><div class="tool-hint mb-2">Dims everything but the sentence or paragraph you’re in</div>
          ${seg('focusMode', s.focusMode, [['off', 'Off'], ['sentence', 'Sentence'], ['paragraph', 'Paragraph']])}</div>
        <div class="tool-block" data-ts="dialogue"><div class="tool-label">Dialogue</div><div class="tool-hint mb-2">Highlight what’s spoken, or dim it to read the narration</div>
          ${seg('dialogueMode', s.dialogueMode, [['off', 'Off'], ['focus', 'Highlight'], ['dim', 'Dim']])}</div>
        ${lensKeys.length ? `<div class="tool-block" data-ts="lenses"><div class="tool-label">Lenses</div><div class="tool-hint mb-2">Mark patterns worth a second look</div>
          <div class="flex wrap gap-2">${lensKeys.map(k => `<button class="pill lens-chip ${LENS_LABELS[k][1]}${s.lenses[k] ? ' on' : ''}" aria-pressed="${!!s.lenses[k]}" data-lens="${k}">${LENS_LABELS[k][0]}</button>`).join('')}</div></div>` : ''}
        ${toggle('preview', !!s.markdownPreview, 'Preview', 'Shows formatting instead of the plain text')}
        <div class="grid-2 mt-1">
          <button id="ts-comment" class="btn btn-surface">+ Comment on selection</button>
          <button id="ts-read" class="btn ${S.ttsBarOpen ? 'btn-cyan' : 'btn-surface'}">${icon('headphones')} Read Aloud</button>
        </div>
      </div>`, { sheet: true });
    const body = $('modal-bg');
    body.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
      if (b.dataset.tool === 'typewriter') s.typewriter = !s.typewriter;
      if (b.dataset.tool === 'preview') s.markdownPreview = !s.markdownPreview;
      apply();
    });
    body.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { s[b.dataset.seg] = b.dataset.val; apply(); });
    body.querySelectorAll('[data-lens]').forEach(b => b.onclick = () => { s.lenses[b.dataset.lens] = !s.lenses[b.dataset.lens]; apply(); });
    // The selection is still held by the editor's text box, so the comment can quote it.
    $('ts-comment').onclick = () => { closeModal(); openCommentModal(); };
    $('ts-read').onclick = () => { S.ttsBarOpen = !S.ttsBarOpen; if (!S.ttsBarOpen) stopTTS(); closeModal(); renderWorkspace(); };
  };
  draw();
}
