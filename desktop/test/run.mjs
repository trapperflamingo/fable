// Drives the real desktop app and tries to lose a writer's work, or get past what the page is allowed.
//   xvfb-run -a npm test
// ELECTRON=/path/to/electron tries another version of it, and FABLE_APP=/usr/share/fable-studio an installed copy.
// ELECTRON=/path/to/Fable.AppImage FABLE_APP= tries an AppImage.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const HERE = path.resolve(import.meta.dirname, '..'), APP = process.env.FABLE_APP === '' ? [] : [process.env.FABLE_APP || HERE], require = createRequire(import.meta.url), ELECTRON = process.env.ELECTRON || require('electron');
const root = process.getuid?.() === 0, FLAGS = root || process.env.CI ? ['--no-sandbox'] : [];
let good = 0, bad = 0;
const ok = (what, is, found = '') => { if (is) good++; else bad++; console.log(is ? 'PASS' : 'FAIL', what, is ? '' : `  [${(typeof found === 'string' ? found : JSON.stringify(found)).slice(0, 500)}]`); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000) { const end = Date.now() + ms; for (;;) { let v; try { v = await fn(); } catch { v = false; } if (v || Date.now() > end) return v; await wait(60); } }

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fable-desktop-'));
let n = 0;
function newHome() { const h = path.join(scratch, `home${++n}`); for (const d of ['Documents', 'Downloads', '.config']) fs.mkdirSync(path.join(h, d), { recursive: true });
  fs.writeFileSync(path.join(h, '.config/user-dirs.dirs'), 'XDG_DOCUMENTS_DIR="$HOME/Documents"\nXDG_DOWNLOAD_DIR="$HOME/Downloads"\n'); return h; }
const envOf = (home, more = {}) => ({ ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), FABLE_HOME: path.join(home, '.config/fable-studio'), LANG: 'en_US.UTF-8', ...more });

async function open(home, { args = [], env = {}, ready = true } = {}) {
  const app = await _electron.launch({ executablePath: ELECTRON, args: [...FLAGS, ...APP, ...args], env: envOf(home, env) });
  const page = await app.firstWindow(), errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  if (ready) await page.waitForSelector('html[data-ready]', { state: 'attached' });
  // Answers for file windows and questions, and a record of what was asked.
  await app.evaluate(({ dialog, shell }) => {
    globalThis.answers = { save: '', open: '', ask: 0 }; globalThis.asked = [];
    dialog.showSaveDialog = async (_w, o) => { asked.push(['save', o]); return { canceled: !answers.save, filePath: answers.save }; };
    dialog.showOpenDialog = async (_w, o) => { asked.push(['open', o]); return { canceled: !answers.open, filePaths: answers.open ? [answers.open] : [] }; };
    dialog.showMessageBox = async (_w, o) => { asked.push(['ask', o]); return { response: answers.ask }; };
    shell.openExternal = async (u) => { asked.push(['outside', u]); }; shell.showItemInFolder = (p) => { asked.push(['show', p]); };
  });
  const answer = (a) => app.evaluate((_e, x) => { Object.assign(answers, x); }, a), asked = () => app.evaluate(() => asked.splice(0));
  return { app, page, errors, answer, asked, close: () => app.close() };
}
const studio = async (page) => { if (await page.evaluate(() => document.body.classList.contains('at-home'))) await page.evaluate(async () => (await import('./js/core/calls.js')).leaveHome()); await page.waitForSelector('#mirror-textarea, textarea.mirror-textarea'); };
const box = (page) => page.locator('textarea.mirror-textarea').first();
const type = async (page, text) => { await studio(page); await box(page).focus(); await page.keyboard.press('Control+End'); await page.keyboard.type(text); };
const saveAs = async (f, file) => { await f.answer({ save: file }); await f.page.evaluate(async () => (await import('./js/features/file-link.js')).saveProjectAs()); };
const has = (file, text) => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(text);
const text = (page) => box(page).inputValue();
const leftovers = (dir) => fs.readdirSync(dir).filter(x => x.endsWith('.tmp'));
const auto = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.startsWith('Fable Auto-Backup ')) : []);

try {
  { // the version, and nothing left out
    const v = /VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(HERE, '../fable/js/core/version.js'), 'utf8'))[1];
    ok('the desktop app has Fable’s version', require('../package.json').version === v);
  }
  { // files
    const home = newHome(), docs = path.join(home, 'Documents'), file = path.join(docs, 'Tide.fable');
    let f = await open(home); ok('starts without errors', !f.errors.length, f.errors);
    await type(f.page, 'The rain came in sideways.'); await saveAs(f, path.join(docs, 'Tide')); // no ending typed
    ok('saves to a real file, adding .fable', await until(() => has(file, 'The rain came in sideways.')));
    await type(f.page, ' Mara counted the yachts.'); ok('and keeps it up to date as you write', await until(() => has(file, 'Mara counted the yachts.')));
    await type(f.page, ' LAST WORDS'); await f.close(); ok('closing straight after typing loses nothing in the file', has(file, 'LAST WORDS'));
    ok('or in the last backup', auto(path.join(docs, 'Fable Backups')).some(b => has(path.join(docs, 'Fable Backups', b), 'LAST WORDS')), auto(path.join(docs, 'Fable Backups'))); ok('and leaves no scraps', !leftovers(docs).length, leftovers(docs));
    f = await open(home); await studio(f.page); ok('it’s all there next time', (await text(f.page)).endsWith('LAST WORDS'), await text(f.page));
    await type(f.page, ' Again.'); ok('and still linked to the file, without asking', await until(() => has(file, 'Again.')) && !(await f.asked()).length);
    // changed elsewhere, with nothing new here
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Again.', 'From the laptop.')); await f.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    ok('a change made elsewhere is picked up', await until(async () => (await text(f.page)).includes('From the laptop.')), await text(f.page));
    // changed in both places
    const theirs = fs.readFileSync(file, 'utf8').replace('From the laptop.', 'THEIR ENDING'); await type(f.page, ' MY ENDING'); fs.writeFileSync(file, theirs);
    ok('changed in both places: it asks', await until(() => f.page.locator('#modal-bg:not(.hidden)', { hasText: 'changed on disk' }).count())); ok('and hasn’t touched the file', has(file, 'THEIR ENDING') && !has(file, 'MY ENDING'));
    await f.page.locator('#modal-bg button', { hasText: /mine|my version/i }).first().click(); await until(() => has(file, 'MY ENDING'));
    const copies = fs.readdirSync(docs).filter(x => x.includes('conflicted copy')); ok('both versions are kept', has(file, 'MY ENDING') && copies.length === 1 && has(path.join(docs, copies[0]), 'THEIR ENDING'), copies);
    // links and permissions
    const real = path.join(docs, 'real.fable'), link = path.join(docs, 'link.fable'); fs.writeFileSync(real, '{}'); fs.chmodSync(real, 0o640); fs.symlinkSync(real, link); await saveAs(f, link);
    ok('a linked file stays a link, with its permissions', await until(() => has(real, 'MY ENDING')) && fs.lstatSync(link).isSymbolicLink() && (fs.statSync(real).mode & 0o777) === 0o640);
    fs.rmSync(link); await type(f.page, ' x'); ok('a deleted file isn’t quietly made again', await until(() => f.page.locator('.toast', { hasText: 'Can\'t find' }).count()) && !fs.existsSync(link)); await f.close();
  }
  if (root) { // a full disk, which needs a small one to fill
    const home = newHome(), disk = path.join(scratch, 'small'); fs.mkdirSync(disk);
    let mounted = false; try { execFileSync('mount', ['-t', 'tmpfs', '-o', 'size=400k', 'tmpfs', disk], { stdio: 'ignore' }); mounted = true; } catch { console.log('skip  a full disk: can’t mount one here'); }
    if (mounted) {
      const f = await open(home), file = path.join(disk, 'full.fable'); await type(f.page, 'Safe words.'); await saveAs(f, file); await until(() => has(file, 'Safe words.')); const before = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(path.join(disk, 'filler'), Buffer.alloc(400 * 1024 - fs.statSync(file).size - 20 * 1024));
      await studio(f.page); await box(f.page).focus(); await f.page.keyboard.press('Control+End'); await f.page.keyboard.insertText(' much more'.repeat(4000));
      ok('a full disk: says so', await until(() => f.page.locator('.toast', { hasText: 'disk is full' }).count())); ok('the file is still whole', fs.readFileSync(file, 'utf8') === before && !leftovers(disk).length, leftovers(disk));
      fs.rmSync(path.join(disk, 'filler')); await f.page.evaluate(() => window.dispatchEvent(new Event('focus'))); ok('and it catches up once there’s room', await until(() => has(file, 'much more')));
      await f.close(); execFileSync('umount', [disk]);
    }
  }
  { // opening files from outside
    const home = newHome(), docs = path.join(home, 'Documents'); let f = await open(home); await type(f.page, 'Opened from outside.'); await saveAs(f, path.join(docs, 'a b & ü.fable')); await until(() => has(path.join(docs, 'a b & ü.fable'), 'outside.')); await f.close();
    const other = newHome(); f = await open(other, { args: [path.join(docs, 'a b & ü.fable')] }); await until(async () => (await text(f.page)).includes('Opened from outside.'));
    ok('double-clicking a file opens it', (await text(f.page)).includes('Opened from outside.'), await text(f.page)); await type(f.page, ' And edited.'); ok('and saves back to it', await until(() => has(path.join(docs, 'a b & ü.fable'), 'And edited.')));
    const second = path.join(docs, 'second.fable'); fs.writeFileSync(second, fs.readFileSync(path.join(docs, 'a b & ü.fable'), 'utf8').replace('Opened from outside.', 'The second one.').replace(/"id": "(proj[^"]*)"/, '"id": "proj-second"'));
    const code = await new Promise(res => spawn(ELECTRON, [...FLAGS, ...APP, `file://${second}`], { env: envOf(other), stdio: 'ignore' }).on('exit', res));
    ok('with Fable already open, it goes to that window', await until(async () => (await text(f.page)).includes('The second one.')) && f.app.windows().length === 1 && code === 0, [code, await text(f.page)]);
    fs.writeFileSync(path.join(docs, 'junk.fable'), 'not a project'); spawn(ELECTRON, [...FLAGS, ...APP, path.join(docs, 'junk.fable')], { env: envOf(other), stdio: 'ignore' }); ok('a damaged file is refused, not opened', await until(() => f.page.locator('.toast', { hasText: 'isn\'t a Fable project' }).count())); await f.close();
  }
  { // closing while something is stuck
    const home = newHome(), f = await open(home, { env: { FABLE_SAVE_WAIT: '700' } }); await type(f.page, 'Stuck.');
    await f.page.evaluate(async () => { (await import('./js/features/auto-backup.js')).AutoBackup.beforeQuit = () => new Promise(() => {}); }); await f.answer({ ask: 0 });
    await f.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }); await wait(1900); const a = (await f.asked()).filter(x => x[0] === 'ask');
    ok('a save that hangs: it asks before closing, and waits if told to', a.length >= 1 && a[0][1].message === 'Fable is still saving' && f.app.windows().length === 1, a); const gone = new Promise(r => f.app.on('close', r)); await f.answer({ ask: 1 });
    ok('and closes when told to', await Promise.race([gone.then(() => true), wait(5000).then(() => false)]));
  }
  { // backups
    const home = newHome(), docs = path.join(home, 'Documents'), at = path.join(docs, 'Fable Backups'), f = await open(home), call = (name, ...a) => f.page.evaluate(([m, x]) => window.fableDesktop.backup[m](...x), [name, a]);
    let s = await call('get'); ok('backups start on, in Documents', s.enabled && s.folderOk && s.folder === at && !fs.existsSync(at), s);
    fs.mkdirSync(at); for (let i = 10; i < 22; i++) { const p = path.join(at, `Fable Auto-Backup 2020-01-${i} 10-00-00.fablebackup`); fs.writeFileSync(p, '{}'); fs.utimesSync(p, i, i); } fs.writeFileSync(path.join(at, 'mine.fablebackup'), '{}'); fs.writeFileSync(path.join(at, 'Fable Auto-Backup notes.txt'), 'x');
    await type(f.page, 'Backed up.'); await f.page.evaluate(async () => { const m = (await import('./js/features/auto-backup.js')).AutoBackup; m.markDirty(); return m.run(); });
    const left = fs.readdirSync(at); ok('keeps the newest 10, and only clears its own', auto(at).filter(x => x.endsWith('.fablebackup')).length === 10 && left.includes('mine.fablebackup') && left.includes('Fable Auto-Backup notes.txt') && !left.some(x => x.includes('2020-01-10')), left);
    ok('a backup holds the work', auto(at).some(x => has(path.join(at, x), 'Backed up.'))); const l = await call('list'); ok('and can be read back', (await call('read', l[0].name)).content.includes('Backed up.'), l[0]);
    fs.writeFileSync(path.join(docs, 'secret.fablebackup'), 'secret'); const out = [await call('read', '../secret.fablebackup'), await call('read', '/etc/passwd'), await call('read', null)]; ok('but nothing outside the folder', out.every(x => !x.ok && !x.content), out);
    s = await call('set', { folder: '/etc', keep: -5, intervalMin: 'x', lastAt: 'no' }); ok('the page can’t move the folder or break the settings', s.folder === at && s.keep === 1 && s.intervalMin === 30 && s.lastAt !== 'no', s);
    const usb = path.join(scratch, 'usb'); fs.mkdirSync(usb); await f.answer({ open: usb }); s = await call('chooseFolder'); ok('the writer can', s.folder === usb && s.folderOk, s); fs.rmdirSync(usb);
    const r = await call('write', '{"a":1}'); ok('an unplugged drive is reported, not made up', !r.ok && /can’t be found/.test(r.error) && !fs.existsSync(usb), r); await f.close();
  }
  { // what the page may not do
    const home = newHome(), docs = path.join(home, 'Documents'), secret = path.join(docs, 'private.fable'); fs.writeFileSync(secret, 'secret'); const f = await open(home), files = (name, ...a) => f.page.evaluate(([m, x]) => window.fableDesktop.files[m](...x), [name, a]);
    const tries = [await files('read', secret), await files('check', secret, null), await files('write', secret, 'gone'), await files('writeConflictCopy', secret, 'x'), await files('read', '/etc/passwd'), await files('read', '../x.fable'), await files('read', {}), await files('requestAccess', '/etc/passwd')];
    ok('files the writer hasn’t chosen can’t be read or changed', tries.every(t => !t.ok && !t.content) && fs.readFileSync(secret, 'utf8') === 'secret' && fs.readdirSync(docs).filter(x => x !== 'Fable Backups').length === 1, tries);
    await files('remember', secret); ok('or slipped in', !(await files('read', secret)).ok); await f.answer({ ask: 1 }); ok('unless the writer says yes', (await files('requestAccess', secret)).ok && (await files('read', secret)).content === 'secret');
    const txt = path.join(docs, 'x.fablebackup'); fs.writeFileSync(txt, 'b'); await files('requestAccess', txt); ok('and only .fable files are written', !(await files('write', txt, 'x')).ok && fs.readFileSync(txt, 'utf8') === 'b');
    const got = await f.page.evaluate(async () => { const r = []; for (const u of ['app://fable/..%2f..%2fpackage.json', 'app://fable/%2e%2e/desktop/main.js', 'app://fable//etc/passwd', 'app://other/index.html', 'app://print/1', 'file:///etc/passwd', 'app://fable/%']) { try { const x = await fetch(u); r.push([u, x.status]); } catch (e) { r.push([u, 'blocked']); } } return r; });
    ok('only Fable’s own files are served', got.every(([, s]) => s !== 200), got); await f.asked();
    await f.page.evaluate(() => { window.open('https://example.com/a'); window.open('file:///etc/passwd'); window.open('javascript:alert(1)'); location.href = 'https://example.com/b'; }); await wait(500); const went = await f.asked();
    ok('web addresses go to the browser, and nothing else opens', f.page.url() === 'app://fable/index.html' && f.app.windows().length === 1 && JSON.stringify(went) === JSON.stringify([['outside', 'https://example.com/a'], ['outside', 'https://example.com/b']]), [f.page.url(), went]);
    const deny = await f.page.evaluate(async () => { const q = async (n) => { try { return (await navigator.permissions.query({ name: n })).state; } catch (e) { return 'none'; } }; return [await q('microphone'), await q('camera'), await q('geolocation'), await q('notifications'), typeof require, typeof process]; }); ok('no microphone, camera, location or Node', deny.slice(0, 4).every(x => x !== 'granted') && deny[4] === 'undefined' && deny[5] === 'undefined', deny);
    ok('no made-up calls', await f.page.evaluate(() => !('ipcRenderer' in window) && Object.isFrozen(window.fableDesktop))); await f.close();
  }
  { // PDFs, exports, menus, a crash
    const home = newHome(), docs = path.join(home, 'Documents'), f = await open(home); await studio(f.page);
    const many = Array.from({ length: 60 }, (_, i) => `INT. ROOM ${i} - NIGHT\n\nRain on the glass. She waits by the window and does not turn around.\n\nMARA\nNumber ${i}. Still nothing.`).join('\n\n');
    await f.page.evaluate(async (t) => { const { createBlankProject } = await import('./js/core/project-factory.js'), p = createBlankProject('screenplay'); const d = p.documents.find(x => x.type !== 'folder' && x.category === 'manuscript'); d.content = t; p.meta.title = 'Tide: Part 1/2'; await (await import('./js/core/calls.js')).createProject(p); }, many);
    const pages = await f.page.evaluate(async () => { const s = await import('./js/features/script-export.js'); return (s.scriptPrintHtml({ title: 'T', author: '', titlePage: true }).match(/class="pg/g) || []).length; });
    await f.answer({ ask: 2, save: path.join(docs, 'script.pdf') }); await f.page.evaluate(async () => { (await import('./js/features/script-export.js')).openScriptExportModal(); }); await f.page.evaluate(() => document.querySelector('[data-sx="pdf"]')?.click());
    const pdf = path.join(docs, 'script.pdf'); ok('a script becomes a PDF', await until(() => fs.existsSync(pdf)) && fs.readFileSync(pdf).subarray(0, 5).toString() === '%PDF-', await f.asked());
    ok('and it says so', await until(() => f.page.locator('.toast', { hasText: 'Saved script.pdf' }).count())); const said = (await f.asked()).find(x => x[0] === 'save'); ok('with a usable name to start from', !said || !/[/:]/.test(path.basename(said[1].defaultPath)), said);
    const inPdf = (fs.readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page\b/g) || []).length; ok('the PDF has the pages Fable laid out', pages > 5 && inPdf === pages, [inPdf, pages]);
    const prose = await f.page.evaluate(() => window.fableDesktop.print({ html: '<p>Prose</p><script>document.title="ran"</script><img src="https://example.com/x.png">', title: 'x' })); ok('other PDFs too', prose.saved, prose);
    await f.answer({ ask: 0 }); ok('cancelling makes nothing', (await f.page.evaluate(() => window.fableDesktop.print({ html: 'x', title: 'x' }))).canceled);
    const saved = path.join(docs, 'out.fountain'); await f.answer({ ask: 0, save: saved }); await f.page.evaluate(() => document.querySelector('[data-sx="fountain"]')?.click()); ok('exports are saved where the writer says', await until(() => has(saved, 'INT. ROOM 59')) && await until(() => f.page.locator('.toast', { hasText: 'Exported' }).count()));
    const offer = (await f.asked()).findLast(x => x[0] === 'save')[1]; ok('offered under a usable name', /Tide Part 1 2\.fountain$|Tide.*\.fountain$/.test(path.basename(offer.defaultPath)), offer);
    await f.page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await f.answer({ save: '' }); const was = await f.page.evaluate(async () => (await import('./js/core/registry.js')).Projects.data.lastBackupAt);
    await f.page.evaluate(async () => { document.querySelector('[data-sx="fountain"]').click(); await (await import('./js/features/backup.js')).backupAllProjects(); }); await wait(400);
    ok('cancelling an export or a backup doesn’t claim it was made', !(await f.page.locator('.toast').count()) && was === await f.page.evaluate(async () => (await import('./js/core/registry.js')).Projects.data.lastBackupAt), await f.page.locator('.toast').allInnerTexts());
    const odd = await f.page.evaluate(() => Promise.all([window.fableDesktop.saveFile({ name: 'x.sh', bytes: new Uint8Array(2) }), window.fableDesktop.saveFile({ name: 'x.txt', bytes: 'text' }), window.fableDesktop.saveFile()])); ok('only Fable’s kinds of file are saved', odd.every(x => !x.ok && x.error), odd);
    await f.page.keyboard.press('Escape');
    const menu = await f.app.evaluate(async ({ Menu }) => { const out = []; for (const top of Menu.getApplicationMenu().items) for (const i of top.submenu.items) if (i.click && !i.role && i.type !== 'separator' && !/Developer|GitHub|Spelling/.test(i.label)) { i.click(); out.push(i.label); await new Promise(r => setTimeout(r, 250)); } return out; });
    ok('every File menu item runs', menu.length >= 8 && !f.errors.length, [menu, f.errors]); await f.page.keyboard.press('Escape');
    const right = await f.app.evaluate(({ BrowserWindow, Menu }) => { let got = []; Menu.prototype.popup = function () { got = this.items.map(i => i.label); }; const flags = { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: true };
      BrowserWindow.getAllWindows()[0].webContents.emit('context-menu', {}, { misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'], isEditable: true, selectionText: 'teh', editFlags: flags, linkURL: '' }); return got; }); ok('right-click offers spellings and paste', right[0] === 'the' && right.includes('Add to Dictionary') && right.includes('Paste'), right);
    await f.page.evaluate(async () => (await import('./js/core/state.js')).flushSaves()); await f.answer({ ask: 1 }); await f.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
    const back = await until(async () => f.app.evaluate(async ({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; const c = w.webContents; if (c.isCrashed() || c.isLoading()) return false; return Promise.race([new Promise(r => setTimeout(r, 2000, false)), c.executeJavaScript('"ready" in document.documentElement.dataset && !!(document.querySelector("#proj-title-input")||{}).value')]); }), 15000); ok('after a crash it opens again with the work', back); const crashed = (await f.asked()).some(x => x[1].message === 'Fable stopped working'); ok('and says what happened', crashed);
    await f.app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); }); ok('and still closes', await Promise.race([new Promise(r => f.app.on('close', () => r(true))), wait(8000).then(() => false)]));
  }
  { // a system that won't allow the sandbox: nothing opens until the writer agrees
    const home = newHome(), env = envOf(home, { FABLE_SANDBOX: 'blocked' }), app = await _electron.launch({ executablePath: ELECTRON, args: [...FLAGS, ...APP], env }); await wait(2500);
    ok('without a sandbox, no page opens before the writer agrees', app.windows().length === 0 && await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 0); const pid = app.process().pid; process.kill(pid, 'SIGKILL'); await wait(500);
    const home2 = newHome(); fs.mkdirSync(path.join(home2, '.config/fable-studio'), { recursive: true }); fs.writeFileSync(path.join(home2, '.config/fable-studio/window.json'), '{"withoutSandbox":true}');
    const f = await open(home2, { env: { FABLE_SANDBOX: 'blocked' } }); ok('and it remembers “Always Open”', !f.errors.length, f.errors); await f.close();
  }
  { // new versions: looked for only when the writer has said so
    const hits = []; let to = '/releases/tag/v99.1.0', status = 302;
    const web = http.createServer((q, r) => { hits.push(q.headers); r.writeHead(status, status === 302 ? { Location: `http://127.0.0.1:${web.address().port}${to}`, 'Set-Cookie': 'a=1' } : {}); r.end('x'); });
    await new Promise(r => web.listen(0, '127.0.0.1', r)); const env = { FABLE_UPDATE_URL: `http://127.0.0.1:${web.address().port}/latest` }, home = newHome(); let f = await open(home, { env }); await wait(600);
    ok('by default it never asks about new versions', !hits.length && await f.page.locator('#home-look').getAttribute('aria-checked') === 'false', hits.length);
    await f.page.click('#home-look'); const toast = f.page.locator('.toast', { hasText: 'Fable 99.1.0 is out' });
    ok('switched on, it finds one and says so', await until(() => toast.count()) && await until(() => f.page.locator('#home-new-version', { hasText: '99.1.0' }).count()) && hits.length === 1, hits.length);
    ok('sending only its version', /^Fable\/[\d.]+$/.test(hits[0]['user-agent']) && !hits[0].cookie && !hits[0].referer && !hits[0].origin, hits[0]);
    await f.page.click('#home-new-version'); const box2 = f.page.locator('#modal-bg'), kind = await f.page.evaluate(() => window.fableDesktop.updates.kind()), says = await box2.innerText();
    const wants = process.env.FABLE_APP === '' ? ['appimage', 'Gear Lever'] : process.env.FABLE_APP?.startsWith('/usr/') ? ['package', 'pacman -Syu'] : ['source', 'git pull'];
    ok('the window says how to get it', kind === wants[0] && says.includes(wants[1]) && says.includes('Fable 99.1.0 is out'), [kind, says]);
    await f.page.click('#up-now'); await until(() => hits.length === 2); ok('Look Now asks again, without a cookie', hits.length === 2 && !hits[1].cookie, hits); await f.page.evaluate(async () => (await import('./js/core/state.js')).flushSaves()); await f.close();
    f = await open(home, { env }); await wait(800); ok('next time: no second question that day, and no second notice', hits.length === 2 && !await f.page.locator('.toast', { hasText: 'is out' }).count() && await f.page.locator('#home-new-version').count() === 1, hits.length);
    const now = (await f.page.evaluate(async () => (await import('./js/core/version.js')).VERSION)), look = async () => { await f.page.evaluate(async () => (await import('./js/ui/updates.js')).openUpdates({ now: true })); return f.page.locator('#modal-bg').innerText(); };
    to = `/releases/tag/v${now}`; let t = await look(); ok('with the newest, it says so', t.includes('You have the newest version') && !t.includes('is out'), t); to = '/releases/tag/v0.1.0'; t = await look(); ok('an older one isn’t offered', !t.includes('is out'), t);
    to = '/releases'; const none = await look(); to = '/releases/tag/v1.2.3"><img src=x>'; const odd = await look(); status = 500; const broken = await look(); web.closeAllConnections(); await new Promise(r => web.close(r)); const gone = await look();
    ok('no release, a strange answer, an error and no connection are all said plainly', none.includes('no release') && odd.includes('no release') && broken.includes('(500)') && gone.includes('couldn’t be reached'), [none, odd, broken, gone]);
    ok('and none of it is an error', !f.errors.length, f.errors); await f.close();
  }
  { // refreshing the instant after typing, and no pause at all
    const home = newHome(), f = await open(home), file = path.join(home, 'Documents/r.fable'); await type(f.page, 'Start.'); await saveAs(f, file); await until(() => has(file, 'Start.')); let lost = 0;
    for (let i = 0; i < 8; i++) { await type(f.page, ` word${i}x`); await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload()); await wait(900); await f.page.waitForSelector('html[data-ready]', { state: 'attached' }); await studio(f.page); if (!(await text(f.page)).endsWith(`word${i}x`)) lost++; }
    ok('refreshing straight after typing loses nothing', lost === 0, lost); ok('and the file gets the last words too', await until(() => has(file, 'word7x'))); await f.close();
  }
  { // the window comes back where it was
    const home = newHome(); let f = await open(home); await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 60, y: 40, width: 1000, height: 700 })); await wait(900); await f.close(); f = await open(home);
    const b = await f.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()); ok('the window keeps its size', Math.abs(b.width - 1000) < 12 && Math.abs(b.height - 700) < 12, b); await f.close();
    fs.writeFileSync(path.join(home, '.config/fable-studio/window.json'), '{"bounds":{"x":99999,"y":99999,"width":900,"height":600'); f = await open(home); ok('a damaged settings file doesn’t stop it', !f.errors.length); await f.close();
  }
} catch (err) { bad++; console.log('FAIL stopped early:', err.stack); }
fs.rmSync(scratch, { recursive: true, force: true });
console.log(`${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
