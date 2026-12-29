// What to do when Fable is opened for a purpose rather than just opened:
//
//   ?action=idea         home-screen shortcut "New idea": opens the quick note
//   ?action=write        home-screen shortcut "Continue writing": the editor, cursor at the end
//   ?action=note         home-screen shortcut "Loose note": Home, with the cursor in a new note
//   ?action=open         straight to the last project; stays in the address, so it can be a bookmark
//   ?action=shared&id=…  something shared into Fable from another app (Android)
//
// Shared content arrives through the service worker, which can't reach the project
// itself. It sets the content aside in cache storage under SHARE_CACHE and opens Fable
// with its id. Text and links become an idea in the Idea Inbox; images go through the same
// resizing and checks as any other image, into a new research note. Shared content is
// treated as untrusted input throughout: text is only ever shown escaped, and images are
// decoded and re-encoded, never stored as received.
//
// Afterwards the address is put back to plain index.html, so a reload doesn't repeat it.
import { toast } from '../core/dom.js';
import { IMAGES_PER_NOTE } from '../core/images.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S, markDoc } from '../core/state.js';
import { uid } from '../core/utils.js';
import { refreshAll, selectDoc, setView } from '../ui/actions.js';
import { addImages } from '../ui/images-ui.js';
import { addIdea, openInboxModal } from './inbox.js';
import { openQuickCapture } from './quick-capture.js';

export const SHARE_CACHE = 'fable-share';
const SHARE_ID = /^[a-z0-9]{6,40}$/;

function cleanAddress() {
  try { history.replaceState(null, '', location.pathname); } catch (_) {}
}

// Title, text and link as one idea. A link that's already in the text isn't repeated,
// which is how many apps share a page.
export function ideaFromShare({ title = '', text = '', url = '' }) {
  const t = String(title).trim(), body = String(text).trim(), link = String(url).trim();
  const parts = [];
  if (t && !body.startsWith(t)) parts.push(t);
  if (body) parts.push(body);
  if (link && !body.includes(link)) parts.push(link);
  return parts.join('\n').slice(0, 4000);
}

async function takeShare(id) {
  if (!SHARE_ID.test(id) || typeof caches === 'undefined') return null;
  const cache = await caches.open(SHARE_CACHE);
  const metaRes = await cache.match(`./__share/${id}/meta`);
  if (!metaRes) return null;
  let meta;
  try { meta = await metaRes.json(); } catch (_) { meta = null; }
  const files = [];
  for (let i = 0; meta && i < Math.min(meta.files || 0, IMAGES_PER_NOTE); i++) {
    const r = await cache.match(`./__share/${id}/${i}`);
    if (r) {
      const blob = await r.blob();
      let name = `shared-${i + 1}`;
      try { name = decodeURIComponent(r.headers.get('x-name') || '') || name; } catch (_) {}
      files.push(new File([blob], name, { type: blob.type }));
    }
  }
  // Remove everything for this share, whatever happens next: it's been read once.
  const keys = await cache.keys();
  await Promise.all(keys.filter(k => k.url.includes(`/__share/${id}/`)).map(k => cache.delete(k)));
  return meta ? { ...meta, files } : null;
}

async function fileShare(share) {
  const filed = [];
  const idea = ideaFromShare(share);
  if (idea) { addIdea(idea); filed.push('an idea to the Idea Inbox'); }
  const images = share.files.filter(f => /^image\//.test(f.type));
  if (images.length) {
    const title = (String(share.title || '').trim() || `Shared ${images.length === 1 ? 'image' : 'images'} · ${new Date().toLocaleDateString()}`).slice(0, 80);
    const doc = {
      id: uid('note'), title, category: 'research', type: 'note', parentId: null, order: S.state.documents.length,
      content: '', synopsis: '', status: 'Draft', pov: '', storyDate: '', beatLabel: '', tags: [], comments: [], plotNotes: {},
      updatedAt: new Date().toISOString()
    };
    S.state.documents.push(doc); markDoc(doc.id);
    ManuscriptIndexer.indexAll(S.state.documents);
    const n = await addImages(doc.id, images);
    if (!n && !doc.images?.length) {
      // Nothing could be read: don't leave an empty note behind.
      S.state.documents = S.state.documents.filter(d => d.id !== doc.id);
    } else {
      filed.push(`${n} image${n === 1 ? '' : 's'} to “${title}” in Research`);
      selectDoc(doc.id);
    }
    refreshAll();
  }
  if (filed.length) toast(`Added ${filed.join(' and ')}`);
  else toast('Nothing in that share could be added');
  if (idea && !images.length) openInboxModal();
}

const ACTIONS = ['idea', 'write', 'note', 'open', 'shared'];
const launchParams = () => { try { return new URLSearchParams(location.search); } catch (_) { return new URLSearchParams(); } };
export const launchAction = () => { const a = launchParams().get('action'); return ACTIONS.includes(a) ? a : null; };

export async function handleLaunchAction() {
  const params = launchParams(), action = launchAction();
  if (!action || action === 'open') return;
  cleanAddress();
  if (action === 'idea') { openQuickCapture(); return; }
  if (action === 'write') {
    if (S.state.meta.activeView !== 'editor') setView('editor');
    const ta = document.getElementById('mirror-textarea');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    return;
  }
  if (action === 'shared') {
    try {
      const share = await takeShare(params.get('id') || '');
      if (share) await fileShare(share);
      else toast('That share has already been added, or has expired');
    } catch (_) { toast('The shared item couldn’t be read'); }
  }
}

