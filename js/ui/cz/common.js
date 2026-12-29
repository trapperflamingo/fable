// Pieces the Customize tabs share: the "this project / all my projects" bar, where-it-lives
// tags, segmented choices and switches.
import { SCOPED, scopeOf, setScope, shareScoped } from '../../core/prefs.js';
import { toast } from '../../core/dom.js';
import { S, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';

export const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function seg(name, value, options, attr = 'data-seg') {
  return `<div class="seg" role="radiogroup" aria-label="${esc(name)}">${options.map(([v, label]) =>
    `<button class="seg-btn${v === value ? ' active' : ''}" role="radio" aria-checked="${v === value}" ${attr}="${esc(String(v))}">${label}</button>`).join('')}</div>`;
}

export const homeTag = (home) => (home === 'project'
  ? '<span class="cz-home project" title="Kept in this project, and travels with its files">This project</span>'
  : '<span class="cz-home" title="Kept on this device for all your projects">All projects</span>');

// Where a scoped setting lives, and the switch between the two.
export function scopeBar(area) {
  const sc = scopeOf(S.state.meta, area), label = SCOPED[area].label.toLowerCase();
  return `<div class="cz-scope" data-scope-area="${area}">
      <span class="cz-scope-label">Applies to</span>
      ${seg(`Where these ${label} settings apply`, sc, [['all', 'All my projects'], ['project', 'Just this project']], 'data-scope')}
      ${sc === 'project' ? `<button class="btn btn-surface btn-sm" data-share-scope="${area}" title="Make these the settings every other project follows">Copy to all my projects</button>` : ''}
      <span class="cz-hint cz-scope-hint">${sc === 'project'
        ? `This project keeps its own ${esc(label)}, and they travel with its files.`
        : `Shared by every project that hasn’t been given its own.`}</span>
    </div>`;
}
export function bindScope(body, area, after) {
  body.querySelectorAll(`[data-scope-area="${area}"] [data-scope]`).forEach(b => b.onclick = () => {
    if (b.dataset.scope === scopeOf(S.state.meta, area)) return;
    setScope(S.state.meta, area, b.dataset.scope); markMeta(); after();
  });
  const share = body.querySelector(`[data-share-scope="${area}"]`);
  if (share) share.onclick = () => toast(shareScoped(S.state.meta, area) ? `Your other projects now use these ${SCOPED[area].label.toLowerCase()} settings` : 'Couldn’t save: this device’s storage is full');
}

export function switchRow(id, on, label, hint = '') {
  return `<button class="tool-row" role="switch" aria-checked="${on}" data-switch="${esc(id)}">
      <span class="tool-text"><span class="tool-label">${label}</span>${hint ? `<span class="tool-hint">${hint}</span>` : ''}</span>
      <span class="switch${on ? ' on' : ''}" aria-hidden="true"></span>
    </button>`;
}

export const resetBtn = (id, label) => `<button class="btn btn-surface btn-sm" id="${id}">${label}</button>`;
