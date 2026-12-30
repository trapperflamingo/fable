// Workspace view router.
import { $, isCompactViewport } from '../core/dom.js';
import { icon } from './icons.js';
import { applyInspector } from './layout.js';
import { S } from '../core/state.js';
import { renderAnalytics } from './views/analytics.js';
import { renderCorkboard } from './views/corkboard.js';
import { renderEditor } from './views/editor.js';
import { renderOutliner } from './views/outliner.js';
import { renderPlotGrid } from './views/plot-grid.js';
import { renderTimeline } from './views/timeline.js';
import { renderTrash } from './views/trash.js';
import { renderWeb } from './views/web.js';

/* ==========================================================================
   11. WORKSPACE RENDERERS (EDITOR, CORKBOARD, OUTLINER, PLOT GRID, TIMELINE, WEB, ANALYTICS, TRASH)
   ========================================================================== */
let lastView = null;

// On phones and tablets the four planning views share one bottom-bar tab, Plan, which
// reopens whichever of them was used last; a switcher at the top moves between them.
export const PLAN_VIEWS = [['outliner', 'Outline', 'list'], ['plotgrid', 'Plot', 'grid'], ['timeline', 'Timeline', 'clock'], ['web', 'Web', 'network']];
const isPlanView = (v) => PLAN_VIEWS.some(([id]) => id === v);
export let lastPlanView = 'outliner';

function planSwitcher(v) {
  return `<div class="plan-switch" role="tablist" aria-label="Planning views">${PLAN_VIEWS.map(([id, label, ic]) =>
    `<button class="plan-tab${id === v ? ' active' : ''}" role="tab" aria-selected="${id === v}" data-plan-view="${id}">${icon(ic)}<span>${label}</span></button>`).join('')}</div>`;
}

export function renderWorkspace() {
  // Cancel pending mirror debounce/rAF & ResizeObserver before switching views/docs
  clearTimeout(S.lensTimer); S.lensTimer = null;
  if (S.rafMirror) { cancelAnimationFrame(S.rafMirror); S.rafMirror = null; }
  if (S.activeResizeObs) { S.activeResizeObs.disconnect(); S.activeResizeObs = null; }

  document.querySelectorAll('.tab-btn[data-view], .mobile-nav-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === S.state.meta.activeView));
  if (isPlanView(S.state.meta.activeView)) lastPlanView = S.state.meta.activeView;
  $('mnav-plan')?.classList.toggle('active', isPlanView(S.state.meta.activeView));
  const root = $('workspace-pane');
  const v = S.state.meta.activeView;
  // A short fade marks a change of view; ordinary re-renders of the same view stay still.
  // Before the view draws, so it measures the room it will really have.
  if (lastView !== v) { applyInspector(); S.webView = null; }
  if (lastView && lastView !== v) {
    root.classList.remove('view-enter'); void root.offsetWidth; root.classList.add('view-enter');
  }
  lastView = v;
  if (v === 'editor') renderEditor(root);
  else if (v === 'corkboard') renderCorkboard(root);
  else if (v === 'outliner') renderOutliner(root);
  else if (v === 'plotgrid') renderPlotGrid(root);
  else if (v === 'timeline') renderTimeline(root);
  else if (v === 'web') renderWeb(root);
  else if (v === 'analytics') renderAnalytics(root);
  else if (v === 'trash') renderTrash(root);
  if (isPlanView(v) && isCompactViewport()) root.insertAdjacentHTML('afterbegin', planSwitcher(v));
}
