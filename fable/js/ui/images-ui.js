// Image gallery for character, location and research notes: the Inspector card, adding by
// button, drag-and-drop or paste, and a viewer for captions, download and deletion.
import { $, toast } from '../core/dom.js';
import { IMAGES_PER_NOTE, canHoldImages, dataUrlBytes, fmtImageBytes, prepareImage } from '../core/images.js';
import { getDoc, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, uid } from '../core/utils.js';
import { closeModal, openModal } from './modal.js';

let redraw = () => {};

export function imagesCardHtml(doc) {
  if (!canHoldImages(doc)) return '';
  const imgs = doc.images || [];
  const total = imgs.reduce((n, im) => n + dataUrlBytes(im.src), 0);
  return `<div class="card flex flex-col gap-2 img-card" id="img-card">
      <div class="flex justify-between items-center"><span class="label-xs cyan">Images</span>
        <span class="flex items-center gap-2"><span class="mono muted fs-xs">${imgs.length ? `${imgs.length} · ${fmtImageBytes(total)}` : ''}</span>
        <button id="img-add" class="btn btn-cyan btn-sm" ${imgs.length >= IMAGES_PER_NOTE ? 'disabled title="This note has the most images it can hold"' : ''}>+ Add</button></span></div>
      <input id="img-file" type="file" accept="image/*" multiple class="hidden" />
      ${imgs.length ? `<div class="img-grid">${imgs.map((im, i) =>
        `<button class="img-thumb" data-img-open="${i}" title="${esc(im.caption || im.name || 'Image')}"><img src="${im.src}"
        alt="${esc(im.caption || im.name || '')}" loading="lazy" decoding="async" /></button>`).join('')}</div>`
      : '<div class="img-drop muted fs-sm">Drop images here, paste one into the note, or use + Add.</div>'}
      <div id="img-status" class="muted fs-xs hidden" aria-live="polite"></div>
    </div>`;
}

// Wires the card for `doc`; `rerender` redraws the Inspector after a change.
export function bindImagesCard(doc, rerender) {
  const card = $('img-card'); if (!card) return;
  redraw = rerender;
  const input = $('img-file');
  $('img-add').onclick = () => input.click();
  input.onchange = () => { void addImages(doc.id, [...input.files]); input.value = ''; };
  card.querySelectorAll('[data-img-open]').forEach(b => b.onclick = () => openImageViewer(doc.id, +b.dataset.imgOpen));
  card.ondragover = (e) => { if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); card.classList.add('is-drop'); } };
  card.ondragleave = () => card.classList.remove('is-drop');
  card.ondrop = (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    card.classList.remove('is-drop');
    if (!files.length) return;
    e.preventDefault(); void addImages(doc.id, files);
  };
}

// Pasting an image into a note's text adds it to the note's images instead. Text pastes
// are untouched.
export function handleImagePaste(e, doc) {
  if (!canHoldImages(doc)) return;
  const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file' && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
  if (!files.length || e.clipboardData.getData('text/plain')) return;
  e.preventDefault();
  void addImages(doc.id, files);
}

function status(msg) {
  const el = $('img-status'); if (!el) return;
  el.textContent = msg || ''; el.classList.toggle('hidden', !msg);
}

export async function addImages(docId, files) {
  const doc = getDoc(docId);
  if (!canHoldImages(doc) || !files.length) return 0;
  const room = IMAGES_PER_NOTE - (doc.images || []).length;
  if (room <= 0) { toast(`A note can hold ${IMAGES_PER_NOTE} images`); return 0; }
  const take = files.slice(0, room), added = [];
  for (let i = 0; i < take.length; i++) {
    status(`Adding ${i + 1} of ${take.length}…`);
    try {
      const p = await prepareImage(take[i]);
      added.push({ id: uid('img'), src: p.src, w: p.w, h: p.h, caption: '', name: p.name });
    } catch (err) { toast(err.message || 'That image couldn’t be added'); }
  }
  status('');
  if (!added.length) return 0;
  const ids = new Set(added.map(a => a.id));
  const put = () => { const d = getDoc(docId); if (d) { d.images = [...(d.images || []).filter(x => !ids.has(x.id)), ...added]; markDoc(docId); redraw(); } };
  const remove = () => { const d = getDoc(docId); if (d) { d.images = (d.images || []).filter(x => !ids.has(x.id)); if (!d.images.length) delete d.images; markDoc(docId); redraw(); } };
  put();
  UndoStack.push({ label: `add ${added.length === 1 ? 'image' : `${added.length} images`}`, undo: remove, redo: put });
  if (files.length > room) toast(`Added ${added.length}; a note holds at most ${IMAGES_PER_NOTE} images`);
  return added.length;
}

export function openImageViewer(docId, index) {
  const doc = getDoc(docId), imgs = doc?.images || [];
  if (!imgs.length) return;
  let i = Math.max(0, Math.min(imgs.length - 1, index));
  const draw = () => {
    const im = doc.images[i];
    openModal(`<div class="modal-head"><strong class="truncate">${esc(doc.title)} · ${i + 1} of ${doc.images.length}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body img-viewer">
        <div class="img-stage">
          ${doc.images.length > 1 ? '<button class="img-nav prev" id="iv-prev" aria-label="Previous image">‹</button>' : ''}
          <img src="${im.src}" alt="${esc(im.caption || im.name || '')}" />
          ${doc.images.length > 1 ? '<button class="img-nav next" id="iv-next" aria-label="Next image">›</button>' : ''}
        </div>
        <input id="iv-cap" class="input" maxlength="500" value="${esc(im.caption || '')}" placeholder="Caption — where it's from, why it matters…" />
        <div class="muted fs-xs mono">${im.w}×${im.h} · ${fmtImageBytes(dataUrlBytes(im.src))}${im.name ? ` · ${esc(im.name)}` : ''}</div>
      </div>
      <div class="modal-foot"><button id="iv-del" class="btn danger mr-auto">Delete Image</button><a id="iv-dl" class="btn btn-surface"
        href="${im.src}" download="${esc((im.name || doc.title || 'image').replace(/[^\w .-]+/g, '').trim()
        || 'image')}.${im.src.startsWith('data:image/png') ? 'png' : 'jpg'}">Download</a><button data-close-modal
        class="btn btn-cyan">Done</button></div>`, { large: true, onClose: () => {
        document.removeEventListener('keydown', keys);
        redraw();
      } });
    $('iv-cap').oninput = (e) => { im.caption = e.target.value; markDoc(docId); };
    if ($('iv-prev')) $('iv-prev').onclick = () => { i = (i - 1 + doc.images.length) % doc.images.length; draw(); };
    if ($('iv-next')) $('iv-next').onclick = () => { i = (i + 1) % doc.images.length; draw(); };
    $('iv-del').onclick = () => {
      const removed = doc.images[i], at = i;
      const del = () => { const d = getDoc(docId); if (!d) return; d.images = (d.images || []).filter(x => x.id !== removed.id); if (!d.images.length) delete d.images; markDoc(docId); redraw(); };
      const back = () => { const d = getDoc(docId); if (!d) return; d.images = d.images || []; d.images.splice(Math.min(at, d.images.length), 0, removed); markDoc(docId); redraw(); };
      closeModal(); del();
      UndoStack.push({ label: 'delete image', undo: back, redo: del });
      toast('Image deleted', 'Undo', () => UndoStack.undo());
    };
  };
  // Arrow keys browse while the viewer is open, except when typing a caption.
  const keys = (e) => {
    if (document.getElementById('modal-bg')?.classList.contains('hidden')) { document.removeEventListener('keydown', keys); return; }
    if (e.target?.id === 'iv-cap' || doc.images.length < 2) return;
    if (e.key === 'ArrowLeft') { i = (i - 1 + doc.images.length) % doc.images.length; draw(); }
    else if (e.key === 'ArrowRight') { i = (i + 1) % doc.images.length; draw(); }
  };
  document.addEventListener('keydown', keys);
  draw();
}

