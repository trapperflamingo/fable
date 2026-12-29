// Smaller dialogs: lenses, beats, comments, plotlines, edges, collections.
import { templatesFor } from '../core/beat-templates.js';
import { $, toast } from '../core/dom.js';
import { customFieldsOf, firstStatus, labelsOf, statusNames } from '../core/customize.js';
import { libraryItems } from '../core/prefs.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { craftOf } from '../core/craft.js';
import { S, delta, getActiveDoc, getAllTags, getCollectionDocs, getDoc, getManuscriptScenes, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { refreshAll } from './actions.js';
import { openCustomize } from './customize-panel.js';
import { renderInspector } from './inspector.js';
import { closeModal, openModal } from './modal.js';
import { renderTome } from './tome.js';
import { renderWorkspace } from './workspace.js';

export function openLensesPopover(anchor) {
  const pop = $('lenses-pop'), l = S.state.meta.settings.lenses, r = anchor.getBoundingClientRect();
  const c = craftOf(S.state.meta.projectType);
  pop.style.left = Math.min(window.innerWidth - 220, r.left) + 'px';
  pop.style.top = (r.bottom + 6) + 'px';
  // Only the lenses this craft supports are offered. Adverbs, passive voice and filter words
  // are prose tools; verse breaks those rules deliberately, so they're absent there rather
  // than present and misleading.
  const row = (key, label, colour, extra = '') => c.lenses.includes(key)
    ? `<label class="flex justify-between items-center py-1 px-0" style="${extra};"><span class="${colour}">${label}</span><input type="checkbox" data-pl="${key}" ${l[key] ? 'checked' : ''} /></label>`
    : '';
  const prose = [row('adverbs', 'Adverbs', 'gold'), row('passive', 'Passive Voice', 'pink'), row('filterWords', 'Filter Words', 'cyan'), row('echoWords', 'Echo Words', 'violet'), row('watchWords', 'My Words', 'green')].join('');
  pop.innerHTML = `
      <div class="label-xs mb-2">${c.reflow ? 'Prose Lenses' : 'Lenses'} (180ms Debounced)</div>
      ${prose}
      ${row('wikiLinks', 'Wiki-Links', 'cyan', 'border-top:1px solid var(--border);margin-top:4px;padding-top:6px;')}
      ${c.reflow ? '' : `<label class="flex justify-between items-center py-1 px-0 border-t mt-1" style="padding-top:6px;"><span class="violet">Rhyme &amp; Syllables</span><input type="checkbox" id="pl-verse" ${S.state.meta.settings.verseHelp !== false ? 'checked' : ''} /></label>
      <div class="muted fs-xs border-t mt-2 pt-2">Prose lenses are off for ${esc(c.label.toLowerCase())} — verse breaks those rules on purpose.</div>`}`;
  pop.classList.remove('hidden');
  const vh = pop.querySelector('#pl-verse');
  if (vh) vh.onchange = () => { S.state.meta.settings.verseHelp = vh.checked; markMeta(); renderWorkspace(); };
  pop.querySelectorAll('[data-pl]').forEach(chk => chk.onchange = () => {
    S.state.meta.settings.lenses[chk.dataset.pl] = chk.checked; markMeta(); renderWorkspace(); if (S.activeInspTab === 'insights') renderInspector();
  });
}

export function openBeatModal() {
  // Only the structures that suit this project's craft: story beats for prose, verse forms
  // for poetry, song shapes for lyrics.
  const craft = craftOf(S.state.meta.projectType).id;
  // The writer's own beat sheets for this kind of project come first.
  const mine = libraryItems(S.state.meta, 'beatSheets').filter(b => b.craft === craft).map(b => ({ ...b, mine: true }));
  const TPLS = [...mine, ...templatesFor(craft)];
  if (!TPLS.length) { toast('No structures for this project type yet'); return; }
  let sel = TPLS[0].id;
  const draw = () => {
    const tpl = TPLS.find(t => t.id === sel) || TPLS[0];
    openModal(`<div class="modal-head"><strong>Story Beat Templates</strong><button data-close-modal class="btn">✕</button></div>
        <div class="flex gap-1 wrap border-b py-3 px-4">${TPLS.map(t => `<button class="btn ${t.id === sel ? 'btn-cyan' : 'btn-surface'}" data-bt="${esc(t.id)}">${t.mine ? '<span class="gold">★</span> ' : ''}${esc(t.name)}</button>`).join('')}
          <button class="btn btn-surface" id="bt-own">+ Your own…</button></div>
        <div class="modal-body">${tpl.beats.map((b, i) => `<div class="card flex justify-between items-center gap-2 py-2 px-3 bg-0"><div><strong class="gold">${i + 1}. ${esc(b.name)}</strong><div class="muted fs-sm">${esc(b.prompt)}</div></div><button class="btn btn-surface shrink-0" data-pin-beat="${esc(b.name)}">Pin to Scene</button></div>`).join('')}</div>
        <div class="modal-foot"><button id="bt-scaffold" class="btn btn-pink">Scaffold All into Manuscript</button></div>`);
    $('modal-bg').querySelectorAll('[data-bt]').forEach(b => b.onclick = () => { sel = b.dataset.bt; draw(); });
    $('bt-own').onclick = () => openCustomize('templates');
    $('modal-bg').querySelectorAll('[data-pin-beat]').forEach(b => b.onclick = () => {
      const d = getActiveDoc(); if (d) { d.beatLabel = b.dataset.pinBeat; markDoc(d.id); renderInspector(); closeModal(); toast(`Pinned "${d.beatLabel}"`); }
    });
    $('bt-scaffold').onclick = () => {
      const fid = uid('folder'), now = new Date().toISOString();
      const created = [{ id: fid, title: tpl.name, category: 'manuscript', type: 'folder', parentId: null, order: S.state.documents.length, content: '', synopsis: tpl.desc, status: firstStatus(S.state.meta), pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {}, updatedAt: now }];
      tpl.beats.forEach((b, i) => {
        created.push({ id: uid('scene'), title: `${i + 1}. ${b.name}`, category: 'manuscript', type: 'scene', parentId: fid, order: i, content: '', synopsis: b.prompt, status: firstStatus(S.state.meta), pov: '', storyDate: '', beatLabel: b.name, tags: [], comments: [], plotNotes: {}, updatedAt: now });
      });
      const ids = new Set(created.map(d => d.id));
      const add = () => { created.forEach(d => { S.state.documents.push(d); markDoc(d.id); }); refreshAll(); };
      add();
      // Scaffolding drops a whole chapter of scenes in at once; undo takes them all back.
      UndoStack.push({
        label: `scaffold ${tpl.name}`,
        undo: () => {
          ids.forEach(id => delta.deletedDocIds.add(id));
          S.state.documents = S.state.documents.filter(d => !ids.has(d.id));
          scheduleSave(); refreshAll();
        },
        redo: add
      });
      closeModal(); toast(`Scaffolded ${tpl.beats.length} scenes`);
    };
  };
  draw();
}

export function openCommentModal() {
  const doc = getActiveDoc(), ta = $('mirror-textarea');
  if (!doc) return;
  let quote = doc.title, at = null;
  if (ta && ta.selectionEnd > ta.selectionStart) { quote = ta.value.slice(ta.selectionStart, ta.selectionEnd).slice(0, 120); at = ta.selectionStart; }
  openModal(`<div class="modal-head"><strong>Add Margin Comment</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body"><div class="card muted italic p-2">“${esc(quote)}”</div><textarea id="cmt-in" class="textarea" rows="3" placeholder="Revision note (excluded from exports)…"></textarea></div>
      <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="cmt-save" class="btn btn-pink">Save</button></div>`);
  $('cmt-save').onclick = () => {
    const note = $('cmt-in').value.trim(); if (!note) return;
    doc.comments = doc.comments || [];
    doc.comments.unshift({ id: uid('c'), quote, note, createdAt: new Date().toISOString(), resolved: false, ...(at != null ? { at } : {}) });
    markDoc(doc.id); closeModal(); S.activeInspTab = 'notes'; renderInspector();
  };
  $('cmt-in').focus();
}

// Add a plotline, or edit one when an id is given. Deleting removes the plotline's beats
// from every scene too, so it is undoable: the beats come back with it.
const PLOT_COLOURS = [['#00f0ff', 'Miami Cyan'], ['#ff4d9d', 'Flamingo Pink'], ['#ffb84d', 'Sunset Gold'], ['#b78cff', 'Neon Violet'], ['#3be8b0', 'Palm Green']];
export function openPlotlineModal(plId = null) {
  const pl = plId ? S.state.meta.plotlines.find(x => x.id === plId) : null;
  if (plId && !pl) return;
  const colours = pl && !PLOT_COLOURS.some(([v]) => v === pl.color) ? [[pl.color, 'Current colour'], ...PLOT_COLOURS] : PLOT_COLOURS;
  const beats = pl ? S.state.documents.filter(d => (d.plotNotes?.[pl.id] || '').trim()).length : 0;
  openModal(`<div class="modal-head"><strong>${pl ? 'Edit Plotline' : 'Add Plotline'}</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body"><input id="pl-in" class="input" value="${esc(pl?.name || '')}" placeholder="Plotline name (e.g., Romance, Conspiracy)…" /><select id="pl-col" class="select">${colours.map(([v, n]) => `<option value="${v}" ${(pl ? pl.color : PLOT_COLOURS[0][0]) === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
      ${pl ? `<div class="muted fs-sm">${beats ? `${beats} scene${beats === 1 ? ' has a beat' : 's have beats'} on this plotline.` : 'No scene has a beat on this plotline yet.'}</div>` : ''}</div>
      <div class="modal-foot">${pl ? '<button id="pl-del" class="btn danger mr-auto">Delete Plotline</button>' : ''}<button data-close-modal class="btn btn-surface">Cancel</button><button id="pl-save" class="btn btn-pink">${pl ? 'Save' : 'Add'}</button></div>`);
  $('pl-save').onclick = () => {
    const name = $('pl-in').value.trim(); if (!name) { $('pl-in').focus(); return; }
    if (pl) { pl.name = name; pl.color = $('pl-col').value; }
    else S.state.meta.plotlines.push({ id: uid('pl'), name, color: $('pl-col').value });
    markMeta(); closeModal(); renderWorkspace();
  };
  if (pl) $('pl-del').onclick = () => {
    const idx = S.state.meta.plotlines.indexOf(pl);
    const notes = S.state.documents.filter(d => d.plotNotes && pl.id in d.plotNotes).map(d => [d.id, d.plotNotes[pl.id]]);
    const remove = () => {
      S.state.meta.plotlines = S.state.meta.plotlines.filter(x => x.id !== pl.id);
      notes.forEach(([id]) => { const d = getDoc(id); if (d?.plotNotes) { delete d.plotNotes[pl.id]; markDoc(id); } });
      markMeta(); renderWorkspace();
    };
    const restore = () => {
      S.state.meta.plotlines.splice(Math.min(idx, S.state.meta.plotlines.length), 0, pl);
      notes.forEach(([id, v]) => { const d = getDoc(id); if (d) { d.plotNotes = d.plotNotes || {}; d.plotNotes[pl.id] = v; markDoc(id); } });
      markMeta(); renderWorkspace();
    };
    closeModal(); remove();
    UndoStack.push({ label: `delete plotline "${pl.name}"`, undo: restore, redo: remove });
    toast(`Deleted plotline "${pl.name}"`, 'Undo', () => UndoStack.undo());
  };
  $('pl-in').focus();
}

export function openEdgeModal(fromId, toId) {
  openModal(`<div class="modal-head"><strong>Connect Entities</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body"><div class="cyan">${esc(getDoc(fromId)?.title)} ↔ ${esc(getDoc(toId)?.title)}</div><input id="edg-lbl" class="input" placeholder="Relationship (e.g., Rival, Secret Ally)…" /><select id="edg-col" class="select"><option value="#00f0ff">Cyan (Ally)</option><option value="#ff4d9d">Flamingo Pink (Rival)</option><option value="#ffb84d">Gold (Secret)</option></select></div>
      <div class="modal-foot"><button id="edg-save" class="btn btn-pink">Connect</button></div>`);
  $('edg-save').onclick = () => {
    S.state.meta.edges.push({ id: uid('edge'), fromId, toId, label: $('edg-lbl').value.trim() || 'Connected', color: $('edg-col').value });
    markMeta(); closeModal(); renderWorkspace();
  };
  $('edg-lbl').focus();
}

// Create a smart collection, or edit one when an id is given. A collection is a saved
// filter; it holds no scenes of its own, so deleting one loses nothing but the filter.
export function openCollectionModal(colId = null) {
  const col = colId ? S.state.meta.smartCollections.find(c => c.id === colId) : null;
  if (colId && !col) return;
  const statuses = statusNames(S.state.meta), labels = labelsOf(S.state.meta);
  const fields = customFieldsOf(S.state.meta).filter(f => f.scope !== 'notes');
  // Collections filter manuscript scenes, so only tags used on scenes are offered; a tag on
  // a character or research note could never match.
  const sceneTags = new Set(getManuscriptScenes().flatMap(d => (d.tags || []).map(t => t.toLowerCase())));
  const tags = getAllTags().filter(t => sceneTags.has(t.toLowerCase()));
  // A tag the collection uses but no scene carries any more still shows, so it can be removed.
  (col?.tags || []).forEach(t => { if (!tags.some(x => x.toLowerCase() === t.toLowerCase())) tags.push(t); });
  const chosen = new Set((col?.tags || []).map(t => t.toLowerCase()));
  const usesPov = craftOf(S.state.meta.projectType).fields.includes('pov');
  const noun = craftOf(S.state.meta.projectType).docPlural.toLowerCase();
  openModal(`<div class="modal-head"><strong>${col ? 'Edit Smart Collection' : 'New Smart Collection'}</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body">
        <input id="sc-name" class="input" value="${esc(col?.name || '')}" placeholder="Collection name…" />
        <select id="sc-st" class="select"><option value="">Any Status</option>${statuses.map(st => `<option ${col?.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select>
        ${labels.length ? `<select id="sc-label" class="select"><option value="">Any Label</option>${labels.map(l => `<option value="${esc(l.id)}" ${col?.label === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''}
        ${fields.length ? `<div class="grid-2"><select id="sc-field" class="select"><option value="">Any field</option>${fields.map(f => `<option value="${esc(f.id)}" ${col?.fieldId === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select><span id="sc-fv-wrap"></span></div>` : ''}
        ${usesPov || col?.pov ? `<input id="sc-pov" class="input" value="${esc(col?.pov || '')}" placeholder="POV filter (optional)…" />` : ''}
        <div><div class="label-xs mb-2">Tags <span class="muted normal-case">· ${noun} must have every tag picked</span></div>
          ${tags.length ? `<div class="flex wrap gap-1">${tags.map(t => `<button type="button" class="pill tag-choice ${chosen.has(t.toLowerCase()) ? 'on' : ''}" data-sc-tag="${esc(t)}" aria-pressed="${chosen.has(t.toLowerCase())}">${esc(t)}</button>`).join('')}</div>` : `<div class="muted fs-sm">No tags yet. Add them to ${noun} in the Inspector's Details tab.</div>`}
        </div>
        <label class="flex items-center gap-2"><input id="sc-tk" type="checkbox" ${col?.hasTkOnly ? 'checked' : ''} /> Only ${noun} containing [TK]</label>
        <div id="sc-count" class="mono muted fs-sm"></div>
      </div>
      <div class="modal-foot">${col ? '<button id="sc-del" class="btn danger mr-auto">Delete Collection</button>' : ''}<button data-close-modal class="btn btn-surface">Cancel</button><button id="sc-save" class="btn btn-pink">${col ? 'Save' : 'Create'}</button></div>`);
  const read = () => ({
    name: $('sc-name').value.trim(), status: $('sc-st').value,
    pov: $('sc-pov') ? $('sc-pov').value.trim() : '', hasTkOnly: $('sc-tk').checked,
    label: $('sc-label')?.value || undefined,
    fieldId: $('sc-field')?.value && $('sc-fv')?.value.trim() ? $('sc-field').value : undefined,
    fieldValue: $('sc-field')?.value && $('sc-fv')?.value.trim() ? $('sc-fv').value.trim() : undefined,
    tags: tags.filter(t => chosen.has(t.toLowerCase()))
  });
  const count = () => {
    const n = getCollectionDocs(read()).length;
    $('sc-count').textContent = `Matches ${n} ${n === 1 ? craftOf(S.state.meta.projectType).docNoun.toLowerCase() : noun} right now`;
  };
  $('modal-bg').querySelectorAll('[data-sc-tag]').forEach(b => b.onclick = () => {
    const k = b.dataset.scTag.toLowerCase();
    if (chosen.has(k)) chosen.delete(k); else chosen.add(k);
    b.classList.toggle('on', chosen.has(k)); b.setAttribute('aria-pressed', String(chosen.has(k)));
    count();
  });
  ['sc-st', 'sc-tk'].forEach(id => { $(id).onchange = count; });
  if ($('sc-label')) $('sc-label').onchange = count;
  // The value box matches the field: a list of its choices, or free text.
  const drawFieldValue = () => {
    const f = fields.find(x => x.id === $('sc-field').value), keep = col?.fieldId === f?.id ? col?.fieldValue || '' : '';
    $('sc-fv-wrap').innerHTML = !f ? '' : f.type === 'choice'
      ? `<select id="sc-fv" class="select"><option value="">Any</option>${f.options.map(o => `<option ${keep === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input id="sc-fv" class="input" value="${esc(keep)}" placeholder="Contains…" />`;
    if ($('sc-fv')) $('sc-fv').oninput = $('sc-fv').onchange = count;
    count();
  };
  if ($('sc-field')) { $('sc-field').onchange = drawFieldValue; drawFieldValue(); }
  if ($('sc-pov')) $('sc-pov').oninput = count;
  $('sc-save').onclick = () => {
    const v = read(); if (!v.name) { $('sc-name').focus(); return; }
    if (col) Object.assign(col, v);
    else S.state.meta.smartCollections.push({ id: uid('sc'), ...v });
    markMeta(); closeModal(); renderTome();
    if (col && S.state.meta.activeCollectionId === col.id) renderWorkspace();
  };
  if (col) $('sc-del').onclick = () => {
    const idx = S.state.meta.smartCollections.indexOf(col), wasActive = S.state.meta.activeCollectionId === col.id;
    const remove = () => {
      S.state.meta.smartCollections = S.state.meta.smartCollections.filter(c => c.id !== col.id);
      if (S.state.meta.activeCollectionId === col.id) S.state.meta.activeCollectionId = null;
      markMeta(); renderTome(); renderWorkspace();
    };
    const restore = () => {
      S.state.meta.smartCollections.splice(Math.min(idx, S.state.meta.smartCollections.length), 0, col);
      if (wasActive) S.state.meta.activeCollectionId = col.id;
      markMeta(); renderTome(); renderWorkspace();
    };
    closeModal(); remove();
    UndoStack.push({ label: `delete collection "${col.name}"`, undo: restore, redo: remove });
    toast(`Deleted collection "${col.name}"`, 'Undo', () => UndoStack.undo());
  };
  count();
  $('sc-name').focus();
}
