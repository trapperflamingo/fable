// Puts a project's data into the shape the rest of Fable expects, every time one is opened.
//
// Much of the interface puts numbers, ids and named settings straight into the page, so they
// have to be what they claim to be. Files can be damaged or tampered with, and a project
// stored before a check existed never went through it, so this runs on every project
// (migrateProjectData), not only on imported ones. It never removes a document or its text.
// sanitize.js is the stricter check for anything from outside, and may refuse a file.
import { craftOf } from './craft.js';

export const SAFE_ID = /^[A-Za-z0-9_.:-]{1,120}$/;
export const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
export const FOCUS_MODES = ['off', 'sentence', 'paragraph'];
export const DIALOGUE_MODES = ['off', 'focus', 'dim'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const objects = (list) => (Array.isArray(list) ? list.filter(isObj) : []);
const withId = (list) => objects(list).filter(x => typeof x.id === 'string' && SAFE_ID.test(x.id));

// Text stays as it is; a number becomes text; anything else can't be read as text.
function text(o, keys) {
  keys.forEach(k => { if (o[k] != null && typeof o[k] !== 'string') o[k] = typeof o[k] === 'object' ? '' : String(o[k]); });
}
function flags(o, keys) { keys.forEach(k => { if (o[k] != null && typeof o[k] !== 'boolean') o[k] = false; }); }
// A real number between two limits, or the value to use instead (null removes the field).
function number(o, k, min, max, or = null) {
  const v = typeof o[k] === 'string' && o[k].trim() ? Number(o[k]) : o[k];
  if (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max) o[k] = v;
  else if (or === null) delete o[k];
  else o[k] = or;
}
function color(o, or) { if (o.color != null && !(typeof o.color === 'string' && HEX_COLOR.test(o.color))) o.color = or; }

const DOC_TEXT = ['title', 'content', 'synopsis', 'status', 'pov', 'storyDate', 'storyDay', 'beatLabel', 'role', 'traits', 'atmosphere',
  'form', 'meter', 'rhymeScheme', 'songKey', 'tempo', 'timeSig', 'updatedAt', 'takeName', 'label'];
const MAX_AT = 1e6;

function repairDocument(d) {
  text(d, DOC_TEXT);
  if (d.order != null) number(d, 'order', -1e9, 1e9, 0);
  if (d.webPos != null) {
    const p = isObj(d.webPos) ? { x: d.webPos.x, y: d.webPos.y } : {};
    number(p, 'x', -MAX_AT, MAX_AT); number(p, 'y', -MAX_AT, MAX_AT);
    if (p.x == null || p.y == null) delete d.webPos; else d.webPos = p; // the Web gives it a new place
  }
  if (d.plotNotes != null) {
    if (!isObj(d.plotNotes)) d.plotNotes = {};
    text(d.plotNotes, Object.keys(d.plotNotes));
  }
  if (d.tags != null) d.tags = Array.isArray(d.tags) ? d.tags.filter(t => typeof t === 'string') : [];
  if (d.comments != null) { d.comments = withId(d.comments); d.comments.forEach(c => text(c, ['quote', 'note', 'createdAt', 'resolvedAt', 'by'])); }
  if (d.takes != null) { d.takes = withId(d.takes); d.takes.forEach(t => text(t, ['name', 'content', 'updatedAt'])); }
}

export function repairProject(p) {
  if (!isObj(p) || !isObj(p.meta)) return p;
  const m = p.meta, c = craftOf(m.projectType);
  p.documents = objects(p.documents);
  p.documents.forEach(repairDocument);
  p.snapshots = withId(p.snapshots);
  p.snapshots.forEach(s => { text(s, ['title', 'content', 'createdAt']); number(s, 'wordCount', 0, 1e9, 0); });
  if (!isObj(p.writingLog)) p.writingLog = {};

  text(m, ['title', 'author', 'subtitle', 'dedication', 'copyright', 'authorBio', 'deadlineDate', 'updatedAt']);
  number(m, 'wordGoal', 1, 1e8, c.goal); number(m, 'dailyGoal', 1, 1e7, c.daily);
  m.plotlines = withId(m.plotlines);
  m.plotlines.forEach(x => { text(x, ['name']); x.name ??= 'Plotline'; color(x, '#00f0ff'); });
  m.edges = withId(m.edges).filter(x => typeof x.fromId === 'string' && typeof x.toId === 'string');
  m.edges.forEach(x => { text(x, ['label']); x.label ??= ''; color(x, '#00f0ff'); });
  m.smartCollections = withId(m.smartCollections);
  m.smartCollections.forEach(x => { text(x, ['name', 'status', 'pov', 'fieldValue']); x.name ??= 'Collection'; flags(x, ['hasTkOnly']); });
  if (m.scriptPage != null) { if (isObj(m.scriptPage)) text(m.scriptPage, Object.keys(m.scriptPage)); else delete m.scriptPage; }

  if (!isObj(m.settings)) m.settings = {};
  const s = m.settings;
  if (!FOCUS_MODES.includes(s.focusMode)) s.focusMode = 'off';
  if (!DIALOGUE_MODES.includes(s.dialogueMode)) s.dialogueMode = 'off';
  flags(s, ['typewriter', 'markdownPreview', 'splitScreen']);
  if (!isObj(s.lenses)) s.lenses = { adverbs: false, passive: false, filterWords: false, echoWords: false, wikiLinks: true };
  flags(s.lenses, Object.keys(s.lenses));
  return p;
}
