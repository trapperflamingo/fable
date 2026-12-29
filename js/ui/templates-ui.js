// The writer's own templates (Customize › Templates holds the list):
//   • Scene templates: a document saved with its title, synopsis, starting text, tags and
//     beat, to start new documents from. They can be scenes or notes in any Tome section.
//   • Project templates: a whole project's shape (structure, sections, statuses, fields,
//     settings, and optionally its text) to start new projects from.
// Beat sheets are edited in the panel and offered alongside the built-in structures.
import { craftOf } from '../core/craft.js';
import { sectionOf, sectionsOf } from '../core/customize.js';
import { $, toast } from '../core/dom.js';
import { PROJECT_TEMPLATE_MAX_CHARS, addLibraryItem, cleanProjectTemplate, libraryInDatabase, libraryItems, prefs, saveLibrary, savePrefs } from '../core/prefs.js';
import { sanitizeProject } from '../core/sanitize.js';
import { S, getActiveDoc, getManuscriptOutline, markMeta } from '../core/state.js';
import { esc, uid } from '../core/utils.js';
import { createDoc } from './actions.js';
import { closeModal, openModal } from './modal.js';

const homeChoice = (name, checked = 'all') => `<div class="seg" role="radiogroup" aria-label="Keep it for">
    <button class="seg-btn${checked === 'all' ? ' active' : ''}" role="radio" aria-checked="${checked === 'all'}" data-home="all">All my projects</button>
    <button class="seg-btn${checked === 'project' ? ' active' : ''}" role="radio" aria-checked="${checked === 'project'}" data-home="project">Just this project</button>
  </div>`;
function bindHome(root, onPick) {
  root.querySelectorAll('[data-home]').forEach(b => b.onclick = () => {
    root.querySelectorAll('[data-home]').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-checked', String(x === b)); });
    onPick(b.dataset.home);
  });
}

/* ---------- Scene templates ---------- */
export function openSaveTemplateModal(docId) {
  const doc = docId ? S.state.documents.find(d => d.id === docId) : getActiveDoc();
  if (!doc || doc.type === 'folder') { toast('Open a document to save it as a template'); return; }
  let home = 'all';
  const sec = sectionOf(S.state.meta, doc.category);
  openModal(`<div class="modal-head"><strong>Save as Template</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">
      <label class="flex flex-col gap-1"><span class="label-xs">Template name</span><input id="tpl-name" class="input" maxlength="60" value="${esc(doc.title)}" /></label>
      <label class="flex items-center gap-2"><input id="tpl-text" type="checkbox" ${doc.content.trim() ? 'checked' : ''} /> Keep its text as the starting text${doc.content.length > 20000 ? ' (the first 20,000 characters)' : ''}</label>
      <div class="flex flex-col gap-1"><span class="label-xs">Keep it for</span>${homeChoice('home')}</div>
      <div class="cz-hint">New ${esc((sec?.item || 'document').toLowerCase())}s made from it get its title, synopsis${doc.beatLabel ? ', story beat' : ''} and tags${doc.tags.length ? ` (${doc.tags.map(esc).join(', ')})` : ''}.</div>
    </div>
    <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="tpl-save" class="btn btn-pink">Save Template</button></div>`);
  bindHome($('modal-bg'), (h) => { home = h; });
  $('tpl-save').onclick = () => {
    const name = $('tpl-name').value.trim(); if (!name) { $('tpl-name').focus(); return; }
    const res = addLibraryItem(S.state.meta, 'sceneTemplates', {
      name, category: doc.category, title: doc.title, synopsis: doc.synopsis,
      content: $('tpl-text').checked ? doc.content : '', beatLabel: doc.beatLabel, tags: doc.tags
    }, home);
    if (!res) { toast('That template couldn’t be saved'); return; }
    if (home === 'project') markMeta();
    closeModal();
    toast(res.saved ? `Saved template “${res.item.name}”` : 'Couldn’t save: this device’s storage is full');
  };
  $('tpl-name').focus(); $('tpl-name').select();
}

// Templates whose section no longer exists in this project make documents in Research,
// the same place a deleted section's notes go.
export function newFromTemplate(t) {
  const known = new Set(sectionsOf(S.state.meta).map(s => s.key));
  const cat = known.has(t.category) ? t.category : 'research';
  return createDoc(cat, 'scene', { title: t.title || t.name, content: t.content, synopsis: t.synopsis, beatLabel: t.beatLabel, tags: t.tags });
}

export function openNewFromTemplateModal() {
  const items = libraryItems(S.state.meta, 'sceneTemplates');
  const where = (t) => sectionOf(S.state.meta, t.category)?.label || 'Research';
  openModal(`<div class="modal-head"><strong>New from Template</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">${items.length ? `<div class="flex flex-col gap-2">${items.map(t => `<button class="card tpl-pick text-left" data-tpl="${esc(t.id)}">
        <span class="flex justify-between gap-2"><strong>${esc(t.name)}</strong><span class="label-xs">${esc(where(t))}${t.home === 'project' ? ' · this project' : ''}</span></span>
        ${t.synopsis ? `<span class="muted fs-sm">${esc(t.synopsis.slice(0, 160))}</span>` : ''}
        ${t.content ? `<span class="muted fs-sm mono">${esc(t.content.slice(0, 90).replace(/\s+/g, ' '))}…</span>` : ''}
      </button>`).join('')}</div>`
      : '<div class="muted">No templates yet. Open a scene or note and choose “Save as template” from the command palette (⌘K), or from Customize › Templates.</div>'}</div>`);
  $('modal-bg').querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => {
    const t = items.find(x => x.id === b.dataset.tpl); if (!t) return;
    closeModal(); newFromTemplate(t); toast(`New from “${t.name}”`);
  });
}

/* ---------- Beat sheets ---------- */
// "Name — prompt" per line; a plain line is a beat with no prompt.
export function parseBeats(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.+?)\s+[—–-]{1,2}\s+(.+)$/);
    return m ? { name: m[1].trim(), prompt: m[2].trim() } : { name: l, prompt: '' };
  });
}
export const beatsToText = (beats) => beats.map(b => (b.prompt ? `${b.name} — ${b.prompt}` : b.name)).join('\n');
// The manuscript's own shape as a beat sheet: one beat per scene, its synopsis the prompt.
export function beatsFromOutline() {
  return getManuscriptOutline().filter(it => it.type !== 'folder').map(it => ({ name: it.doc.title.replace(/^\d+\.\s*/, '').slice(0, 80), prompt: (it.doc.synopsis || '').slice(0, 600) })).slice(0, 60);
}

/* ---------- Project templates ---------- */
const DROP_META = ['id', 'sessions', 'typeChanges', 'inbox', 'updatedAt', 'activeCollectionId', 'secondaryDocId'];
// Returns { ok, template } or { ok: false, error }.
export async function saveProjectTemplate({ name, desc = '', withText = false, withNotes = true }) {
  const st = S.state, meta = JSON.parse(JSON.stringify(st.meta));
  DROP_META.forEach(k => delete meta[k]);
  meta.title = 'Untitled Manuscript';
  if (meta.settings) { meta.settings.splitScreen = false; meta.settings.secondaryDocId = null; }
  const documents = st.documents.filter(d => !d.deleted).map(d => {
    const keep = d.category === 'manuscript' ? withText : withNotes;
    const out = { ...JSON.parse(JSON.stringify(d)), comments: [], content: keep ? d.content : '' };
    delete out.images; delete out.deleted; delete out.deletedAt;
    return out;
  });
  const data = { version: 2, meta, documents, snapshots: [], writingLog: {} };
  const t = cleanProjectTemplate({ name, desc, craft: st.meta.projectType, withText, docCount: documents.length, data });
  if (!t) return { ok: false, error: 'Give the template a name' };
  if (JSON.stringify(t).length > PROJECT_TEMPLATE_MAX_CHARS) {
    return { ok: false, error: withText ? 'This project is too long to keep with its text. Try it without the manuscript text.' : 'This project is too large to keep as a template.' };
  }
  prefs().library.projectTemplates.push(t);
  // Wait for the write, so "saved" is only said once it really is.
  const saved = libraryInDatabase() ? await saveLibrary() : savePrefs();
  if (!saved) { prefs().library.projectTemplates.pop(); savePrefs(); return { ok: false, error: 'This device’s storage is full, so the template couldn’t be kept.' }; }
  return { ok: true, template: t };
}

// A fresh project built from a template: new project id, no history, and the same
// project check every imported file goes through.
export function projectFromTemplate(t) {
  const now = new Date().toISOString();
  const data = JSON.parse(JSON.stringify(t.data));
  data.meta.id = uid('proj');
  data.meta.updatedAt = now;
  data.meta.sessions = []; data.meta.typeChanges = []; data.meta.inbox = [];
  data.documents.forEach(d => { d.updatedAt = now; });
  data.snapshots = []; data.writingLog = {};
  const first = getFirstScene(data.documents);
  if (first) data.meta.activeDocId = first.id;
  const res = sanitizeProject(data);
  return res.ok ? res.project : null;
}
function getFirstScene(docs) {
  return docs.filter(d => d.category === 'manuscript' && d.type !== 'folder').sort((a, b) => (a.order || 0) - (b.order || 0))[0] || docs[0];
}

export const craftLabel = (id) => craftOf(id).label;
