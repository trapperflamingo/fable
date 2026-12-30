// A one-minute tour for someone opening Fable for the first time.
//
// Five short steps, each pointing at the real control on screen: the Book, the page, the
// Inspector, the Studio menu, and where the work is kept. Phones get their own five, since
// the layout differs. It never starts by itself: the first visit offers it once, and it's
// always in the Studio menu and the command palette. Esc or Skip ends it at any step.
import { leaveHome } from '../core/calls.js';
import { inMemory, local } from '../core/storage.js';
import { $, isCompactViewport, toast } from '../core/dom.js';
import { craftOf } from '../core/craft.js';
import { S } from '../core/state.js';

const SEEN_KEY = 'fable_tour_offered_v1';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const visible = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
};
const first = (...sels) => sels.map(s => document.querySelector(s)).find(visible) || null;

function steps() {
  const c = craftOf(S.state.meta.projectType), noun = c.docNoun.toLowerCase(), nouns = c.docPlural.toLowerCase();
  const phone = isCompactViewport() && window.matchMedia('(max-width: 640px), (max-height: 520px) and (pointer: coarse)').matches;
  if (phone) return [
    { at: () => first('#mirror-host', '.md-preview'), title: 'This is the page', text: `Tap to write. While the keyboard is up, everything else steps aside; tap Done to bring it back.` },
    { at: () => first('#btn-toggle-book'), title: `Your ${c.pane}`,
      text: `Every ${noun}, ${c.folderNoun.toLowerCase()} and note lives in ${c.thePane}. Open it here, or swipe in from the left edge.` },
    { at: () => first('.mobile-bottom-nav'), title: 'Other views', text: `Cards, the plan and your stats are one tap away. The + jots a quick note, for this project or for none.` },
    { at: () => first('#ed-tools', '#btn-studio'), title: 'Writing tools', text: 'Aa holds the text size, Typewriter and Focus modes, lenses and Read Aloud.' },
    { at: () => first('#btn-studio'), title: 'The Studio menu',
      text: `Compile your ${nouns}, read them through, send them to beta readers, and track revision passes. Backups are in the ▾ beside the title.` }
  ];
  return [
    { at: () => first('#book-pane', '#btn-toggle-book'), title: `Your ${c.pane}`,
      text: `Every ${noun}, ${c.folderNoun.toLowerCase()}, character and note. Drag to reorder (or press Alt with the arrow keys). `
      + `Today’s goal is at the bottom.` },
    { at: () => first('#mirror-host', '.md-preview', '#workspace'), title: 'This is the page',
      text: `Write here. Type [[ to link a character or place. Typewriter, Focus and the lenses sit just above.` },
    { at: () => first('#inspector-pane', '#btn-toggle-insp'), title: 'The Inspector',
      text: `Status, details, comments and snapshots for the ${noun} you’re on. Snapshots let you compare any two versions.` },
    { at: () => first('#btn-studio'), title: 'The Studio menu',
      text: `Compile your ${nouns} into one document, read the whole thing through, make a copy for beta readers, follow revision passes, `
      + `and change how Fable looks and works.` },
    { at: () => first('#save-pill', '#btn-studio'), title: 'Your work stays here',
      text: `Everything is kept on this device and works offline. Back up from the ▾ beside your project’s name to keep a copy elsewhere. `
      + `Press ${isMac ? '⌘' : 'Ctrl'}+K any time to find any command.` }
  ];
}

let state = null;

export function startTour() {
  leaveHome();
  endTour();
  const list = steps();
  const root = document.createElement('div');
  root.className = 'tour';
  root.innerHTML = `<div class="tour-spot" aria-hidden="true"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-h" aria-describedby="tour-t" tabindex="-1">
      <div class="tour-step label-xs" id="tour-n"></div>
      <h2 id="tour-h" class="tour-h"></h2>
      <p id="tour-t" class="tour-t"></p>
      <div class="tour-foot"><button class="btn tour-skip"
        id="tour-skip">Skip tour</button><span class="flex gap-2"><button class="btn btn-surface"
        id="tour-back">Back</button><button class="btn btn-cyan" id="tour-next">Next</button></span></div>
    </div>`;
  document.body.appendChild(root);
  const back = document.activeElement;
  state = { root, list, i: 0, back };
  $('tour-skip').onclick = endTour;
  $('tour-back').onclick = () => go(state.i - 1);
  $('tour-next').onclick = () => (state.i === state.list.length - 1 ? endTour() : go(state.i + 1));
  root.addEventListener('click', (e) => { if (e.target === root) go(state.i + 1 < state.list.length ? state.i + 1 : state.i); });
  state.keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); $('tour-next').click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(state.i - 1); }
    else if (e.key === 'Tab') {
      // Keep focus inside the card while it's open.
      const f = [...root.querySelectorAll('.tour-card button:not([disabled])')];
      const at = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(at + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
    }
  };
  document.addEventListener('keydown', state.keys, true);
  state.place = () => place();
  window.addEventListener('resize', state.place);
  go(0);
}

function go(i) {
  if (!state) return;
  state.i = Math.max(0, Math.min(state.list.length - 1, i));
  const s = state.list[state.i];
  $('tour-n').textContent = `${state.i + 1} of ${state.list.length}`;
  $('tour-h').textContent = s.title;
  $('tour-t').textContent = s.text;
  $('tour-back').disabled = state.i === 0;
  $('tour-next').textContent = state.i === state.list.length - 1 ? 'Done' : 'Next';
  place();
  $('tour-next').focus();
}

function place() {
  if (!state) return;
  const s = state.list[state.i], el = s.at();
  const spot = state.root.querySelector('.tour-spot'), card = state.root.querySelector('.tour-card');
  const vw = window.innerWidth, vh = window.innerHeight, pad = 6;
  if (!el) { spot.style.display = 'none'; card.style.left = `${Math.max(12, (vw - card.offsetWidth) / 2)}px`; card.style.top = `${Math.max(12, (vh - card.offsetHeight) / 2)}px`; return; }
  const r = el.getBoundingClientRect();
  const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
  const w = Math.min(vw - 8, r.right + pad) - x;
  // A big area (the page) is lit only at its top, leaving room for the card below it.
  const h = Math.min(Math.min(vh - 8, r.bottom + pad) - y, w * r.height > vw * vh * 0.35 ? Math.round(vh * 0.38) : Infinity);
  Object.assign(spot.style, { display: 'block', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  // The card goes beside the spot where there's room, else below or above it, else over it.
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
  let left, top;
  if (x + w + gap + cw <= vw - 8) { left = x + w + gap; top = y; }
  else if (x - gap - cw >= 8) { left = x - gap - cw; top = y; }
  else if (y + h + gap + ch <= vh - 8) { left = x; top = y + h + gap; }
  else if (y - gap - ch >= 8) { left = x; top = y - gap - ch; }
  else { left = (vw - cw) / 2; top = vh - ch - 16; }
  card.style.left = `${Math.max(8, Math.min(vw - cw - 8, left))}px`;
  card.style.top = `${Math.max(8, Math.min(vh - ch - 8, top))}px`;
}

export function endTour() {
  if (!state) return;
  document.removeEventListener('keydown', state.keys, true);
  window.removeEventListener('resize', state.place);
  state.root.remove();
  const back = state.back;
  state = null;
  if (back && back.isConnected && back.focus) back.focus();
}

// First visit only: offer the tour once, as a toast, so nothing blocks the screen.
// force: offer it regardless (tests).
export function offerTourOnce(force = false) {
  // Automated browsers (test runners, screenshot tools) press toast buttons by position, not
  // by reading them; they never get the offer.
  if (navigator.webdriver && !force) return;
  let seen = false;
  if (force) { setTimeout(() => toast('New to Fable? Take the one-minute tour.', 'Start tour', startTour), 0); return; }
  // Where nothing is kept, it would be offered every time.
  try { seen = !!inMemory || local.getItem(SEEN_KEY) === '1'; local.setItem(SEEN_KEY, '1'); } catch { seen = true; }
  if (seen) return;
  setTimeout(() => toast('New to Fable? Take the one-minute tour.', 'Start tour', startTour), 1200);
}

