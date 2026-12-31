// Automatic backups to a folder: the same calls and answers as fable/js/features/local-archive.js.
// They're on from the start, in "Fable Backups" in the writer's documents, until they choose otherwise.
const fs = require('node:fs/promises');
const path = require('node:path');
const { dialog, shell } = require('electron');
const { Store, reason, stamp, writeWhole } = require('./store');

const PREFIX = 'Fable Auto-Backup ', EXT = '.fablebackup';
const between = (n, low, high, start) => (Number.isFinite(+n) ? Math.min(high, Math.max(low, Math.round(+n))) : start);

function makeBackups({ folder, documents, window }) {
  const first = path.join(documents(), 'Fable Backups');
  const store = new Store(path.join(folder, 'backups.json'), { enabled: true, intervalMin: 30, keep: 10, folder: first, lastAt: null, lastFile: null, lastError: null });
  const isFolder = (p) => fs.stat(p).then(s => s.isDirectory(), () => false);
  async function get() {
    const s = await store.get();
    // The starting folder is made by the first backup, so it needn't be there yet.
    const folderOk = !!s.folder && (await isFolder(s.folder) || (s.folder === first && await isFolder(path.dirname(first))));
    return { ...s, folderOk };
  }
  const save = async (patch) => { await store.set(patch).catch(err => console.warn('Fable couldn’t store the backup settings:', err.message)); return get(); };
  const named = (name) => typeof name === 'string' && name === path.basename(name) && name.endsWith(EXT);

  async function list() {
    const { folder: at } = await store.get(), out = [];
    let names = [];
    try { names = await fs.readdir(at); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    for (const name of names.filter(named)) {
      try { const s = await fs.stat(path.join(at, name)); if (s.isFile()) out.push({ name, mtime: s.mtimeMs, size: s.size, auto: name.startsWith(PREFIX) }); }
      catch { /* gone since the folder was read */ }
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  }

  return {
    get, list,
    // Only what the settings window changes: never the folder, which needs a file window.
    set: (patch) => save({
      ...(typeof patch?.enabled === 'boolean' && { enabled: patch.enabled }),
      ...(patch?.intervalMin !== undefined && { intervalMin: between(patch.intervalMin, 5, 10080, 30) }),
      ...(patch?.keep !== undefined && { keep: between(patch.keep, 1, 500, 10) })
    }),
    async write(content) {
      const s = await get();
      if (typeof content !== 'string' || !content) return { ok: false, error: 'There was nothing to back up' };
      if (!s.folderOk) { const error = 'the backup folder can’t be found'; await save({ lastError: error }); return { ok: false, error }; }
      const name = `${PREFIX}${stamp()}${EXT}`, at = new Date().toISOString();
      try {
        await fs.mkdir(s.folder, { recursive: true });
        await writeWhole(path.join(s.folder, name), content);
      } catch (err) { const error = reason(err); await save({ lastError: error }); return { ok: false, error }; }
      await save({ lastAt: at, lastFile: name, lastError: null });
      // Old ones go only once the new one is safely there, and only ones Fable made itself.
      try { for (const f of (await list()).filter(x => x.auto && x.name !== name).slice(Math.max(0, s.keep - 1))) await fs.rm(path.join(s.folder, f.name)); }
      catch (err) { console.warn('Fable couldn’t remove an old backup:', err.message); }
      return { ok: true, at, name };
    },
    async read(name) {
      if (!named(name)) return { ok: false, error: 'That isn’t a backup' };
      try { return { ok: true, name, content: await fs.readFile(path.join((await store.get()).folder, name), 'utf8') }; }
      catch (err) { return { ok: false, error: `Couldn’t read that backup: ${reason(err)}` }; }
    },
    async chooseFolder() {
      const s = await get();
      const r = await dialog.showOpenDialog(window(), { title: 'Choose a Folder for Backups', defaultPath: s.folderOk ? s.folder : documents(), properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { ...s, canceled: true };
      return save({ folder: r.filePaths[0], lastError: null });
    },
    async openFolder() { const s = await get(); await fs.mkdir(s.folder, { recursive: true }).catch(() => { /* said by the settings window */ }); await shell.openPath(s.folder); }
  };
}
module.exports = { makeBackups };
