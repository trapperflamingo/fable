// Press and hold a sentence in Read Through to leave a margin comment on it (touch and pen).
//
// Read Through shows a cleaned-up text: wiki-link brackets removed, verse lines joined with
// line breaks, and *italics* and **bold** shown as formatting rather than marks. So a
// position on screen isn't a position in the scene. The sentence under the finger is found
// in what's shown, then located in the scene's real text by comparing both with brackets
// and emphasis marks removed and spacing collapsed. The comment then quotes the
// scene's own words and records where they are, exactly as a comment made in the editor
// does, so "Show in text" finds it later.
//
// Open comments are marked in Read Through with a dotted underline, so a second read shows
// what's already been noted.
import { $, toast } from '../core/dom.js';
import { getDoc, markDoc } from '../core/state.js';
import { esc, uid } from '../core/utils.js';
import { stripEmphasis } from '../core/inline-format.js';
import { closeModal, openModal } from './modal.js';

export const HOLD_MS = 450;
const MAX_QUOTE = 120;

// The pieces of a paragraph in reading order, through any <em>, <strong> or <mark> inside
// it: text nodes, and line breaks (which read as a space).
function pieces(el) {
  const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 3 || n.nodeName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
  return out;
}
// Text of an element as Read Through shows it: line breaks count as spaces.
function plainOf(el) {
  return pieces(el).map(n => (n.nodeType === 3 ? n.data : ' ')).join('');
}
// Offset into plainOf(el) of a DOM position inside it, however deep.
function offsetIn(el, node, offset) {
  let n = 0;
  for (const p of pieces(el)) {
    if (p === node) return n + offset;
    n += p.nodeType === 3 ? p.data.length : 1;
  }
  // A position given on an element (between its children) rather than in text.
  if (node.nodeType === 1 && el.contains(node)) {
    const before = document.createRange(); before.setStart(el, 0); before.setEnd(node, offset);
    return before.toString().length;
  }
  return n;
}

// Wraps characters start..end of a paragraph's text in <mark class="cls">, one mark per
// text node it crosses, so italics and bold inside the passage are kept.
function markRange(el, start, end, cls) {
  let n = 0;
  for (const t of pieces(el)) {
    const len = t.nodeType === 3 ? t.data.length : 1;
    if (t.nodeType === 3 && n + len > start && n < end) {
      const a = Math.max(0, start - n), b = Math.min(len, end - n);
      let node = t;
      if (a > 0) node = node.splitText(a);
      if (b - a < node.data.length) node.splitText(b - a);
      const mk = document.createElement('mark'); mk.className = cls;
      node.parentNode.insertBefore(mk, node); mk.appendChild(node);
    }
    n += len;
    if (n >= end) break;
  }
}

function caretAt(x, y) {
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  return null;
}

// The sentence around position i of text: from just after the previous . ! ? (and any
// closing quote) to the next one, inclusive.
export function sentenceAt(text, i) {
  const END = /[.!?…]["”’)]*(?=\s|$)/g;
  let start = 0, end = text.length, m;
  while ((m = END.exec(text))) {
    const stop = m.index + m[0].length;
    if (stop <= i) start = stop;
    else { end = stop; break; }
  }
  return { start: start + (text.slice(start).match(/^\s*/)[0].length), end };
}

// The scene's text without emphasis marks, read the way Read Through renders it: a
// paragraph at a time for prose, a line at a time for verse, so a mark is only taken as
// one where Read Through takes it as one. at[i] is where character i came from.
function withoutMarks(src, verse) {
  const units = src.split(verse ? /(\n)/ : /(\n[ \t]*\n\s*)/);
  let text = '', base = 0;
  const at = [];
  units.forEach((u, k) => {
    if (k % 2) { for (let j = 0; j < u.length; j++) { text += u[j]; at.push(base + j); } }
    else { const st = stripEmphasis(u); text += st.text; st.map.forEach(m => at.push(base + m)); }
    base += u.length;
  });
  return { text, at };
}

// Where `shown` (Read Through's text) sits in the scene's real content. Both sides drop
// [[ ]] and emphasis marks and collapse spacing; a map from the cleaned text back to the
// original gives the exact original span, marks included.
export function locateInContent(content, shown, verse = false) {
  const raw = String(content || ''), { text: src, at } = withoutMarks(raw, verse), map = [];
  let clean = '', i = 0;
  while (i < src.length) {
    if (src.startsWith('[[', i) || src.startsWith(']]', i)) { i += 2; continue; }
    if (/\s/.test(src[i])) {
      if (!clean.endsWith(' ')) { clean += ' '; map.push(at[i]); }
      i++; continue;
    }
    clean += src[i]; map.push(at[i]); i++;
  }
  const want = String(shown).replace(/\s+/g, ' ').trim();
  const found = want ? clean.indexOf(want) : -1;
  if (found < 0) return null;
  const start = map[found], end = map[found + want.length - 1] + 1;
  // A quote can begin or end right at an emphasis mark ("*Run,* she thought."). Of the
  // ways to take in the marks just outside it, keep the one that leaves no mark unpaired,
  // so the quote reads as the passage does.
  const stray = (a, b) => (stripEmphasis(raw.slice(a, b)).text.match(/[*_]/g) || []).length;
  let before = 0, after = 0;
  while (before < 3 && /[*_]/.test(raw[start - before - 1] || '')) before++;
  while (after < 3 && /[*_]/.test(raw[end + after] || '')) after++;
  let best = [start, end], least = stray(start, end);
  for (let x = 0; x <= before; x++) for (let y = 0; y <= after; y++) {
    const n = stray(start - x, end + y);
    if (n < least) { least = n; best = [start - x, end + y]; }
  }
  return { start: best[0], end: best[1], quote: raw.slice(best[0], best[1]) };
}

// A comment's quote as Read Through shows it: marks and brackets gone. A quote cut off in
// the middle of an italic phrase has a lone mark; that's dropped too.
const shownQuote = (q) => stripEmphasis(String(q).replace(/\[\[|\]\]/g, '')).text.replace(/(^|\s)[*_]+|[*_]+(?=\s|$)/g, '$1');

// Underline passages that already have an open comment. Only plain paragraphs (not verse
// with its line breaks) are marked, since their text maps one-to-one.
export function markExistingComments(root) {
  root.querySelectorAll('.rt-scene[data-rt-doc]').forEach(sec => {
    const doc = getDoc(sec.dataset.rtDoc);
    const open = (doc?.comments || []).filter(c => !c.resolved && c.quote && c.quote !== doc.title);
    if (!open.length) return;
    sec.querySelectorAll('p:not(.rt-verse):not(.rt-empty)').forEach(p => {
      const text = plainOf(p);
      for (const c of open) {
        const q = shownQuote(c.quote);
        const at = q ? text.indexOf(q) : -1;
        if (at >= 0) { markRange(p, at, at + q.length, 'rt-noted'); p.title = c.note; break; }
      }
    });
  });
}

function askForComment(doc, p, shown, found) {
  const before = p.innerHTML;
  // Show which sentence the comment is for while the box is open (plain paragraphs only).
  if (!p.classList.contains('rt-verse')) {
    const at = plainOf(p).indexOf(shown);
    if (at >= 0) markRange(p, at, at + shown.length, 'rt-picked');
  }
  let saved = false;
  const quote = (found?.quote || shown).slice(0, MAX_QUOTE);
  openModal(`<div class="modal-head"><strong>Comment</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted italic fs-base rt-quote">“${esc(shown.length > 220 ? `${shown.slice(0, 220)}…` : shown)}”</div>
        <div class="muted fs-xs">${esc(doc.title)}</div>
        <textarea id="rtc-note" class="textarea" rows="3" placeholder="What should change here?"></textarea>
      </div>
      <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="rtc-save" class="btn btn-cyan">Add Comment</button></div>`,
  { sheet: true, onClose: () => { if (!saved) p.innerHTML = before; } });
  $('rtc-note').focus();
  $('rtc-save').onclick = () => {
    const note = $('rtc-note').value.trim();
    if (!note) { $('rtc-note').focus(); return; }
    doc.comments = doc.comments || [];
    doc.comments.unshift({ id: uid('c'), quote, note, createdAt: new Date().toISOString(), resolved: false, ...(found ? { at: found.start } : {}) });
    markDoc(doc.id);
    saved = true;
    const picked = p.querySelectorAll('mark.rt-picked');
    picked.forEach(m => { m.className = 'rt-noted'; });
    if (picked.length) p.title = note;
    closeModal();
    toast(found ? 'Comment added' : 'Comment added (the passage couldn’t be pinned to an exact spot)');
  };
}

export function bindReadThroughComments(root) {
  let timer = null, x0 = 0, y0 = 0, fired = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const p = e.target.closest('.rt-scene p:not(.rt-empty)');
    if (!p) return;
    x0 = e.clientX; y0 = e.clientY; fired = false;
    cancel();
    timer = setTimeout(() => {
      timer = null; fired = true;
      const sec = p.closest('.rt-scene'), doc = getDoc(sec?.dataset.rtDoc);
      const pos = caretAt(x0, y0);
      if (!doc || !pos || !p.contains(pos.node)) return;
      const text = plainOf(p), at = offsetIn(p, pos.node, pos.offset);
      const { start, end } = sentenceAt(text, at);
      const shown = text.slice(start, end).trim();
      if (!shown) return;
      navigator.vibrate?.(12);
      askForComment(doc, p, shown, locateInContent(doc.content, shown, p.classList.contains('rt-verse')));
    }, HOLD_MS);
  });
  root.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
  root.addEventListener('pointerup', cancel);
  root.addEventListener('pointercancel', cancel);
  // Android opens a context menu on a long press; the hold already answered it.
  root.addEventListener('contextmenu', (e) => { if (fired || timer) e.preventDefault(); });
  root.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
}

