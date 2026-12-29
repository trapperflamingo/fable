// Applies settings and renders the whole UI.
import { $, fitTitleInput, isCompactViewport } from '../core/dom.js';
import { S } from '../core/state.js';
import { applyInspector } from './layout.js';
import { prefs } from '../core/prefs.js';
import { THEME_COLORS, applyLensPrefs, applyTypography, relabelForCraft, syncDrawerScrim } from './actions.js';
import { renderInspector } from './inspector.js';
import { renderTome, updateInPlaceMetrics } from './tome.js';
import { currentPass, isDone, onPassesChanged } from './passes.js';
import { onScriptStats, sceneLength } from './script-stats.js';
import { getActiveDoc } from '../core/state.js';
import { renderWorkspace } from './workspace.js';

// A change to revision passes redraws what shows them. In the editor, the status-bar button
// updates in place, so ticking a scene off never disturbs the text or the cursor.
// Script figures caught up after a burst of typing: redraw the status line and Tome lengths.
onScriptStats(() => {
  const doc = getActiveDoc();
  if (doc) updateInPlaceMetrics(doc);
  document.querySelectorAll('.tome-wc[data-doc-id]').forEach(el => { const d = S.state.documents.find(x => x.id === el.dataset.docId); if (d && d.category === 'manuscript') el.textContent = sceneLength(d); });
});

onPassesChanged(() => {
  const doc = getActiveDoc(), cp = currentPass();
  renderTome();
  if (doc) updateInPlaceMetrics(doc);
  renderInspector();
  if (S.state.meta.activeView === 'outliner') { renderWorkspace(); return; }
  const btn = $('ed-pass'), wants = !!(cp && doc && doc.category === 'manuscript' && doc.type !== 'folder');
  if (!!btn !== wants || (btn && !btn.textContent.includes(cp.name))) { if ($('mirror-textarea') || btn) renderWorkspace(); return; }
  if (btn) {
    const on = isDone(doc, cp.id);
    btn.classList.toggle('is-on', on); btn.setAttribute('aria-pressed', String(on));
    btn.textContent = `${on ? '✓' : '○'} ${cp.name}`;
  }
});

export function bootUI() {
  $('proj-title-input').value = S.state.meta.title || 'Fable';
  fitTitleInput($('proj-title-input'));
  const th = S.state.meta.settings.theme || 'vice-night';
  document.documentElement.setAttribute('data-theme', th);
  const metaTheme = $('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', THEME_COLORS[th] || '#0b0a14');
  applyTypography(); applyLensPrefs();
  // A chosen starting view (Customize › Layout) replaces the one the project was left on.
  const start = prefs().layout.startView;
  if (start !== 'last') S.state.meta.activeView = start;
  if (isCompactViewport()) {
    $('tome-pane').classList.add('hidden');
    $('inspector-pane').classList.add('hidden');
    syncDrawerScrim();
  } else {
    $('tome-pane').classList.toggle('hidden', S.state.meta.settings.showTome === false);
    applyInspector();
  }
  relabelForCraft();
  renderTome(); renderWorkspace(); renderInspector();
}
