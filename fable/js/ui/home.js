// Home: where Fable opens. Carry on with the last project, open another, start something
// new, or write a loose note that belongs to no project.
//
// It lies over the studio, which stays loaded (and inert) behind it, so carrying on is
// instant. Customize › Layout, or the switch at the foot of Home, makes Fable open the last
// project instead. Addresses with ?action= skip Home too (features/launch-actions.js).
import { openProjectsModal } from '../core/calls.js';
import { CRAFTS, craftOf, untitled } from '../core/craft.js';
import { $, atHome, toast } from '../core/dom.js';
import { todayGoal } from '../core/goals.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { prefs, savePrefs } from '../core/prefs.js';
import { isUntouched } from '../core/project-factory.js';
import { Projects } from '../core/registry.js';
import { S, flushSaves, getActiveDoc } from '../core/state.js';
import { countFieldFor } from '../core/craft.js';
import { esc, relTime } from '../core/utils.js';
import { backupAllProjects } from '../features/backup.js';
import { closeNotesPanel, mountNotesPanel } from '../features/loose-notes-ui.js';
import { openNewProjectModal, openProject } from '../features/projects.js';
import { closeDrawers } from './actions.js';
import { icon } from './icons.js';
import { closeModal, closePopovers } from './modal.js';
import { clearPicks } from './multi-select.js';
import { closeNotesPage } from './notes-page.js';
import { stopTTS } from './tts.js';
import { canUpdate, looksForUpdates, newVersion, openUpdates, setLooksForUpdates } from './updates.js';

const KINDS = { novel: ['Novel', 'book-open'], poetry: ['Poetry', 'pen'], songwriting: ['Songs', 'music'], screenplay: ['Screenplay', 'list'] };
export const opensHome = () => prefs().layout.openTo !== 'last';
// Nothing has been written yet: only the blank project a new writer starts with.
const isNew = () => !!Projects.active()?.starter && isUntouched(S.state);

// Covers the studio straight away at startup, before there's anything to fill Home with.
export function coverWithHome() {
  document.body.classList.add('at-home');
  $('home').classList.remove('hidden');
  document.querySelector('.app-shell').inert = true;
}

export function goHome({ focusNote = false } = {}) {
  closeNotesPage(); stopTTS(); clearPicks(); closePopovers(); closeModal(); closeDrawers();
  document.body.classList.remove('zen-mode');
  coverWithHome(); renderHome({ focusNote });
  $('home').scrollTop = 0;
  if (!focusNote) quietFocus();
  // Projects list themselves by when they were last saved, so the figures are redrawn after.
  void flushSaves().then(() => {
    if ($('save-pill').classList.contains('danger')) toast('Your last changes aren’t saved: this device’s storage may be full');
    if (atHome()) drawProjects();
  });
}

export function leaveHome() {
  closeNotesPage();
  if (!atHome()) return;
  closeNotesPanel();
  document.body.classList.remove('at-home');
  $('home').classList.add('hidden'); $('home').innerHTML = '';
  document.querySelector('.app-shell').inert = false;
  document.dispatchEvent(new CustomEvent('fable:studio')); // the studio is in view: offer the tour
}

// Continue has the focus from the start, so Enter carries on. The focus ring waits for a key,
// because nobody has moved anywhere yet.
function quietFocus() {
  const b = $('home-continue'); if (!b) return;
  b.classList.add('quiet'); b.focus({ preventScroll: true });
  const loud = () => b.classList.remove('quiet');
  b.addEventListener('blur', loud, { once: true });
  document.addEventListener('keydown', loud, { once: true });
}

function welcome() {
  return `<div class="home-welcome">
      <h2>What are you writing?</h2>
      <p>Pick a kind of project below, or start on a blank page and decide later.</p>
      <button id="home-continue" class="btn btn-pink">Open a Blank Page</button>
    </div>`;
}

function continueCard() {
  const m = S.state.meta, c = craftOf(m.projectType), doc = getActiveDoc(), g = todayGoal(m, c, S.state.writingLog);
  const words = ManuscriptIndexer.totalManuscriptWords(S.state.documents, countFieldFor(m.projectType));
  const pct = Math.min(100, Math.round(g.done / Math.max(1, g.target) * 100)), unit = g.unit === 'minutes' ? 'min' : g.unit;
  const goal = g.rest && g.done < g.target ? 'Rest day today' : g.done >= g.target ? `Today’s goal met: ${g.done.toLocaleString()} ${unit}`
    : `Today: ${g.done.toLocaleString()} of ${g.target.toLocaleString()} ${unit}`;
  return `<button id="home-continue" class="home-continue" data-craft="${esc(c.id)}">
      <span class="home-kicker">Continue</span>
      <span class="home-title">${esc(m.title || untitled(m.projectType))}</span>
      <span class="home-scene">${doc ? esc(doc.title) : ''}</span>
      <span class="home-figs"><span>${words.toLocaleString()} ${esc(c.unit)}</span><span>${esc(goal)}</span></span>
      <span class="progress-track" aria-hidden="true"><span class="progress-fill" style="display:block;width:${pct}%;--fill:${Math.max(1, pct)};"></span></span>
    </button>`;
}

function projectCards() {
  const others = Projects.list().filter(p => p.id !== Projects.data.activeId);
  if (!others.length) return '';
  return `<div class="home-head"><h2>Your projects</h2><button class="btn" data-home="projects">Manage all…</button></div>
    <div class="home-cards">${others.slice(0, 6).map(p => {
      const c = p.craft && CRAFTS[p.craft];
      return `<button class="home-card"
        data-open="${esc(p.id)}" ${c ? `data-craft="${esc(p.craft)}"` : ''}><span
        class="home-card-title">${esc(p.title || untitled(p.craft))}</span><span
        class="muted fs-sm">${c ? `${esc(
        KINDS[p.craft]?.[0] || c.label)} · `
        : ''}${(p.words || 0).toLocaleString()} word${p.words === 1 ? '' : 's'}</span><span
        class="muted fs-sm">Edited ${esc(relTime(p.updatedAt))}</span></button>`;
    }).join('')}</div>${others.length > 6 ? `<button class="btn btn-surface" data-home="projects">All ${others.length + 1} projects</button>` : ''}`;
}
function drawProjects() {
  if (!$('home-now')) return;
  const held = document.activeElement?.id === 'home-continue';
  $('home').classList.toggle('is-new', isNew());
  $('home-now').innerHTML = isNew() ? welcome() : continueCard(); $('home-others').innerHTML = projectCards();
  if (held) quietFocus();
}

export function renderHome({ focusNote = false } = {}) {
  const el = $('home');
  el.innerHTML = `<div class="home-in">
      <header class="home-top"><h1 class="wordmark home-mark">FABLE</h1><button class="btn btn-surface" data-home="backup">Back Up Everything</button></header>
      <div class="home-cols">
        <div class="home-main">
          <section id="home-now" aria-label="Continue"></section>
          <section aria-labelledby="home-new-h"><div class="home-head"><h2 id="home-new-h">Start something new</h2><button class="btn" data-home="import">Import…</button></div>
            <div class="home-kinds">${Object.entries(KINDS)
              .map(([k, [label, ic]]) =>
              `<button class="home-kind" data-new="${k}" data-craft="${k}">${icon(ic)}<span>${label}</span></button>`).join('')}</div></section>
          <section id="home-others" aria-label="Your projects"></section>
        </div>
        <section class="home-notes" aria-labelledby="home-notes-h"><div class="home-head">
          <h2 id="home-notes-h">Loose notes</h2><button id="home-notes-all" class="btn">All notes</button></div><div id="home-notes"></div></section>
      </div>
      <footer class="home-foot"><button id="home-last" class="home-switch" role="switch"
        aria-checked="${!opensHome()}"><span class="switch${opensHome() ? '' : ' on'}"
        aria-hidden="true"></span><span>Open my last project when Fable starts</span></button><span id="home-updates"></span></footer>
    </div>`;
  drawProjects(); drawUpdates();
  mountNotesPanel($('home-notes'), $('home-notes-all'), { focus: focusNote });
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'home-continue') leaveHome();
    else if (b.dataset.open) void openProject(b.dataset.open);
    else if (b.dataset.new) openNewProjectModal({ craft: b.dataset.new });
    else if (b.dataset.home === 'projects') openProjectsModal();
    else if (b.dataset.home === 'import') $('file-import').click();
    else if (b.dataset.home === 'backup') void backupAllProjects();
    else if (b.id === 'home-new-version') void openUpdates();
    else if (b.id === 'home-look') { setLooksForUpdates(!looksForUpdates()); drawUpdates(); $('home-look')?.focus(); }
    else if (b.id === 'home-last') {
      const l = prefs().layout; l.openTo = opensHome() ? 'last' : 'home';
      if (!savePrefs()) toast('Couldn’t save: this device’s storage is full');
      b.setAttribute('aria-checked', String(!opensHome())); b.firstElementChild.classList.toggle('on', !opensHome());
      toast(opensHome() ? 'Fable will open here' : 'Fable will open your last project. Home is under its name, in the ▾ menu.');
    }
  };
}
// The desktop app's own line at the foot: whether it looks for new versions, and any it has found.
export function drawUpdates() {
  const el = $('home-updates'); if (!el || !canUpdate()) return;
  const on = looksForUpdates(), v = newVersion();
  el.innerHTML = `<button id="home-look" class="home-switch" role="switch" aria-checked="${on}"><span class="switch${on ? ' on' : ''}" aria-hidden="true"></span>
    <span>Tell me about new versions of Fable</span></button>${v ? `<button id="home-new-version" class="btn btn-surface">Fable ${esc(v)} is out…</button>` : ''}`;
}
// Back from the Loose Notes page: same place, with the notes as they are now.
export function redrawHome() {
  const at = $('home').scrollTop;
  renderHome(); $('home').scrollTop = at;
  $('home-notes-all').focus({ preventScroll: true });
}
// The project list changed underneath (one was deleted, restored or renamed).
export const refreshHome = () => { if (atHome()) drawProjects(); };
