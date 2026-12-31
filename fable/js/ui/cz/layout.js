// Customize › Layout: everything about how the app is arranged on this device. Pane widths,
// the view projects open on, which buttons show, the phone's tabs, keyboard shortcuts,
// saved sound mixes and the dictation language.
import { craftOf } from '../../core/craft.js';
import { $, toast } from '../../core/dom.js';
import {
  DICTATION_LANGS, LAYOUT_DEFAULTS, PANE_LIMITS, PHONE_TABS, TOP_BUTTONS, VIEWS, WRITING_TOOLS, cleanLayout, cleanSoundMix, isCombo, prefs, savePrefs
} from '../../core/prefs.js';
import { S } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { ACTIONS, RESERVED, capture, comboFor, comboOf, keysHtml, ownerOf, resetCombos, setCombo } from '../keymap.js';
import { applyLayout } from '../layout.js';
import { renderMixes } from '../sound-mixes.js';
import { FileLink } from '../../features/file-link.js';
import { switchRow } from './common.js';

let listening = null; // action id waiting for a new key
const L = () => prefs().layout;
function save(ctx, msg) {
  if (!savePrefs()) toast('Couldn’t save: this device’s storage is full'); else if (msg) toast(msg);
  applyLayout(); renderMixes(); ctx.redraw();
}

export function layoutHtml() {
  const l = L();
  const slider = (key, label) => `<label class="cz-slider"><span class="cz-slider-head"><span>${label}</span><span class="mono cyan" id="ly-v-${key}">${l.paneWidths[key]}px</span></span>
      <input type="range" min="${PANE_LIMITS[key][0]}" max="${PANE_LIMITS[key][1]}" step="4" value="${l.paneWidths[key]}" data-pane-w="${key}" aria-label="${label}" /></label>`;
  const tabSel = (i) => `<select class="select" data-phone-tab="${i}" aria-label="Phone tab ${i + 1}">${Object.entries(PHONE_TABS)
    .map(([k, [lab]]) => `<option value="${k}" ${l.phoneTabs[i] === k ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  const actions = ACTIONS.filter(a => !a.needsFiles || FileLink.available);
  return `<section class="cz-sec cz-sliders">
      <div class="cz-title">Pane widths</div>
      ${slider('book', craftOf(S.state.meta.projectType).pane)}${slider('inspector', 'Inspector')}
      <div class="cz-hint">You can also drag the inner edge of either pane. Double-click the edge to put it back. On tablets and phones the panes slide in at their own width.</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">When Fable starts</div>
      <select class="select cz-small-sel" id="ly-open"
        aria-label="When Fable starts">${[['home', 'Show Home'], ['last', 'Open my last project']].map(([k, v]) =>
        `<option value="${k}" ${l.openTo === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Open projects on</div>
      <select class="select cz-small-sel" aria-label="Open projects on"
        id="ly-start">${[['last', 'The view I left it on'],
        ...Object.entries(VIEWS)].map(([k, v]) => `<option value="${k}" ${l.startView === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Top bar buttons</div>
      <div class="cz-hint">Hidden buttons stay in the Studio menu and the command palette (⌘K). Some are already tucked away on smaller screens.</div>
      <div class="cz-switches">${Object.entries(TOP_BUTTONS).map(([k, lab]) => switchRow(`top:${k}`, !l.hiddenTop.includes(k), esc(lab))).join('')}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Writing tools</div>
      <div class="cz-hint">The buttons above the editor, and the rows of the phone’s Aa sheet. Hidden tools stay in the command palette and Insights.</div>
      <div class="cz-switches">${Object.entries(WRITING_TOOLS).map(([k, lab]) => switchRow(`tool:${k}`, !l.hiddenTools.includes(k), esc(lab))).join('')}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">While you type</div>
      <div class="cz-switches">${switchRow('calm', l.calm, 'Fade the panes', 'Everything but the page dims as you type, and comes back when you move the mouse.')}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Phone tabs</div>
      <div class="cz-hint">The four tabs along the bottom on a phone, with the new-idea button in the middle. “Plan” opens Outline, Plot, Timeline and Web together.</div>
      <div class="cz-phone-tabs">${tabSel(0)}${tabSel(1)}<span class="cz-plus" aria-hidden="true">+</span>${tabSel(2)}${tabSel(3)}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">Keyboard shortcuts</div>
        <div class="cz-hint">Choose “Change”, then press the new keys. Use ${keysHtml('Mod', esc)} or ${keysHtml('Alt', esc)} with a key,
        or F1–F12. Backspace clears a shortcut; Esc cancels.</div></div>
        <button class="btn btn-surface btn-sm" id="ly-keys-reset">Reset shortcuts</button></div>
      <div class="cz-list">${actions.map(a => `<div class="cz-row cz-key-row${listening === a.id ? ' listening' : ''}">
          <span class="cz-key-label">${esc(a.label)}</span>
          <span class="cz-key-combo">${listening === a.id ? '<span class="cyan">Press the new keys…</span>' : keysHtml(comboFor(a.id), esc)}</span>
          <button class="btn btn-surface btn-sm" data-key-change="${a.id}">${listening === a.id ? 'Cancel' : 'Change'}</button>
        </div>`).join('')}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Sound mixes</div>
      <div class="cz-hint">Save a mix from the Soundscapes menu to switch to it in one tap.</div>
      <div class="cz-list">${l.soundMixes.length ? l.soundMixes.map((m, i) => `<div class="cz-row">
          <input class="input cz-name" data-mix-name="${i}" value="${esc(m.name)}" maxlength="40" aria-label="Mix name" />
          <span class="cz-hint mono">rain ${Math.round(m.rain * 100)} · ocean ${Math.round(m.ocean * 100)} · synth ${Math.round(m.synth * 100)}${m.keyclicks ? ' · clicks' : ''}</span>
          <button class="del-btn cz-del" data-mix-del="${i}" aria-label="Delete ${esc(m.name)}">✕</button>
        </div>`).join('') : '<div class="muted fs-sm">None yet.</div>'}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Dictation language</div>
      <select class="select cz-small-sel" id="ly-lang" aria-label="Dictation language">${Object.entries(DICTATION_LANGS)
        .map(([k, v]) => `<option value="${k}" ${l.dictationLang === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <div class="cz-hint">Which language the microphone listens for. Not every browser offers every language.</div>
    </section>
    <div class="flex wrap gap-2"><button class="btn btn-surface btn-sm" id="ly-reset">Reset layout to default</button></div>`;
}

function stopListening() {
  if (!listening) return;
  listening = null; capture.on = false;
  window.removeEventListener('keydown', onCaptureKey, true);
}
let ctxRef = null;
function onCaptureKey(e) {
  if (!listening) return;
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return; // wait for the real key
  e.preventDefault(); e.stopPropagation();
  const id = listening, a = ACTIONS.find(x => x.id === id);
  if (e.key === 'Escape') { stopListening(); ctxRef.redraw(); return; }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey) {
    stopListening(); setCombo(id, ''); toast(`“${a.label}” has no shortcut now`); ctxRef.redraw(); return;
  }
  const combo = comboOf(e);
  if (!combo || !isCombo(combo)) { toast('Use ⌘/Ctrl or Alt with a key, or a function key'); return; }
  if (RESERVED.has(combo)) { toast('The browser or the app keeps that one. Try another.'); return; }
  const other = ownerOf(combo, id);
  if (other) { toast(`That’s already “${other.label}”. Change that one first, or pick another.`); return; }
  stopListening();
  if (!setCombo(id, combo)) toast('Couldn’t save: this device’s storage is full');
  ctxRef.redraw();
}

export function bindLayout(body, ctx) {
  ctxRef = ctx;
  body.querySelectorAll('[data-pane-w]').forEach(r => {
    r.oninput = () => {
      const k = r.dataset.paneW; L().paneWidths[k] = +r.value;
      $(`ly-v-${k}`).textContent = `${r.value}px`; applyLayout();
    };
    r.onchange = () => savePrefs();
  });
  $('ly-open').onchange = (e) => { L().openTo = e.target.value; save(ctx); };
  $('ly-start').onchange = (e) => { L().startView = e.target.value; save(ctx); };
  body.querySelectorAll('[data-switch]').forEach(b => b.onclick = () => {
    if (b.dataset.switch === 'calm') { L().calm = !L().calm; save(ctx); return; }
    const [kind, k] = b.dataset.switch.split(':'), key = kind === 'top' ? 'hiddenTop' : 'hiddenTools';
    const set = new Set(L()[key]); if (set.has(k)) set.delete(k); else set.add(k);
    L()[key] = [...set]; save(ctx);
  });
  body.querySelectorAll('[data-phone-tab]').forEach(sel => sel.onchange = () => {
    const i = +sel.dataset.phoneTab, tabs = [...L().phoneTabs], j = tabs.indexOf(sel.value);
    // Picking a tab that's already in another slot swaps the two.
    if (j >= 0 && j !== i) tabs[j] = tabs[i];
    tabs[i] = sel.value; L().phoneTabs = tabs; save(ctx);
  });
  body.querySelectorAll('[data-key-change]').forEach(b => b.onclick = () => {
    const id = b.dataset.keyChange;
    if (listening === id) { stopListening(); ctx.redraw(); return; }
    stopListening();
    listening = id; capture.on = true;
    window.addEventListener('keydown', onCaptureKey, true);
    ctx.redraw();
  });
  $('ly-keys-reset').onclick = () => { stopListening(); toast(resetCombos() ? 'Shortcuts reset' : 'Couldn’t save: this device’s storage is full'); ctx.redraw(); };
  body.querySelectorAll('[data-mix-name]').forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.mixName, m = cleanSoundMix({ ...L().soundMixes[i], name: inp.value });
    const clash = L().soundMixes.some((x, j) => j !== i && x.name.toLowerCase() === m?.name.toLowerCase());
    if (!m || clash) { inp.value = L().soundMixes[i].name; if (clash) toast('You already have a mix with that name'); return; }
    L().soundMixes[i] = m; save(ctx);
  });
  body.querySelectorAll('[data-mix-del]').forEach(b => b.onclick = () => {
    const i = +b.dataset.mixDel, gone = L().soundMixes[i]; if (!gone) return;
    L().soundMixes.splice(i, 1); save(ctx);
    toast(`Deleted mix “${gone.name}”`, 'Undo', () => { L().soundMixes.splice(Math.min(i, L().soundMixes.length), 0, gone); save(ctx); });
  });
  $('ly-lang').onchange = (e) => { L().dictationLang = e.target.value; save(ctx); };
  $('ly-reset').onclick = () => {
    stopListening();
    const before = JSON.parse(JSON.stringify(L()));
    // Sound mixes are the writer's own things, not arrangement, so they're kept.
    prefs().layout = cleanLayout({ ...LAYOUT_DEFAULTS, soundMixes: before.soundMixes });
    save(ctx);
    toast('Layout reset', 'Undo', () => { prefs().layout = cleanLayout(before); save(ctx); });
  };
}

export function resetLayoutUi() { stopListening(); }
