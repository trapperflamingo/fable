// New versions of the desktop app. The website brings itself up to date, so none of this shows
// there. Fable looks once a day, and only if the writer has switched it on at the foot of Home;
// it says there's a new version and how to get it, and never installs anything.
import { $, atHome, toast } from '../core/dom.js';
import { prefs, savePrefs } from '../core/prefs.js';
import { local, keepLocal } from '../core/storage.js';
import { esc } from '../core/utils.js';
import { VERSION } from '../core/version.js';
import { SOURCE_URL } from './about.js';
import { openModal } from './modal.js';

const KEY = 'fable_update_v1', DAY = 20 * 3600e3; // a little under a day, so a daily habit counts
const api = () => window.fableDesktop?.updates;
export const canUpdate = () => !!api();
export const looksForUpdates = () => prefs().layout.updates === true;

const parts = (v) => String(v).split('.').map(Number);
export function isNewer(a, b = VERSION) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// { at, version, told }: when GitHub was last asked, what it said, and the version last mentioned.
function seen() {
  try { const s = JSON.parse(local.getItem(KEY) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (_) { return {}; /* damaged: look again */ }
}
const note = (patch) => keepLocal(KEY, JSON.stringify({ ...seen(), ...patch }));
export const newVersion = () => { const v = seen().version; return canUpdate() && /^\d+\.\d+\.\d+$/.test(v || '') && isNewer(v) ? v : ''; };

async function look() {
  const r = await api().latest();
  if (r.ok) note({ at: Date.now(), version: r.version });
  return r;
}
let onFound = () => {};
async function lookQuietly() {
  if (!canUpdate() || !looksForUpdates() || !navigator.onLine) return;
  const s = seen(); if (!(Date.now() - s.at < DAY && Date.now() >= s.at)) await look(); // no answer: it tries again next time
  const v = newVersion(); if (!v) return;
  onFound();
  if (seen().told !== v) { note({ told: v }); toast(`Fable ${v} is out`, 'How to Get It', () => { void openUpdates(); }); }
}
export function startUpdates(found) {
  if (!canUpdate()) return;
  onFound = found; void lookQuietly();
  setInterval(() => { if (document.visibilityState === 'visible') void lookQuietly(); }, 3600e3);
}
export function setLooksForUpdates(on) {
  prefs().layout.updates = on;
  if (!savePrefs()) toast('Couldn’t save: this device’s storage is full');
  if (on) void lookQuietly();
}

const HOW = {
  appimage: `<div>If you added Fable with <strong>Gear Lever</strong>, or use AppImageUpdate, it can do this for you.</div>
    <div>Otherwise, download the new AppImage and use it in place of this one.</div>`,
  package: `<div>Fable was installed by your system, so your system updates it:</div><pre class="report-text" tabindex="0" role="region" aria-label="Command">sudo pacman -Syu</pre>
    <div class="muted fs-sm">If that doesn’t find it, your system doesn’t know Fable’s download source yet. “About updates” says how to add it.</div>`,
  source: '<div>This copy runs from its source code. Bring that up to date with <strong>git pull</strong>.</div>'
};
export async function openUpdates({ now = false } = {}) {
  if (!canUpdate()) return;
  const kind = await api().kind(), r = now ? await look() : { ok: true }, v = newVersion();
  const said = v ? `<strong>Fable ${esc(v)} is out.</strong> You have ${VERSION}.` : !r.ok ? `${esc(r.error)}. You have ${VERSION}.`
    : seen().version ? `You have the newest version, ${VERSION}.` : `You have ${VERSION}.`;
  openModal(`<div class="modal-head"><strong>Updates</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div role="status">${said}</div>
        ${v ? `${HOW[kind] || HOW.source}<div class="muted fs-sm">Your projects aren’t part of the app, so they stay as they are. Close Fable before you update.</div>
          <div class="flex gap-2 flex-wrap"><a class="btn btn-surface" target="_blank" rel="noopener" href="${SOURCE_URL}/releases/latest">What’s New and Downloads</a>
          <a class="btn btn-surface" target="_blank" rel="noopener" href="${SOURCE_URL}#updates">About updates</a></div>` : ''}
        <label class="up-daily"><input type="checkbox" id="up-daily" ${looksForUpdates() ? 'checked' : ''} /> Look for new versions once a day</label>
        <div class="muted fs-sm">Looking asks GitHub which version is the latest. GitHub sees your internet address and Fable’s version, as
          with any web page, and nothing about you or your writing. Nothing installs by itself.</div>
      </div>
      <div class="modal-foot"><button id="up-now" class="btn btn-surface">Look Now</button><button data-close-modal class="btn btn-pink">Done</button></div>`);
  $('up-daily').onchange = (e) => { setLooksForUpdates(e.target.checked); if (atHome()) onFound(); };
  $('up-now').onclick = async () => { $('up-now').disabled = true; $('up-now').textContent = 'Looking…'; await openUpdates({ now: true }); $('up-now')?.focus(); };
}
