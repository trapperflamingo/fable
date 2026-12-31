// Real .fable files: on disk in the desktop app and in Chrome/Edge (web-files.js), or in Google
// Drive in other browsers (drive-files.js). A project can be linked to a file: every
// change is saved to it automatically, and changes made elsewhere (another computer through
// Dropbox or iCloud, or another app) are picked up. When both sides changed, nothing is
// thrown away: the version that loses is saved as a "conflicted copy" next to the file.
import { openHere } from '../ui/open-here.js';
import { holds, release } from '../core/tabs.js';
import { logged } from '../core/problems.js';
import { activate, createProject, leaveHome, projectSaved } from '../core/calls.js';
import { FableDB } from '../core/db.js';
import { $, atHome, toast } from '../core/dom.js';
import { Projects } from '../core/registry.js';
import { BACKUP_FORMAT, sanitizeProject } from '../core/sanitize.js';
import { S, flushSaves, savedLabel } from '../core/state.js';
import { esc, relTime } from '../core/utils.js';
import { openRestoreModal, readBackupFile } from './backup.js';
import { WebFiles, browserFilesSupported, isBrowserPath } from './web-files.js';
import { DriveFiles, driveIdOf, isDrivePath } from './drive-files.js';
import { closeModal, openModal } from '../ui/modal.js';

/* ---------- Pure helpers (unit tested) ---------- */
export const fileName = (p) => String(p || '').split(/[\\/]/).pop();
// Browser files have no real folder path, only a name.
export const displayPath = (p) => (isBrowserPath(p) ? fileName(p) : isDrivePath(p) ? `Google Drive · ${fileName(p)}` : String(p || ''));
export const serializeProject = (proj) => JSON.stringify(proj, null, 2);
export function samePath(a, b, platform) {
  if (!a || !b) return false;
  if (isDrivePath(a) || isDrivePath(b)) return driveIdOf(a) === driveIdOf(b);
  return platform === 'win32' || platform === 'darwin' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
// What to do after comparing the file on disk with what this project last wrote or read.
//   none: in sync · write: only we changed · load: only the file changed · conflict: both changed
export function decideSync({ diskChanged, localDirty }) {
  if (diskChanged) return localDirty ? 'conflict' : 'load';
  return localDirty ? 'write' : 'none';
}

// The desktop app keeps files on disk and, when you choose, in Google Drive. Each call goes
// to whichever one holds that file.
export function desktopRouter(local, drive) {
  const pick = (p) => (isDrivePath(p) ? drive : local);
  return {
    kind: 'desktop', canShow: true, local, drive,
    init: () => drive.init(),
    openDialog: () => local.openDialog(),
    saveDialog: (title) => local.saveDialog(title),
    read: (p) => pick(p).read(p),
    check: (p, known) => pick(p).check(p, known),
    write: (p, content, opts) => pick(p).write(p, content, opts),
    writeConflictCopy: (p, content, target) => pick(p).writeConflictCopy(p, content, target),
    show: (p) => pick(p).show(p),
    requestAccess: (p) => (isDrivePath(p) ? drive.requestAccess(p) : Promise.resolve({ ok: true })),
    recent: () => local.recent(),
    remember: (p) => (isDrivePath(p) ? Promise.resolve() : local.remember(p)),
    takePending: () => local.takePending(),
    onOpenPath: (fn) => local.onOpenPath(fn),
    openSettings: () => drive.openSettings()
  };
}

const platform = () => (typeof window !== 'undefined' && window.fableDesktop?.platform) || '';
const SAVE_DELAY = 1200;
const CHECK_EVERY = 15000;
const DEFAULT_TITLE = 'Fable';
const NOT_HERE = 'Chrome, Edge, and the Fable desktop app';

export const FileLink = {
  api: (typeof window !== 'undefined' && window.fableDesktop && window.fableDesktop.files)
    ? (window.fableDesktop.drive ? desktopRouter(window.fableDesktop.files, DriveFiles) : window.fableDesktop.files)
    : (browserFilesSupported() ? WebFiles : (typeof window !== 'undefined' && typeof fetch === 'function' ? DriveFiles : null)),
  get available() { return !!this.api; },
  get inBrowser() { return this.api === WebFiles; },
  // Desktop app with both places to save.
  get both() { return !!this.api && this.api.kind === 'desktop'; },
  // Whether Google Drive is offered at all.
  get hasDrive() { return this.api === DriveFiles || this.both; },
  // Whether the active project's file is in Google Drive (always, in Firefox and Safari).
  get inDrive() { return this.api === DriveFiles || (this.both && isDrivePath(this.active()?.file?.path)); },
  get onWeb() { return this.api === WebFiles || this.api === DriveFiles; },
  // Wording that depends on where files live.
  get words() {
    return this.inDrive
      ? { where: 'in Google Drive', saveTo: 'Save to Drive…', open: 'Open from Drive…', show: 'Open in Google Drive', allow: 'Sign In',
          ask: (n) => `Sign in to Google Drive to keep saving to ${n}`, denied: (n) => `Fable can't save to ${n} until you sign in to Google Drive. Your work is still saved in Fable.`,
          missing: (n) => `Can't find ${n} in Google Drive. It may have been deleted or moved to the trash. Your work is still saved in Fable.` }
      : { where: 'on disk', saveTo: 'Save to File…', open: 'Open File…', show: 'Show in Folder', allow: 'Allow',
          ask: (n) => `Allow Fable to keep saving to ${n}`, denied: (n) => `Fable can't save to ${n} until you allow it. Your work is still saved in Fable.`,
          missing: (n) => `Can't find ${n}. Your work is still saved in Fable.` };
  },
  timer: null, writing: null, syncing: false,
  issue: null, // { entryId, kind: 'missing' | 'conflict' | 'error', message, theirs }
  lastToast: null,

  // Not while another tab has the project: this one's copy is out of date.
  active() { const e = Projects.active(); return e && e.file && e.file.path && holds(e.dbName) ? e : null; },
  issueFor(e) { return e && this.issue && this.issue.entryId === e.id ? this.issue : null; },
  setIssue(e, issue) { this.issue = issue ? { entryId: e.id, ...issue } : null; renderFileChip(); },
  findLinked(p) { return Projects.data.projects.find(e => e.file && samePath(e.file.path, p, platform())) || null; },

  async init() {
    if (!this.api) return;
    this.api.onOpenPath((p) => { void openFilePath(p); });
    if (this.api.listenForLaunches) this.api.listenForLaunches();
    if (this.api.init) { try { await this.api.init(); } catch (err) { logged('couldn’t start file saving')(err); } }
    window.addEventListener('focus', () => { void this.sync(); });
    if (this.onWeb) {
      // A web page can't hold the tab open while it saves, so write as soon as it's hidden.
      // Anything that doesn't make it is still in Fable and is written on the next visit.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushSaves().then(() => this.flush()); });
      window.addEventListener('pagehide', () => { void this.flush(); });
    }
    setInterval(() => { if (document.visibilityState === 'visible') void this.sync(); }, CHECK_EVERY);
    renderFileChip();
    if (this.active()) await this.sync();
    let pending = [];
    try { pending = await this.api.takePending(); } catch (err) { logged('couldn’t take the file it was opened with')(err); }
    for (const p of pending) await openFilePath(p);
  },

  // Called after each successful save to this device's storage.
  markDirty() {
    const e = this.active(); if (!e) return;
    if (!e.file.dirty) { e.file.dirty = true; Projects.write(); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, SAVE_DELAY);
    renderFileChip();
  },

  // Write pending changes to the active project's file now.
  async flush() {
    clearTimeout(this.timer); this.timer = null;
    while (this.writing) await this.writing;
    const e = this.active();
    if (!e || !e.file.dirty || this.issueFor(e)) return null;
    this.writing = this.writeNow(e).finally(() => { this.writing = null; renderFileChip(); });
    return this.writing;
  },

  async writeNow(e) {
    const f = e.file;
    f.dirty = false;
    let res;
    try {
      res = await this.api.write(f.path, serializeProject(S.state), f.hash ? { expectHash: f.hash, mustExist: true } : {});
    } catch (err) { res = { ok: false, error: String(err?.message || err) }; }
    if (res.ok) {
      if (res.path && isDrivePath(res.path)) f.path = res.path; // picks up a rename in Drive
      Object.assign(f, { hash: res.hash, mtimeMs: res.mtimeMs, size: res.size, savedAt: new Date().toISOString() });
      Projects.write();
      return res;
    }
    f.dirty = true; Projects.write();
    if (res.conflict) this.openConflict(e, res);
    else if (res.missing) this.setMissing(e);
    else if (res.needsPermission) this.setNeedsPermission(e);
    else {
      this.setIssue(e, { kind: 'error', message: res.error });
      this.toastOnce(`Couldn't save to ${fileName(f.path)}: ${res.error}`);
    }
    return res;
  },

  toastOnce(msg, label, fn) {
    if (this.lastToast === msg) return;
    this.lastToast = msg;
    toast(msg, label, fn);
  },

  setMissing(e) {
    this.setIssue(e, { kind: 'missing' });
    this.toastOnce(this.words.missing(fileName(e.file.path)), 'Options', () => openFileModal());
  },

  setNeedsPermission(e) {
    this.setIssue(e, { kind: 'permission' });
    this.toastOnce(this.words.ask(fileName(e.file.path)), this.words.allow, () => this.reconnect(e));
  },

  // Ask the browser for edit access again (must run from a click or key press).
  async reconnect(e = this.active()) {
    if (!e?.file || !this.api.requestAccess) return false;
    const r = await this.api.requestAccess(e.file.path);
    if (r.missing) { this.setMissing(e); return false; }
    if (!r.ok) { toast(r.error && this.inDrive ? `${r.error}. Your work is still saved in Fable.` : this.words.denied(fileName(e.file.path))); return false; }
    this.setIssue(e, null); this.lastToast = null;
    await this.sync();
    return true;
  },

  // Compare the active project with its file and bring them back in sync.
  async sync() {
    const e = this.active();
    if (!e || this.syncing) return;
    const cur = this.issueFor(e);
    if (cur && cur.kind === 'conflict') return;
    this.syncing = true;
    try {
      await flushSaves();
      while (this.writing) await this.writing;
      const f = e.file;
      const r = await this.api.check(f.path, f.hash ? { hash: f.hash, mtimeMs: f.mtimeMs, size: f.size } : null);
      if (Projects.active() !== e) return;
      if (!r.ok) {
        if (r.missing) { if (!cur) this.setMissing(e); }
        else if (r.needsPermission) { if (cur?.kind !== 'permission') this.setNeedsPermission(e); }
        else this.setIssue(e, { kind: 'error', message: r.error });
        return;
      }
      if (cur) { this.setIssue(e, null); this.lastToast = null; }
      if (!r.changed) { f.mtimeMs = r.mtimeMs; f.size = r.size; }
      const action = decideSync({ diskChanged: r.changed, localDirty: !!f.dirty });
      if (action === 'write') await this.flush();
      else if (action === 'load') await this.loadFromDisk(e);
      else if (action === 'conflict') this.openConflict(e, r);
    } catch (_) {
      // Checking again on the next focus or timer tick is enough.
    } finally {
      this.syncing = false;
      renderFileChip();
    }
  },

  // Replace the project with the file's version (the file changed and we had nothing new).
  async loadFromDisk(e, { quiet = false } = {}) {
    const r = await this.api.read(e.file.path);
    if (!r.ok) { if (r.missing) this.setMissing(e); else if (r.needsPermission) this.setNeedsPermission(e); return false; }
    const clean = parseProjectFile(r.content);
    if (!clean.ok) { this.openConflict(e, { ...r, invalid: clean.error }); return false; }
    const proj = clean.project;
    // Keep this window's place (view and open scene) when the file came from elsewhere.
    if (Projects.active() === e && S.state?.meta) {
      if (S.state.meta.activeView) proj.meta.activeView = S.state.meta.activeView;
      if (proj.documents.some(d => d.id === S.state.meta.activeDocId)) proj.meta.activeDocId = S.state.meta.activeDocId;
    }
    await FableDB.saveFull(proj, e.dbName);
    Object.assign(e, Projects.summarize(proj));
    Object.assign(e.file, { hash: r.hash, mtimeMs: r.mtimeMs, size: r.size, dirty: false });
    Projects.write();
    if (Projects.active() === e) await activate(e, proj, { stay: atHome() });
    if (!quiet) toast(`Loaded the latest version of ${fileName(e.file.path)}`);
    return true;
  },

  openConflict(e, theirs) {
    this.setIssue(e, { kind: 'conflict', theirs: { hash: theirs.hash, invalid: theirs.invalid || null } });
    openConflictModal(e);
  },

  // Called by activate() after another project becomes the active one.
  onActivated() {
    if (!this.api) return;
    renderFileChip();
    if (this.active()) void this.sync();
  }
};

projectSaved.on(() => FileLink.markDirty());

/* ---------- Opening and saving ---------- */
function parseProjectFile(text) {
  let data;
  try { data = JSON.parse(text); } catch (_) { return { ok: false, error: "This file isn't a Fable project" }; }
  if (data?.format === BACKUP_FORMAT) return { ok: false, backup: true, error: 'This is a full backup, not a single project' };
  return sanitizeProject(data);
}

async function openFromRead(r) {
  const name = fileName(r.path);
  const linked = FileLink.findLinked(r.path);
  if (linked) {
    void FileLink.api.remember(r.path);
    closeModal();
    if (linked.id === Projects.data.activeId) { leaveHome(); await FileLink.sync(); toast(`${name} is already open`); return; }
    await flushSaves();
    if (!await openHere(linked)) return;
    const proj = await FableDB.tryLoad(linked.dbName);
    if (!proj?.meta) { release(linked.dbName); toast(`Couldn't open "${linked.title}"`); return; }
    try { await activate(linked, proj); } // checks the file for newer changes
    catch (_) { toast(`${name} is damaged and couldn’t be opened`); return; }
    toast(`Opened ${name}`);
    return;
  }
  const clean = parseProjectFile(r.content);
  if (clean.backup) {
    const parsed = readBackupFile(r.content);
    if (parsed.ok) openRestoreModal(parsed, name); else toast(parsed.error);
    return;
  }
  if (!clean.ok) { toast(`Couldn't open ${name}: ${clean.error}`); return; }
  try { await createProject(clean.project, { file: { path: r.path, hash: r.hash, mtimeMs: r.mtimeMs, size: r.size, dirty: false, savedAt: null } }); }
  catch (_) { toast(`${name} is damaged, so it wasn’t opened`); return; }
  toast(`Opened ${name}. Changes save to this file automatically.`);
}

export async function openFilePath(p) {
  if (!FileLink.available) return;
  const r = await FileLink.api.read(p);
  if (!r.ok) {
    if (r.needsPermission && FileLink.api.requestAccess) {
      toast(`Allow Fable to open ${fileName(p)}`, 'Allow', async () => { if ((await FileLink.api.requestAccess(p)).ok) void openFilePath(p); });
      return;
    }
    toast(r.missing ? `Can't find ${fileName(p)}` : `Couldn't open ${fileName(p)}: ${r.error}`); return;
  }
  await openFromRead(r);
}

// `where` is 'drive' to open from Google Drive in the desktop app; otherwise it's a file on disk.
export async function openFileDialog(where) {
  if (!FileLink.available) { toast(`Opening .fable files directly works in ${NOT_HERE}. Use Import instead.`); return; }
  const r = await (where === 'drive' && FileLink.both ? DriveFiles : FileLink.api).openDialog();
  if (!r.ok) { if (!r.canceled) toast(`Couldn't open ${fileName(r.path)}: ${r.error}`); return; }
  await openFromRead(r);
}

// In the desktop app `where` picks 'drive' or 'disk'. Without it, Save As stays where the
// project's file already is (a new file goes on disk).
export async function saveProjectAs(where) {
  if (!FileLink.available) { toast(`Saving to a file works in ${NOT_HERE}. Use Export .fable to download a copy.`); return; }
  await flushSaves();
  const e = Projects.active(); if (!e) return;
  const toDrive = FileLink.both && (where === 'drive' || (where !== 'disk' && isDrivePath(e.file?.path)));
  const res = await (toDrive ? DriveFiles : FileLink.api).saveDialog(S.state.meta.title || 'Untitled');
  if (!res.ok) { if (res.error) toast(res.error); return; }
  await flushSaves();
  const w = await FileLink.api.write(res.path, serializeProject(S.state), { remember: true });
  if (!w.ok) { toast(`Couldn't save to ${fileName(res.path)}: ${w.error}`); return; }
  // A file belongs to one project at a time.
  Projects.data.projects.forEach(p => { if (p !== e && p.file && samePath(p.file.path, w.path, platform())) delete p.file; });
  e.file = { path: w.path, hash: w.hash, mtimeMs: w.mtimeMs, size: w.size, dirty: false, savedAt: new Date().toISOString() };
  Projects.write();
  FileLink.setIssue(e, null); FileLink.lastToast = null;
  closeModal();
  toast(`Saved to ${fileName(w.path)}. Changes now save to this file automatically.`);
}

// Ctrl/Cmd+S and File → Save.
export async function saveNow() {
  const pre = FileLink.active();
  if (pre && FileLink.issueFor(pre)?.kind === 'permission') { if (await FileLink.reconnect(pre)) toast(`Saved to ${fileName(pre.file.path)}`); return; }
  await flushSaves();
  const e = FileLink.active();
  if (!e) {
    if (FileLink.available) toast('Saved in Fable', FileLink.words.saveTo, () => saveProjectAs());
    else toast(savedLabel());
    return;
  }
  const issue = FileLink.issueFor(e);
  if (issue?.kind === 'permission') { if (await FileLink.reconnect(e)) toast(`Saved to ${fileName(e.file.path)}`); return; }
  if (issue) { openFileModal(); return; }
  e.file.dirty = true;
  const res = await FileLink.flush();
  if (res?.ok) toast(`Saved to ${fileName(e.file.path)}`);
}

export function unlinkFile(e = FileLink.active()) {
  if (!e?.file) return;
  const name = fileName(e.file.path);
  delete e.file; Projects.write();
  if (FileLink.issue?.entryId === e.id) FileLink.issue = null;
  renderFileChip();
  toast(`Stopped saving to ${name}. The file stays where it is.`);
}

export function showFileInFolder(e = FileLink.active()) {
  if (e?.file && FileLink.inDrive) void FileLink.api.show(e.file.path);
  else if (e?.file && FileLink.api.canShow === false) toast('Browsers don\'t let web pages open folders. Find the file where you saved it.');
  else if (e?.file) void FileLink.api.show(e.file.path);
  else toast('This project isn\'t saved to a file yet', 'Save As…', () => saveProjectAs());
}

/* ---------- Conflicts ---------- */
async function resolveConflict(e, choice) {
  const api = FileLink.api, f = e.file, name = fileName(f.path);
  const issue = FileLink.issueFor(e);
  if (!issue || issue.kind !== 'conflict') return;
  // In the browser the copy's location must be picked right away, while the click still counts.
  let target;
  if (api.pickConflictCopy) {
    const pick = await api.pickConflictCopy(f.path);
    if (!pick.ok) { if (!pick.canceled) toast(`Couldn't keep the other version: ${pick.error}`); else toast('Nothing changed. Choose where to keep the other version to continue.'); return; }
    target = pick.target;
  }
  await flushSaves();
  if (choice === 'mine') {
    const theirs = await api.read(f.path);
    let copy = null;
    if (theirs.ok) {
      const c = await api.writeConflictCopy(f.path, theirs.content, target);
      if (!c.ok) { toast(`Couldn't keep the other version: ${c.error}`); return; }
      copy = c.path;
    }
    const w = await api.write(f.path, serializeProject(S.state), {});
    if (!w.ok) { toast(`Couldn't save to ${name}: ${w.error}`); return; }
    Object.assign(f, { hash: w.hash, mtimeMs: w.mtimeMs, size: w.size, dirty: false, savedAt: new Date().toISOString() });
    Projects.write();
    FileLink.setIssue(e, null);
    closeModal();
    toast(copy ? `Kept your version. The other one is saved as ${fileName(copy)}` : `Saved your version to ${name}`);
  } else {
    const c = await api.writeConflictCopy(f.path, serializeProject(S.state), target);
    if (!c.ok) { toast(`Couldn't keep your version: ${c.error}`); return; }
    FileLink.setIssue(e, null);
    closeModal();
    const ok = await FileLink.loadFromDisk(e, { quiet: true });
    if (ok) toast(`Loaded the file's version. Yours is saved as ${fileName(c.path)}`);
  }
}

export function openConflictModal(e = FileLink.active()) {
  const issue = FileLink.issueFor(e);
  if (!e || !issue || issue.kind !== 'conflict') return;
  const name = esc(fileName(e.file.path)), invalid = issue.theirs?.invalid;
  openModal(`<div class="modal-head"><strong>${name} changed ${FileLink.words.where}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">
      <div class="fs-base">${invalid
        ? `The file was replaced with something Fable can't read (${esc(invalid)}), while you have changes that aren't in it yet.`
        : 'Another app or computer (for example through Dropbox or iCloud) changed this file while you had changes here that aren\'t in it yet.'}</div>
      <div class="muted fs-base">${FileLink.inDrive
        ? 'Whichever version you don\'t pick is saved next to the file in Google Drive as a "conflicted copy", so nothing is lost.'
        : FileLink.inBrowser
        ? 'Whichever version you don\'t pick is saved as a "conflicted copy". Your browser asks where to put it (the same folder is suggested), so nothing is lost.'
        : 'Whichever version you don\'t pick is saved next to the file as a "conflicted copy", so nothing is lost.'}</div>
      <div class="flex gap-1 wrap justify-end">
        <button class="btn btn-surface" data-close-modal>Decide Later</button>
        ${invalid ? '' : '<button id="cf-theirs" class="btn btn-surface">Use the File\'s Version</button>'}
        <button id="cf-mine" class="btn btn-cyan">Keep My Version</button>
      </div>
      <div class="muted fs-sm">Until you decide, Fable keeps saving your changes here but not to the file.</div>
    </div>`);
  $('cf-mine').onclick = () => resolveConflict(e, 'mine');
  if ($('cf-theirs')) $('cf-theirs').onclick = () => resolveConflict(e, 'theirs');
}

/* ---------- UI ---------- */
function chipState(e) {
  if (!e) return { cls: 'muted', label: FileLink.words.saveTo,
    title: FileLink.inDrive ? 'This project is saved in this browser only. Save it to Google Drive to keep it safe and open it anywhere.'
    : 'This project is saved in Fable only. Save it to a .fable file you can sync or back up.' };
  const issue = FileLink.issueFor(e), name = fileName(e.file.path);
  if (issue?.kind === 'conflict') return { cls: 'pink', label: name, title: `${name} changed ${FileLink.words.where}. Click to choose a version.` };
  if (issue?.kind === 'missing') return { cls: 'pink', label: name, title: `Can't find ${displayPath(e.file.path)}` };
  if (issue?.kind === 'permission')
    return { cls: 'gold', label: name,
    title: FileLink.inDrive ? `Click to sign in to Google Drive and keep saving to ${name}` : `Click to let Fable keep saving to ${name}` };
  if (issue?.kind === 'error') return { cls: 'pink', label: name, title: `Couldn't save: ${issue.message}` };
  if (e.file.dirty || FileLink.writing) return { cls: 'gold', label: name, title: `Saving to ${displayPath(e.file.path)}…` };
  return { cls: 'green', label: name, title: `Saved to ${displayPath(e.file.path)}` };
}

export function renderFileChip() {
  if (typeof document === 'undefined') return;
  const btn = $('btn-file');
  if (!btn) return;
  if (!FileLink.available) { btn.classList.add('hidden'); return; }
  const e = FileLink.active(), st = chipState(e);
  btn.classList.remove('hidden');
  btn.classList.toggle('is-linked', !!e);
  btn.title = st.title;
  btn.innerHTML = `${e ? `<span class="${st.cls}" aria-hidden="true">●</span>` : ''}<span class="file-chip-name">${esc(st.label)}</span>`;
  btn.setAttribute('aria-label', st.title.includes(st.label) ? st.title : `${st.label} ${st.title}`);
  document.title = e ? `${fileName(e.file.path)} — Fable` : DEFAULT_TITLE;
}

export function openFileModal() {
  if (!FileLink.available) { toast(`Saving to a file works in ${NOT_HERE}`); return; }
  const e = FileLink.active();
  if (e && FileLink.issueFor(e)?.kind === 'conflict') { openConflictModal(e); return; }
  if (e && FileLink.issueFor(e)?.kind === 'permission') { void FileLink.reconnect(e); return; }
  const issue = FileLink.issueFor(e);
  const status = !e ? '<span class="muted">●</span> Saved in Fable only'
    : issue?.kind === 'missing' && FileLink.inDrive
      ? '<span class="pink">●</span> Can\'t find the file in Google Drive. It may have been deleted or moved to the trash. Your work is '
      + 'still saved in Fable. Restore it from the Drive trash, or use Save As to make a new one.'
    : issue?.kind === 'missing' ? '<span class="pink">●</span> Can\'t find the file. It may have been moved, renamed, or be on a drive that isn\'t connected. Your work is still saved in Fable.'
    : issue?.kind === 'permission'
      ? (FileLink.inDrive ? '<span class="gold">●</span> Sign in to Google Drive again to keep saving to this file.'
      : '<span class="gold">●</span> Your browser needs permission again to save to this file.')
    : issue?.kind === 'error' ? `<span class="pink">●</span> Couldn't save: ${esc(issue.message)}`
    : e.file.dirty ? '<span class="gold">●</span> Saving…'
    : `<span class="green">●</span> Saved to the file${e.file.savedAt ? ` ${esc(relTime(e.file.savedAt))}` : ''}`;
  openModal(`<div class="modal-head"><strong>Project File</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body">
      ${e ? `<div class="card ab-folder">
          <div class="label-xs mb-1">File</div>
          <div class="mono ab-path" title="${esc(displayPath(e.file.path))}">${esc(displayPath(e.file.path))}</div>
          ${FileLink.inBrowser ? '<div class="muted fs-sm mt-1">Browsers don\'t show web pages which folder a file is in. It\'s wherever you saved or opened it.</div>' : ''}
        </div>` : `<div class="muted fs-base">${FileLink.inDrive
          ? 'This browser can\'t save to files on your computer, but Fable can keep this project in a .fable file in your Google Drive. '
            + 'Every change is saved there automatically, and changes made on your other computers are picked up. Google asks you to sign '
            + 'in about once an hour while you write.'
          : FileLink.both
          ? 'Save this project as a .fable file in a folder you choose (such as Dropbox or iCloud Drive) or in your Google Drive. Fable '
            + 'then saves every change to the file automatically and picks up changes made on your other computers, including Fable on the web.'
          : 'Save this project as a .fable file to keep it in a folder you choose, such as Dropbox or iCloud Drive. Fable then saves every '
            + 'change to the file automatically and picks up changes made on your other computers.'}${FileLink.inBrowser
            ? ' Your browser may ask for permission to edit the file, including after you reopen Fable.' : ''}</div>`}
      <div id="fl-status" class="fs-base">${status}</div>
      <div class="flex gap-1 wrap">
        ${e && FileLink.api.canShow !== false ? `<button id="fl-show" class="btn btn-surface">${FileLink.words.show}</button>` : ''}
        ${FileLink.both ? `<button id="fl-save-as" class="btn ${e && issue?.kind !== 'missing' ? 'btn-surface' : 'btn-cyan'}">${e ? 'Save As File…' : 'Save to File…'}</button>
        <button id="fl-save-drive" class="btn ${e && issue?.kind !== 'missing' ? 'btn-surface' : 'btn-cyan'}">Save to Google Drive…</button>
        <button id="fl-open" class="btn btn-surface">Open File…</button>
        <button id="fl-open-drive" class="btn btn-surface">Open from Google Drive…</button>`
        : `<button id="fl-save-as" class="btn ${e && issue?.kind !== 'missing' ? 'btn-surface' : 'btn-cyan'}">${e ? 'Save As…' : FileLink.words.saveTo}</button>
        <button id="fl-open" class="btn btn-surface">${FileLink.words.open}</button>`}
        ${FileLink.hasDrive ? '<button id="fl-drive" class="btn btn-surface">Google Drive Settings…</button>' : ''}
        ${e ? '<button id="fl-unlink" class="btn btn-surface">Stop Saving to File</button>' : ''}
      </div>
      ${e ? '<div class="muted fs-sm">The project is also kept in Fable, so it opens even when the file is unavailable. If the file and '
        + 'Fable both change, you choose which version to keep and the other is saved as a copy.</div>' : ''}
    </div>`);
  if ($('fl-show')) $('fl-show').onclick = () => showFileInFolder(e);
  $('fl-save-as').onclick = () => saveProjectAs(FileLink.both ? 'disk' : undefined);
  $('fl-open').onclick = () => openFileDialog();
  if ($('fl-save-drive')) $('fl-save-drive').onclick = () => saveProjectAs('drive');
  if ($('fl-open-drive')) $('fl-open-drive').onclick = () => openFileDialog('drive');
  if ($('fl-drive')) $('fl-drive').onclick = () => FileLink.api.openSettings();
  if ($('fl-unlink')) $('fl-unlink').onclick = () => { unlinkFile(e); closeModal(); };
}
