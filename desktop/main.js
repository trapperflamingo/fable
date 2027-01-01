// Fable for the desktop: a window around the same fable/ folder that's online, plus real
// files, backups to a folder, PDFs, menus and a safe way to close.
//
// Fable, a writing studio. Copyright (C) 2026 Trapper Flamingo.
// SPDX-License-Identifier: AGPL-3.0-only, with the additional permissions in LICENSE-EXCEPTIONS.txt.
//
// The page is treated as a stranger: it runs in a sandbox, has only what preload.js offers,
// can't leave its own address, and can only touch files the writer has chosen.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, Menu, app, dialog, ipcMain, net, protocol, screen, session, shell } = require('electron');
const { pathToFileURL } = require('node:url');
const { makeBackups } = require('./lib/backups');
const { makeExports } = require('./lib/exports');
const { filesIn, makeFiles } = require('./lib/files');
const { menuBar, textMenu } = require('./lib/menus');
const { makePrinting, printPage } = require('./lib/printing');
const { Store } = require('./lib/store');
const { updates } = require('./lib/updates');

const HOME = 'app://fable/index.html', SOURCE = 'https://github.com/trapperflamingo/fable';
const PAGES = [path.join(__dirname, 'fable'), path.join(__dirname, '..', 'fable')].find(p => fs.existsSync(path.join(p, 'index.html')));
const SAVE_WAIT = Number(process.env.FABLE_SAVE_WAIT) || 10000; // the tests shorten it

app.setName('Fable');
app.setPath('userData', process.env.FABLE_HOME || path.join(app.getPath('appData'), 'fable-studio'));
app.commandLine.appendSwitch('enable-speech-dispatcher'); // Read Aloud on Linux
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

let win = null, hooked = false, closing = null, leaving = false;
const window = () => win;
const send = (channel, value) => { if (win && !win.isDestroyed()) win.webContents.send(channel, value); };
const documents = () => { try { return app.getPath('documents'); } catch { return app.getPath('home'); } };
const downloads = () => { try { return app.getPath('downloads'); } catch { return app.getPath('home'); } };
const folder = app.getPath('userData');
const settings = new Store(path.join(folder, 'window.json'), { bounds: null, maximized: false, spelling: true, withoutSandbox: false });

// Serves fable/ at app://fable/, and nothing outside it.
async function serve(request) {
  const { host, pathname } = new URL(request.url);
  if (host === 'print') return printPage(pathname.slice(1));
  let name; try { name = decodeURIComponent(pathname); } catch { return new Response('', { status: 400 }); }
  const file = path.resolve(PAGES, `.${name === '/' ? '/index.html' : name}`);
  if (host !== 'fable' || !file.startsWith(PAGES + path.sep) || !fs.existsSync(file)) return new Response('', { status: 404 });
  const found = await net.fetch(pathToFileURL(file).toString());
  return new Response(found.body, { status: 200, headers: { 'content-type': found.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' } });
}

/* ---------- What the page can ask for ---------- */
const files = makeFiles({ folder, documents, window }), backup = makeBackups({ folder, documents, window });
const offered = { files: files.api, backup, updates, page: { print: makePrinting({ window, downloads }), saveFile: makeExports({ window, downloads }) } };
const fromFable = (event) => !!win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url.startsWith('app://fable/');
ipcMain.handle('fable', (event, group, name, args) => {
  const api = Object.hasOwn(offered, group) ? offered[group] : null;
  if (!fromFable(event) || !api || !Object.hasOwn(api, name)) throw new Error('Not allowed');
  return api[name](...(Array.isArray(args) ? args : []));
});
ipcMain.on('quit-hook', (event) => { if (fromFable(event)) hooked = true; });
ipcMain.on('quit-ready', (event) => { if (fromFable(event) && closing) leave(); });

/* ---------- Closing ---------- */
function leave() { clearTimeout(closing); leaving = true; win?.close(); }
// The page saves the project, its file and a last backup, then says it's ready. If that takes
// too long, the writer decides.
function askToClose(event) {
  if (leaving || !hooked) return;
  event.preventDefault();
  if (closing) return;
  const wait = () => { closing = setTimeout(async () => {
    const r = await dialog.showMessageBox(win, { type: 'warning', message: 'Fable is still saving', detail: 'Closing now could leave a file or backup without your latest changes.', buttons: ['Keep Waiting', 'Close Anyway'], defaultId: 0, cancelId: 0 });
    if (leaving) return;
    if (r.response === 1) leave(); else wait();
  }, SAVE_WAIT); };
  wait(); send('before-quit');
}

/* ---------- The window ---------- */
// Where it was last time, if that's still on a screen.
function placeOf(saved) {
  const b = saved.bounds, size = { width: 1360, height: 860 };
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return size;
  const a = screen.getDisplayMatching(b).workArea;
  const seen = b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 80;
  return seen ? b : { width: Math.min(b.width, a.width), height: Math.min(b.height, a.height) };
}

async function openWindow() {
  const saved = await settings.get();
  win = new BrowserWindow({
    ...placeOf(saved), minWidth: 480, minHeight: 480, show: false, title: 'Fable', backgroundColor: '#0b0a14', autoHideMenuBar: true, icon: path.join(PAGES, 'icons/icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: true, backgroundThrottling: false }
  });
  const page = win.webContents;
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  let timer = 0;
  const keepPlace = () => { clearTimeout(timer); timer = setTimeout(() => {
    if (win && !win.isDestroyed() && !win.isFullScreen()) settings.set({ bounds: win.getNormalBounds(), maximized: win.isMaximized() }).catch(() => { /* it opens in the middle next time */ });
  }, 500); };
  win.on('resize', keepPlace); win.on('move', keepPlace);
  win.on('close', askToClose);
  win.on('closed', () => { win = null; });

  // Web addresses open in the browser. Fable itself never goes anywhere else.
  const outside = (url) => { if (/^https:\/\//i.test(url)) void shell.openExternal(url); };
  page.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  page.on('will-navigate', (event) => { if (!event.url.startsWith('app://fable/')) { event.preventDefault(); outside(event.url); } });
  page.on('will-attach-webview', (event) => event.preventDefault());
  page.on('did-start-navigation', (event) => { if (event.isMainFrame && !event.isSameDocument) { hooked = false; files.pageLeft(); if (closing) { clearTimeout(closing); closing = null; } } });
  page.on('context-menu', (_event, p) => textMenu(page, p)?.popup({ window: win }));
  page.on('render-process-gone', async (_event, d) => {
    if (d.reason === 'clean-exit' || leaving || !win) return;
    hooked = false; console.warn('Fable’s page stopped:', d.reason);
    const r = await dialog.showMessageBox(win, { type: 'error', message: 'Fable stopped working', detail: 'Your work was saved as you typed. Only the last moment could be missing.', buttons: ['Close', 'Open Again'], defaultId: 1, cancelId: 0 });
    if (r.response === 1) page.reload(); else { leaving = true; win?.destroy(); }
  });
  await page.loadURL(HOME);
}

function setUpSession(saved) {
  const s = session.defaultSession, allowed = ['clipboard-sanitized-write', 'fullscreen', 'persistent-storage'];
  s.setPermissionRequestHandler((_page, what, answer) => answer(allowed.includes(what)));
  s.setPermissionCheckHandler((_page, what) => allowed.includes(what));
  s.on('will-download', (event) => event.preventDefault()); // files are saved by lib/exports.js
  // Spelling dictionaries come from Google's server the first time. Nothing the writer types is sent.
  setUpSpelling(saved.spelling !== false);
}
function setUpSpelling(on) {
  const s = session.defaultSession, has = s.availableSpellCheckerLanguages;
  s.setSpellCheckerEnabled(on); if (!on) return;
  const wanted = app.getPreferredSystemLanguages().map(l => [l, l.split('-')[0]].find(x => has.includes(x))).filter(Boolean);
  s.setSpellCheckerLanguages(wanted.length ? [...new Set(wanted)].slice(0, 3) : ['en-US']);
}

/* ---------- Starting ---------- */
// The AppImage says when this system won't let it set up its sandbox (appimage/AppRun).
async function agreedWithoutSandbox(saved) {
  if (process.env.FABLE_SANDBOX !== 'blocked' || saved.withoutSandbox === true) return true;
  const r = await dialog.showMessageBox({ type: 'warning', title: 'Fable', message: 'Open Fable without its sandbox?',
    detail: 'This system doesn’t let Fable set up the sandbox, an extra wall that would contain it if a file you opened turned out to be harmful. Everything else works the same.\n\n'
      + 'Fable only opens its own pages and the files you choose. Take more care with .fable files from people you don’t know.',
    buttons: ['Quit', 'Open This Time', 'Always Open'], defaultId: 0, cancelId: 0 });
  if (r.response === 2) await settings.set({ withoutSandbox: true }).catch(() => { /* it asks again next time */ });
  return r.response !== 0;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  const start = filesIn(process.argv.slice(1), process.cwd());
  app.on('second-instance', (_event, argv, cwd) => {
    filesIn(argv.slice(1), cwd).forEach(p => void files.openFromOutside(p, at => send('open-path', at)));
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    if (!PAGES) { dialog.showErrorBox('Fable can’t start', 'Its fable folder is missing. Install it again.'); app.quit(); return; }
    protocol.handle('app', serve);
    const saved = await settings.get();
    if (!await agreedWithoutSandbox(saved)) { app.quit(); return; }
    setUpSession(saved);
    Menu.setApplicationMenu(menuBar({ window, help: SOURCE, send: (action) => send('menu', action),
      spelling: { on: () => saved.spelling !== false, set: (on) => { setUpSpelling(on); settings.set({ spelling: on }).catch(() => { /* as before next time */ }); } } }));
    for (const p of start) await files.openFromOutside(p, () => {});
    await openWindow();
  }).catch(err => { dialog.showErrorBox('Fable can’t start', String(err?.message || err)); app.exit(1); });
}
