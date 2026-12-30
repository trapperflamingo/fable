// Customize › Lenses: the writer's own words to watch (the My Words lens) and how close a
// repeated word must be before Echo Words marks it. Applies to all projects unless this
// project has its own.
import { renderInspector, renderWorkspace } from '../../core/calls.js';
import { craftOf } from '../../core/craft.js';
import { $, toast } from '../../core/dom.js';
import { ECHO_LIMITS, LENS_DEFAULTS, WATCH_MAX, cleanWatchWord, scopedValue, setScopedValue } from '../../core/prefs.js';
import { countWatchWords } from '../../core/prose.js';
import { S, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { applyLensPrefs } from '../actions.js';
import { bindScope, scopeBar, switchRow } from './common.js';

const cur = () => scopedValue(S.state.meta, 'lenses');
function save(next, ctx) {
  if (!setScopedValue(S.state.meta, 'lenses', next)) toast('Couldn’t save: this device’s storage is full');
  markMeta(); applyLensPrefs(); renderWorkspace(); if (S.activeInspTab === 'insights') renderInspector();
  ctx.redraw();
}

export function lensesHtml() {
  const lp = cur(), lenses = S.state.meta.settings.lenses || {};
  const offered = craftOf(S.state.meta.projectType).lenses.includes('watchWords');
  // How often each word appears across the whole manuscript, for the list.
  const text = S.state.documents.filter(d => !d.deleted && d.category === 'manuscript').map(d => d.content || '').join('\n\n');
  const counts = new Map(countWatchWords(text).map(w => [w.word, w.n]));
  return `${scopeBar('lenses')}
    <section class="cz-sec">
      <div class="cz-head"><div><div class="cz-title">My Words</div>
        <div class="cz-hint">Words and short phrases you lean on, such as “just”, “suddenly” or a gesture every character makes. The My
        Words lens marks them in green, and Insights counts them in each document.</div></div></div>
      ${offered ? switchRow('watch-on', !!lenses.watchWords, 'Show My Words in this project', 'The lens can also be switched from the Lenses menu and the Aa sheet') : ''}
      <div class="cz-row cz-add-word">
        <input id="lw-word" class="input cz-name" maxlength="200" placeholder="Add a word or phrase (separate several with commas)" aria-label="Word or phrase to watch" />
        <input id="lw-note" class="input cz-note" maxlength="80" placeholder="Note (optional)" aria-label="Note" />
        <button class="btn btn-cyan" id="lw-add">Add</button>
      </div>
      <div class="cz-list">${lp.watchWords.length ? lp.watchWords.map((w, i) => `<div class="cz-row cz-word-row">
          <span class="pill green cz-word">${esc(w.word)}</span>
          <input class="input cz-note" data-lw-note="${i}" value="${esc(w.note || '')}" maxlength="80" placeholder="Note" aria-label="Note for ${esc(w.word)}" />
          <span class="cz-count mono" title="Times in the ${craftOf(S.state.meta.projectType).work.toLowerCase()}">${counts.get(w.word) || 0}</span>
          <button class="del-btn cz-del" data-lw-del="${i}" aria-label="Stop watching ${esc(w.word)}">✕</button>
        </div>`).join('') : '<div class="muted fs-sm">No words yet.</div>'}</div>
      ${lp.watchWords.length ? `<div class="cz-hint">${lp.watchWords.length} of ${WATCH_MAX}. The number is how often each appears in
        the ${craftOf(S.state.meta.projectType).work.toLowerCase()}.</div>` : ''}
    </section>
    <section class="cz-sec cz-sliders">
      <label class="cz-slider"><span class="cz-slider-head"><span>Echo Words distance</span><span class="mono cyan" id="lw-echo-v">${lp.echoDistance} words</span></span>
        <input type="range" min="${ECHO_LIMITS[0]}" max="${ECHO_LIMITS[1]}" step="5" value="${lp.echoDistance}" id="lw-echo" aria-label="Echo Words distance" /></label>
      <div class="cz-hint">Echo Words marks a word that comes back within this many words of itself. Shorter catches only close repeats; longer catches a word reused across a page.</div>
    </section>
    <div class="flex wrap gap-2"><button class="btn btn-surface btn-sm" id="lw-reset">Reset lens words to default</button></div>`;
}

export function bindLenses(body, ctx) {
  bindScope(body, 'lenses', () => { applyLensPrefs(); renderWorkspace(); ctx.redraw(); });
  const sw = body.querySelector('[data-switch="watch-on"]');
  if (sw) sw.onclick = () => {
    const l = S.state.meta.settings.lenses = S.state.meta.settings.lenses || {};
    l.watchWords = !l.watchWords; markMeta(); renderWorkspace(); if (S.activeInspTab === 'insights') renderInspector(); ctx.redraw();
  };
  const add = () => {
    const lp = cur(), note = $('lw-note').value;
    const raw = $('lw-word').value.split(',').map(x => x.trim()).filter(Boolean);
    if (!raw.length) { $('lw-word').focus(); return; }
    const have = new Set(lp.watchWords.map(w => w.word)), added = [], refused = [];
    raw.forEach(r => {
      const w = cleanWatchWord({ word: r, note: raw.length === 1 ? note : '' });
      if (!w) refused.push(r); else if (!have.has(w.word)) { have.add(w.word); added.push(w); }
    });
    if (lp.watchWords.length + added.length > WATCH_MAX) { toast(`You can watch up to ${WATCH_MAX} words`); return; }
    if (refused.length) toast(`Not added: ${refused.slice(0, 3).join(', ')}. Use letters, numbers, apostrophes and hyphens, up to four words.`);
    if (!added.length) { if (!refused.length) toast('Already on the list'); return; }
    save({ ...lp, watchWords: [...lp.watchWords, ...added] }, ctx);
    $('lw-word')?.focus();
  };
  $('lw-add').onclick = add;
  $('lw-word').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  $('lw-note').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  body.querySelectorAll('[data-lw-note]').forEach(inp => inp.onchange = () => {
    const lp = cur(), i = +inp.dataset.lwNote; if (!lp.watchWords[i]) return;
    const words = lp.watchWords.map((w, j) => (j === i ? { word: w.word, note: inp.value } : w));
    save({ ...lp, watchWords: words }, ctx);
  });
  body.querySelectorAll('[data-lw-del]').forEach(b => b.onclick = () => {
    const lp = cur(), i = +b.dataset.lwDel, gone = lp.watchWords[i]; if (!gone) return;
    save({ ...lp, watchWords: lp.watchWords.filter((_, j) => j !== i) }, ctx);
    toast(`Stopped watching “${gone.word}”`, 'Undo', () => {
      const now = cur(); if (now.watchWords.some(w => w.word === gone.word)) return;
      const words = [...now.watchWords]; words.splice(Math.min(i, words.length), 0, gone);
      save({ ...now, watchWords: words }, ctx);
    });
  });
  const echo = $('lw-echo');
  echo.oninput = () => { $('lw-echo-v').textContent = `${echo.value} words`; };
  echo.onchange = () => save({ ...cur(), echoDistance: +echo.value }, ctx);
  $('lw-reset').onclick = () => {
    const before = cur();
    save({ ...LENS_DEFAULTS }, ctx);
    if (before.watchWords.length || before.echoDistance !== LENS_DEFAULTS.echoDistance) toast('Lens words reset', 'Undo', () => save(before, ctx));
  };
}
