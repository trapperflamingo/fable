// Offline support for Fable on the web.
// SPDX-License-Identifier: AGPL-3.0-only
//
// Everything Fable needs to run is a static file on this origin, and the manuscript itself
// lives in IndexedDB, so once the shell is cached the app works with no network at all —
// on a plane, on bad hotel wifi, or when the host is down.
//
// Strategy:
//   Fable's own files  from this version's cache, page and all, so what runs is always one
//                      version and never a mix of two. A new VERSION is downloaded whole in
//                      the background, straight from the server (hosts often tell browsers to
//                      keep files a while), and is used from the next visit
//   anything else here network first, kept for when there's none
//   other addresses    left alone (Google Drive and the Identity Services scripts must not
//                      be cached, and opaque cross-origin responses are not useful here)
//
// Bump VERSION with every change, or installed copies won't get it.
const VERSION = '0.71.0'; // and in js/core/version.js
const CACHE = `fable-${VERSION}`;

// Every file the app is built from, so one online visit is enough to work offline
// afterwards. A service worker does not control the page that registers it until the
// next load, so the modules fetched during a first visit never reach the cache on
// their own — they are listed here instead of being left to runtime caching.
const SHELL = [
  './',
'./css/styles.css',
'./drive-config.js',
'./icons/apple-touch-icon.png',
'./icons/favicon.png',
'./icons/icon-192.png',
'./icons/icon-512.png',
'./icons/maskable-512.png',
'./index.html',
'./js/core/beat-templates.js',
'./js/core/db.js',
'./js/core/craft.js',
'./js/core/dom.js',
'./js/core/error-log.js',
'./js/core/version.js',
'./js/early.js',
'./js/ui/import-writing.js',
'./js/ui/updates.js',
'./js/ui/report-problem.js',
'./js/core/indexer.js',
'./js/core/project-factory.js',
'./js/core/prose-files.js',
'./js/core/prose-split.js',
'./js/core/prose.js',
'./js/core/rhyme.js',
'./js/data/rhymes.js',
'./js/core/registry.js',
'./js/core/sanitize.js',
'./js/core/search-worker.js',
'./js/core/sound.js',
'./js/core/state.js',
'./js/core/undo.js',
'./js/core/utils.js',
'./js/core/zip.js',
'./js/features/auto-backup.js',
'./js/features/backup.js',
'./js/features/beta-copy.js',
'./js/features/script-export.js',
'./js/features/script-word.js',
'./js/features/drive-files.js',
'./js/features/file-link.js',
'./js/features/local-archive.js',
'./js/features/projects.js',
'./js/features/web-files.js',
'./js/main.js',
'./js/package.json',
'./js/connect.js', './js/core/calls.js', './js/core/problems.js', './js/core/ideas.js', './js/ui/menu.js', './js/core/storage.js',
'./js/core/tabs.js', './js/core/shape.js', './js/core/memory-storage.js', './js/core/documents.js', './js/ui/startup-problem.js',
'./js/ui/actions.js',
'./js/ui/boot.js',
'./js/ui/command-palette.js',
'./js/ui/compile.js',
'./js/ui/dialogs.js',
'./js/ui/events.js',
'./js/ui/find-replace.js',
'./js/ui/inspector.js',
'./js/ui/modal.js',
'./js/ui/open-here.js',
'./js/ui/other-tab.js',
'./js/ui/passes.js',
'./js/ui/self-check.js',
'./js/ui/static-popovers.js',
'./js/ui/takes.js',
'./js/ui/read-through.js',
  './js/ui/shortcuts.js',
  './js/features/project-type.js',
  './js/features/inbox.js',
  './js/core/images.js',
  './js/ui/images-ui.js',
  './js/ui/dictation.js',
  './js/ui/icons.js',
  './js/ui/tools-sheet.js',
  './js/ui/writing-mode.js',
  './js/features/launch-actions.js',
  './js/ui/doc-menu.js',
  './js/ui/starter.js',
  './js/ui/multi-select.js', './js/ui/notes-page.js',
  './js/ui/calm-writing.js',
  './js/ui/home.js',
  './js/core/loose-notes.js',
  './js/features/loose-notes-ui.js',
  './js/features/quick-capture.js',
  './js/ui/book-swipe.js',
  './js/ui/title-swipe.js',
  './js/ui/rt-comment.js',
  './js/ui/customize-panel.js', './js/core/prefs.js', './js/core/inline-format.js', './js/core/diff.js', './js/ui/compare.js',
    './js/core/goals.js', './js/ui/templates-ui.js', './js/ui/layout.js', './js/ui/keymap.js', './js/ui/sound-mixes.js',
    './js/ui/cz/common.js', './js/ui/cz/templates.js', './js/ui/cz/lenses.js', './js/ui/cz/goals.js', './js/ui/cz/exporting.js',
    './js/ui/cz/layout.js', './js/ui/cz/settings-file.js',
  './js/core/customize.js',
'./js/ui/book.js',
'./js/ui/tts.js',
'./js/ui/tour.js',
'./js/ui/script-stats.js',
'./js/ui/views/av-editor.js',
'./js/ui/views/script-editor.js',
'./js/core/screenplay.js',
'./js/ui/verse-help.js',
'./js/ui/views/analytics.js',
'./js/ui/views/corkboard.js',
'./js/ui/views/editor.js',
'./js/ui/views/outliner.js',
'./js/ui/views/plot-grid.js',
'./js/ui/views/timeline.js',
'./js/ui/views/trash.js',
'./js/ui/views/web.js',
'./js/ui/wiki-links.js',
'./js/ui/workspace.js',
'./manifest.webmanifest',
'./js/ui/about.js', './LICENSE.txt', './LICENSE-EXCEPTIONS.txt', './THIRD-PARTY-NOTICES.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // All or nothing: if a file can't be fetched, the version in use stays and the browser
    // tries again on another visit.
    await cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('fable-') && n !== CACHE && n !== SHARE_CACHE).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Lets the page ask a waiting worker to take over immediately.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

const isSameOrigin = (url) => {
  try { return new URL(url, self.location.href).origin === self.location.origin; }
  catch (_) { return false; }
};

// Something shared into Fable from another app (Android). The project lives in the page, not
// here, so the share is set aside in its own cache and Fable is opened to file it; see
// js/features/launch-actions.js. Limits keep a stray share from filling storage: text is
// capped, at most 24 images of up to 25 MB each, and anything that isn't an image is ignored.
const SHARE_CACHE = 'fable-share';
const SHARE_MAX_FILES = 24, SHARE_MAX_BYTES = 25000000, SHARE_MAX_TEXT = 20000;

async function receiveShare(req) {
  const back = (q) => Response.redirect(`./index.html${q}`, 303);
  let form;
  try { form = await req.formData(); } catch (_) { return back('?action=shared&id=none'); }
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const str = (k) => String(form.get(k) || '').slice(0, SHARE_MAX_TEXT);
  const files = form.getAll('images').filter(f => f && typeof f === 'object' && /^image\//.test(f.type || '') && f.size <= SHARE_MAX_BYTES).slice(0, SHARE_MAX_FILES);
  const cache = await caches.open(SHARE_CACHE);
  // Anything left from shares that were never opened goes first.
  for (const k of await cache.keys()) await cache.delete(k);
  await Promise.all(files.map((f, i) => cache.put(`./__share/${id}/${i}`, new Response(f, { headers: { 'content-type': f.type, 'x-name': encodeURIComponent(String(f.name || '').slice(0, 80)) } }))));
  await cache.put(`./__share/${id}/meta`,
    new Response(JSON.stringify({ title: str('title'), text: str('text'), url: str('url'), files: files.length }),
    { headers: { 'content-type': 'application/json' } }));
  return back(`?action=shared&id=${id}`);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method === 'POST' && isSameOrigin(req.url) && new URL(req.url).pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || !isSameOrigin(req.url)) return;

  const url = new URL(req.url), scope = new URL('./', self.location.href);
  const page = req.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`);
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(page ? './index.html' : req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      // Partial and error responses would poison the cache.
      if (res.status === 200 && res.type === 'basic') cache.put(page ? './index.html' : req, res.clone()).catch(() => {});
      return res;
    } catch (_) {
      return (req.mode === 'navigate' && await cache.match('./index.html')) || Response.error();
    }
  })());
});
