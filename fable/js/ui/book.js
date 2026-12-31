// Book (sidebar tree) rendering and reordering.
import { drawPicks, renderWorkspace } from '../core/calls.js';
import { $ } from '../core/dom.js';
import { labelOf, sectionsOf, toneVar } from '../core/customize.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { countFieldFor, craftOf } from '../core/craft.js';
import { todayGoal } from '../core/goals.js';
import { currentPass, isDone, progressOf } from './passes.js';
import { isScriptProject, sceneLength, statusLine } from './script-stats.js';
import { S, getActiveDoc, getCollectionDocs, getDoc, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, lineSyllables } from '../core/utils.js';
import { icon } from './icons.js';

/* ==========================================================================
   10. BOOK RENDERER & TARGETED IN-PLACE UPDATES
   ========================================================================== */
export function updateInPlaceMetrics(doc) {
  // A verse project is measured in lines, so every figure here follows the craft's unit.
  const c = craftOf(S.state.meta.projectType);
  const field = countFieldFor(S.state.meta.projectType);
  const entry = doc ? ManuscriptIndexer.get(doc.id) : null;
  const wc = entry ? (entry[field] || 0) : 0;
  const totalW = ManuscriptIndexer.totalManuscriptWords(S.state.documents, field);
  const tkTot = ManuscriptIndexer.totalTkCount(S.state.documents);
  // Today's goal, in the project's unit or in minutes, and whether today is a rest day.
  const tg = todayGoal(S.state.meta, c, S.state.writingLog);
  const todayW = tg.done, dg = tg.target;

  // 1. Book footer (null-safe for Zen Mode)
  const dgt = $('daily-goal-text'), dgf = $('daily-goal-fill'), mwt = $('ms-words-text');
  const dgPct = Math.min(100, Math.round((todayW / dg) * 100)), dgMet = todayW >= dg;
  if (dgt) {
    dgt.textContent = tg.rest && !dgMet ? `Rest day${todayW ? ` · ${todayW.toLocaleString()}${tg.unit === 'minutes' ? ' min' : ''}` : ''}`
      : `${dgMet ? '✓ ' : ''}${todayW.toLocaleString()} / ${dg.toLocaleString()}${tg.unit === 'minutes' ? ' min' : ''}`;
    dgt.classList.toggle('goal-met', dgMet);
  }
  // The gradient spans the whole track and the fill uncovers it, so colour shows progress:
  // pink to start, gold midway, cyan only at the goal.
  if (dgf) {
    dgf.style.width = `${dgPct}%`;
    dgf.style.setProperty('--fill', String(Math.max(1, dgPct)));
    dgf.parentElement.classList.toggle('goal-met', dgMet);
    dgf.parentElement.setAttribute('aria-valuenow', String(dgPct));
    dgf.parentElement.setAttribute('aria-valuetext', `${todayW.toLocaleString()} of ${dg.toLocaleString()} ${tg.unit} today${tg.rest ? ' (a rest day)' : ''}`);
  }
  if (mwt) mwt.textContent = `${totalW.toLocaleString()} ${c.unit}`;
  // The revision pass being followed, and how far through it the manuscript is.
  const pl = $('pass-line'), cp = currentPass();
  if (pl) {
    pl.classList.toggle('hidden', !cp);
    if (cp) {
      const { done, total } = progressOf(cp.id);
      $('pass-name').textContent = `${cp.name} pass`;
      $('pass-count').textContent = `${done}/${total}`;
      $('pass-fill').style.width = `${total ? Math.round(done / total * 100) : 0}%`;
      pl.classList.toggle('is-done', total > 0 && done === total);
      pl.setAttribute('aria-label', `${cp.name} pass: ${done} of ${total} done. Open revision passes`);
    }
  }

  // 2. Active Book item word count in place (no tree rebuild!)
  if (doc) {
    const badge = document.querySelector(`.book-wc[data-doc-id="${doc.id}"]`);
    if (badge) badge.textContent = isScriptProject() && doc.category === 'manuscript' ? sceneLength(doc) : String(wc);
  }

  // 3. [TK] badge in Inspector tab
  const tkB = $('tk-badge');
  if (tkB) { tkB.textContent = String(tkTot); tkB.classList.toggle('hidden', tkTot === 0); }

  // 4. Editor status bar in place
  const stW = $('ed-stat-words');
  if (stW && doc && isScriptProject() && doc.category === 'manuscript') {
    // Scripts: this scene's length and screen time, then the whole script against its format.
    stW.textContent = statusLine(doc);
  } else if (stW && doc) {
    // Reading time is only meaningful for prose; verse gets its syllable count instead,
    // which is what a songwriter checks a line against.
    const tail = !doc.content.trim() ? '' : c.reflow
      ? `${Math.max(1, Math.round((entry?.wordCount || 0) / 230))} min read`
      : `${lineSyllables(doc.content.replace(/\n/g, ' ')).toLocaleString()} syllables`;
    const count = doc.target
      ? `${wc.toLocaleString()} / ${doc.target.toLocaleString()} ${c.unit} (${Math.min(999, Math.round((wc / doc.target) * 100))}%)`
      : `${wc.toLocaleString()} ${wc === 1 ? c.unitOne : c.unit}`;
    // Count first, the rest separately: while writing on a phone only the count shows.
    stW.innerHTML = `<span class="st-count">${esc(count)}</span><span class="st-extra"> · ${doc.content.length.toLocaleString()} chars${tail ? ` · ${esc(tail)}` : ''}</span>`;
    stW.classList.toggle('target-met', !!doc.target && wc >= doc.target);
  }

  // 5. Linked entity pills strip in place
  const strip = $('ed-linked-strip');
  if (strip && doc && entry) {
    const ids = Object.keys(entry.entityMentions);
    if (!ids.length) { strip.classList.add('hidden'); strip.innerHTML = ''; }
    else {
      strip.classList.remove('hidden');
      strip.innerHTML = '<span class="label-xs mr-1">Linked:</span>' + ids.map(eid => {
        const ent = getDoc(eid);
        return ent ? `<button class="pill cyan linked-pill cursor-pointer" data-eid="${eid}">${esc(ent.title)}</button>` : '';
      }).join('');
      markLinkedOverflow(strip);
    }
  }
}

// On phones the linked names sit on one scrolling line; the edge fades only while there are
// names out of view to the right.
function markLinkedOverflow(strip) {
  const check = () => strip.classList.toggle('more', strip.scrollWidth - strip.scrollLeft - strip.clientWidth > 2);
  if (!strip._moreWired) { strip._moreWired = true; strip.addEventListener('scroll', check, { passive: true }); }
  requestAnimationFrame(check);
}
// One listener for good: one for each strip would keep every page ever opened in memory.
window.addEventListener('resize', () => { const strip = $('ed-linked-strip'); if (strip) markLinkedOverflow(strip); });

export function renderBook() {
  const cp = currentPass();
  // The project's own sections: the manuscript, the built-in note sections (renamable)
  // and any the writer added.
  const sections = sectionsOf(S.state.meta);
  const iconFor = new Map(sections.map(sec => [sec.key, sec.icon]));
  let html = '';
  const renderNode = (doc, depth) => {
    const active = !S.state.meta.activeCollectionId && S.state.meta.activeView !== 'trash' && S.state.meta.activeDocId === doc.id;
    const ico = icon(doc.type === 'folder' ? 'folder' : iconFor.get(doc.category) || 'file', 'book-ico');
    const lab = labelOf(S.state.meta, doc);
    // Scripts show each scene's length in eighths of a page (seconds for AV), as schedules do.
    const wc = isScriptProject() && doc.category === 'manuscript' && doc.type !== 'folder' ? sceneLength(doc) : (ManuscriptIndexer.get(doc.id)?.[countFieldFor(S.state.meta.projectType)] ?? 0);
    html += `<div class="book-row ${active ? 'active' : ''}" role="row" aria-level="${depth + 2}" tabindex="0" aria-current="${active ? 'true' : 'false'}"
      aria-labelledby="bt-${doc.id}" aria-describedby="book-move-help" draggable="true" data-doc-id="${doc.id}" data-type="${doc.type}" style="padding-left:${depth * 14 + 8}px;">
        <div role="gridcell" class="flex items-center gap-2 truncate">${ico}<span id="bt-${doc.id}" class="truncate" data-title-for="${doc.id}">${esc(doc.title)}</span>${lab
          ? `<span class="label-dot" style="--tone:${toneVar(lab.tone)};" title="${esc(lab.name)}"
          role="img" aria-label="Label: ${esc(lab.name)}"></span>` : ''}</div>
        <div role="gridcell" class="flex items-center gap-1 shrink-0">
          ${cp && doc.type !== 'folder' && isDone(doc, cp.id) ? `<span class="book-pass" role="img" title="${esc(cp.name)}: done" aria-label="${esc(cp.name)} done">✓</span>` : ''}
          ${doc.takes?.length ? `<span class="book-takes" role="img" title="${doc.takes.length + 1} takes" aria-label="${doc.takes.length + 1} takes">${icon('layers')}</span>` : ''}
          ${doc.type !== 'folder' ? `<span class="mono muted book-wc fs-xs" data-doc-id="${doc.id}">${wc}</span>` : ''}
          <span class="touch-reorder-btns">
            <button class="touch-move-btn" data-move-up="${doc.id}" title="Move Up" aria-label="Move Up">↑</button>
            <button class="touch-move-btn" data-move-down="${doc.id}" title="Move Down" aria-label="Move Down">↓</button>
          </span>
          <button class="del-btn" data-del-id="${doc.id}" title="Move to Trash" aria-label="Move to Trash">✕</button>
        </div>
      </div>`;
    if (doc.type === 'folder') {
      S.state.documents.filter(d => !d.deleted && d.parentId === doc.id).sort((a, b) => a.order - b.order).forEach(k => renderNode(k, depth + 1));
    }
  };

  sections.forEach(sec => {
    html += `<div class="book-sec" role="row" aria-level="1"><span role="gridcell">${esc(sec.label)}</span><div role="gridcell"><button class="cyan font-bold fs-md py-1 px-2" data-add-cat="${sec.key}"
      title="Add ${esc(sec.key === 'manuscript' ? craftOf(S.state.meta.projectType).docNoun : sec.item)}"
      aria-label="Add ${esc(sec.key === 'manuscript' ? craftOf(S.state.meta.projectType).docNoun : sec.item)}">+</button></div></div>`;
    S.state.documents.filter(d => !d.deleted && d.category === sec.key && d.parentId === null).sort((a, b) => a.order - b.order).forEach(d => renderNode(d, 0));
  });

  html += `<div class="book-sec mt-2 border-t pt-3" role="row" aria-level="1"><span role="gridcell">Smart Collections</span><div role="gridcell"><button id="btn-new-col"
    class="cyan font-bold fs-md py-1 px-2" title="New Collection" aria-label="New collection">+</button></div></div>`;
  S.state.meta.smartCollections.forEach(c => {
    const active = S.state.meta.activeCollectionId === c.id && S.state.meta.activeView !== 'trash';
    html += `<div class="book-row ${active ? 'active' : ''}" role="row" aria-level="2" aria-current="${active ? 'true' : 'false'}" tabindex="0" data-col-id="${c.id}">
        <span role="gridcell" class="truncate">✦ ${esc(c.name)}</span>
        <span role="gridcell" class="flex items-center gap-1 shrink-0">
          <span class="mono muted fs-xs" data-col-count="${c.id}">${getCollectionDocs(c).length}</span>
          <button class="del-btn" data-edit-col="${c.id}" title="Edit Collection" aria-label="Edit collection ${esc(c.name)}">✎</button>
        </span>
      </div>`;
  });

  const trashCnt = S.state.documents.filter(d => d.deleted).length;
  const ideas = (S.state.meta.inbox || []).length;
  html += `<div class="mt-2 border-t pt-2" role="rowgroup">
      <div class="book-row" role="row" aria-level="1" tabindex="0" data-open-inbox="1" title="Idea Inbox">
        <span role="gridcell" class="flex items-center gap-2">${icon('bulb')} Idea Inbox</span><span role="gridcell" class="mono ${ideas ? 'gold' : 'muted'} fs-xs" data-inbox-count>${ideas}</span>
      </div>
      <div class="book-row ${S.state.meta.activeView === 'trash' ? 'active' : ''}" role="row" aria-level="1" tabindex="0" data-open-trash="1">
        <span role="gridcell" class="flex items-center gap-2">${icon('trash')} Trash Bin</span><span role="gridcell" class="mono muted fs-xs">${trashCnt}</span>
      </div>
    </div>`;

  // A full refresh often leaves the Book exactly as it was (a status renamed, a setting
  // changed), so the rows are rebuilt only when their markup differs. Rebuilding and
  // laying out every row of a long book was the largest part of such a refresh.
  const tree = $('book-tree');
  if (tree._html !== html || !tree.firstChild) { tree.innerHTML = html; tree._html = html; }
  drawPicks();
  updateInPlaceMetrics(getActiveDoc());
}

// Choosing a document only moves the highlight, so there's no need to rebuild every row
// (on a long book that was most of the time a scene switch took). Returns false when the
// row isn't there yet, such as a document just created; the caller then redraws.
export function markBookActive() {
  const tree = $('book-tree'), m = S.state.meta;
  if (!tree || !tree.firstChild || m.activeCollectionId || m.activeView === 'trash') return false;
  const row = tree.querySelector(`.book-row[data-doc-id="${CSS.escape(m.activeDocId || '')}"]`);
  if (!row) return false;
  tree.querySelectorAll('.book-row.active').forEach(r => { r.classList.remove('active'); if (r.hasAttribute('aria-current')) r.setAttribute('aria-current', 'false'); });
  row.classList.add('active'); row.setAttribute('aria-current', 'true');
  updateInPlaceMetrics(getActiveDoc());
  return true;
}

// Position is four small fields per document, so capturing every document's placement is
// cheap even on a long manuscript — and it reverses a move exactly, including the
// renumbering of both the old and new sibling lists.
const capturePlacement = () => S.state.documents.map(d => ({ id: d.id, parentId: d.parentId, category: d.category, order: d.order }));

function restorePlacement(snapshot) {
  const byId = new Map(S.state.documents.map(d => [d.id, d]));
  snapshot.forEach(s => {
    const d = byId.get(s.id);
    if (!d) return;
    d.parentId = s.parentId; d.category = s.category; d.order = s.order;
    markDoc(d.id);
  });
  renderBook(); renderWorkspace();
}

function pushPlacementChange(label, before) {
  const after = capturePlacement();
  UndoStack.push({ label, undo: () => restorePlacement(before), redo: () => restorePlacement(after) });
}

export const reorderDoc = (dragId, targetId, pos) => reorderDocs([dragId], targetId, pos);

// Moves one or more documents, keeping them in the order given. A folder can be made as
// part of the same step: make.add puts it in the project and make.remove takes it out.
export function reorderDocs(ids, targetId, pos, make = null) {
  const moving = new Set(ids), docs = ids.map(getDoc).filter(Boolean);
  if (!docs.length || moving.has(targetId)) return false;
  const before = capturePlacement();
  make?.add();
  const target = getDoc(targetId); if (!target) return false;
  // Never into itself, or into anything inside it.
  for (let c = target; c; c = c.parentId ? getDoc(c.parentId) : null) if (moving.has(c.id)) return false;
  const newParent = (pos === 'inside' && target.type === 'folder') ? target.id : target.parentId;
  docs.forEach(d => { d.parentId = newParent; d.category = target.category; });
  const sibs = S.state.documents.filter(d => !d.deleted && d.category === target.category && d.parentId === newParent && !moving.has(d.id)).sort((a, b) => a.order - b.order);
  if (pos === 'inside') sibs.push(...docs);
  else { const idx = sibs.findIndex(s => s.id === targetId); sibs.splice(pos === 'before' ? Math.max(0, idx) : idx + 1, 0, ...docs); }
  sibs.forEach((d, i) => { d.order = i; markDoc(d.id); });
  renderBook(); renderWorkspace();
  const label = docs.length > 1 ? `move ${docs.length} items` : `move "${docs[0].title}"`;
  const after = capturePlacement();
  UndoStack.push({
    label,
    undo: () => { make?.remove(); restorePlacement(before); },
    redo: () => { make?.add(); restorePlacement(after); }
  });
  return true;
}

export function moveDocStep(docId, dir) {
  const doc = getDoc(docId); if (!doc) return;
  const sibs = S.state.documents
    .filter(d => !d.deleted && d.category === doc.category && d.parentId === doc.parentId)
    .sort((a, b) => a.order - b.order);
  const idx = sibs.findIndex(d => d.id === docId);
  const nextIdx = idx + dir;
  if (idx < 0 || nextIdx < 0 || nextIdx >= sibs.length) return false;
  const before = capturePlacement();
  const [moved] = sibs.splice(idx, 1);
  sibs.splice(nextIdx, 0, moved);
  sibs.forEach((d, i) => { d.order = i; markDoc(d.id); });
  renderBook(); renderWorkspace();
  pushPlacementChange(`move "${doc.title}"`, before);
  return true;
}

// Keyboard moves across levels: into the folder just above, or out of the current folder
// to sit right after it.
export function moveDocIn(docId) {
  const doc = getDoc(docId); if (!doc) return false;
  const sibs = S.state.documents.filter(d => !d.deleted && d.category === doc.category && d.parentId === doc.parentId).sort((a, b) => a.order - b.order);
  const prev = sibs[sibs.findIndex(d => d.id === docId) - 1];
  if (!prev || prev.type !== 'folder') return false;
  reorderDoc(docId, prev.id, 'inside');
  return true;
}
export function moveDocOut(docId) {
  const doc = getDoc(docId); if (!doc || !doc.parentId) return false;
  reorderDoc(docId, doc.parentId, 'after');
  return true;
}
// Where a document now sits, in words.
export function placementText(docId) {
  const doc = getDoc(docId); if (!doc) return '';
  const sibs = S.state.documents.filter(d => !d.deleted && d.category === doc.category && d.parentId === doc.parentId).sort((a, b) => a.order - b.order);
  const parent = doc.parentId ? getDoc(doc.parentId) : null;
  return `position ${sibs.findIndex(d => d.id === docId) + 1} of ${sibs.length}${parent ? ` in ${parent.title}` : ''}`;
}
