// DOM helpers: element lookup, toasts, downloads, viewport checks.
import { esc } from './utils.js';

/* ==========================================================================
   1. UTILITIES & BEAT TEMPLATES
   ========================================================================== */
export const $ = (id) => document.getElementById(id);

// Gives the writer a file, then says so. Answers false if they changed their mind, which only the
// desktop app can tell: a browser doesn't say what became of a download.
export async function downloadBlob(blob, filename, said = '') {
  const save = window.fableDesktop?.saveFile;
  if (save) {
    const r = await save({ name: filename, bytes: new Uint8Array(await blob.arrayBuffer()) });
    if (!r.ok) { if (r.error) toast(r.error); return false; }
  } else download(blob, filename);
  if (said) toast(said);
  return true;
}
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Opens a finished page to print or keep as a PDF, and says what happened. In a browser it's a
// new tab with the browser's own print window; the desktop app asks where to put the PDF.
export async function printPage(html, title) {
  const desk = window.fableDesktop?.print;
  if (desk) {
    const r = await desk({ html, title });
    if (r.saved) toast(`Saved ${r.name}`);
    else if (r.error) toast(r.error);
    return;
  }
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for Fable to open the print view'); return; }
  w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (_) { /* the view stays open to print by hand */ } }, 300);
  toast('Opened the print view. Choose Save as PDF to keep a file.');
}

export function toast(msg, actionLabel, actionFn) {
  // Recreated if anything removed it, so a message is never lost to a crash.
  let wrap = $('toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.id = 'toast-wrap'; wrap.className = 'toast-wrap'; wrap.setAttribute('aria-live', 'polite'); document.body.appendChild(wrap); }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (actionLabel && actionFn) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-cyan toast-btn';
    btn.textContent = actionLabel;
    btn.onclick = () => { actionFn(); el.remove(); };
    el.appendChild(btn);
  }
  wrap.appendChild(el);
  // Two at a time: with more, the oldest steps aside. Its Undo is still on Ctrl/⌘+Z.
  while (wrap.children.length > 2) wrap.firstElementChild.remove();
  setTimeout(() => el.remove(), 3800);
}

export const isCompactViewport = () => window.matchMedia('(max-width: 1024px)').matches;

export const isCoarsePointer = () => window.matchMedia('(pointer: coarse), (max-width: 840px)').matches;

// The project title is a text box; on phones it should be as wide as the name so the
// Projects ▾ sits right after it. Browsers with field-sizing do this in CSS; the rest get
// a character count, which is close enough for a title.
const fieldSizing = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
export function fitTitleInput(el) {
  if (!el || fieldSizing) return;
  el.size = Math.max(4, Math.min(40, (el.value || '').length + 1));
}

// Says something to screen readers without showing it: a move, a change of size. Cleared
// first so the same words twice are still spoken twice.
export function announce(text) {
  const el = document.getElementById('sr-live'); if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 30);
}

// Whether Home is up, over the studio (ui/home.js).
export const atHome = () => document.body.classList.contains('at-home');

// iPhones and iPads can grey out files whose type they don't know, such as .fable, so there
// the picker shows everything. Whatever is picked is checked before it's used.
export function showOwnFiles(input) {
  if (isCoarsePointer() && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)) input.removeAttribute('accept');
  return input;
}
