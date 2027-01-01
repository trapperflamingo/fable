// Import Writing: shows how a Word, Markdown or text file would become chapters and scenes (or
// poems, or songs), lets the writer put it right, and adds nothing until they say so.
import { createProject } from '../core/calls.js';
import { CRAFTS, craftOf } from '../core/craft.js';
import { $, announce, toast } from '../core/dom.js';
import { newDoc } from '../core/documents.js';
import { createBlankProject, isUntouched } from '../core/project-factory.js';
import { logged } from '../core/problems.js';
import { nameOf, readWriting } from '../core/prose-files.js';
import { split, survey } from '../core/prose-split.js';
import { S } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { applyImport } from '../features/script-export.js';
import { closeModal, openModal } from './modal.js';

const KINDS = ['novel', 'poetry', 'songwriting'];
const MOST_FILES = 200;
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export async function openImportWriting(list) {
  const files = [...list].sort((a, b) => byName.compare(a.name, b.name)), open = craftOf(S.state.meta.projectType);
  if (files.length > MOST_FILES) { toast(`Choose up to ${MOST_FILES} files at a time`); return; }
  // Into the open project is offered unless it's a script, or the blank one Fable starts with.
  const canAdd = !open.script && !isUntouched(S.state);
  let kind = KINDS.includes(open.id) && canAdd ? open.id : 'novel', into = 'new', read = [], found = null, choice = null, pieces = [];
  let title = '', author = '';
  const joined = new Set(), renamed = new Map(), verse = () => !craftOf(kind).reflow;

  async function load() {
    const out = [], bad = [];
    for (const f of files) {
      try { out.push({ name: nameOf(f.name), ...await readWriting(f, { verse: verse() }) }); }
      catch (err) { if (!err.said) logged('couldn’t read a file to import')(err); bad.push(`${f.name}: ${err.said ? err.message : 'Fable couldn’t read it.'}`); }
    }
    return { out, bad };
  }
  function look() { found = survey(read, verse()); choice = { ...found.choice }; joined.clear(); renamed.clear(); }
  const cut = () => {
    pieces = split(found, choice, { verse: verse(), joined, noun: craftOf(kind).docNoun, opening: verse() ? title || files.length === 1 && nameOf(files[0].name) || 'Untitled' : 'Opening' });
  };
  const nameFor = (p) => (renamed.get(p.key) ?? p.title).trim() || p.title;
  const names = () => { const c = craftOf(kind); return { one: c.docNoun.toLowerCase(), many: c.docPlural.toLowerCase(), folder: c.folderNoun.toLowerCase(), folders: c.folderPlural.toLowerCase() }; };

  const first = await load(); read = first.out;
  if (!read.some(f => f.blocks.some(b => b.kind === 'para' || b.kind === 'head'))) { toast(first.bad[0] || 'There’s no writing in that file'); return; }
  const missed = first.bad, left = {};
  read.forEach(f => Object.entries(f.left).forEach(([k, n]) => { left[k] = (left[k] || 0) + n; }));
  look(); title = found.title || (read.length === 1 ? read[0].name : ''); author = read.find(f => f.author)?.author || '';

  const shownLeft = () => [left.pictures && plural(left.pictures, 'picture or text box', 'pictures or text boxes'), left.footnotes && plural(left.footnotes, 'footnote', 'footnotes'),
    left.comments && plural(left.comments, 'comment', 'comments')].filter(Boolean);
  const levelName = (l) => (l.level === 0 ? 'Each file' : `Heading ${l.level}`);

  function draw() {
    const c = craftOf(kind), n = names(), gone = shownLeft(), v = verse();
    openModal(`<div class="modal-head"><strong>Import Writing</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="imp-form">
          <div><label class="label-xs mb-1" for="iw-into">Import into</label><select id="iw-into" class="select"><option value="new">A new project</option>
            ${canAdd ? `<option value="open" ${into === 'open' ? 'selected' : ''}>${esc(S.state.meta.title || 'The open project')}</option>` : ''}</select></div>
          <div><label class="label-xs mb-1" for="iw-kind">Kind of writing</label><select id="iw-kind" class="select" ${into === 'open' ? 'disabled' : ''}>
            ${KINDS.map(k => `<option value="${k}" ${k === kind ? 'selected' : ''}>${esc(CRAFTS[k].label)}</option>`).join('')}</select></div>
          ${into === 'new' ? `<div><label class="label-xs mb-1" for="iw-title">Title</label><input id="iw-title" class="input" maxlength="200" value="${esc(title)}" /></div>
          <div><label class="label-xs mb-1" for="iw-author">Author</label><input id="iw-author" class="input" maxlength="200" value="${esc(author)}" /></div>` : ''}
        </div>
        <div class="imp-rules">
          ${found.levels.length ? `<div><label class="label-xs mb-1" for="iw-level">A new ${v ? n.one : n.folder} starts at</label><select id="iw-level" class="select">
            ${found.levels.map(l => `<option value="${l.level}" ${l.level === choice.level ? 'selected' : ''}>${levelName(l)} (${l.count}): ${esc(l.example.slice(0, 50))}</option>`).join('')}
            <option value="" ${choice.level === null ? 'selected' : ''}>Nothing: keep it together</option></select></div>` : ''}
          ${v ? '' : `<fieldset><legend class="label-xs mb-1">A new ${n.one} starts at</legend>
            ${found.levels.some(l => l.level > (choice.level ?? 9)) || found.levels.length && choice.level === null
              ? `<label><input type="checkbox" id="iw-smaller" ${choice.smaller ? 'checked' : ''} /> Smaller headings</label>` : ''}
            ${found.breaks ? `<label><input type="checkbox" id="iw-breaks" ${choice.breaks ? 'checked' : ''} /> Lines like * * * (${found.breaks})</label>` : ''}
            ${found.gaps ? `<label><input type="checkbox" id="iw-gaps" ${choice.gaps ? 'checked' : ''} /> Empty lines (${found.gaps})</label>` : ''}
            ${!found.breaks && !found.gaps && found.levels.length < 2 ? `<span class="muted fs-sm">No breaks found, so each ${n.folder} is one ${n.one}.</span>` : ''}</fieldset>`}
        </div>
        ${missed.length ? `<div class="danger fs-sm" role="alert">Not included: ${esc(missed.join(' '))}</div>` : ''}
        ${gone.length ? `<div class="muted fs-sm">Left out, because Fable has nowhere to put them: ${esc(gone.join(', '))}. Your original file isn’t changed.</div>` : ''}
        <div><div class="label-xs mb-1" id="iw-sum"></div><ul id="iw-list" class="imp-list" aria-labelledby="iw-sum"></ul></div>
      </div>
      <div class="modal-foot"><button data-close-modal class="btn">Cancel</button><button id="iw-go" class="btn btn-pink">Import</button></div>`, { large: true, onClose: stop });
    $('iw-into').onchange = (e) => { into = e.target.value; if (into === 'open' && kind !== open.id) { kind = open.id; void again(); } else { draw(); $('iw-into').focus(); } };
    $('iw-kind').onchange = (e) => { kind = e.target.value; void again(); };
    if ($('iw-title')) { $('iw-title').oninput = (e) => { title = e.target.value; }; $('iw-author').oninput = (e) => { author = e.target.value; }; }
    if ($('iw-level')) $('iw-level').onchange = (e) => { choice.level = e.target.value === '' ? null : +e.target.value; joined.clear(); draw(); $('iw-level').focus(); };
    [['iw-smaller', 'smaller'], ['iw-breaks', 'breaks'], ['iw-gaps', 'gaps']].forEach(([id, k]) => { if ($(id)) $(id).onchange = (e) => { choice[k] = e.target.checked; drawList(); }; });
    $('iw-go').onclick = () => { void go(c); };
    drawList();
  }
  // Poems and prose read a text file differently, so the files are read again.
  async function again() { read = (await load()).out; look(); draw(); $(into === 'open' ? 'iw-into' : 'iw-kind').focus(); }

  function drawList() {
    cut();
    const n = names(), pages = pieces.filter(p => p.kind === 'page'), folders = pieces.length - pages.length;
    $('iw-sum').textContent = [folders && plural(folders, n.folder, n.folders), plural(pages.length, n.one, n.many),
      plural(pages.reduce((t, p) => t + p.words, 0), 'word', 'words')].filter(Boolean).join(', ');
    $('iw-list').innerHTML = pieces.map((p, k) => `<li class="imp-row is-${p.kind}" style="--depth:${p.depth}" data-key="${p.key}">
        <input class="input" value="${esc(renamed.get(p.key) ?? p.title)}" maxlength="200" aria-label="Title of ${p.kind === 'page' ? n.one : n.folder} ${k + 1}" />
        <span class="muted fs-sm">${p.kind === 'page' ? `${p.words.toLocaleString()} w` : ''}</span>
        ${k && !p.key.endsWith('p') && p.key !== pieces.find(x => x.kind === 'page')?.key
          ? `<button class="btn" data-join="${p.key}" aria-label="Join “${esc(nameFor(p))}” to the one above"
          title="Not a new one: join it to the one above">Join ↑</button>` : '<span></span>'}</li>`).join('');
    $('iw-go').disabled = !pages.length;
  }
  draw();
  // The list is redrawn often, so its rows are listened to from the window.
  $('modal-bg').addEventListener('input', onInput); $('modal-bg').addEventListener('click', onClick);
  const still = () => !!$('iw-list') || (stop(), false);
  function stop() { $('modal-bg').removeEventListener('input', onInput); $('modal-bg').removeEventListener('click', onClick); }
  function onInput(e) { if (!still()) return; const row = e.target.closest('.imp-row'); if (row) renamed.set(row.dataset.key, e.target.value); }
  function onClick(e) {
    if (!still()) return;
    const b = e.target.closest('[data-join]'); if (!b) return;
    const at = pieces.findIndex(p => p.key === b.dataset.join);
    joined.add(b.dataset.join); const scroll = $('iw-list').scrollTop; drawList(); $('iw-list').scrollTop = scroll;
    ($('iw-list').children[Math.min(at, pieces.length) - 1]?.querySelector('input') || $('iw-level') || $('iw-go')).focus({ preventScroll: true });
    announce('Joined to the one above');
  }

  function asDocs(top) {
    const now = new Date().toISOString(), under = [], counts = new Map(), docs = [];
    pieces.forEach(p => {
      const parentId = p.depth ? under[p.depth - 1] : null, n = counts.get(parentId) ?? (parentId ? 0 : top); counts.set(parentId, n + 1);
      const folder = p.kind !== 'page', id = uid(folder ? 'folder' : 'scene') + docs.length.toString(36);
      if (folder) under[p.depth] = id;
      docs.push(newDoc({ id, title: nameFor(p).slice(0, 200), type: folder ? 'folder' : 'scene', parentId, order: n, content: p.text, updatedAt: now }));
    });
    return docs;
  }
  async function go() {
    $('iw-go').disabled = true;
    const pages = pieces.filter(p => p.kind === 'page').length, n = names(), said = `Imported ${plural(pages, n.one, n.many)}`;
    try {
      if (into === 'open') {
        const top = S.state.documents.filter(d => !d.deleted && d.category === 'manuscript' && !d.parentId).reduce((m, d) => Math.max(m, (d.order || 0) + 1), 0);
        applyImport({ docs: asDocs(top), meta: {} }, 'import writing'); closeModal();
        toast(said, 'Undo', () => UndoStack.undo());
      } else {
        const proj = createBlankProject(kind); proj.documents = asDocs(0);
        if (title.trim()) proj.meta.title = title.trim(); if (author.trim()) proj.meta.author = author.trim();
        proj.meta.activeDocId = proj.documents.find(d => d.type === 'scene').id;
        closeModal(); await createProject(proj);
        toast(`${said} as a new project`);
      }
      stop();
    } catch (err) { logged('couldn’t import writing')(err); toast('Fable couldn’t import that, so nothing was added'); }
  }
}
