// Rhyme and syllable help in the editor, for poetry and song projects.
//
// A narrow margin on the right of the text shows, for each line, its rhyme letter and its
// syllable count. Lines that rhyme share a letter and a colour; a line that rhymes with
// nothing else has a dimmed letter. A count turns amber when it's two or more away from
// the same line of the stanza it echoes (the previous verse, or the previous chorus).
//
// The margin is drawn from the text itself after each pause in typing, alongside the
// heavier lens pass, and lines up with wrapped lines because it measures where each line
// actually starts in the painted copy of the text. It is decoration only: hidden from
// screen readers, and it never takes a click from the text.
//
// "Rhymes" finds rhymes for the word at the cursor (or, at the start of a new line, for the
// last word of the line above, which is the one you're usually trying to answer) and puts
// the one you tap at the cursor.
import { logged } from '../core/problems.js';
import { craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { S } from '../core/state.js';
import { analyzeVerse, endWord, isLabelLine, loadRhymes, rhymesFor, rhymesReady, syllablesOf } from '../core/rhyme.js';
import { esc } from '../core/utils.js';
import { closeModal, openModal } from './modal.js';

export const verseHelpOn = () => !craftOf(S.state.meta.projectType).reflow && S.state.meta.settings?.verseHelp !== false;

// Text offsets to positions: walk the painted copy's text nodes once for all lines.
function lineTops(bd, starts) {
  const tops = new Array(starts.length).fill(null);
  if (!starts.length) return tops;
  const base = bd.getBoundingClientRect().top - bd.scrollTop;
  const walker = document.createTreeWalker(bd, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0, i = 0, node;
  while ((node = walker.nextNode()) && i < starts.length) {
    const end = pos + node.data.length;
    while (i < starts.length && starts[i] < end) {
      const off = starts[i] - pos;
      if (off >= 0) {
        range.setStart(node, off); range.setEnd(node, Math.min(node.data.length, off + 1));
        const r = range.getClientRects()[0];
        if (r) tops[i] = r.top - base;
      }
      i++;
    }
    pos = end;
  }
  return tops;
}

export function attachVerseHelp(host, ta, bd) {
  host.classList.add('verse-help');
  const gutter = document.createElement('div');
  gutter.className = 'vh-gutter';
  gutter.setAttribute('aria-hidden', 'true');
  gutter.innerHTML = '<div class="vh-in"></div>';
  host.appendChild(gutter);
  const inner = gutter.firstChild;
  const follow = () => { inner.style.transform = `translateY(${-ta.scrollTop}px)`; };
  ta.addEventListener('scroll', follow, { passive: true });

  let raf = 0;
  const draw = () => {
    raf = 0;
    if (!host.isConnected) return;
    if (!rhymesReady()) { loadRhymes().then(schedule).catch(logged('couldn’t load the rhyme list')); }
    const lines = analyzeVerse(ta.value);
    const tops = lineTops(bd, lines.map(l => l.start));
    inner.innerHTML = lines.map((o, i) => tops[i] == null ? '' : `<div class="vh-row" style="top:${Math.round(tops[i])}px">
        <span class="vh-l vh-g${o.group % 8}${o.alone ? ' alone' : ''}">${esc(o.letter)}</span>
        <span class="vh-s${o.drift != null ? ' drift' : ''}"${o.drift != null ? ` title="${o.syl} syllables here, ${o.drift} in the matching line above"` : ''}>${o.syl}</span></div>`).join('');
    follow();
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedule).observe(ta);
  schedule();
  return { schedule };
}

// The word to find rhymes for, at the cursor.
export function wordAtCursor(ta) {
  const v = ta.value, a = ta.selectionStart || 0, b = ta.selectionEnd || a;
  if (b > a) { const sel = v.slice(a, b).trim(); if (/^[A-Za-z’']+$/.test(sel)) return sel; }
  const left = v.slice(0, a).match(/[A-Za-z’']+$/), right = v.slice(a).match(/^[A-Za-z’']+/);
  const w = (left ? left[0] : '') + (right ? right[0] : '');
  if (w) return w;
  // Nothing under the cursor: answer the last line above that has words.
  const above = v.slice(0, v.lastIndexOf('\n', a - 1) + 1).split('\n').reverse().find(l => l.trim() && !isLabelLine(l));
  return above ? endWord(above) : '';
}

function insertAtCursor(ta, word) {
  ta.focus();
  const a = ta.selectionStart || 0, b = ta.selectionEnd || a;
  const before = ta.value[a - 1];
  const text = (before && !/\s/.test(before) && !/[A-Za-z]/.test(ta.value.slice(a, b)) ? ' ' : '') + word;
  ta.setSelectionRange(a, b);
  // insertText keeps the browser's own undo; older browsers fall back to a plain edit.
  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
  if (!ok) { ta.setRangeText(text, a, b, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); }
}

export async function openRhymes(ta = $('mirror-textarea')) {
  if (!ta) { toast('Open a poem or song to look up rhymes'); return; }
  try { await loadRhymes(); } catch { toast('The rhyme list couldn’t be loaded'); return; }
  let word = wordAtCursor(ta);
  const draw = () => {
    const r = rhymesFor(word);
    const chip = (w) => `<button class="btn btn-surface vh-chip" data-rw="${esc(w)}">${esc(w)}<span class="muted mono fs-xs">${syllablesOf(w)}</span></button>`;
    $('vh-results').innerHTML = !word ? '<div class="muted fs-sm">Type a word to find its rhymes.</div>'
      : !r.known ? `<div class="muted fs-sm">“${esc(word)}” isn’t in Fable’s word list, so it can’t find rhymes for it. Try a word that sounds the same.</div>`
        : `<div class="muted fs-sm">${r.syl} ${r.syl === 1 ? 'syllable' : 'syllables'}. Tap a word to put it at the cursor.</div>
           <div class="label-xs mt-2">Rhymes</div>
           <div class="flex wrap gap-1">${r.perfect.length ? r.perfect.map(chip).join('') : '<span class="muted fs-sm">No exact rhymes in the word list.</span>'}</div>
           ${r.near.length ? `<div class="label-xs mt-3">Near rhymes</div><div class="flex wrap gap-1">${r.near.map(chip).join('')}</div>` : ''}`;
    $('vh-results').querySelectorAll('[data-rw]').forEach(b => b.onclick = () => { const w = b.dataset.rw; closeModal(); insertAtCursor(ta, w); });
  };
  openModal(`<div class="modal-head"><strong>Rhymes</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-2">
      <label class="sr-only" for="vh-word">Word</label>
      <input id="vh-word" class="input" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="A word" value="${esc(word)}">
      <div id="vh-results" class="flex flex-col gap-1" aria-live="polite"></div>
    </div>`, { sheet: true });
  draw();
  const input = $('vh-word');
  input.oninput = () => { word = input.value.trim().split(/\s+/).pop() || ''; draw(); };
  if (!word) input.focus();
}
