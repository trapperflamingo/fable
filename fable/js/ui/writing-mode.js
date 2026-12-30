// Writing mode for phones and tablets: while the on-screen keyboard is up, everything but
// the text steps aside.
//
// The top bar, the toolbar, the linked-character chips and the bottom navigation hide;
// the status bar stays just above the keyboard with the count, Dictate and Done. The
// cursor is kept in view when the keyboard opens or resizes the text box.
//
// "Keyboard is up" is judged two ways, because browsers report it differently. Where the
// visual viewport shrinks (iOS Safari, Chrome by default) the existing kbd-open class says
// so. On a phone with a touch screen, a focused text box is taken to mean the keyboard is
// up, which covers Android browsers that resize the page instead. A tablet only switches
// when a keyboard is actually detected, so a hardware keyboard keeps the full toolbar.
import { isCompactViewport } from '../core/dom.js';

const TEXT_IDS = new Set(['mirror-textarea', 'split-textarea']);
// Phones in either orientation: a landscape phone is a short touch screen.
const phoneTouch = () => window.matchMedia('(max-width: 640px) and (pointer: coarse), (max-width: 1024px) and (max-height: 520px) and (orientation: landscape) and (pointer: coarse)').matches;

let wired = false;

export function isWriting() { return document.body.classList.contains('kbd-writing'); }

function update() {
  const ae = document.activeElement;
  const inText = !!ae && (TEXT_IDS.has(ae.id) || !!ae.closest?.('.sp-page, .av-cell'));
  const kbd = document.body.classList.contains('kbd-open');
  const writing = isCompactViewport() && inText && (kbd || phoneTouch());
  const was = isWriting();
  document.body.classList.toggle('kbd-writing', writing);
  if (writing && !was) requestAnimationFrame(() => ensureCaretVisible(ae));
}

// Where the caret sits inside the text box, measured by laying out a hidden copy of the
// text up to the caret with the box's own font, width and padding. Exact even when lines
// wrap, unlike counting newlines. Only used when the keyboard opens or the box is focused,
// not on every keystroke: the browser already keeps the caret in view while typing.
export function caretTop(ta) {
  const cs = getComputedStyle(ta);
  const div = document.createElement('div');
  const copy = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing',
    'textIndent', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'boxSizing', 'fontFeatureSettings', 'fontVariantLigatures'];
  copy.forEach(k => { div.style[k] = cs[k]; });
  Object.assign(div.style,
    { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
    wordWrap: 'break-word', width: `${ta.offsetWidth}px`, overflow: 'hidden' });
  div.textContent = ta.value.slice(0, ta.selectionStart);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  div.appendChild(mark);
  document.body.appendChild(div);
  const top = mark.offsetTop;
  div.remove();
  return top;
}

export function ensureCaretVisible(ta) {
  if (!ta || !TEXT_IDS.has(ta.id)) return;
  const line = parseFloat(getComputedStyle(ta).lineHeight) || 28;
  const top = caretTop(ta), view = ta.clientHeight, st = ta.scrollTop;
  // Keep a line of breathing room below the caret; if it's out of view, place it a little
  // above the middle, where the next lines have room to appear.
  if (top + line * 2 > st + view) ta.scrollTop = Math.max(0, top - view * 0.45);
  else if (top < st + line * 0.5) ta.scrollTop = Math.max(0, top - line);
}

function wireOnce() {
  if (wired) return;
  wired = true;
  document.addEventListener('focusin', update);
  // Focus moves in two steps (out, then in), so look once it has landed.
  document.addEventListener('focusout', () => setTimeout(update, 0));
  window.visualViewport?.addEventListener('resize', () => {
    update();
    if (!isWriting()) return;
    // iOS can shift the whole page up to show the caret; the shell already fits the space
    // above the keyboard, so put the page back and scroll inside the text box instead.
    if (window.scrollY) window.scrollTo(0, 0);
    requestAnimationFrame(() => ensureCaretVisible(document.activeElement));
  });
  window.addEventListener('resize', update);
}

// Called after each editor render: the status-bar buttons are rebuilt each time.
export function bindWritingMode() {
  wireOnce();
  const done = document.getElementById('ed-done');
  if (done) done.onclick = () => { document.activeElement?.blur?.(); update(); };
  // Tapping Dictate mustn't take focus from the text: the keyboard would drop and the
  // dictated words would have nowhere to go.
  const dict = document.getElementById('ed-dict');
  if (dict) dict.addEventListener('pointerdown', (e) => { if (isWriting()) e.preventDefault(); });
  update();
}
