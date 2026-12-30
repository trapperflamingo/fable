// [[Wiki-link]] autocomplete.
import { $ } from '../core/dom.js';
import { S } from '../core/state.js';
import { esc } from '../core/utils.js';
import { itemNameOf } from '../core/customize.js';

/* ==========================================================================
   13. WIKI-LINK AUTOCOMPLETE, QUICK-PEEK, TTS, SPRINT & MODALS
   ========================================================================== */
export function checkWikiAutocomplete(ta) {
  const pos = ta.selectionStart || 0, m = ta.value.slice(0, pos).match(/\[\[([^\[\]\n]*)$/), pop = $('wiki-ac');
  if (!m) { pop.classList.add('hidden'); S.wikiState = null; return; }
  const q = m[1].toLowerCase();
  const cands = S.state.documents.filter(d => !d.deleted && d.category !== 'manuscript' && (!q || d.title.toLowerCase().includes(q))).slice(0, 7);
  if (!cands.length) { pop.classList.add('hidden'); S.wikiState = null; return; }
  S.wikiState = { start: pos - m[0].length, end: pos, cands, idx: 0 };
  const r = ta.getBoundingClientRect();
  pop.style.left = Math.min(window.innerWidth - 250, Math.max(12, r.left + 28)) + 'px';
  pop.style.top = Math.min(window.innerHeight - 220, Math.max(70, r.top + 48)) + 'px';
  pop.innerHTML = cands.map((c, i) =>
    `<div class="book-row ${i === 0 ? 'active' : ''}"
    data-widx="${i}"><span class="truncate">${esc(c.title)}</span><span
    class="label-xs">${esc(itemNameOf(S.state.meta, c.category))}</span></div>`).join('');
  pop.classList.remove('hidden');
  pop.querySelectorAll('[data-widx]').forEach(el => el.onclick = () => insertWiki(parseInt(el.dataset.widx, 10), ta));
}

export function handleWikiKey(e, ta) {
  if (!S.wikiState) return;
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insertWiki(S.wikiState.idx, ta); }
  else if (e.key === 'Escape') { $('wiki-ac').classList.add('hidden'); S.wikiState = null; }
}

export function insertWiki(i, ta) {
  const c = S.wikiState?.cands[i]; if (!c) return;
  ta.setRangeText(`[[${c.title}]]`, S.wikiState.start, S.wikiState.end, 'end');
  $('wiki-ac').classList.add('hidden'); S.wikiState = null; ta.focus();
  ta.dispatchEvent(new Event('input'));
}
