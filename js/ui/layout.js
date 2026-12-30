// Layout and controls for this device (Customize › Layout; settings in js/core/prefs.js):
// pane widths, which top-bar buttons and writing tools show, the phone's bottom tabs, and
// the view projects open on. applyLayout() is safe to call at any time and is idempotent.
//
// Hidden buttons are hidden with one generated style sheet rather than by editing each
// view's markup, so every view stays as it was and nothing hidden becomes unreachable:
// each of these is also in the Studio menu, the Aa sheet or the command palette.
import { $, isCompactViewport } from '../core/dom.js';
import { LAYOUT_DEFAULTS, PANE_LIMITS, PHONE_TABS, prefs, savePrefs } from '../core/prefs.js';
import { S } from '../core/state.js';
import { esc } from '../core/utils.js';
import { applyCalm } from './calm-writing.js';
import { icon } from './icons.js';

// What each writing tool is, in the editor toolbar and in the phone's Aa sheet.
const TOOL_SELECTORS = {
  typewriter: ['#ed-tw', '[data-ts="typewriter"]'],
  focus: ['#ed-focus', '[data-ts="focus"]'],
  dialogue: ['#ed-dlg', '[data-ts="dialogue"]'],
  lenses: ['#ed-lenses', '[data-ts="lenses"]'],
  preview: ['#ed-md', '[data-ts="preview"]'],
  comment: ['#ed-cmt', '#ts-comment'],
  read: ['#ed-tts', '#ts-read'],
  split: ['#ed-split']
};

export function applyLayout() {
  applyCalm();
  const l = prefs().layout, root = document.documentElement;
  root.style.setProperty('--book-w', `${l.paneWidths.book}px`);
  root.style.setProperty('--insp-w', `${l.paneWidths.inspector}px`);
  const hide = [
    ...l.hiddenTop.map(id => `#${id}`),
    ...l.hiddenTools.flatMap(k => TOOL_SELECTORS[k] || [])
  ];
  let st = $('layout-hide');
  if (!st) { st = document.createElement('style'); st.id = 'layout-hide'; document.head.appendChild(st); }
  st.textContent = hide.length ? `${hide.join(',\n')} { display: none !important; }` : '';
  renderBottomNav();
}

// On wide screens the Inspector is remembered as open or closed for each view. It starts
// closed where it would only take room from the page: these are about the whole project.
const NO_INSPECTOR = ['plotgrid', 'web', 'analytics'];
const inspectorOpen = (view) => prefs().layout.inspector[view] ?? !NO_INSPECTOR.includes(view);
export function applyInspector() {
  if (isCompactViewport()) return;
  const open = inspectorOpen(S.state.meta.activeView);
  $('inspector-pane').classList.toggle('hidden', !open);
  $('btn-toggle-insp').setAttribute('aria-pressed', String(open));
}
export function setInspectorOpen(open) {
  prefs().layout.inspector[S.state.meta.activeView] = open; savePrefs();
  applyInspector();
}

// The phone's four tabs, with the new-idea button in the middle as before.
export function renderBottomNav() {
  const nav = document.querySelector('.mobile-bottom-nav'); if (!nav) return;
  const tabs = prefs().layout.phoneTabs;
  // The page already holds the usual four, so they're only rebuilt once they differ.
  if (!nav.dataset.tabs && tabs.join(',') === LAYOUT_DEFAULTS.phoneTabs.join(',')) { nav.dataset.tabs = tabs.join(','); return; }
  const btn = (t) => {
    const [label, ic] = PHONE_TABS[t];
    return t === 'plan'
      ? `<button class="mobile-nav-btn" id="mnav-plan" data-plan="1"
        aria-label="Plan: outline, plot, timeline and web"><span class="mobile-nav-ico">${icon(ic)}</span><span>${esc(label)}</span></button>`
      : `<button class="mobile-nav-btn" data-view="${t}"><span class="mobile-nav-ico">${icon(ic)}</span><span>${esc(label)}</span></button>`;
  };
  const html = `${btn(tabs[0])}${btn(tabs[1])}<button class="mobile-nav-add" id="mnav-idea" aria-label="Quick note" title="Quick note">${icon('plus')}</button>${btn(tabs[2])}${btn(tabs[3])}`;
  if (nav.dataset.tabs !== tabs.join(',')) { nav.innerHTML = html; nav.dataset.tabs = tabs.join(','); }
}

/* ---------- Resizable panes ----------
   A handle on the inner edge of the Book and the Inspector. Drag it, or focus it and use
   the arrow keys; double-click puts the pane back to its usual width. Widths apply on
   wide screens only: on tablets and phones the panes are drawers with their own widths. */
const DEFAULT_W = { book: 256, inspector: 300 };
export function initPaneResizers() {
  [['book', 'book-pane', 1], ['inspector', 'inspector-pane', -1]].forEach(([key, paneId, dir]) => {
    const pane = $(paneId); if (!pane || pane.querySelector('.pane-resizer')) return;
    const h = document.createElement('div');
    h.className = `pane-resizer pane-resizer-${key}`;
    h.setAttribute('role', 'separator');
    h.setAttribute('aria-orientation', 'vertical');
    // relabelForCraft() names the left one after the kind of project.
    h.setAttribute('aria-label', key === 'book' ? 'Resize the Book' : 'Resize the Inspector');
    h.setAttribute('aria-valuemin', String(PANE_LIMITS[key][0]));
    h.setAttribute('aria-valuemax', String(PANE_LIMITS[key][1]));
    h.tabIndex = 0;
    pane.appendChild(h);
    const set = (w, persist) => {
      const [a, b] = PANE_LIMITS[key], v = Math.round(Math.min(b, Math.max(a, w)));
      prefs().layout.paneWidths[key] = v;
      document.documentElement.style.setProperty(key === 'book' ? '--book-w' : '--insp-w', `${v}px`);
      h.setAttribute('aria-valuenow', String(v));
      h.setAttribute('aria-valuetext', `${v} pixels wide`);
      if (persist) savePrefs();
      window.dispatchEvent(new Event('resize'));
    };
    h.setAttribute('aria-valuenow', String(prefs().layout.paneWidths[key]));
    h.setAttribute('aria-valuetext', `${prefs().layout.paneWidths[key]} pixels wide`);
    h.addEventListener('pointerdown', (e) => {
      if (isCompactViewport() || e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX, startW = pane.getBoundingClientRect().width;
      h.setPointerCapture(e.pointerId);
      document.body.classList.add('is-resizing');
      const move = (ev) => set(startW + (ev.clientX - startX) * dir, false);
      const up = () => {
        h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        document.body.classList.remove('is-resizing');
        savePrefs();
      };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
    h.addEventListener('dblclick', () => set(DEFAULT_W[key], true));
    h.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 48 : 16, cur = prefs().layout.paneWidths[key];
      if (e.key === 'ArrowLeft') { e.preventDefault(); set(cur - step * dir, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); set(cur + step * dir, true); }
      else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); set(DEFAULT_W[key], true); }
    });
  });
}
