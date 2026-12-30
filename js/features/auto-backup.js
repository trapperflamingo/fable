// Automatic backups to a chosen folder (desktop app only).
import { holds } from '../core/tabs.js';
import { logged } from '../core/problems.js';
import { dataChanged } from '../core/calls.js';
import { $, toast } from '../core/dom.js';
import { Projects } from '../core/registry.js';
import { esc, fmtBytes, relTime } from '../core/utils.js';
import { buildBackupFile, openRestoreModal, readBackupFile } from './backup.js';
import { LocalArchive } from './local-archive.js';
import { openModal } from '../ui/modal.js';

/* ==========================================================================
   AUTOMATIC BACKUPS (desktop app only)
   ========================================================================== */
export const AutoBackup = {
  // The desktop app writes to a folder you choose; on the web the Origin Private File
  // System stands in, which has no folder but needs no permission either.
  api: (typeof window !== 'undefined' && window.fableDesktop && window.fableDesktop.backup)
    || (LocalArchive.supported() ? LocalArchive : null),
  settings: null, dirty: false, running: null, timer: null, lastShownError: null,
  get available() { return !!this.api; },
  // False where backups go to browser-private storage rather than a folder on disk.
  get hasFolder() { return !!this.api && this.api.hasFolder !== false; },
  async init() {
    if (!this.api) return;
    try { this.settings = await this.api.get(); }
    catch (err) { logged('couldn’t start automatic backups')(err); this.notifyError('the settings couldn’t be read'); return; }
    this.timer = setInterval(() => { void this.tick(); }, 60000);
    if (this.settings.enabled && this.settings.lastError) this.notifyError(this.settings.lastError);
  },
  markDirty() { this.dirty = true; },
  // Final backup when the desktop app closes (see main.js).
  async beforeQuit() {
    if (this.api && this.settings?.enabled && this.settings.folderOk !== false && (this.dirty || !this.settings.lastAt)) await this.run();
  },
  isDue() {
    const st = this.settings;
    if (!st?.enabled || !this.dirty) return false;
    if (this.hasFolder && !st.folder) return false;
    return !st.lastAt || Date.now() - Date.parse(st.lastAt) >= st.intervalMin * 60000;
  },
  // A tab that has handed its project over has an old copy of it, so the other one backs up.
  async tick() { if (this.isDue() && holds(Projects.active()?.dbName)) await this.run(); },
  notifyError(err) {
    if (this.lastShownError === err) return;
    this.lastShownError = err;
    toast(`Automatic backup failed: ${err}`, 'Settings', () => openAutoBackupModal());
  },
  run() {
    if (!this.api) return Promise.resolve({ ok: false, error: 'Desktop only' });
    if (this.running) return this.running;
    this.running = (async () => {
      const wasDirty = this.dirty; this.dirty = false;
      let res;
      try { res = await this.api.write(JSON.stringify(await buildBackupFile())); }
      catch (err) { res = { ok: false, error: String(err?.message || err) }; }
      try { this.settings = await this.api.get(); } catch (err) { logged('couldn’t reread the backup settings')(err); }
      if (res.ok) {
        this.lastShownError = null;
        Projects.data.lastBackupAt = res.at; Projects.write();
      } else {
        if (wasDirty) this.dirty = true;
        this.notifyError(res.error);
      }
      if (!$('modal-bg').classList.contains('hidden') && $('ab-status')) renderAutoBackupStatus();
      return res;
    })().finally(() => { this.running = null; });
    return this.running;
  }
};

dataChanged.on(() => AutoBackup.markDirty());

export const INTERVAL_LABELS = { 15: 'Every 15 minutes', 30: 'Every 30 minutes', 60: 'Every hour', 240: 'Every 4 hours', 1440: 'Once a day' };

export function renderAutoBackupStatus() {
  const st = AutoBackup.settings || {}, el = $('ab-status'); if (!el) return;
  let html;
  if (AutoBackup.hasFolder && !st.folder) html = '<span class="gold">●</span> Choose a folder to turn on automatic backups.';
  else if (AutoBackup.hasFolder && !st.folderOk) html = `<span class="pink">●</span> Can't find this folder. Reconnect the drive or choose another folder.`;
  else if (st.lastError && st.enabled) html = `<span class="pink">●</span> Last attempt failed: ${esc(st.lastError)}`;
  else if (!st.enabled) html = '<span class="muted">●</span> Automatic backups are off.';
  else if (st.lastAt) html = `<span class="green">●</span> Last automatic backup ${esc(relTime(st.lastAt))}${st.lastFile ? ` · <span class="mono">${esc(st.lastFile)}</span>` : ''}`;
  else html = '<span class="gold">●</span> No automatic backup yet.';
  el.innerHTML = html;
}

export async function renderAutoBackupList() {
  const box = $('ab-list'); if (!box) return;
  let files = [];
  try { files = await AutoBackup.api.list(); }
  catch (err) { logged('couldn’t list the backups')(err); box.innerHTML = '<div class="pink fs-base">The backups couldn’t be read. Close this and try again.</div>'; return; }
  if (!files.length) { box.innerHTML = '<div class="muted fs-base">No backups in this folder yet.</div>'; return; }
  box.innerHTML = files.slice(0, 8).map(f => `<div class="card project-row py-2 px-3">
        <div class="project-row-main cursor-default">
          <div class="project-row-title mono fs-base">${esc(f.name)}</div>
          <div class="muted project-row-meta">${esc(new Date(f.mtime).toLocaleString())} · ${esc(fmtBytes(f.size))}${f.auto ? '' : ' · saved manually'}</div>
        </div>
        <button class="btn btn-surface" data-ab-restore="${esc(f.name)}">Restore…</button>
      </div>`).join('');
  box.querySelectorAll('[data-ab-restore]').forEach(b => b.onclick = async () => {
    const r = await AutoBackup.api.read(b.dataset.abRestore);
    if (!r.ok) { toast(r.error || "Couldn't read that backup"); return; }
    const parsed = readBackupFile(r.content);
    if (!parsed.ok) { toast(parsed.error); return; }
    openRestoreModal(parsed, r.name);
  });
}

export async function openAutoBackupModal() {
  if (!AutoBackup.available) { toast("This browser can't store automatic backups. Use Back Up All Projects instead."); return; }
  AutoBackup.settings = await AutoBackup.api.get();
  const st = AutoBackup.settings;
  const opt = (map, cur) => Object.entries(map).map(([v, l]) => `<option value="${v}" ${+v === cur ? 'selected' : ''}>${l}</option>`).join('');
  const toFolder = AutoBackup.hasFolder;
  // Without a folder there is nothing to pick or reveal, and backups can start right away.
  const ready = toFolder ? !!st.folder : true;
  openModal(`<div class="modal-head"><strong>Automatic Backups</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="muted fs-base">${toFolder
        ? 'Fable saves a full backup of every project to this folder on a schedule and when you quit. Pick a Dropbox, iCloud Drive, OneDrive, or Google Drive folder to keep copies off this computer.'
        : 'Fable saves a full backup of every project into this browser\'s private storage on a schedule, so there is always a recent copy to fall back on.'}</div>
        ${toFolder ? `<div class="card ab-folder flex items-center justify-between gap-2 wrap">
          <div class="min-w-0 ab-folder-main">
            <div class="label-xs mb-1">Backup folder</div>
            <div class="mono ab-path" title="${esc(st.folder || '')}">${st.folder ? esc(st.folder) : '<span class="muted">No folder chosen</span>'}</div>
          </div>
          <div class="flex gap-1">
            <button id="ab-choose" class="btn ${st.folder ? 'btn-surface' : 'btn-cyan'}">${st.folder ? 'Change…' : 'Choose Folder…'}</button>
            ${st.folder ? '<button id="ab-open" class="btn btn-surface">Show</button>' : ''}
          </div>
        </div>` : `<div class="card ab-folder border-gold">
          <div class="gold fs-base font-semibold mb-1">These copies stay in this browser</div>
          <div class="muted fs-sm">They are not files you can open on your computer, they don't sync to your other devices, and clearing
            this site's data removes them along with your projects. Use <strong>Back Up All Projects</strong> for a copy you keep
            somewhere else.</div>
        </div>`}
        <div class="grid-2 ab-grid">
          <label class="flex items-center gap-2 ab-toggle"><input id="ab-enabled"
            type="checkbox" ${st.enabled ? 'checked' : ''} ${ready ? '' : 'disabled'} /> <span>Back up automatically</span></label>
          <div></div>
          <label class="flex flex-col gap-1"><span class="label-xs">How often</span><select id="ab-interval" class="input">${opt(INTERVAL_LABELS, st.intervalMin)}</select></label>
          <label class="flex flex-col gap-1"><span class="label-xs">Keep</span><select id="ab-keep"
            class="input">${opt({ 5: 'Last 5 backups', 10: 'Last 10 backups', 20: 'Last 20 backups', 50: 'Last 50 backups' },
            st.keep)}</select></label>
        </div>
        <div class="card flex items-center justify-between gap-2 wrap py-2 px-3 bg-0">
          <div id="ab-status" class="fs-base min-w-0"></div>
          <button id="ab-now" class="btn btn-cyan" ${ready ? '' : 'disabled'}>Back Up Now</button>
        </div>
        <div class="muted fs-sm">Only automatic backups (named "Fable Auto-Backup …") are cleaned up. Backups only run when something has changed.</div>
        ${ready ? `<div class="label-xs">${toFolder ? 'Backups in this folder' : 'Recent automatic backups'}</div><div id="ab-list" class="flex flex-col gap-2 project-list"></div>` : ''}
      </div>`);
  renderAutoBackupStatus();
  if (ready) renderAutoBackupList();
  if ($('ab-choose')) $('ab-choose').onclick = async () => {
    const first = !AutoBackup.settings.folder;
    const next = await AutoBackup.api.chooseFolder();
    if (next.canceled) return;
    AutoBackup.settings = first ? await AutoBackup.api.set({ enabled: true }) : next;
    AutoBackup.markDirty();
    await openAutoBackupModal();
    const res = await AutoBackup.run();
    if (res.ok) toast('Automatic backups are on');
    renderAutoBackupList();
  };
  if ($('ab-open')) $('ab-open').onclick = () => AutoBackup.api.openFolder();
  $('ab-enabled').onchange = async (e) => {
    AutoBackup.settings = await AutoBackup.api.set({ enabled: e.target.checked });
    if (e.target.checked && !AutoBackup.settings.lastAt) { AutoBackup.markDirty(); await AutoBackup.run(); renderAutoBackupList(); }
    renderAutoBackupStatus();
  };
  $('ab-interval').onchange = async (e) => { AutoBackup.settings = await AutoBackup.api.set({ intervalMin: +e.target.value }); };
  $('ab-keep').onchange = async (e) => { AutoBackup.settings = await AutoBackup.api.set({ keep: +e.target.value }); renderAutoBackupList(); };
  $('ab-now').onclick = async () => {
    $('ab-now').disabled = true; $('ab-now').textContent = 'Backing up…';
    AutoBackup.markDirty();
    const res = await AutoBackup.run();
    if ($('ab-now')) { $('ab-now').disabled = false; $('ab-now').textContent = 'Back Up Now'; }
    if (res.ok) { toast('Backup saved'); renderAutoBackupList(); }
  };
}
