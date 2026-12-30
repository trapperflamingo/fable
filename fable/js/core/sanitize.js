// Validation and sanitizing of imported projects and backups.
import { DEFAULT_CRAFT, FIELD_KEYS, isCraft } from './craft.js';
import { FIELD_SCOPES, FIELD_TYPES, FONTS, SECTION_ICONS, TONES, TYPE_LIMITS } from './customize.js';
import { IMAGES_PER_NOTE, IMAGE_DATA_URL, IMAGE_MAX_BYTES, dataUrlBytes } from './images.js';
import { migrateProjectData } from './project-factory.js';
import { SCOPED, cleanGoals, cleanLensPrefs, cleanLibrary } from './prefs.js';
import { FORMATS } from './screenplay.js';

/* ==========================================================================
   BACKUP & RESTORE (all projects in one .fablebackup file)
   ========================================================================== */
export const BACKUP_FORMAT = 'fable-backup';

export const BACKUP_VERSION = 1;

export const SAFE_ID = /^[A-Za-z0-9_.:-]{1,120}$/;

export const SAFE_WORD = /^[a-z0-9-]{1,40}$/;

export const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;

export const ID_KEY = /^(id|.*Id)$/;

export const BAD_KEY = /[<>"'&`\s]|^(__proto__|constructor|prototype)$/;

export const ENUMS = {
  theme: ['vice-night', 'sunset-drive', 'miami-daylight'],
  font: ['serif', 'sans', 'mono'],
  fontSize: ['sm', 'md', 'lg']
};

// Validate and clean a project before it is stored or rendered. Many parts of the UI insert
// IDs, colors, and type names directly into markup, so those must match strict formats.
export function sanitizeProject(raw) {
  let p;
  try { p = JSON.parse(JSON.stringify(raw)); } catch (_) { return { ok: false, error: 'Unreadable project data' }; }
  if (!p || typeof p !== 'object' || !p.meta || typeof p.meta !== 'object' || !Array.isArray(p.documents)) {
    return { ok: false, error: 'Not a Fable project' };
  }
  let problem = null;
  const walk = (node, path) => {
    if (problem || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((v, i) => walk(v, `${path}[${i}]`)); return; }
    for (const k of Object.keys(node)) {
      if (BAD_KEY.test(k)) { problem = `Unsafe field name at ${path}`; return; }
      const v = node[k];
      if (ID_KEY.test(k) && v !== null && v !== undefined && v !== '') {
        if (typeof v !== 'string' || !SAFE_ID.test(v)) { problem = `Invalid ${k} at ${path}`; return; }
      } else if (k === 'color') {
        if (typeof v !== 'string' || !HEX_COLOR.test(v)) node[k] = '#00f0ff';
      } else if (k === 'type' || k === 'category') {
        if (typeof v !== 'string' || !SAFE_WORD.test(v)) { problem = `Invalid ${k} at ${path}`; return; }
      }
      walk(v, `${path}.${k}`);
    }
  };
  walk(p, 'project');
  if (problem) return { ok: false, error: problem };
  p.documents = p.documents.filter(d => d && typeof d === 'object' && typeof d.id === 'string');
  p.documents.forEach(d => {
    ['title', 'content', 'synopsis', 'status', ...FIELD_KEYS].forEach(f => { if (d[f] != null && typeof d[f] !== 'string') d[f] = String(d[f]); });
    d.tags = cleanTags(d.tags);
    // Alternate takes: plain text versions, a name each, at most a dozen.
    if (d.takes != null) {
      d.takes = Array.isArray(d.takes) ? d.takes.filter(t => t && typeof t === 'object' && typeof t.id === 'string' && typeof t.content === 'string').slice(0, 11)
        .map(t => ({ id: t.id.slice(0, 80), name: String(t.name || 'Take').slice(0, 80), content: t.content, ...(typeof t.updatedAt === 'string' ? { updatedAt: t.updatedAt } : {}) })) : [];
      if (!d.takes.length) { delete d.takes; delete d.takeName; }
    }
    if (d.passesDone != null) {
      d.passesDone = Array.isArray(d.passesDone) ? [...new Set(d.passesDone.filter(x => typeof x === 'string' && SAFE_ID.test(x)))].slice(0, 30) : [];
      if (!d.passesDone.length) delete d.passesDone;
    }
    if (d.takeName != null) { if (typeof d.takeName === 'string' && d.takes) d.takeName = d.takeName.slice(0, 80); else delete d.takeName; }
    d.comments = Array.isArray(d.comments) ? d.comments.filter(c => c && typeof c === 'object' && typeof c.id === 'string') : [];
    d.comments.forEach(c => {
      ['quote', 'note', 'createdAt', 'resolvedAt', 'by', 'betaId'].forEach(f => { if (c[f] != null && typeof c[f] !== 'string') c[f] = String(c[f]); });
      c.resolved = c.resolved === true;
      if (c.at != null && !(Number.isInteger(c.at) && c.at >= 0)) delete c.at;
    });
    // Images: only raster data URLs within the size limit, on notes that can hold them.
    d.images = Array.isArray(d.images) && d.category !== 'manuscript' ? d.images.filter(im => im && typeof im === 'object'
      && typeof im.id === 'string' && typeof im.src === 'string' && IMAGE_DATA_URL.test(im.src)
      && dataUrlBytes(im.src) <= IMAGE_MAX_BYTES * 1.1).slice(0, IMAGES_PER_NOTE).map(im => ({
        id: im.id, src: im.src,
        w: Number.isInteger(im.w) && im.w > 0 ? im.w : 0, h: Number.isInteger(im.h) && im.h > 0 ? im.h : 0,
        caption: typeof im.caption === 'string' ? im.caption.slice(0, 500) : '',
        name: typeof im.name === 'string' ? im.name.slice(0, 80) : ''
      })) : [];
    if (!d.images.length) delete d.images;
    // A target is a positive whole number in the craft's unit; anything else means none.
    if (d.target != null && !(Number.isInteger(d.target) && d.target > 0 && d.target < 1e7)) delete d.target;
    if (!d.plotNotes || typeof d.plotNotes !== 'object' || Array.isArray(d.plotNotes)) d.plotNotes = {};
  });
  p.snapshots = Array.isArray(p.snapshots) ? p.snapshots.filter(x => x && typeof x === 'object' && typeof x.id === 'string') : [];
  const log = {};
  if (p.writingLog && typeof p.writingLog === 'object') {
    Object.entries(p.writingLog).forEach(([d, w]) => { if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Date.parse(d) && Number.isFinite(+w)) log[d] = Math.max(0, Math.round(+w)); });
  }
  p.writingLog = log;
  const m = p.meta;
  ['title', 'author', 'subtitle', 'dedication', 'copyright', 'authorBio', 'deadlineDate', 'updatedAt'].forEach(f => { if (m[f] != null && typeof m[f] !== 'string') m[f] = String(m[f]); });
  ['plotlines', 'edges', 'smartCollections'].forEach(f => { if (!Array.isArray(m[f])) m[f] = []; });
  // Record of type changes: kept only where every part is well-formed.
  m.typeChanges = Array.isArray(m.typeChanges) ? m.typeChanges.filter(x => x && typeof x === 'object'
    && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && isCraft(x.from) && isCraft(x.to)).map(x => ({
      date: x.date, from: x.from, to: x.to,
      prevGoal: Number.isInteger(x.prevGoal) && x.prevGoal > 0 ? x.prevGoal : null,
      prevDaily: Number.isInteger(x.prevDaily) && x.prevDaily > 0 ? x.prevDaily : null,
      dayBefore: Number.isFinite(+x.dayBefore) ? Math.max(0, Math.round(+x.dayBefore)) : 0,
      cleared: Object.fromEntries(Object.entries(x.cleared && typeof x.cleared === 'object' ? x.cleared : {})
        .filter(([id, n]) => SAFE_ID.test(id) && Number.isInteger(n) && n > 0 && n < 1e7))
    })) : [];
  // What the project defines for itself (js/core/customize.js). Names are short plain text,
  // tones and icons come from fixed lists, and anything malformed is dropped.
  const name = (v, max = 40) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const tone = (v) => (TONES.includes(v) ? v : 'slate');
  const uniq = (list, key) => { const seen = new Set(); return list.filter(x => { const k = key(x).toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
  m.statuses = Array.isArray(m.statuses) ? uniq(m.statuses.filter(x => x && typeof x === 'object').map(x => ({ name: name(x.name), tone: tone(x.tone) })), x => x.name).slice(0, 20) : [];
  if (!m.statuses.length) delete m.statuses;
  m.labels = Array.isArray(m.labels)
    ? uniq(m.labels.filter(x => x && typeof x === 'object' && typeof x.id === 'string')
    .map(x => ({ id: x.id, name: name(x.name), tone: tone(x.tone) })), x => x.name).slice(0, 20) : [];
  const BUILTIN_KEYS = ['manuscript', 'characters', 'locations', 'research'];
  m.sections = Array.isArray(m.sections) ? uniq(m.sections.filter(x => x && typeof x === 'object' && typeof x.key === 'string' && SAFE_WORD.test(x.key)).map(x => ({
    key: x.key, label: name(x.label) || x.key, item: name(x.item) || name(x.label) || 'Note',
    icon: SECTION_ICONS.includes(x.icon) ? x.icon : (x.key === 'manuscript' ? 'file' : 'notebook'), presence: x.presence === true
  })), x => x.key).slice(0, 24) : [];
  if (!m.sections.length) delete m.sections;
  m.customFields = Array.isArray(m.customFields) ? m.customFields.filter(x => x && typeof x === 'object' && typeof x.id === 'string').map(x => ({
    id: x.id, name: name(x.name) || 'Field', type: FIELD_TYPES[x.type] ? x.type : 'text', scope: FIELD_SCOPES[x.scope] ? x.scope : 'manuscript',
    options: x.type === 'choice' && Array.isArray(x.options) ? [...new Set(x.options.map(o => name(o, 60)).filter(Boolean))].slice(0, 30) : []
  })).slice(0, 30) : [];
  if (m.settings && typeof m.settings === 'object' && m.settings.typography && typeof m.settings.typography === 'object') {
    const t = m.settings.typography, num = (v, [a, b]) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : undefined);
    m.settings.typography = { font: FONTS[t.font] ? t.font : undefined, sizePx: num(t.sizePx, TYPE_LIMITS.sizePx), measure: num(t.measure, TYPE_LIMITS.measure),
      lineHeight: num(t.lineHeight, TYPE_LIMITS.lineHeight), paraStyle: t.paraStyle === 'indented' ? 'indented' : 'spaced' };
  }
  // Settings this project keeps for itself instead of following all projects
  // (js/core/prefs.js), and the templates and presets that live only in this project.
  if (m.settings && typeof m.settings === 'object') {
    const ps = m.settings;
    if (ps.scope && typeof ps.scope === 'object' && !Array.isArray(ps.scope)) {
      const sc = {};
      Object.keys(SCOPED).forEach(a => { if (ps.scope[a] === 'project' || ps.scope[a] === 'all') sc[a] = ps.scope[a]; });
      ps.scope = sc;
    } else delete ps.scope;
    if (ps.lensPrefs != null) ps.lensPrefs = cleanLensPrefs(ps.lensPrefs);
    if (ps.goals != null) ps.goals = cleanGoals(ps.goals);
  }
  if (m.library != null) m.library = cleanLibrary(m.library, { withProjects: false });
  const labelIds = new Set(m.labels.map(l => l.id)), fieldIds = new Map(m.customFields.map(f => [f.id, f]));
  // Documents in a section that no longer exists are kept, filed under Research.
  const sectionKeys = new Set([...BUILTIN_KEYS, ...(m.sections || []).map(x => x.key)]);
  p.documents.forEach(d => {
    if (d.label && !labelIds.has(d.label)) delete d.label;
    if (d.category && !sectionKeys.has(d.category)) d.category = 'research';
    if (d.cf && typeof d.cf === 'object' && !Array.isArray(d.cf)) {
      const out = {};
      Object.entries(d.cf).forEach(([k, v]) => { if (fieldIds.has(k) && v != null && String(v).trim()) out[k] = String(v).slice(0, 500); });
      if (Object.keys(out).length) d.cf = out; else delete d.cf;
    } else delete d.cf;
  });
  m.smartCollections.forEach(c => {
    if (!c || typeof c !== 'object') return;
    if (c.label && !labelIds.has(c.label)) delete c.label;
    if (c.fieldId && !fieldIds.has(c.fieldId)) { delete c.fieldId; delete c.fieldValue; }
    if (c.fieldValue != null) c.fieldValue = String(c.fieldValue).slice(0, 200);
  });
  // Writing sessions: times, counts and the documents touched.
  const ISO = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
  m.sessions = Array.isArray(m.sessions) ? m.sessions.filter(x => x && typeof x === 'object' && typeof x.id === 'string' && ISO(x.start) && ISO(x.end))
    .slice(-300).map(x => ({ id: x.id, start: x.start, end: x.end,
      net: Number.isFinite(+x.net) ? Math.round(+x.net) : 0, added: Number.isFinite(+x.added) ? Math.max(0, Math.round(+x.added)) : 0,
      docs: Array.isArray(x.docs) ? x.docs.filter(id => typeof id === 'string' && SAFE_ID.test(id)).slice(0, 20) : [],
      unit: x.unit === 'lines' ? 'lines' : 'words' })) : [];
  // Idea inbox: plain text ideas, newest first.
  m.inbox = Array.isArray(m.inbox) ? m.inbox.filter(x => x && typeof x === 'object' && typeof x.id === 'string' && typeof x.text === 'string' && x.text.trim())
    .slice(0, 500).map(x => ({ id: x.id, text: x.text.slice(0, 4000), createdAt: typeof x.createdAt === 'string' ? x.createdAt : '' })) : [];
  m.plotlines.forEach(pl => { if (pl && typeof pl.name !== 'string') pl.name = String(pl?.name ?? 'Plotline'); });
  m.smartCollections.forEach(c => { if (c && typeof c === 'object') c.tags = cleanTags(c.tags); });
  if (!m.settings || typeof m.settings !== 'object') m.settings = {};
  const st = m.settings;
  if (st.verseHelp != null) st.verseHelp = st.verseHelp !== false;
  if (m.scriptFormat != null && !Object.prototype.hasOwnProperty.call(FORMATS, m.scriptFormat)) delete m.scriptFormat;
  // Revision passes: a name each, at most thirty; the current one must be one of them.
  if (m.passes != null) {
    m.passes = Array.isArray(m.passes) ? m.passes.filter(p => p && typeof p === 'object' && typeof p.id === 'string' && SAFE_ID.test(p.id)).slice(0, 30)
      .map(p => ({ id: p.id, name: String(p.name || 'Pass').slice(0, 60), ...(typeof p.createdAt === 'string' ? { createdAt: p.createdAt } : {}) })) : [];
  }
  if (m.currentPass != null && !(Array.isArray(m.passes) && m.passes.some(p => p.id === m.currentPass))) m.currentPass = null;
  Object.entries(ENUMS).forEach(([k, allowed]) => { if (!allowed.includes(st[k])) st[k] = allowed[k === 'fontSize' ? 1 : 0]; });
  if (!st.lenses || typeof st.lenses !== 'object') st.lenses = { adverbs: false, passive: false, filterWords: false, echoWords: false, wikiLinks: true };
  // An imported project naming an unknown craft is treated as prose rather than rejected.
  if (!isCraft(m.projectType)) m.projectType = DEFAULT_CRAFT;
  if (!['editor', 'corkboard', 'outliner', 'plotgrid', 'timeline', 'web', 'analytics'].includes(m.activeView)) m.activeView = 'editor';
  if (!p.documents.some(d => d.id === m.activeDocId)) m.activeDocId = (p.documents.find(d => d.type !== 'folder' && !d.deleted) || p.documents[0] || {}).id || null;
  p.version = 2;
  return { ok: true, project: migrateProjectData(p) };
}

// Tags are short free text, compared without regard to case. Duplicates and blanks are
// dropped and length is capped, so a tag can always be shown as a single pill.
export function cleanTags(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  list.forEach(t => {
    const v = String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); }
  });
  return out.slice(0, 30);
}
