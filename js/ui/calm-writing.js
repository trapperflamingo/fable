// "Fade panes while typing": an optional, lighter relative of Zen. The top bar, rail, side
// panes and toolbar dim as you type, and come back when the mouse moves, on a click or
// tap, on Escape, or when the cursor leaves the page. Nothing changes size or place.
//
// Off to begin with; it's in the Studio menu, the command palette and Customize › Layout.
// On phones the writing mode (writing-mode.js) already clears the screen, so this stays out.
import { $, toast } from '../core/dom.js';
import { prefs, savePrefs } from '../core/prefs.js';

const isPage = (el) => !!el && (['mirror-textarea', 'split-textarea', 'ed-title'].includes(el.id) || !!el.closest?.('.sp-page, .av-cell'));
let from = null; // where the pointer was when the fade began

const wake = () => { from = null; document.body.classList.remove('calm-on'); };

export function applyCalm() {
  const on = prefs().layout.calm;
  $('m-calm').setAttribute('aria-pressed', String(on));
  if (!on) wake();
}
export function toggleCalm() {
  const l = prefs().layout; l.calm = !l.calm; savePrefs(); applyCalm();
  toast(l.calm ? 'The panes will fade while you type' : 'The panes will stay as they are');
}

export function initCalmWriting() {
  applyCalm();
  document.addEventListener('input', (e) => {
    if (!prefs().layout.calm || !e.isTrusted || !isPage(e.target) || document.body.classList.contains('kbd-writing')) return;
    document.body.classList.add('calm-on');
  }, true);
  // A nudge of the desk isn't a reach for the mouse, and browsers send a pointer move of no
  // distance when the page shifts under a still pointer. So it takes a few pixels.
  document.addEventListener('pointermove', (e) => {
    if (!document.body.classList.contains('calm-on')) return;
    from ??= [e.clientX, e.clientY];
    if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) wake();
  }, { passive: true });
  document.addEventListener('pointerdown', wake, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') wake(); }, true);
  document.addEventListener('focusin', (e) => { if (!isPage(e.target)) wake(); });
  window.addEventListener('blur', wake);
}
