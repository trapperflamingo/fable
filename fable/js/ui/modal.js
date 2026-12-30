// Modal and popover primitives.
import { $ } from '../core/dom.js';

// openModal(html, large) or openModal(html, { large, onClose }). onClose runs once when this
// modal is closed (Escape, ✕, backdrop, or closeModal), not when another modal replaces it.
let onCloseFn = null;
export function openModal(html, opts = false) {
  const large = typeof opts === 'object' && opts ? !!opts.large : !!opts;
  // A sheet rises from the bottom on phones and stops at its content's height, instead of
  // filling the screen; elsewhere it's an ordinary dialog.
  const sheet = typeof opts === 'object' && opts ? !!opts.sheet : false;
  onCloseFn = (typeof opts === 'object' && opts && opts.onClose) || null;
  const bg = $('modal-bg');
  // Animate only a dialog that's opening, not one redrawing itself (next image, a new pick).
  const entering = bg.classList.contains('hidden');
  bg.innerHTML = `<div class="modal-card ${large ? 'modal-lg' : ''}${sheet ? ' modal-sheet' : ''}${entering ? ' is-entering' : ''}">${html}</div>`;
  bg.classList.toggle('is-entering', entering);
  bg.classList.remove('hidden');
  bg.onclick = (e) => { if (e.target === bg) closeModal(); };
  bg.querySelectorAll('[data-close-modal]').forEach(b => b.onclick = closeModal);
}

export function closeModal() {
  $('modal-bg').classList.add('hidden');
  const fn = onCloseFn; onCloseFn = null;
  if (fn) fn();
}

export function closePopovers() {
  ['studio-pop','project-pop','sound-pop','sprint-pop','lenses-pop','wiki-ac'].forEach(id => $(id).classList.add('hidden'));
  ['btn-studio','btn-projects','btn-sound','btn-sprint'].forEach(id => $(id)?.setAttribute('aria-expanded', 'false'));
}
