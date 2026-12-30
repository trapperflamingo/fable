// Compare: what changed in a document between two versions, each either a snapshot or the
// text as it is now. Opened from Inspector › Snapshots, or "Compare with Snapshot" in the
// command palette.
//
// Side by side on wide screens, inline on narrow ones (and on request). "Only changes"
// folds long stretches of unchanged paragraphs. When the newer side is the current text,
// each change can be put back one paragraph at a time; that's an ordinary undoable edit,
// and the view redraws against the new text.
import { renderInspector, renderWorkspace } from '../core/calls.js';
import { compareTexts, putBack } from '../core/diff.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, relTime } from '../core/utils.js';
import { openModal } from './modal.js';
import { renderBook } from './book.js';

const view = { docId: null, older: null, newer: 'current', inline: false, onlyChanges: true, at: -1, open: {} };
const narrow = () => window.matchMedia('(max-width: 840px)').matches;

// A version is the current text, a snapshot, or another take of the scene ("take:<id>").
function versionText(id) {
  const doc = S.state.documents.find(d => d.id === view.docId);
  if (id === 'current') return doc?.content ?? '';
  if (String(id).startsWith('take:')) return (doc?.takes || []).find(t => t.id === id.slice(5))?.content ?? '';
  return S.state.snapshots.find(s => s.id === id)?.content ?? '';
}
const takesOf = (docId) => (S.state.documents.find(d => d.id === docId)?.takes || []);
const snapsOf = (docId) => S.state.snapshots.filter(s => s.docId === docId);
const label = (s) => `${s.title}${s.auto ? ' (automatic)' : ''} · ${relTime(s.createdAt)}`;

function partsHtml(parts, side) {
  return parts.map(p => {
    if (p.t === '=') return esc(p.text);
    if (side === 'old' && p.t === '-') return `<del class="cmp-del">${esc(p.text)}</del>`;
    if (side === 'new' && p.t === '+') return `<ins class="cmp-ins">${esc(p.text)}</ins>`;
    if (side === 'both') return p.t === '-' ? `<del class="cmp-del">${esc(p.text)}</del>` : `<ins class="cmp-ins">${esc(p.text)}</ins>`;
    return '';
  }).join('');
}

function rowHtml(row, ci, inline, canPutBack) {
  const tools = canPutBack && row.kind !== 'same'
    ? `<button class="btn btn-surface btn-sm cmp-put" data-put="${ci}" title="${row.kind === 'added'
      ? 'Take this paragraph out of the current text'
      : 'Put the older version of this paragraph back'}">${row.kind === 'added' ? 'Take out' : 'Put back'}</button>`
    : '';
  const tag = { changed: 'Changed', removed: 'Removed', added: 'Added' }[row.kind] || '';
  const attrs = row.kind === 'same' ? 'class="cmp-row same"' : `class="cmp-row ${row.kind}" data-change="${ci}" tabindex="-1"`;
  if (inline) {
    const body = row.kind === 'same' ? esc(row.text)
      : row.kind === 'changed' ? partsHtml(row.parts, 'both')
      : row.kind === 'removed' ? `<del class="cmp-del">${esc(row.old)}</del>` : `<ins class="cmp-ins">${esc(row.new)}</ins>`;
    return `<div ${attrs}>${tag ? `<div class="cmp-tag"><span>${tag}</span>${tools}</div>` : ''}<div class="cmp-text">${body}</div></div>`;
  }
  const left = row.kind === 'same' ? esc(row.text) : row.kind === 'changed' ? partsHtml(row.parts, 'old') : row.kind === 'removed' ? `<del class="cmp-del">${esc(row.old)}</del>` : '';
  const right = row.kind === 'same' ? esc(row.text) : row.kind === 'changed' ? partsHtml(row.parts, 'new') : row.kind === 'added' ? `<ins class="cmp-ins">${esc(row.new)}</ins>` : '';
  return `<div ${attrs}>${tag ? `<div class="cmp-tag"><span>${tag}</span>${tools}</div>` : ''}
      <div class="cmp-text cmp-old${left ? '' : ' cmp-empty'}">${left}</div><div class="cmp-text cmp-new${right ? '' : ' cmp-empty'}">${right}</div></div>`;
}

function draw() {
  const doc = S.state.documents.find(d => d.id === view.docId);
  if (!doc) return;
  const snaps = snapsOf(doc.id);
  const scroll = $('cmp-body')?.scrollTop || 0;
  const res = compareTexts(versionText(view.older), versionText(view.newer));
  const inline = view.inline || narrow();
  const canPutBack = view.newer === 'current' && view.older !== 'current';
  const changes = res.rows.filter(r => r.kind !== 'same');
  let ci = -1, body = '';
  // Folding: runs of more than three unchanged paragraphs collapse, keeping one paragraph
  // of context on each side so a change never appears without its surroundings.
  for (let i = 0; i < res.rows.length;) {
    const r = res.rows[i];
    if (r.kind !== 'same') { ci++; body += rowHtml(r, ci, inline, canPutBack); i++; continue; }
    let j = i; while (j < res.rows.length && res.rows[j].kind === 'same') j++;
    const run = res.rows.slice(i, j), key = `${i}`;
    if (view.onlyChanges && run.length > 3 && !view.open[key]) {
      const keepHead = i > 0 ? 1 : 0, keepTail = j < res.rows.length ? 1 : 0;
      run.slice(0, keepHead).forEach(x => { body += rowHtml(x, -1, inline, false); });
      const hidden = run.length - keepHead - keepTail;
      body += `<button class="cmp-fold" data-fold="${key}">⋯ ${hidden.toLocaleString()} unchanged paragraph${hidden === 1 ? '' : 's'}</button>`;
      run.slice(run.length - keepTail).forEach(x => { body += rowHtml(x, -1, inline, false); });
    } else run.forEach(x => { body += rowHtml(x, -1, inline, false); });
    i = j;
  }
  const takes = doc.takes || [];
  const nameOf = (id) => id === 'current' ? (takes.length ? `Now: ${doc.takeName || 'Take 1'}` : 'Now (current text)')
    : id.startsWith('take:') ? `Take: ${takes.find(t => t.id === id.slice(5))?.name || ''}` : label(snaps.find(s => s.id === id));
  const opt = (id, sel, disabledId) => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''} ${id === disabledId ? 'disabled' : ''}>${esc(nameOf(id))}</option>`;
  const ids = [...snaps.map(s => s.id), ...takes.map(t => `take:${t.id}`), 'current'];
  const st = res.stats;
  openModal(`<div class="modal-head"><strong>Compare · ${esc(doc.title)}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="cmp-bar">
        <label class="cmp-pick"><span class="label-xs">Older</span><select id="cmp-older" class="select">${ids.map(id => opt(id, view.older, view.newer)).join('')}</select></label>
        <span class="cmp-arrow" aria-hidden="true">→</span>
        <label class="cmp-pick"><span class="label-xs">Newer</span><select id="cmp-newer" class="select">${ids.map(id => opt(id, view.newer, view.older)).join('')}</select></label>
        <div class="cmp-stats" aria-live="polite">${st.changed
          ? `<span class="cyan">+${st.added.toLocaleString()} word${st.added === 1 ? '' : 's'}</span>
            <span class="pink">−${st.removed.toLocaleString()} word${st.removed === 1 ? '' : 's'}</span>
            <span class="muted">· ${st.changed.toLocaleString()} paragraph${st.changed === 1 ? '' : 's'} changed</span>`
          : '<span class="muted">No differences</span>'}</div>
      </div>
      <div class="cmp-bar cmp-bar2">
        ${narrow() ? '' : `<div class="seg" role="radiogroup" aria-label="Layout"><button class="seg-btn${inline ? '' : ' active'}"
          role="radio" aria-checked="${!inline}"
          data-cmp-layout="side">Side by side</button><button class="seg-btn${inline ? ' active' : ''}" role="radio"
          aria-checked="${inline}" data-cmp-layout="inline">Inline</button></div>`}
        <label class="flex items-center gap-2 fs-sm"><input type="checkbox" id="cmp-only" ${view.onlyChanges ? 'checked' : ''} /> Only changes</label>
        <div class="cmp-nav">
          <span class="mono fs-sm muted" id="cmp-pos">${changes.length
            ? (view.at >= 0 ? `${view.at + 1} of ${changes.length}` : `${changes.length} change${changes.length === 1 ? '' : 's'}`) : ''}</span>
          <button class="btn btn-surface btn-sm" id="cmp-prev" ${changes.length ? '' : 'disabled'} aria-label="Previous change" title="Previous change (K)">‹ Prev</button>
          <button class="btn btn-surface btn-sm" id="cmp-next" ${changes.length ? '' : 'disabled'} aria-label="Next change" title="Next change (J)">Next ›</button>
        </div>
      </div>
      ${inline ? '' : '<div class="cmp-cols" aria-hidden="true"><span>Older</span><span>Newer</span></div>'}
      <div class="modal-body cmp-body${inline ? ' inline' : ''}"
        id="cmp-body">${res.rows.length && (res.rows.length > 1 || res.rows[0].text || res.rows[0].kind !== 'same') ? body
        : '<div class="muted">Both versions are empty.</div>'}</div>
      <div class="modal-foot cmp-foot"><span class="cz-hint">${canPutBack
        ? '“Put back” restores one paragraph from the older version; Undo (⌘Z) takes it out again.'
        : 'Choose “Now” as the newer side to put paragraphs back.'}</span></div>`,
  { large: true, onClose: () => { document.removeEventListener('keydown', keys, true); } });
  const b = $('cmp-body'); b.scrollTop = scroll;
  document.removeEventListener('keydown', keys, true);
  document.addEventListener('keydown', keys, true);

  $('cmp-older').onchange = (e) => { view.older = e.target.value; view.at = -1; view.open = {}; draw(); };
  $('cmp-newer').onchange = (e) => { view.newer = e.target.value; view.at = -1; view.open = {}; draw(); };
  $('modal-bg').querySelectorAll('[data-cmp-layout]').forEach(x => x.onclick = () => { view.inline = x.dataset.cmpLayout === 'inline'; draw(); });
  $('cmp-only').onchange = (e) => { view.onlyChanges = e.target.checked; view.open = {}; draw(); };
  b.querySelectorAll('[data-fold]').forEach(x => x.onclick = () => { view.open[x.dataset.fold] = true; draw(); });
  $('cmp-prev').onclick = () => go(-1);
  $('cmp-next').onclick = () => go(1);
  b.querySelectorAll('[data-put]').forEach(x => x.onclick = () => putBackRow(changes[+x.dataset.put]));
  if (view.at >= 0) mark();
}

function mark() {
  const rows = [...document.querySelectorAll('#cmp-body [data-change]')];
  rows.forEach(r => r.classList.toggle('cmp-current', +r.dataset.change === view.at));
  const el = rows.find(r => +r.dataset.change === view.at);
  if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }); }
  const n = rows.length, pos = $('cmp-pos');
  if (pos && n) pos.textContent = `${view.at + 1} of ${n}`;
}
function go(dir) {
  const n = document.querySelectorAll('#cmp-body [data-change]').length; if (!n) return;
  view.at = view.at < 0 ? (dir > 0 ? 0 : n - 1) : (view.at + dir + n) % n;
  mark();
}
function keys(e) {
  if (!$('cmp-body') || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
  if (e.key === 'j' || e.key === 'J') { e.preventDefault(); go(1); }
  else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); go(-1); }
}

function putBackRow(row) {
  if (!row) return;
  const docId = view.docId, d = S.state.documents.find(x => x.id === docId); if (!d) return;
  const before = d.content, after = putBack(before, row);
  const set = (text) => {
    const doc = S.state.documents.find(x => x.id === docId); if (!doc) return;
    doc.content = text; ManuscriptIndexer.indexDoc(doc); markDoc(docId);
    renderWorkspace(); renderBook(); renderInspector();
    if ($('cmp-body') && view.docId === docId) draw();
  };
  set(after);
  UndoStack.push({ label: row.kind === 'added' ? 'take out a paragraph' : 'put back a paragraph', undo: () => set(before), redo: () => set(after) });
  toast(row.kind === 'added' ? 'Took the paragraph out' : 'Put the paragraph back', 'Undo', () => UndoStack.undo());
}

// older: a snapshot id (default: the newest snapshot); newer: a snapshot id or 'current'.
export function openCompare(docId, older = null, newer = 'current') {
  const snaps = snapsOf(docId), takes = takesOf(docId);
  if (!snaps.length && !takes.length) { toast('Save a snapshot first, then compare it with the current text'); return; }
  Object.assign(view, { docId, older: older || (snaps[0] ? snaps[0].id : `take:${takes[0].id}`), newer, at: -1, open: {} });
  if (view.older === view.newer) view.newer = 'current';
  draw();
}
