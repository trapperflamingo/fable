// Automatic backups on the web, kept in the browser's Origin Private File System.
//
// Automatic backup used to be desktop-only, so every web user's only safety net was
// remembering to click "Back Up All Projects". OPFS closes that gap in every modern
// browser: it needs no folder picker, no permission prompt and no user gesture per write,
// which is what makes an unattended backup possible at all on the web.
//
// What it is NOT: these files are private to this origin. They are invisible in Finder and
// Explorer, can't be put in a Dropbox or iCloud folder, and don't sync between machines.
// They also share a storage bucket with the IndexedDB copy, so clearing site data takes
// both. It is a net for crashes and mistakes, not an off-device backup — the dialog says
// as much, and "Back Up All Projects" still downloads a real file you can keep elsewhere.
//
// It presents the same calls as the desktop app's window.fableDesktop.backup, so
// auto-backup.js drives either one without caring which it has.
import { logged } from '../core/problems.js';
import { Projects } from '../core/registry.js';

const DIR = 'backups';
const PREFIX = 'Fable Auto-Backup ';
const EXT = '.fablebackup';
const DEFAULTS = { enabled: true, intervalMin: 30, keep: 10 };

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

// Safari shipped createSyncAccessHandle() before createWritable() on OPFS handles, so both
// are tried. The sync handle is worker-only in some engines; where neither works the caller
// gets { ok: false } and automatic backup simply stays off.
async function writeFile(handle, text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof handle.createWritable === 'function') {
    const w = await handle.createWritable();
    try { await w.write(bytes); await w.close(); }
    catch (err) { try { await w.abort(); } catch (_) { /* the first error is the one to report */ } throw err; }
    return;
  }
  if (typeof handle.createSyncAccessHandle === 'function') {
    const h = await handle.createSyncAccessHandle();
    try { h.truncate(0); h.write(bytes, { at: 0 }); h.flush(); }
    finally { h.close(); }
    return;
  }
  throw new Error('This browser cannot write to its private file storage');
}

export const LocalArchive = {
  kind: 'opfs',
  // Tells auto-backup.js there is no folder to choose or reveal.
  hasFolder: false,

  supported() {
    return typeof navigator !== 'undefined' && !!navigator.storage && typeof navigator.storage.getDirectory === 'function';
  },

  async dir() {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(DIR, { create: true });
  },

  // Settings ride along in the project registry, which is already persisted.
  current() { return { ...DEFAULTS, ...(Projects.data.localArchive || {}) }; },

  async get() {
    const s = this.current();
    return { ...s, folder: null, folderOk: true };
  },

  async set(patch) {
    Projects.data.localArchive = { ...this.current(), ...patch };
    Projects.write();
    return this.get();
  },

  async write(content) {
    const s = this.current();
    const name = `${PREFIX}${stamp()}${EXT}`;
    try {
      const dir = await this.dir();
      const handle = await dir.getFileHandle(name, { create: true });
      await writeFile(handle, content);
      const at = new Date().toISOString();
      await this.set({ lastAt: at, lastFile: name, lastError: null });
      await this.prune(s.keep);
      return { ok: true, at, name };
    } catch (err) {
      const message = String(err?.message || err);
      await this.set({ lastError: message });
      return { ok: false, error: message };
    }
  },

  async list() {
    const dir = await this.dir(), out = [];
    for await (const handle of dir.values()) {
      if (handle.kind !== 'file' || !handle.name.endsWith(EXT)) continue;
      const f = await handle.getFile();
      out.push({ name: handle.name, mtime: f.lastModified, size: f.size, auto: handle.name.startsWith(PREFIX) });
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  },

  async read(name) {
    try {
      const dir = await this.dir();
      const f = await (await dir.getFileHandle(name)).getFile();
      return { ok: true, name, content: await f.text() };
    } catch (err) { return { ok: false, error: String(err?.message || err) }; }
  },

  async remove(name) {
    try { (await this.dir()).removeEntry(name); return { ok: true }; }
    catch (err) { return { ok: false, error: String(err?.message || err) }; }
  },

  // Only files this module wrote are cleaned up, matching the desktop behaviour.
  async prune(keep = DEFAULTS.keep) {
    try {
      const auto = (await this.list()).filter(f => f.auto);
      const dir = await this.dir();
      await Promise.all(auto.slice(Math.max(1, keep)).map(f => dir.removeEntry(f.name).catch(logged('couldn’t remove an old backup'))));
    } catch (err) { logged('couldn’t tidy old backups')(err); }
  }
};
