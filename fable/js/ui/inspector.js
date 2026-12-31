// Inspector pane (details, notes, snapshots, insights).
import { renderWorkspace } from '../core/calls.js';
import { FIELDS, countFieldFor, craftOf } from '../core/craft.js';
import { $, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { cleanTags } from '../core/sanitize.js';
import { fieldsFor, itemNameOf, labelOf, labelsOf, statusNames, statusTone, toneVar } from '../core/customize.js';
import { analyzeProse, countWatchWords, findEchoWords, watchWordList } from '../core/prose.js';
import { S, delta, getActiveDoc, getAllTags, getCollectionDocs, getManuscriptScenes, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { countDialogueWords, countWords, esc, relTime } from '../core/utils.js';
import { createSnapshot, jumpToOffset } from './actions.js';
import { openCompare } from './compare.js';
import { prefs, savePrefs } from '../core/prefs.js';
import { openCommentModal } from './dialogs.js';
import { bindImagesCard, imagesCardHtml } from './images-ui.js';
import { openCustomize } from './customize-panel.js';
import { renderBook, updateInPlaceMetrics } from './book.js';
import { isDone, openPasses, passesOf, setDone } from './passes.js';

/* ==========================================================================
   12. INSPECTOR (DETAILS + BACKLINKS, NOTES + [TK], SNAPSHOTS + DIFF, INSIGHTS)
   ========================================================================== */
export function renderInspector() {
  document.querySelectorAll('.insp-tab').forEach(b => b.classList.toggle('active', b.dataset.insp === S.activeInspTab));
  const body = $('inspector-body'), doc = getActiveDoc();
  if (!doc) { body.innerHTML = '<div class="muted">No document selected.</div>'; return; }

  if (S.activeInspTab === 'details') {
    const statuses = statusNames(S.state.meta), labels = labelsOf(S.state.meta);
    const isEntity = doc.category !== 'manuscript';
    const backlinks = isEntity ? ManuscriptIndexer.getBacklinks(doc.id, S.state.documents) : [];
    const c = craftOf(S.state.meta.projectType);
    // Fields come from the project's craft: a poem has a form and meter, a song a key and
    // tempo, a scene a point of view and story date. Wide ones take a whole row.
    const WIDE = new Set(['storyDate', 'beatLabel', 'rhymeScheme']);
    // A half-width field with no partner beside it would leave a hole; it takes the row instead.
    const full = new Set();
    // Target joins the type's fields when this is a manuscript document.
    const seq = isEntity ? [] : ['target', ...c.fields];
    let col = 0;
    seq.forEach((k, i) => {
      if (WIDE.has(k)) { col = 0; return; }
      const next = seq[i + 1];
      if (col === 0 && (!next || WIDE.has(next))) full.add(k);
      col = col === 0 && !full.has(k) ? 1 : 0;
    });
    const field = (key) => {
      if (key === 'target') return `<div class="${full.has(key) ? 'col-span-2' : ''}">
        <div class="label-xs mb-1">Target (${c.unit})</div><input id="in-target" class="input mono" inputmode="numeric" pattern="[0-9]*"
        value="${doc.target || ''}" placeholder="None" /></div>`;
      const f = FIELDS[key], label = key === 'beatLabel' ? c.beatLabel : f.label, hint = key === 'beatLabel' ? c.beatHint : f.hint;
      return `<div class="${WIDE.has(key) || full.has(key) ? 'col-span-2' : ''}">
        <div class="label-xs mb-1">${esc(label)}</div><input id="in-f-${key}" data-field="${key}" class="input${f.mono ? ' mono' : ''}"
        value="${esc(doc[key] || '')}"
        placeholder="${esc(hint)}"${f.number ? ' inputmode="numeric" pattern="[0-9]*"' : ''}${f.list ? ` list="dl-${key}"` : ''} />${f.list
        ? `<datalist id="dl-${key}">${f.list.map(o => `<option value="${esc(o)}"></option>`).join('')}</datalist>` : ''}</div>`;
    };
    // The writer's own fields (Customize › Fields) for this kind of document.
    const cfs = fieldsFor(S.state.meta, doc);
    const cfInput = (f) => {
      const v = doc.cf?.[f.id] ?? '';
      if (f.type === 'choice')
        return `<select class="select"
        data-cf="${esc(f.id)}"><option value="">—</option>${f.options.map(o => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`)
        .join('')}</select>`;
      if (f.type === 'date') return `<input type="date" class="input mono" data-cf="${esc(f.id)}" value="${esc(v)}" />`;
      if (f.type === 'number') return `<input class="input mono" inputmode="decimal" data-cf="${esc(f.id)}" value="${esc(v)}" placeholder="0" />`;
      return `<input class="input" data-cf="${esc(f.id)}" value="${esc(v)}" />`;
    };
    // Sections that fold, each headed with how much of it is filled in, so a folded one
    // still says something. Folded or open is remembered on this device.
    const closed = new Set(prefs().layout.closedGroups);
    const filled = (keys, get) => keys.filter(k => String(get(k) ?? '').trim()).length;
    const group = (id, title, count, total, inner) => `<details class="insp-group" data-group="${id}" ${closed.has(id) ? '' : 'open'}>
        <summary><span class="insp-group-title">${esc(title)}</span>${total ? `<span class="insp-group-count">${count} of ${total}</span>` : ''}</summary>
        <div class="insp-group-body">${inner}</div></details>`;
    const cfHtml = cfs.length
      ? `<div class="grid-2">${cfs.map((f, i) =>
      `<div class="${f.type === 'text' || (i === cfs.length - 1 && i % 2 === 0) ? 'col-span-2' : ''}">
      <div class="label-xs mb-1">${esc(f.name)}</div>${cfInput(f)}</div>`).join('')}</div>` : '';
    body.innerHTML = `
        <div class="grid-2">
          <div><label class="label-xs mb-1" for="in-st">Status</label><select id="in-st" class="select status-select"
            style="--tone:${toneVar(statusTone(S.state.meta, doc.status))};">${statuses.map(st =>
            `<option ${doc.status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}${doc.status && !statuses.includes(doc.status)
            ? `<option selected>${esc(doc.status)}</option>` : ''}<option value="__edit">Edit statuses…</option></select></div>
          <div><label class="label-xs mb-1" for="in-label">Label</label><select id="in-label" class="select status-select"
            style="--tone:${labelOf(S.state.meta, doc) ? toneVar(labelOf(S.state.meta, doc).tone)
            : 'var(--text-1)'};"><option value="">None</option>${labels.map(l =>
            `<option value="${esc(l.id)}" ${doc.label === l.id ? 'selected' : ''}>${esc(l.name)}</option>`)
            .join('')}<option value="__edit">${labels.length ? 'Edit labels…' : 'Create a label…'}</option></select></div>
        </div>
        ${isEntity ? '' : group('story', `${c.docNoun} details`, filled(seq, k => doc[k]), seq.length,
          `<div class="grid-2">${seq.map(field).join('')}</div><div id="in-target-prog" class="${doc.target ? '' : 'hidden'}"></div>`)}
        ${!isEntity && passesOf().length ? group('passes', 'Revision passes', passesOf().filter(ps => isDone(doc, ps.id)).length, passesOf().length,
          `<div class="flex flex-col gap-1">${passesOf()
            .map(ps => `<label class="ps-check${S.state.meta.currentPass === ps.id ? ' is-current' : ''}"><input type="checkbox"
            data-pass="${esc(ps.id)}" ${isDone(doc, ps.id) ? 'checked' : ''}/><span>${esc(
            ps.name)}</span>${S.state.meta.currentPass === ps.id ? '<span class="muted fs-xs">current</span>' : ''}</label>`)
            .join('')}<button class="cyan fs-sm text-left mt-1" id="in-passes">Manage passes…</button></div>`) : ''}
        ${cfs.length ? group('fields', 'Your fields', filled(cfs.map(f => f.id), id => doc.cf?.[id]), cfs.length, cfHtml) : ''}
        ${group('notes', 'Tags & synopsis', ((doc.tags || []).length ? 1 : 0) + (doc.synopsis?.trim() ? 1 : 0), 2, `
        <div><div class="label-xs mb-1">Tags</div>
          <div class="tag-box" id="in-tags-box">
            <span id="in-tags" class="contents"></span>
            <input id="in-tag-in" class="tag-input" list="dl-tags" placeholder="${(doc.tags || []).length ? 'Add…' : 'Add a tag…'}" aria-label="Add a tag" autocomplete="off" />
          </div>
          <datalist id="dl-tags"></datalist>
        </div>
        <div><label class="label-xs mb-1" for="in-syn">Synopsis</label><textarea id="in-syn" class="textarea" rows="3">${esc(doc.synopsis)}</textarea></div>`)}
        ${isEntity ? `<div class="card flex flex-col gap-2">
          <div class="label-xs cyan">${esc(itemNameOf(S.state.meta, doc.category))} Quick-Fields</div>
          <input id="in-role" class="input" value="${esc(doc.role || doc.atmosphere || '')}" placeholder="${doc.category === 'locations'
            ? 'Atmosphere' : doc.category === 'characters' ? 'Role / Archetype' : 'Summary'}" />
          <input id="in-traits" class="input" value="${esc(doc.traits || '')}" placeholder="Traits / Details" />
        </div>
        ${imagesCardHtml(doc)}
        <div class="card flex flex-col gap-2">
          <div class="flex justify-between"><span class="label-xs cyan">Backlinks</span><span class="mono muted fs-xs">${backlinks.length} scene(s)</span></div>
          ${backlinks.length ? backlinks.map(b =>
            `<button class="card text-left bg-0 p-2" data-bl-doc="${b.doc.id}" data-bl-idx="${b.idx}">
            <div class="flex justify-between"><strong class="fs-sm">${esc(b.doc.title)}</strong><span
            class="mono cyan fs-xs">×${b.count}</span></div><div class="muted truncate fs-xs">${esc(b.snippet)}</div></button>`).join('')
            : '<div class="muted fs-sm">No appearances yet.</div>'}
        </div>` : ''}`;

    body.querySelectorAll('[data-pass]').forEach(chk => chk.onchange = () => setDone(doc, chk.dataset.pass, chk.checked));
    if ($('in-passes')) $('in-passes').onclick = () => openPasses();
    body.querySelectorAll('details.insp-group').forEach(d => d.addEventListener('toggle', () => {
      const set = new Set(prefs().layout.closedGroups);
      if (d.open) set.delete(d.dataset.group); else set.add(d.dataset.group);
      prefs().layout.closedGroups = [...set]; savePrefs();
    }));
    $('in-st').onchange = (e) => {
      if (e.target.value === '__edit') { e.target.value = doc.status; openCustomize('statuses'); return; }
      doc.status = e.target.value; markDoc(doc.id);
      e.target.style.setProperty('--tone', toneVar(statusTone(S.state.meta, doc.status)));
      if (S.state.meta.activeView !== 'editor') renderWorkspace(); else renderBook();
    };
    $('in-label').onchange = (e) => {
      if (e.target.value === '__edit') { e.target.value = doc.label || ''; openCustomize('statuses'); return; }
      if (e.target.value) doc.label = e.target.value; else delete doc.label;
      markDoc(doc.id); renderBook(); if (S.state.meta.activeView !== 'editor') renderWorkspace();
      renderInspector();
    };
    body.querySelectorAll('[data-field]').forEach(inp => inp.oninput = () => {
      const k = inp.dataset.field;
      // Tempo is digits only; typing a letter there would otherwise be stored and exported.
      if (FIELDS[k].number) { const v = inp.value.replace(/\D/g, '').slice(0, 3); if (v !== inp.value) inp.value = v; }
      doc[k] = inp.value; markDoc(doc.id);
    });
    $('in-syn').oninput = (e) => { doc.synopsis = e.target.value; markDoc(doc.id); };
    body.querySelectorAll('[data-cf]').forEach(inp => {
      const save = () => {
        const f = cfs.find(x => x.id === inp.dataset.cf); if (!f) return;
        // Numbers keep digits, one point and a leading minus.
        if (f.type === 'number') { const v = inp.value.replace(/[^\d.-]/g, '').replace(/(?!^)-/g, '').replace(/(\..*)\./g, '$1'); if (v !== inp.value) inp.value = v; }
        const v = inp.value.trim().slice(0, 500);
        doc.cf = doc.cf || {};
        if (v) doc.cf[f.id] = v; else delete doc.cf[f.id];
        if (!Object.keys(doc.cf).length) delete doc.cf;
        markDoc(doc.id);
      };
      inp.oninput = save; inp.onchange = save;
    });

    if (!isEntity) {
      renderTargetProgress(doc);
      $('in-target').oninput = (e) => {
        const n = parseInt(e.target.value.replace(/\D/g, ''), 10);
        if (Number.isInteger(n) && n > 0 && n < 1e7) doc.target = n; else delete doc.target;
        markDoc(doc.id); renderTargetProgress(doc); updateInPlaceMetrics(doc);
      };
    }

    // Tags: Enter or comma adds, Backspace in an empty box takes the last one off.
    const drawTags = () => {
      $('in-tags').innerHTML = (doc.tags || []).map(t =>
        `<span class="pill tag-pill">${esc(t)}<button data-untag="${esc(t)}" aria-label="Remove tag ${esc(t)}"
        title="Remove">✕</button></span>`).join('');
      const mine = new Set((doc.tags || []).map(t => t.toLowerCase()));
      $('dl-tags').innerHTML = getAllTags().filter(t => !mine.has(t.toLowerCase())).map(t => `<option value="${esc(t)}"></option>`).join('');
      $('in-tags').querySelectorAll('[data-untag]').forEach(b => b.onclick = () => setTags(doc.tags.filter(t => t !== b.dataset.untag)));
    };
    const setTags = (next) => {
      doc.tags = cleanTags(next); markDoc(doc.id); drawTags();
      // Collection counts in the Book depend on tags.
      if (S.state.meta.smartCollections.some(c => c.tags?.length)) refreshBookCounts();
      if (S.state.meta.activeView === 'corkboard') renderWorkspace();
    };
    const addFromInput = () => {
      const inp = $('in-tag-in'), raw = inp.value.split(',').map(t => t.trim()).filter(Boolean);
      if (!raw.length) return;
      // Reuse an existing tag's spelling so case differences don't split a tag in two.
      const known = new Map(getAllTags().map(t => [t.toLowerCase(), t]));
      setTags([...(doc.tags || []), ...raw.map(t => known.get(t.toLowerCase()) || t)]);
      inp.value = ''; inp.placeholder = 'Add…';
    };
    const tagIn = $('in-tag-in');
    tagIn.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addFromInput(); }
      else if (e.key === 'Backspace' && !tagIn.value && doc.tags?.length) setTags(doc.tags.slice(0, -1));
    };
    // Picking a suggestion from the list fires input without a key; add it straight away.
    tagIn.oninput = (e) => { if (e.inputType === 'insertReplacementText' || e.inputType == null) addFromInput(); };
    tagIn.onblur = addFromInput;
    $('in-tags-box').onclick = (e) => { if (e.target.id === 'in-tags-box') tagIn.focus(); };
    drawTags();

    if (isEntity) {
      $('in-role').oninput = (e) => { if (doc.category === 'locations') doc.atmosphere = e.target.value; else doc.role = e.target.value; markDoc(doc.id); };
      $('in-traits').oninput = (e) => { doc.traits = e.target.value; markDoc(doc.id); };
      body.querySelectorAll('[data-bl-doc]').forEach(b => b.onclick = () => jumpToOffset(b.dataset.blDoc, parseInt(b.dataset.blIdx, 10), 0));
      bindImagesCard(doc, renderInspector);
    }
  } else if (S.activeInspTab === 'notes') {
    const comments = doc.comments || [];
    const openC = comments.filter(c => !c.resolved), doneC = comments.filter(c => c.resolved);
    // A comment can jump to its passage while that passage still exists in the text.
    const commentCard = (c) => {
      const at = locateComment(doc, c);
      return `<div class="card bg-0 py-2 px-3 comment-card${c.resolved ? ' is-resolved' : ''}">
          ${at >= 0 ? `<button class="muted truncate fs-xs italic mb-1 text-left w-full" data-cmt-jump="${c.id}"
            title="Show in text">“${esc(c.quote)}”</button>`
            : `<div class="muted truncate fs-xs italic mb-1" title="${c.quote === doc.title ? 'Comment on the whole scene'
            : 'This passage has since been changed'}">“${esc(c.quote)}”</div>`}
          <div class="fs-base mb-2">${esc(c.note)}${c.by ? ` <span class="muted fs-xs comment-by">— ${esc(c.by)}</span>` : ''}</div>
          <div class="flex gap-3 fs-xs">
            ${c.resolved ? `<button class="cyan" data-reopen-cmt="${c.id}">Reopen</button>` : `<button class="green" data-resolve-cmt="${c.id}">✓ Resolve</button>`}
            <button class="pink" data-del-cmt="${c.id}">Delete</button>
            ${c.resolved && c.resolvedAt ? `<span class="muted ml-auto">Resolved ${esc(new Date(c.resolvedAt).toLocaleDateString())}</span>` : ''}
          </div>
        </div>`;
    };
    const tks = [];
    getManuscriptScenes().forEach(d => {
      const offs = ManuscriptIndexer.get(d.id)?.tkOffsets || [];
      offs.forEach(idx => {
        const end = d.content.indexOf(']', idx);
        tks.push({ docId: d.id, title: d.title, idx, text: d.content.slice(idx, end > idx ? end + 1 : idx + 6) });
      });
    });
    body.innerHTML = `
        <div class="flex justify-between items-center"><span class="label-xs pink">[TK] Placeholders</span><span class="mono muted">${tks.length}</span></div>
        <div class="flex flex-col gap-1">${tks.length
          ? tks.map(t => `<button class="card text-left p-2 bg-0" data-tk-doc="${t.docId}" data-tk-idx="${t.idx}">
          <div class="pink truncate font-semibold fs-sm">${esc(t.text)}</div><div class="muted fs-xs">${esc(t.title)}</div></button>`)
          .join('') : '<div class="muted fs-sm">No [TK] markers.</div>'}</div>
        <div class="flex justify-between items-center border-t pt-3"><span class="label-xs gold">Margin Comments${openC.length
          ? ` <span class="mono muted">${openC.length}</span>` : ''}</span><button id="in-add-cmt" class="btn btn-cyan btn-sm">+ Add</button></div>
        <div class="flex flex-col gap-2">${openC.length ? openC.map(commentCard).join('')
          : `<div class="muted fs-sm">${doneC.length ? 'All comments on this scene are resolved.' : 'No margin comments on this scene.'}</div>`}</div>
        ${doneC.length ? `<details class="resolved-group" ${S.showResolved ? 'open' : ''}><summary
          class="label-xs muted cursor-pointer">Resolved (${doneC.length})</summary>
          <div class="flex flex-col gap-2 mt-2">${doneC.map(commentCard).join('')}</div></details>` : ''}`;

    $('in-add-cmt').onclick = () => openCommentModal();
    body.querySelectorAll('[data-tk-doc]').forEach(b => b.onclick = () => jumpToOffset(b.dataset.tkDoc, parseInt(b.dataset.tkIdx, 10), 4));
    const resolvedGroup = body.querySelector('.resolved-group');
    if (resolvedGroup) resolvedGroup.ontoggle = () => { S.showResolved = resolvedGroup.open; };
    body.querySelectorAll('[data-cmt-jump]').forEach(b => b.onclick = () => {
      const c = doc.comments.find(x => x.id === b.dataset.cmtJump), at = c ? locateComment(doc, c) : -1;
      if (at >= 0) jumpToOffset(doc.id, at, c.quote.length);
    });
    const setResolved = (id, resolved) => {
      const c = doc.comments.find(x => x.id === id); if (!c) return;
      c.resolved = resolved;
      if (resolved) c.resolvedAt = new Date().toISOString(); else delete c.resolvedAt;
      markDoc(doc.id); renderInspector();
    };
    body.querySelectorAll('[data-resolve-cmt]').forEach(b => b.onclick = () => { setResolved(b.dataset.resolveCmt, true); toast('Comment resolved'); });
    body.querySelectorAll('[data-reopen-cmt]').forEach(b => b.onclick = () => setResolved(b.dataset.reopenCmt, false));
    body.querySelectorAll('[data-del-cmt]').forEach(b => b.onclick = () => {
      const docId = doc.id, idx = doc.comments.findIndex(c => c.id === b.dataset.delCmt);
      if (idx < 0) return;
      const removed = doc.comments[idx];
      const apply = (fn) => { const d = S.state.documents.find(x => x.id === docId); if (d) { fn(d); markDoc(docId); renderInspector(); } };
      apply(d => { d.comments = d.comments.filter(c => c.id !== removed.id); });
      UndoStack.push({ label: 'delete comment', undo: () => apply(d => {
        d.comments.splice(Math.min(idx, d.comments.length), 0, removed);
      }), redo: () => apply(d => { d.comments = d.comments.filter(c => c.id !== removed.id); }) });
      toast('Comment deleted', 'Undo', () => UndoStack.undo());
    });
  } else if (S.activeInspTab === 'snapshots') {
    const snaps = S.state.snapshots.filter(s => s.docId === doc.id);
    const nowW = countWords(doc.content || '');
    // How far each snapshot is from now, in words, so the right one is easy to spot.
    const drift = (s) => {
      const d = nowW - (s.wordCount || 0);
      return d === 0 ? (s.content === doc.content ? 'same as now' : 'same length') : `${d > 0 ? '+' : '−'}${Math.abs(d).toLocaleString()}w since`;
    };
    body.innerHTML = `
        <div class="flex gap-1"><input id="snap-title-in" class="input" placeholder="Snapshot label…" /><button id="btn-take-snap" class="btn btn-pink shrink-0">Save</button></div>
        <div class="flex flex-col gap-2">${snaps.length
          ? snaps.map(s => `<div class="card bg-0 p-2${s.auto ? ' snap-auto' : ''}">
          <div class="flex justify-between gap-2 mb-1"><strong
          class="truncate">${esc(s.title)}${s.auto ? ' <span class="label-xs">auto</span>' : ''}</strong><span
          class="mono muted fs-xs shrink-0">${+s.wordCount || 0}w</span></div>
          <div class="muted fs-xs mb-1">${esc(relTime(s.createdAt))} · ${esc(drift(s))}</div>
          <div class="flex gap-2 fs-sm"><button class="cyan" data-cmp-snap="${s.id}">Compare</button><button class="gold"
            data-rest-snap="${s.id}">Restore</button><button class="pink" data-del-snap="${s.id}">Delete</button></div></div>`).join('')
            : '<div class="muted fs-sm">No snapshots yet. Fable also saves one by itself before a large paste, a Find &amp; '
            + 'Replace or a restore.</div>'}</div>`;
    $('btn-take-snap').onclick = () => { createSnapshot(doc.id, $('snap-title-in').value.trim()); renderInspector(); toast('Snapshot saved'); };
    body.querySelectorAll('[data-cmp-snap]').forEach(b => b.onclick = () => openCompare(doc.id, b.dataset.cmpSnap));
    body.querySelectorAll('[data-rest-snap]').forEach(b => b.onclick = () => {
      const s = S.state.snapshots.find(x => x.id === b.dataset.restSnap);
      if (!s) return;
      const before = doc.content, docId = doc.id;
      const setContent = (text) => {
        const d = S.state.documents.find(x => x.id === docId);
        if (!d) return;
        d.content = text; ManuscriptIndexer.indexDoc(d); markDoc(docId);
        renderWorkspace(); renderInspector();
      };
      createSnapshot(docId, 'Before Restore', { auto: true });
      setContent(s.content);
      UndoStack.push({ label: `restore snapshot "${s.title}"`, undo: () => setContent(before), redo: () => setContent(s.content) });
      toast('Snapshot restored');
    });
    body.querySelectorAll('[data-del-snap]').forEach(b => b.onclick = () => {
      S.state.snapshots = S.state.snapshots.filter(x => x.id !== b.dataset.delSnap);
      delta.deletedSnapshotIds.add(b.dataset.delSnap); scheduleSave(); renderInspector();
    });
  } else if (S.activeInspTab === 'insights') {
    const txt = doc.content || '', wc = countWords(txt), l = S.state.meta.settings.lenses;
    const adv = analyzeProse(txt, { adverbs: true, passive: false, filterWords: false, echoWords: false }).length;
    const pas = analyzeProse(txt, { adverbs: false, passive: true, filterWords: false, echoWords: false }).length;
    const flt = analyzeProse(txt, { adverbs: false, passive: false, filterWords: true, echoWords: false }).length;
    const echoes = Array.from(findEchoWords(txt)).slice(0, 6);
    const watched = countWatchWords(txt), watchTotal = watched.reduce((n, w) => n + w.n, 0), hasWatch = watchWordList().length > 0;
    body.innerHTML = `
        <div class="grid-2">
          <div class="card p-2"><div class="label-xs">Words / Read</div><div class="mono fs-md font-bold">${wc} · ${Math.max(1, Math.round(wc / 230))}m</div></div>
          <div class="card p-2"><div class="label-xs">Dialogue</div><div class="mono cyan fs-md font-bold">${wc ? Math.round((countDialogueWords(txt) / wc) * 100) : 0}%</div></div>
        </div>
        <div class="label-xs">Inline Prose Lenses</div>
        <label class="card flex justify-between items-center cursor-pointer py-2 px-3"><span class="gold">Adverbs
          (${adv})</span><input type="checkbox" data-ins-lens="adverbs" ${l.adverbs ? 'checked' : ''} /></label>
        <label class="card flex justify-between items-center cursor-pointer py-2 px-3"><span class="pink">Passive Voice
          (${pas})</span><input type="checkbox" data-ins-lens="passive" ${l.passive ? 'checked' : ''} /></label>
        <label class="card flex justify-between items-center cursor-pointer py-2 px-3"><span class="cyan">Filter Words
          (${flt})</span><input type="checkbox" data-ins-lens="filterWords" ${l.filterWords ? 'checked' : ''} /></label>
        <label class="card flex justify-between items-center cursor-pointer py-2 px-3"><span class="violet">Echo Words
          (${echoes.length})</span><input type="checkbox" data-ins-lens="echoWords" ${l.echoWords ? 'checked' : ''} /></label>
        ${echoes.length ? `<div class="muted fs-sm">Top echoes: ${echoes.map(w => `<span class="pill violet">${esc(w)}</span>`).join(' ')}</div>` : ''}
        <label class="card flex justify-between items-center cursor-pointer py-2 px-3"><span class="green">My Words
          (${watchTotal})</span><input type="checkbox"
          data-ins-lens="watchWords" ${l.watchWords ? 'checked' : ''} ${hasWatch ? '' : 'disabled'} /></label>
        ${watched.length ? `<div class="watch-list">${watched.map(w =>
          `<div class="watch-row"><span class="pill green">${esc(w.word)}</span><span class="mono">×${w.n}</span>${w.note
          ? `<span class="muted fs-sm">${esc(w.note)}</span>` : ''}</div>`).join('')}</div>` : ''}
        <button class="btn btn-surface btn-sm" id="ins-my-words">${hasWatch ? 'Edit my words…' : 'Add words to watch…'}</button>`;
    $('ins-my-words').onclick = () => openCustomize('lenses');
    body.querySelectorAll('[data-ins-lens]').forEach(chk => chk.onchange = () => {
      S.state.meta.settings.lenses[chk.dataset.insLens] = chk.checked; markMeta(); renderWorkspace();
    });
  }
}

// Where a comment's passage is now. The offset saved with it is tried first, then the
// occurrence nearest to it, since earlier edits shift text. -1 when the passage is gone, or
// when the comment was made on the scene as a whole (its quote is the scene title).
export function locateComment(doc, c) {
  const text = doc.content || '', q = c.quote || '';
  if (!q || q === doc.title) return -1;
  if (Number.isInteger(c.at) && text.substr(c.at, q.length) === q) return c.at;
  let best = -1, i = text.indexOf(q);
  while (i >= 0) {
    if (best < 0 || Math.abs(i - (c.at || 0)) < Math.abs(best - (c.at || 0))) best = i;
    i = text.indexOf(q, i + 1);
  }
  return best;
}

function renderTargetProgress(doc) {
  const box = $('in-target-prog'); if (!box) return;
  if (!doc.target) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const c = craftOf(S.state.meta.projectType);
  const have = ManuscriptIndexer.get(doc.id)?.[countFieldFor(S.state.meta.projectType)] || 0;
  const pct = Math.min(100, Math.round((have / doc.target) * 100));
  box.classList.remove('hidden');
  box.innerHTML = `<div class="flex justify-between fs-xs mb-1"><span
    class="muted">${have.toLocaleString()} of ${doc.target.toLocaleString()} ${c.unit}</span><span
    class="mono ${have >= doc.target ? 'green' : 'cyan'}">${have >= doc.target ? '✓ ' : ''}${pct}%</span></div><div class="progress-track">
    <div class="progress-fill" style="width:${pct}%;"></div></div>`;
}

// Collection counts sit in the Book; recounting them in place avoids rebuilding the tree.
function refreshBookCounts() {
  document.querySelectorAll('[data-col-count]').forEach(el => {
    const col = S.state.meta.smartCollections.find(c => c.id === el.dataset.colCount);
    if (col) el.textContent = String(getCollectionDocs(col).length);
  });
}

