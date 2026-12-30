// Project-wide find & replace dialog.
import { renderWorkspace } from '../core/calls.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { SearchWorker } from '../core/search-worker.js';
import { S, getDoc, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, escRe } from '../core/utils.js';
import { createSnapshot, jumpToOffset, refreshAll } from './actions.js';
import { closeModal, openModal } from './modal.js';
import { renderBook } from './book.js';

export function openFindModal() {
  openModal(`<div class="modal-head"><strong>Project-Wide Find &amp; Replace (Web Worker)</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body">
        <div class="grid-2"><input id="fr-q" class="input" placeholder="Find…" /><input id="fr-r" class="input" placeholder="Replace with…" /></div>
        <div class="flex justify-between items-center wrap gap-2 fs-base">
          <div class="flex gap-3"><label class="flex items-center gap-1"><input id="fr-cs"
            type="checkbox" /> Case</label><label class="flex items-center gap-1"><input id="fr-rx" type="checkbox" /> Regex</label></div>
          <button id="fr-go" class="btn btn-pink">Replace All (Auto-Snapshot)</button>
        </div>
        <div id="fr-res" class="flex flex-col gap-1 overflow-y-auto"></div>
      </div>`);
  const run = async () => {
    if (!$('fr-q')) return; // closed before the search began
    const q = $('fr-q').value;
    if (!q) { $('fr-res').innerHTML = '<div class="muted">Type to search across all documents off-thread…</div>'; return; }
    try {
      const hits = await SearchWorker.search(S.state.documents, q, $('fr-cs').checked, $('fr-rx').checked, S.state.meta.id);
      if (!$('fr-res')) return; // or before it ended
      $('fr-res').innerHTML = hits.length
        ? hits.slice(0, 80).map(h =>
        `<button class="card text-left p-2 bg-0" data-hd="${h.docId}" data-hi="${h.index}"
        data-hl="${h.length}"><strong class="cyan fs-sm">${esc(h.docTitle)}</strong>
        <div class="text-1 truncate fs-sm">${esc(h.snippet)}</div></button>`).join('') : '<div class="muted">No matches.</div>';
      $('fr-res').querySelectorAll('[data-hd]').forEach(b => b.onclick = () => { closeModal(); jumpToOffset(b.dataset.hd, parseInt(b.dataset.hi, 10), parseInt(b.dataset.hl, 10)); });
    } catch (err) { if ($('fr-res')) $('fr-res').innerHTML = `<div class="pink">${esc(err.message)}</div>`; }
  };
  // Coalesce fast typing into one search rather than one per character.
  let typeTimer = null;
  const runSoon = () => { clearTimeout(typeTimer); typeTimer = setTimeout(run, 120); };
  $('fr-q').oninput = runSoon; $('fr-cs').onchange = run; $('fr-rx').onchange = run;
  // Replace All rewrites many documents at once; the before and after text of each one is
  // kept so the whole operation reverses as a single step.
  const applyContents = (list) => {
    list.forEach(({ id, content }) => {
      const d = getDoc(id);
      if (!d) return;
      d.content = content;
      ManuscriptIndexer.indexDoc(d);
      markDoc(id);
    });
    refreshAll();
  };

  $('fr-go').onclick = () => {
    const q = $('fr-q').value, rep = $('fr-r').value; if (!q) return;
    const re = new RegExp($('fr-rx').checked ? q : escRe(q), $('fr-cs').checked ? 'g' : 'gi');
    const before = [], after = [];
    S.state.documents.forEach(d => {
      if (d.deleted || d.type === 'folder') return;
      re.lastIndex = 0;
      if (!re.test(d.content)) return;
      before.push({ id: d.id, content: d.content });
      createSnapshot(d.id, `Before replacing “${q}”`, { auto: true });
      d.content = d.content.replace(re, rep);
      after.push({ id: d.id, content: d.content });
      ManuscriptIndexer.indexDoc(d); markDoc(d.id);
    });
    const cnt = before.length;
    if (cnt) {
      UndoStack.push({
        label: `replace "${q}" in ${cnt} document${cnt === 1 ? '' : 's'}`,
        undo: () => applyContents(before),
        redo: () => applyContents(after)
      });
    }
    renderBook(); renderWorkspace(); run(); toast(`Replaced in ${cnt} doc(s) · Safety snapshots saved`);
  };
  run(); $('fr-q').focus();
}
