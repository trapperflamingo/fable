// Project registry: the list of projects on this device.
import { holds } from './tabs.js';
import { untitled } from './craft.js';
import { logged } from './problems.js';
import { FableDB, LEGACY_DB } from './db.js';
import { idb, keepLocal, local } from './storage.js';
import { countWords, uid } from './utils.js';
import { dataChanged } from './calls.js';

/* ==========================================================================
   3b. PROJECT REGISTRY (multiple projects)
   ========================================================================== */
// Lightweight index of every project: { activeId, projects: [{ id, dbName, title, author, words, createdAt, updatedAt }] }.
// The registry is a convenience list; project data itself lives in each project's IndexedDB.
export const REGISTRY_KEY = 'fable_projects_v1';

export const Projects = {
  data: { activeId: null, projects: [] },
  read() {
    try {
      const r = JSON.parse(local.getItem(REGISTRY_KEY) || 'null');
      if (r && Array.isArray(r.projects)) return r;
    } catch (err) { logged('couldn’t read the project list, so it’s rebuilding it')(err); }
    return null;
  },
  write() { return keepLocal(REGISTRY_KEY, JSON.stringify(this.data)); }, // ensure() can rebuild it
  list() { return [...this.data.projects].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))); },
  get(id) { return this.data.projects.find(p => p.id === id) || null; },
  active() { return this.get(this.data.activeId); },
  summarize(proj) {
    return {
      title: proj.meta?.title || untitled(proj.meta?.projectType),
      author: proj.meta?.author || '',
      craft: proj.meta?.projectType || 'novel',
      words: (proj.documents || []).filter(d => !d.deleted && d.category === 'manuscript' && d.type !== 'folder').reduce((a, d) => a + countWords(d.content), 0),
      updatedAt: proj.meta?.updatedAt || new Date().toISOString()
    };
  },
  add(dbName, proj) {
    dataChanged();
    const id = dbName === LEGACY_DB ? 'legacy' : dbName.replace(/^fable_proj_/, '');
    const now = new Date().toISOString();
    const entry = { id, dbName, createdAt: now, ...this.summarize(proj) };
    this.data.projects = this.data.projects.filter(p => p.id !== id).concat(entry);
    this.write();
    return entry;
  },
  touch(proj) {
    const e = this.active(); if (!e) return;
    Object.assign(e, this.summarize(proj), { updatedAt: new Date().toISOString() });
    this.write();
  },
  remove(id) {
    dataChanged();
    this.data.projects = this.data.projects.filter(p => p.id !== id);
    if (this.data.activeId === id) this.data.activeId = null;
    this.write();
  },
  // Another tab changed the list. Its version stands, except for the project open here.
  follow() {
    const theirs = this.read(); if (!theirs) return;
    const here = this.active(), mine = here && holds(here.dbName) ? here : null;
    const had = new Map(this.data.projects.map(p => [p.id, p]));
    this.data.projects = theirs.projects.filter(p => p.id !== mine?.id).map(p => {
      const e = had.get(p.id); if (!e) return p;
      Object.keys(e).forEach(k => { if (!(k in p)) delete e[k]; });
      return Object.assign(e, p);
    });
    if (mine) this.data.projects.push(mine);
    if (theirs.lastBackupAt > (this.data.lastBackupAt || '')) this.data.lastBackupAt = theirs.lastBackupAt;
  },
  newDbName() { return `fable_proj_${uid('p').slice(2)}`; },
  // Build the registry on first run, or rebuild it if it was lost, from the databases on disk.
  deviceId() {
    if (!this.data.deviceId) { this.data.deviceId = uid('dev'); this.write(); }
    return this.data.deviceId;
  },
  async ensure() {
    const saved = this.read();
    if (saved && saved.projects.length) {
      this.data = saved;
      if (!this.active()) this.data.activeId = this.list()[0].id;
      return;
    }
    this.data = { activeId: null, projects: [] };
    let names = [LEGACY_DB];
    try {
      if (idb.databases) {
        const dbs = await idb.databases();
        names = [...new Set([LEGACY_DB, ...dbs.map(d => d.name).filter(n => n && n.startsWith('fable_proj_'))])];
      }
    } catch (err) { console.warn('Fable couldn’t look for other projects:', err); }
    for (const n of names) {
      // One that can't be read right now still belongs on the list.
      const proj = await FableDB.load(n).catch(() => ({ meta: { title: 'A project that couldn’t be read' } }));
      if (proj?.meta) this.add(n, proj);
      else if (n !== LEGACY_DB) FableDB.close(n);
    }
    if (this.data.projects.length) this.data.activeId = this.list()[0].id;
    this.write();
  }
};
