// Real .fable files on disk: the same calls and answers as fable/js/features/web-files.js.
//
// The page can only touch files the writer has chosen, in a file window or by opening them
// from the file manager. Those are remembered in chosen-files.json, so a linked project
// still saves after a restart. Asking for any other file needs the writer's yes.
const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { dialog, shell } = require('electron');
const { Store, reason, sha256, stamp, writeWhole } = require('./store');

const MOST_BYTES = 256 * 1024 * 1024, MOST_REMEMBERED = 1000;
const FILTERS = [{ name: 'Fable projects', extensions: ['fable'] }];
const isFable = (p) => /\.fable$/i.test(p), canOpen = (p) => /\.(fable|fablebackup)$/i.test(p);
const suggested = (title) => `${String(title || 'Untitled').replace(/\.fable$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'}.fable`;

// The .fable files among a program's arguments, which a file manager may give as addresses.
function filesIn(args, folder) {
  return args.filter(a => !a.startsWith('-')).map(a => {
    try { return a.startsWith('file://') ? fileURLToPath(a) : path.resolve(folder, a); } catch { return ''; }
  }).filter(canOpen);
}

function makeFiles({ folder, documents, window }) {
  const chosen = new Store(path.join(folder, 'chosen-files.json'), { paths: [], lastFolder: '' });
  const waiting = []; let listening = false;
  const list = async () => { const c = await chosen.get(); return Array.isArray(c.paths) ? c.paths : []; };
  const known = async (p) => typeof p === 'string' && path.isAbsolute(p) && (await list()).includes(path.resolve(p));
  async function remember(p) {
    const at = path.resolve(p), rest = (await list()).filter(x => x !== at);
    await chosen.set({ paths: [at, ...rest].slice(0, MOST_REMEMBERED), lastFolder: path.dirname(at) }).catch(err => console.warn('Fable couldn’t remember a file:', err.message));
    return at;
  }
  const startIn = async () => {
    const last = (await chosen.get()).lastFolder;
    try { if (last && (await fs.stat(last)).isDirectory()) return last; } catch { /* moved or unplugged */ }
    return documents();
  };

  async function readFile(p) {
    const s = await fs.stat(p);
    if (!s.isFile()) return { ok: false, path: p, error: 'It isn’t a file' };
    if (s.size > MOST_BYTES) return { ok: false, path: p, error: 'The file is too large' };
    const bytes = await fs.readFile(p);
    return { ok: true, path: p, content: bytes.toString('utf8'), hash: sha256(bytes), mtimeMs: s.mtimeMs, size: s.size };
  }
  const failed = (err, p) => (err.code === 'ENOENT' || err.code === 'ENOTDIR' ? { ok: false, missing: true, path: p } : { ok: false, path: p, error: reason(err) });

  // One write at a time for each file, so two can't check and swap at once.
  const queues = new Map();
  function inTurn(p, work) {
    const next = (queues.get(p) || Promise.resolve()).then(work, work);
    queues.set(p, next); void next.catch(() => {}).then(() => { if (queues.get(p) === next) queues.delete(p); });
    return next;
  }

  const api = {
    async openDialog() {
      const r = await dialog.showOpenDialog(window(), { title: 'Open a Project', defaultPath: await startIn(), properties: ['openFile'],
        filters: [{ name: 'Fable projects and backups', extensions: ['fable', 'fablebackup'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      const p = await remember(r.filePaths[0]);
      try { return await readFile(p); } catch (err) { return failed(err, p); }
    },

    async saveDialog(title) {
      const r = await dialog.showSaveDialog(window(), { title: 'Save the Project', defaultPath: path.join(await startIn(), suggested(title)), filters: FILTERS,
        properties: ['createDirectory', 'showOverwriteConfirmation'] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      let p = r.filePath;
      if (!isFable(p)) {
        p += '.fable';
        // The file window asked about replacing the name as typed, not this one.
        const there = await fs.stat(p).then(() => true, () => false);
        if (there && (await dialog.showMessageBox(window(), { type: 'question', message: `Replace ${path.basename(p)}?`, detail: 'A file with that name is already there.',
          buttons: ['Cancel', 'Replace'], defaultId: 0, cancelId: 0 })).response !== 1) return { ok: false, canceled: true };
      }
      return { ok: true, path: await remember(p) };
    },

    async read(p) {
      if (!await known(p)) return { ok: false, needsPermission: true, path: p };
      try { return await readFile(p); } catch (err) { return failed(err, p); }
    },

    async check(p, was) {
      if (!await known(p)) return { ok: false, needsPermission: true };
      try {
        const s = await fs.stat(p);
        if (was && s.mtimeMs === was.mtimeMs && s.size === was.size) return { ok: true, changed: false, hash: was.hash, mtimeMs: s.mtimeMs, size: s.size };
        const r = await readFile(p); if (!r.ok) return r;
        return { ok: true, changed: !was || r.hash !== was.hash, hash: r.hash, mtimeMs: r.mtimeMs, size: r.size };
      } catch (err) { return failed(err, p); }
    },

    async write(p, content, opts = {}) {
      if (!await known(p)) return { ok: false, needsPermission: true };
      if (!isFable(p) || typeof content !== 'string') return { ok: false, error: 'Fable only saves .fable files' };
      return inTurn(p, async () => {
        try {
          if (opts?.mustExist || opts?.expectHash) {
            const now = await readFile(p); if (!now.ok) return now;
            if (opts.expectHash && now.hash !== opts.expectHash) return { ok: false, conflict: true, hash: now.hash, mtimeMs: now.mtimeMs, size: now.size };
          }
          const bytes = Buffer.from(content, 'utf8');
          await writeWhole(p, bytes);
          const s = await fs.stat(p);
          return { ok: true, path: p, hash: sha256(bytes), mtimeMs: s.mtimeMs, size: s.size };
        } catch (err) { return failed(err, p); }
      });
    },

    // The version that loses goes beside the file, under a name nothing else has.
    async writeConflictCopy(p, content) {
      if (!await known(p) || !isFable(p) || typeof content !== 'string') return { ok: false, error: 'That file wasn’t chosen here' };
      const base = path.basename(p).replace(/\.fable$/i, ''), at = stamp();
      for (let n = 1; n < 100; n++) {
        const copy = path.join(path.dirname(p), `${base} (conflicted copy ${at}${n > 1 ? ` ${n}` : ''}).fable`);
        try {
          await fs.writeFile(copy, content, { flag: 'wx', flush: true });
          return { ok: true, path: await remember(copy) };
        } catch (err) { if (err.code !== 'EEXIST') return { ok: false, error: reason(err) }; }
      }
      return { ok: false, error: 'There are too many copies already' };
    },

    async requestAccess(p) {
      if (await known(p)) return { ok: true };
      if (typeof p !== 'string' || !path.isAbsolute(p) || !canOpen(p)) return { ok: false, missing: true };
      const r = await dialog.showMessageBox(window(), { type: 'question', message: `Let Fable open and save ${path.basename(p)}?`, detail: path.resolve(p),
        buttons: ['Don’t Allow', 'Allow'], defaultId: 0, cancelId: 0 });
      if (r.response !== 1) return { ok: false };
      await remember(p); return { ok: true };
    },

    async show(p) { if (await known(p)) shell.showItemInFolder(p); return { ok: true }; },
    async recent() { return (await list()).slice(0, 10); },
    async remember(p) { if (await known(p)) await remember(p); },
    async takePending() { listening = true; return waiting.splice(0); }
  };

  return {
    api,
    // A file the writer opened from outside. Kept until the page asks, then sent to it.
    async openFromOutside(p, send) { const at = await remember(p); if (listening) send(at); else waiting.push(at); },
    pageLeft() { listening = false; }
  };
}

module.exports = { makeFiles, filesIn, suggested };
