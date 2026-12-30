// What a project can define for itself: its statuses, labels, extra fields, Book sections
// and the look of its text. Each lives in the project's own data (meta), so it travels with
// backups and .fable files, and every view reads it from here rather than from a list of
// its own.
//
// Colours are named tones from the Vice City palette, not free hex values, so whatever a
// writer picks stays readable against every theme.

import { craftOf } from './craft.js';

export const TONES = ['gold', 'pink', 'violet', 'cyan', 'green', 'slate'];
export const TONE_NAMES = { gold: 'Sunset Gold', pink: 'Flamingo Pink', violet: 'Neon Violet', cyan: 'Miami Cyan', green: 'Palm Green', slate: 'Slate' };
export const toneVar = (t) => (t === 'slate' ? 'var(--text-2)' : `var(--${TONES.includes(t) ? t : 'cyan'})`);

/* ---------- Statuses ----------
   A document's status is stored by name, so renaming a status renames it on every
   document. The first status is the "not started" one: Analytics doesn't expect text yet
   from a document that's still at the first status. */
export const DEFAULT_STATUSES = [
  { name: 'Outline', tone: 'gold' }, { name: 'Draft', tone: 'pink' }, { name: 'Needs Revision', tone: 'violet' },
  { name: 'Revised', tone: 'cyan' }, { name: 'Final', tone: 'green' }
];
export const statusesOf = (meta) => (Array.isArray(meta?.statuses) && meta.statuses.length ? meta.statuses : DEFAULT_STATUSES);
export const statusNames = (meta) => statusesOf(meta).map(s => s.name);
export const firstStatus = (meta) => statusesOf(meta)[0].name;
export function statusTone(meta, name) { return statusesOf(meta).find(s => s.name === name)?.tone || 'slate'; }

/* ---------- Labels ----------
   A second coloured marker, separate from status: "Needs research", "Cut candidate". A
   document has at most one, stored by id so renaming one touches nothing else. */
export const labelsOf = (meta) => (Array.isArray(meta?.labels) ? meta.labels : []);
export const labelOf = (meta, doc) => (doc?.label ? labelsOf(meta).find(l => l.id === doc.label) || null : null);

/* ---------- Book sections ----------
   The manuscript plus note sections. Characters, Locations and Research are built in and
   can be renamed but not removed; writers can add their own ("Factions", "Magic System").
   Every note section is linkable with [[ ]]; `presence` says whether it appears in the
   Who Appears Where map. A section's key is the category stored on its documents. */
export const SECTION_ICONS = ['person', 'pin', 'notebook', 'flag', 'star', 'box', 'key', 'globe', 'music', 'bulb'];
export const BUILTIN_SECTIONS = [
  { key: 'manuscript', label: 'Manuscript', item: 'Scene', icon: 'file', builtin: true, presence: false },
  { key: 'characters', label: 'Characters', item: 'Character', icon: 'person', builtin: true, presence: true },
  { key: 'locations', label: 'Locations', item: 'Location', icon: 'pin', builtin: true, presence: true },
  { key: 'research', label: 'Research', item: 'Research Note', icon: 'notebook', builtin: true, presence: false }
];
export function sectionsOf(meta) {
  const saved = Array.isArray(meta?.sections) ? meta.sections : [];
  // The writing's own section is named after the kind of project (js/core/craft.js).
  const named = (list) => list.map(s => (s.key === 'manuscript' ? { ...s, label: craftOf(meta?.projectType).section } : s));
  if (!saved.length) return named(BUILTIN_SECTIONS);
  // Built-ins always exist, even if a saved list somehow lost one.
  const out = saved.filter(s => s && s.key);
  BUILTIN_SECTIONS.forEach(b => { if (!out.some(s => s.key === b.key)) out.push(b); });
  const ms = out.findIndex(s => s.key === 'manuscript');
  if (ms > 0) out.unshift(out.splice(ms, 1)[0]);
  return named(out.map(s => ({ ...(BUILTIN_SECTIONS.find(b => b.key === s.key) || {}), ...s, builtin: BUILTIN_SECTIONS.some(b => b.key === s.key) })));
}
export const noteSections = (meta) => sectionsOf(meta).filter(s => s.key !== 'manuscript');
export const sectionOf = (meta, key) => sectionsOf(meta).find(s => s.key === key) || null;
export const presenceKeys = (meta) => noteSections(meta).filter(s => s.presence).map(s => s.key);
export const itemNameOf = (meta, key) => sectionOf(meta, key)?.item || 'Note';

/* ---------- Custom fields ----------
   Extra fields a writer adds: text, number, date or a pick-list, on manuscript documents,
   notes, or both. Values live on each document under `cf`, keyed by field id. */
export const FIELD_TYPES = { text: 'Text', number: 'Number', date: 'Date', choice: 'Pick-list' };
export const FIELD_SCOPES = { manuscript: 'Manuscript', notes: 'Notes', all: 'Everything' };
export const customFieldsOf = (meta) => (Array.isArray(meta?.customFields) ? meta.customFields : []);
export function fieldsFor(meta, doc) {
  const isMs = doc?.category === 'manuscript';
  return customFieldsOf(meta).filter(f => f.scope === 'all' || (f.scope === 'manuscript') === isMs);
}

/* ---------- Typography ---------- */
// Font stacks use fonts already on the device: Fable works offline, so it never downloads
// a font. Each stack falls back gracefully where its first choice isn't installed.
export const FONTS = {
  serif: { name: 'Classic Serif', stack: "'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif" },
  book: { name: 'Book', stack: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif" },
  sans: { name: 'Clean Sans', stack: "system-ui, -apple-system, 'Inter', 'Segoe UI', Roboto, sans-serif" },
  humanist: { name: 'Humanist', stack: "Optima, Candara, 'Noto Sans', 'Segoe UI', 'Gill Sans', sans-serif" },
  system: { name: 'My System Font', stack: "system-ui, sans-serif" },
  mono: { name: 'Mono', stack: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace" },
  typewriter: { name: 'Typewriter', stack: "'American Typewriter', 'Courier Prime', 'Courier New', Courier, monospace" }
};
export const TYPE_DEFAULTS = { font: 'serif', sizePx: 17, measure: 36, lineHeight: 1.78, paraStyle: 'spaced' };
export const TYPE_LIMITS = { sizePx: [13, 28], measure: [24, 60], lineHeight: [1.3, 2.2] };
const LEGACY_SIZE = { sm: 15, md: 17, lg: 20 };
export function typographyOf(settings = {}) {
  const t = settings.typography || {};
  const clamp = (v, [a, b], d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
  return {
    font: FONTS[t.font] ? t.font : (FONTS[settings.font] ? settings.font : TYPE_DEFAULTS.font),
    sizePx: clamp(t.sizePx ?? LEGACY_SIZE[settings.fontSize], TYPE_LIMITS.sizePx, TYPE_DEFAULTS.sizePx),
    measure: clamp(t.measure, TYPE_LIMITS.measure, TYPE_DEFAULTS.measure),
    lineHeight: Math.round(clamp(t.lineHeight, TYPE_LIMITS.lineHeight, TYPE_DEFAULTS.lineHeight) * 100) / 100,
    paraStyle: t.paraStyle === 'indented' ? 'indented' : 'spaced'
  };
}

// Where text defaults were saved before the all-projects settings store (js/core/prefs.js)
// existed. Read once, to carry them over.
export const TYPE_DEFAULTS_KEY = 'fable_type_defaults_v1';
