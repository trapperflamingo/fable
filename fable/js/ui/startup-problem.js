// What the writer sees when something about storage goes wrong as Fable starts.
import { untitled } from '../core/craft.js';
import { $, downloadBlob } from '../core/dom.js';
import { FableDB } from '../core/db.js';
import { createBlankProject } from '../core/project-factory.js';
import { Projects } from '../core/registry.js';
import { esc, fileSafe } from '../core/utils.js';
import { coverWithHome } from './home.js';
import { openReportProblem } from './report-problem.js';

const NOTICES = {
  framed: 'Preview — your work stays only until this page reloads. Use Backup to keep a copy.',
  blocked: 'This browser is blocking storage, so your work stays only until this page reloads. Allow cookies and site data for this address to keep it.'
};
export function showMemoryNotice(why) {
  const b = document.createElement('div');
  b.className = 'memory-notice'; b.textContent = NOTICES[why];
  document.body.appendChild(b); setTimeout(() => b.remove(), why === 'framed' ? 9000 : 20000);
}

// The last project is there but couldn't be read, or (damaged) was read but can't be shown.
// Nothing is saved while this is showing.
export function showUnreadable(entry, damaged = null) {
  const others = Projects.list().filter(p => p.id !== entry.id).slice(0, 6), title = entry.title || untitled(entry.craft);
  coverWithHome();
  $('home').innerHTML = `<div class="startup-problem" role="alert">
      <h1>Fable couldn’t open “${esc(title)}”</h1>
      <p>It’s still on this device, and nothing in it has been changed. ${damaged ? 'Something in it is damaged.' : 'This is often temporary.'}</p>
      <button id="sp-retry" class="btn btn-pink">Try Again</button>
      ${damaged ? '<button id="sp-save" class="btn btn-surface">Save a Copy of It</button>'
        : '<p class="muted">If it keeps happening, close Fable everywhere else it’s open, or restart the browser.</p>'}
      <h2>Or open something else</h2>
      <div class="sp-others">${others.map(p =>
        `<button class="btn btn-surface" data-sp="${esc(p.id)}">${esc(p.title || untitled(p.craft))}</button>`)
        .join('')}<button id="sp-new" class="btn btn-surface">New Project</button></div>
      <button id="sp-report" class="btn mt-2">Report a Problem…</button>
      <p id="sp-error" class="danger"></p>
    </div>`;
  const open = (id) => { Projects.data.activeId = id; Projects.write(); location.reload(); };
  $('sp-retry').onclick = () => location.reload();
  $('sp-report').onclick = () => { void openReportProblem(); };
  if (damaged) $('sp-save').onclick = () => void downloadBlob(new Blob([JSON.stringify(damaged, null, 2)], { type: 'application/json' }), `${fileSafe(title)}.fable`);
  $('home').querySelectorAll('[data-sp]').forEach(b => { b.onclick = () => open(b.dataset.sp); });
  $('sp-new').onclick = async () => {
    const dbName = Projects.newDbName(), blank = createBlankProject();
    try { await FableDB.saveFull(blank, dbName); open(Projects.add(dbName, blank).id); }
    catch (_) { $('sp-error').textContent = 'That couldn’t be saved either. This device’s storage may be full.'; }
  };
  $('sp-retry').focus();
}
