// What the writer sees when a project is open in another tab, and how it moves between them.
import { untitled } from '../core/craft.js';
import { $, atHome } from '../core/dom.js';
import { FableDB } from '../core/db.js';
import { createBlankProject } from '../core/project-factory.js';
import { Projects } from '../core/registry.js';
import { flushSaves, haltSaving } from '../core/state.js';
import { session } from '../core/storage.js';
import { holds, onHandOver } from '../core/tabs.js';
import { esc } from '../core/utils.js';
import { FileLink } from '../features/file-link.js';
import { stopTTS } from './tts.js';

// Moving to a project starts the page again, so nothing from before is left in memory. This
// tells the new page which one to take over, and whether to show Home.
const TAKE_KEY = 'fable_take';
export function takeRequest() {
  try { const r = JSON.parse(session.getItem(TAKE_KEY) || 'null'); session.removeItem(TAKE_KEY); return r; } catch (_) { return null; /* start as usual */ }
}
function start(entry, take) {
  Projects.data.activeId = entry.id; Projects.write();
  try { session.setItem(TAKE_KEY, JSON.stringify({ db: take ? entry.dbName : null, home: atHome() })); } catch (_) { /* it asks again instead */ }
  location.reload();
}

// This tab's own project, for when each tab has a different one and this one reloads.
const HERE_KEY = 'fable_here';
window.addEventListener('pagehide', () => { const e = Projects.active(); try { if (e && holds(e.dbName)) session.setItem(HERE_KEY, e.id); } catch (_) { /* opens the last one used */ } });
export function lastHere() { try { return Projects.get(session.getItem(HERE_KEY)); } catch (_) { return null; } }

// Covers everything. Nothing is saved from this tab while it's showing.
export function showInUse(entry, { paused = false } = {}) {
  haltSaving(); stopTTS();
  if ($('in-use')) return;
  const others = Projects.list().filter(p => p.id !== entry.id).slice(0, 6), title = entry.title || untitled(entry.craft);
  const el = document.createElement('div');
  el.id = 'in-use'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'iu-title');
  el.innerHTML = `<div class="startup-problem">
      <h1 id="iu-title">“${esc(title)}” is open in another tab</h1>
      <p>${paused ? 'This tab is paused. Your work was saved before the other tab took over.' : 'Fable uses a project in one tab at a time, so that neither copy can overwrite the other.'}</p>
      <button id="iu-take" class="btn btn-pink">Use It Here</button>
      <p class="muted">${paused ? 'The other tab will save and pause.' : 'The other tab will save its work first, then pause.'}</p>
      <h2>Or open something else</h2>
      <div class="sp-others">${others.map(p =>
        `<button class="btn btn-surface" data-iu="${esc(p.id)}">${esc(p.title || untitled(p.craft))}</button>`)
        .join('')}<button id="iu-new" class="btn btn-surface">New Project</button></div>
      <p id="iu-error" class="danger"></p>
    </div>`;
  [...document.body.children].forEach(c => { if (c.tagName !== 'SCRIPT') c.inert = true; });
  document.body.appendChild(el);
  // Fable's own shortcuts would act on what's underneath.
  window.addEventListener('keydown', (e) => e.stopPropagation(), true);
  $('iu-take').onclick = (e) => { e.target.disabled = true; e.target.textContent = 'Opening…'; start(entry, true); };
  el.querySelectorAll('[data-iu]').forEach(b => { b.onclick = () => { const p = Projects.get(b.dataset.iu); if (p) start(p, false); }; });
  $('iu-new').onclick = async () => {
    const dbName = Projects.newDbName(), blank = createBlankProject();
    try { await FableDB.saveFull(blank, dbName); start(Projects.add(dbName, blank), false); }
    catch (_) { $('iu-error').textContent = 'That couldn’t be saved. This device’s storage may be full.'; }
  };
  $('iu-take').focus();
}

const mine = (db) => { const e = Projects.active(); return e?.dbName === db ? e : null; };
onHandOver({
  asked: async (db) => {
    const entry = mine(db); if (!entry) return;
    // Cover the page first, so nothing can be typed after the last save.
    const saved = flushSaves().then(() => FileLink.flush());
    showInUse(entry, { paused: true });
    await Promise.race([saved, new Promise(r => setTimeout(r, 3000))]);
  },
  taken: (db) => { const entry = mine(db); if (entry) showInUse(entry, { paused: true }); }
});
