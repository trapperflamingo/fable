// "My settings": what a writer sets up once and uses in every project — their templates,
// lens words, goals, export presets and layout — kept on this device in local storage.
//
// Three kinds of setting live here:
//   • Scoped settings (text, lenses, goals) apply to all projects unless a project has been
//     given its own copy, which then lives in that project's settings and travels with it.
//   • Library items (scene templates, beat sheets, export presets) live either here, for
//     every project, or in one project's meta.library. Lists show both, marked by home.
//   • Layout belongs to the device: pane widths, buttons, tabs, shortcuts and so on.
//
// Where it's kept: the small settings in local storage, read at once on start. The library
// (templates, beat sheets, presets, project templates) in its own IndexedDB database,
// because project templates can be large and local storage allows only a few megabytes in
// all. loadLibrary() reads it before the app draws anything; until then saves leave the
// stored library alone, so a slow start can never overwrite it with an empty one.
//
// Everything read from storage, an imported settings file or a project goes through the
// clean* functions below, so a damaged or hand-edited file can't put a bad value in front
// of the app. Unknown keys are dropped; out-of-range numbers are clamped.
import { logged } from './problems.js';
import { FONTS, TYPE_DEFAULTS, TYPE_DEFAULTS_KEY, typographyOf } from './customize.js';
import { inMemory, local, transact } from './storage.js';

export const PREFS_KEY = 'fable_prefs_v1';
export const PREFS_VERSION = 1;

/* ---------- small cleaners ---------- */
// Control characters other than tab and newline never belong in a setting.
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export const cleanText = (v, n) => (typeof v === 'string' ? v.replace(CTRL, '').slice(0, n) : '');
export const cleanLine = (v, n) => cleanText(v, n * 2).replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, [a, b], d) => (v !== '' && v !== null && Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
export const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(v);
const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max * 2).map(fn).filter(Boolean).slice(0, max) : []);
const uniqBy = (arr, key) => { const seen = new Set(); return arr.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

/* ---------- Text ---------- */
export const cleanTypography = (t) => typographyOf({ typography: t && typeof t === 'object' ? t : {} });

/* ---------- Personal lenses ----------
   Watch words are the writer's own: a crutch word, a phrase, a character's gesture. Each
   can carry a note that the Insights tab shows beside the count. Echo distance is how
   many words apart two uses of the same word may be before Echo Words marks them. */
export const ECHO_LIMITS = [10, 200];
export const LENS_DEFAULTS = { watchWords: [], echoDistance: 40 };
export const WATCH_MAX = 200;
export function cleanWatchWord(w) {
  const word = cleanLine(typeof w === 'string' ? w : w?.word, 40).toLowerCase();
  // Letters (any language), digits, apostrophes, hyphens and single spaces between up to
  // four words. Anything else would be a pattern, not a word.
  if (!word || !/^[\p{L}\p{N}'’-]+(?: [\p{L}\p{N}'’-]+){0,3}$/u.test(word)) return null;
  const note = cleanLine(w?.note, 80);
  return note ? { word, note } : { word };
}
export function cleanLensPrefs(p) {
  const v = p && typeof p === 'object' ? p : {};
  return {
    watchWords: uniqBy(list(v.watchWords, WATCH_MAX, cleanWatchWord), x => x.word),
    echoDistance: int(v.echoDistance, ECHO_LIMITS, LENS_DEFAULTS.echoDistance)
  };
}

/* ---------- Goals ----------
   days: Sunday to Saturday, the days the writer means to write. A day off doesn't break a
   streak, and the deadline counts only writing days. unit 'count' measures the project's
   own unit (words or lines); 'minutes' measures time spent writing, from the sessions. */
export const GOAL_UNITS = ['count', 'minutes'];
export const MINUTE_LIMITS = [5, 600];
export const GOAL_DEFAULTS = { days: [true, true, true, true, true, true, true], unit: 'count', minutes: 30 };
export function cleanGoals(g) {
  const v = g && typeof g === 'object' ? g : {};
  let days = Array.isArray(v.days) && v.days.length === 7 ? v.days.map(d => d === true) : [...GOAL_DEFAULTS.days];
  if (!days.some(Boolean)) days = [...GOAL_DEFAULTS.days];
  return { days, unit: pick(v.unit, GOAL_UNITS, 'count'), minutes: int(v.minutes, MINUTE_LIMITS, GOAL_DEFAULTS.minutes) };
}

/* ---------- Export presets ---------- */
export const EXPORT_FORMATS = { docx: 'Word (.docx)', epub: 'E-book (.epub)', md: 'Markdown (.md)', txt: 'Plain text (.txt)', html: 'Web page (.html)', print: 'Print / PDF' };
export const SEPARATORS = { auto: 'Automatic (# in manuscript format, * * * otherwise)', stars: '* * *', hash: '#', asterism: '⁂', tilde: '~', blank: 'A blank line', custom: 'My own…' };
export const SEPARATOR_TEXT = { stars: '* * *', hash: '#', asterism: '⁂', tilde: '~', blank: '' };
export const CHAPTER_STYLES = { title: 'Folder title', number: 'Chapter 1', 'number-title': 'Chapter 1: Title', words: 'Chapter One',
  'words-title': 'Chapter One: Title', upper: 'FOLDER TITLE IN CAPITALS' };
export const EXPORT_FONTS = {
  auto: { name: 'Automatic', css: null, word: null },
  georgia: { name: 'Georgia', css: 'Georgia, serif', word: 'Georgia' },
  garamond: { name: 'Garamond', css: "'EB Garamond', Garamond, 'Times New Roman', serif", word: 'Garamond' },
  times: { name: 'Times New Roman', css: "'Times New Roman', Times, serif", word: 'Times New Roman' },
  courier: { name: 'Courier New', css: "'Courier New', Courier, monospace", word: 'Courier New' },
  helvetica: { name: 'Helvetica / Arial', css: 'Helvetica, Arial, sans-serif', word: 'Arial' }
};
export const PRESET_DEFAULTS = {
  format: 'docx', smf: false, title: true, ded: true, copy: true, bio: true, chapters: true, scenes: true,
  separator: 'auto', customSep: '', chapterStyle: 'title', chapterWord: 'Chapter', font: 'auto', contact: '', wordCount: false
};
export function cleanPreset(p) {
  if (!p || typeof p !== 'object') return null;
  const name = cleanLine(p.name, 60); if (!name) return null;
  const out = { id: isId(p.id) ? p.id : `xp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name };
  out.format = pick(p.format, Object.keys(EXPORT_FORMATS), PRESET_DEFAULTS.format);
  ['smf', 'title', 'ded', 'copy', 'bio', 'chapters', 'scenes', 'wordCount'].forEach(k => { out[k] = bool(p[k], PRESET_DEFAULTS[k]); });
  out.separator = pick(p.separator, Object.keys(SEPARATORS), 'auto');
  out.customSep = cleanLine(p.customSep, 12);
  if (out.separator === 'custom' && !out.customSep) out.separator = 'auto';
  out.chapterStyle = pick(p.chapterStyle, Object.keys(CHAPTER_STYLES), 'title');
  out.chapterWord = cleanLine(p.chapterWord, 20) || 'Chapter';
  out.font = pick(p.font, Object.keys(EXPORT_FONTS), 'auto');
  out.contact = cleanText(p.contact, 400).trim();
  return out;
}
// Two starting points that can be copied but not changed, so there is always a known-good
// way to export. Starter ids begin with "starter-".
export const STARTER_PRESETS = [
  { ...PRESET_DEFAULTS, id: 'starter-submission', name: 'Agent submission', format: 'docx', smf: true, ded: false, copy: false, bio: false,
    scenes: false, separator: 'hash', chapterStyle: 'number-title', font: 'courier', wordCount: true },
  { ...PRESET_DEFAULTS, id: 'starter-reading', name: 'Reading copy', format: 'epub', separator: 'stars', chapterStyle: 'title', font: 'georgia' }
];

/* ---------- Templates ---------- */
export const TEMPLATE_TEXT_MAX = 20000;
export function cleanSceneTemplate(t) {
  if (!t || typeof t !== 'object') return null;
  const name = cleanLine(t.name, 60); if (!name) return null;
  return {
    id: isId(t.id) ? t.id : `st-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name,
    category: typeof t.category === 'string' && /^[a-z0-9-]{1,40}$/.test(t.category) ? t.category : 'manuscript',
    title: cleanLine(t.title, 120), synopsis: cleanText(t.synopsis, 2000), content: cleanText(t.content, TEMPLATE_TEXT_MAX),
    beatLabel: cleanLine(t.beatLabel, 80), tags: uniqBy(list(t.tags, 20, x => cleanLine(x, 40)), x => x.toLowerCase())
  };
}
export const BEATS_MAX = 60;
export function cleanBeatSheet(b) {
  if (!b || typeof b !== 'object') return null;
  const name = cleanLine(b.name, 60); if (!name) return null;
  const beats = list(b.beats, BEATS_MAX, x => { const n = cleanLine(x?.name, 80); return n ? { name: n, prompt: cleanText(x?.prompt, 600).trim() } : null; });
  if (!beats.length) return null;
  return {
    id: isId(b.id) ? b.id : `bs-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name,
    desc: cleanLine(b.desc, 160), craft: typeof b.craft === 'string' && /^[a-z]{1,20}$/.test(b.craft) ? b.craft : 'novel', beats
  };
}
// A project template keeps a whole project's shape. Its data is only checked loosely here
// (it must be a project-shaped object); starting a project from it goes through the full
// project import check in sanitize.js, like any .fable file.
export const PROJECT_TEMPLATE_MAX_CHARS = 40_000_000;
export function cleanProjectTemplate(t) {
  if (!t || typeof t !== 'object') return null;
  const name = cleanLine(t.name, 60); if (!name) return null;
  const data = t.data;
  if (!data || typeof data !== 'object' || !data.meta || typeof data.meta !== 'object' || !Array.isArray(data.documents)) return null;
  return {
    id: isId(t.id) ? t.id : `pt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name,
    desc: cleanLine(t.desc, 160), craft: typeof t.craft === 'string' && /^[a-z]{1,20}$/.test(t.craft) ? t.craft : 'novel',
    createdAt: typeof t.createdAt === 'string' ? t.createdAt.slice(0, 30) : new Date().toISOString(),
    withText: t.withText === true, docCount: int(t.docCount, [0, 100000], data.documents.length), data
  };
}

export const LIBRARY_KINDS = {
  sceneTemplates: { clean: cleanSceneTemplate, max: 100 },
  beatSheets: { clean: cleanBeatSheet, max: 60 },
  exportPresets: { clean: cleanPreset, max: 40 }
};
export function cleanLibrary(lib, { withProjects = true } = {}) {
  const v = lib && typeof lib === 'object' ? lib : {};
  const out = {};
  Object.entries(LIBRARY_KINDS).forEach(([k, { clean, max }]) => { out[k] = uniqBy(list(v[k], max, clean).filter(x => !x.id.startsWith('starter-')), x => x.id); });
  if (withProjects) out.projectTemplates = uniqBy(list(v.projectTemplates, 30, cleanProjectTemplate), x => x.id);
  return out;
}

/* ---------- Layout (this device) ---------- */
export const VIEWS = { editor: 'Editor', corkboard: 'Corkboard', outliner: 'Outliner', plotgrid: 'Plot Grid', timeline: 'Timeline', web: 'Web', analytics: 'Analytics' };
// Phone tabs: the views, plus "plan", which opens the planning sheet.
export const PHONE_TABS = {
  editor: ['Write', 'pen'], corkboard: ['Cards', 'cards'], plan: ['Plan', 'list'], analytics: ['Stats', 'chart'],
  outliner: ['Outline', 'notebook'], plotgrid: ['Plot', 'grid'], timeline: ['Timeline', 'clock'], web: ['Web', 'network']
};
export const PANE_LIMITS = { book: [200, 420], inspector: [260, 480] };
export const TOP_BUTTONS = { 'btn-cmd': '⌘K Command palette', 'btn-find': 'Find', 'btn-beats': '✦ Story beats', 'btn-sprint': 'Sprint timer', 'btn-sound': 'Soundscapes', 'btn-zen': 'Zen' };
export const WRITING_TOOLS = { typewriter: 'Typewriter', focus: 'Focus', dialogue: 'Dialogue', lenses: 'Lenses', preview: 'Preview', comment: '+ Comment', read: 'Read Aloud', split: 'Split' };
export const DICTATION_LANGS = {
  auto: 'Same as this device', 'en-US': 'English (US)', 'en-GB': 'English (UK)', 'en-AU': 'English (Australia)', 'es-ES': 'Español (España)', 'es-US': 'Español (EE. UU.)',
  'fr-FR': 'Français', 'de-DE': 'Deutsch', 'it-IT': 'Italiano', 'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', 'nl-NL': 'Nederlands',
  'sv-SE': 'Svenska', 'pl-PL': 'Polski', 'ja-JP': '日本語', 'ko-KR': '한국어', 'zh-CN': '中文 (普通话)', 'hi-IN': 'हिन्दी'
};
export const SOUND_KEYS = ['rain', 'ocean', 'synth'];
export const LAYOUT_DEFAULTS = {
  paneWidths: { book: 256, inspector: 300 }, startView: 'last', hiddenTop: [], hiddenTools: [],
  phoneTabs: ['editor', 'corkboard', 'plan', 'analytics'], shortcuts: {}, soundMixes: [], dictationLang: 'auto',
  closedGroups: [], inspector: {}, calm: false, openTo: 'home', noteIn: 'synopsis', noteSort: 'edited', updates: false
};
// Inspector › Details sections that can be folded (js/ui/inspector.js).
export const INSPECTOR_GROUPS = ['story', 'fields', 'passes', 'notes'];
// Ids the shortcut table (js/ui/keymap.js) defines. Kept here so the cleaner needs no UI import.
export const SHORTCUT_IDS = ['palette', 'shortcuts', 'save', 'saveAs', 'open', 'find', 'comment', 'idea', 'zen', 'compile', 'customize', 'readThrough'];
const COMBO = /^(?:(?:Mod|Alt|Shift)\+){0,3}(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|[\\/;',.\-=[\]`])$/;
export const isCombo = (c) => typeof c === 'string' && COMBO.test(c) && /(?:^|\+)(?:Mod|Alt)\+|^F\d/.test(c);
export function cleanSoundMix(m) {
  if (!m || typeof m !== 'object') return null;
  const name = cleanLine(m.name, 40); if (!name) return null;
  const out = { name };
  SOUND_KEYS.forEach(k => { const v = Number.isFinite(+m[k]) ? Math.min(1, Math.max(0, +m[k])) : 0; out[k] = Math.round(v * 100) / 100; });
  out.keyclicks = m.keyclicks === true;
  return out;
}
export const NOTE_SORTS = { edited: 'Last edited', newest: 'Newest', az: 'A to Z' };
export function cleanLayout(l) {
  const v = l && typeof l === 'object' ? l : {};
  const pw = v.paneWidths && typeof v.paneWidths === 'object' ? v.paneWidths : {};
  const tabs = Array.isArray(v.phoneTabs) ? [...new Set(v.phoneTabs.filter(t => PHONE_TABS[t]))].slice(0, 4) : [];
  const shortcuts = {};
  if (v.shortcuts && typeof v.shortcuts === 'object') {
    const used = new Set();
    SHORTCUT_IDS.forEach(id => { const c = v.shortcuts[id]; if ((c === '' || isCombo(c)) && !(c && used.has(c))) { shortcuts[id] = c; if (c) used.add(c); } });
  }
  return {
    // The left pane's width was saved as "tome" until 0.50, and still is in older backups and settings files.
    paneWidths: { book: int(pw.book ?? pw.tome, PANE_LIMITS.book, 256), inspector: int(pw.inspector, PANE_LIMITS.inspector, 300) },
    startView: v.startView === 'last' || VIEWS[v.startView] ? v.startView : 'last',
    hiddenTop: [...new Set(Array.isArray(v.hiddenTop) ? v.hiddenTop.filter(k => TOP_BUTTONS[k]) : [])],
    hiddenTools: [...new Set(Array.isArray(v.hiddenTools) ? v.hiddenTools.filter(k => WRITING_TOOLS[k]) : [])],
    phoneTabs: tabs.length === 4 ? tabs : [...LAYOUT_DEFAULTS.phoneTabs],
    shortcuts,
    soundMixes: uniqBy(list(v.soundMixes, 12, cleanSoundMix), x => x.name.toLowerCase()),
    dictationLang: DICTATION_LANGS[v.dictationLang] ? v.dictationLang : 'auto',
    closedGroups: [...new Set(Array.isArray(v.closedGroups) ? v.closedGroups.filter(g => INSPECTOR_GROUPS.includes(g)) : [])],
    // Whether the Inspector is open in each view, where the writer has chosen (js/ui/layout.js).
    inspector: Object.fromEntries(Object.keys(VIEWS).filter(k => typeof v.inspector?.[k] === 'boolean').map(k => [k, v.inspector[k]])),
    openTo: v.openTo === 'last' ? 'last' : 'home', // what Fable shows when it starts (js/ui/home.js)
    updates: v.updates === true, // look for new versions of the desktop app (js/ui/updates.js)
    calm: v.calm === true, // fade the panes while typing (js/ui/calm-writing.js)
    noteIn: v.noteIn === 'page' ? 'page' : 'synopsis', // where a loose note lands in a script's scene (js/features/loose-notes-ui.js)
    noteSort: NOTE_SORTS[v.noteSort] ? v.noteSort : 'edited' // the Loose Notes page (js/ui/notes-page.js)
  };
}

/* ---------- The store ---------- */
export function cleanPrefs(p) {
  const v = p && typeof p === 'object' ? p : {};
  return {
    v: PREFS_VERSION,
    typography: cleanTypography(v.typography),
    lenses: cleanLensPrefs(v.lenses),
    goals: cleanGoals(v.goals),
    library: cleanLibrary(v.library),
    layout: cleanLayout(v.layout)
  };
}

let cache = null;
let libraryLoaded = false;
export function prefs() {
  if (cache) return cache;
  let raw = null;
  try { raw = JSON.parse(local.getItem(PREFS_KEY) || 'null'); } catch (_) { raw = null; }
  if (!raw) {
    // Text defaults saved before this store existed become the all-projects text.
    try { const t = JSON.parse(local.getItem(TYPE_DEFAULTS_KEY) || 'null'); if (t) raw = { typography: t }; } catch (_) { /* damaged: use the defaults */ }
  }
  cache = cleanPrefs(raw);
  // Before the library moved to IndexedDB it was stored here; keep it until it's carried over.
  cache._lsLibrary = raw && raw.library ? cache.library : null;
  return cache;
}

/* ---------- The library's own database ---------- */
const LIB_DB = 'fable_library', LIB_STORE = 'kv', LIB_KEY = 'library';
const LIB_STORES = { [LIB_STORE]: 'key' };
const libGet = () => transact(LIB_DB, LIB_STORES, 'readonly', (tx) => { const r = tx.objectStore(LIB_STORE).get(LIB_KEY); return () => (r.result ? r.result.value : null); });
const libPut = (value) => transact(LIB_DB, LIB_STORES, 'readwrite', (tx) => { tx.objectStore(LIB_STORE).put({ key: LIB_KEY, value }); }).then(() => true);
const libErrorListeners = new Set();
export const onLibraryError = (fn) => { libErrorListeners.add(fn); return () => libErrorListeners.delete(fn); };
// Writes queue one after another, so an older write can't land after a newer one.
let libQueue = Promise.resolve(true);
// What's stored, as this tab last knew it. Only a real change is written, so changing the
// layout in one tab can't undo a template added in another.
let libStored = '';
const libChannel = !inMemory && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fable-library') : null;
export function saveLibrary() {
  if (!libraryLoaded) return Promise.resolve(false);
  const text = JSON.stringify(prefs().library);
  if (text === libStored) return libQueue;
  libStored = text;
  const snapshot = JSON.parse(text);
  libQueue = libQueue.catch(() => { /* reported when it failed */ }).then(() => libPut(snapshot)).then(() => {
    libChannel?.postMessage('changed');
    return true;
  }).catch(err => { libStored = ''; libErrorListeners.forEach(fn => fn(err)); return false; });
  return libQueue;
}
// Reads the library into memory. If the database can't be opened (a private window in some
// browsers), the library stays in local storage as before, so nothing is lost.
export async function loadLibrary() {
  const p = prefs();
  try {
    const stored = await libGet();
    if (stored) p.library = cleanLibrary(stored);
    else if (p._lsLibrary) await libPut(JSON.parse(JSON.stringify(p.library)));
    libraryLoaded = true;
    libStored = JSON.stringify(p.library);
    delete p._lsLibrary;
    writeLocal(); // drops the old copy from local storage now that it's carried over
  } catch (err) {
    logged('couldn’t read the templates and presets')(err);
    libraryLoaded = false;
  }
  return libraryLoaded;
}
export const libraryInDatabase = () => libraryLoaded;

// Takes in settings changed in another tab, then runs then().
export function followPrefs(then) {
  window.addEventListener('storage', (e) => {
    if (e.key !== PREFS_KEY || !e.newValue || !libraryLoaded) return;
    try { cache = { ...cleanPrefs(JSON.parse(e.newValue)), library: prefs().library }; } catch (_) { return; /* damaged: keep ours */ }
    then();
  });
  if (libChannel) libChannel.onmessage = async () => {
    if (!libraryLoaded) return;
    try { const v = await libGet(); if (v) { prefs().library = cleanLibrary(v); libStored = JSON.stringify(prefs().library); } }
    catch (err) { logged('couldn’t take in templates from another tab')(err); }
  };
}

function writeLocal() {
  const p = prefs();
  const { _lsLibrary, ...rest } = p;
  // Without the database, the library stays here as it always was.
  const out = libraryLoaded ? { ...rest, library: undefined } : rest;
  local.setItem(PREFS_KEY, JSON.stringify(out));
}
// Returns false when storage refuses the write (usually because it's full), so callers can
// say so instead of pretending it saved. The library's write finishes on its own a moment
// later; a failure there is reported through onLibraryError.
export function savePrefs() {
  try { writeLocal(); } catch (_) { return false; }
  if (libraryLoaded) void saveLibrary();
  return true;
}
export function replacePrefs(next) { const keepLs = cache?._lsLibrary; cache = cleanPrefs(next); if (keepLs) cache._lsLibrary = keepLs; return savePrefs(); }
export function resetPrefsCache() { cache = null; libraryLoaded = false; }
// Brings in settings from a settings file or a backup. parts says which: typography,
// lenses, goals and layout replace the current ones; templates, presets and project
// templates are added beside what's there (matched by id, so nothing is doubled).
// Returns the settings as they were, for Undo, or null if storage refused the write.
export const SETTINGS_PARTS = ['typography', 'lenses', 'goals', 'templates', 'presets', 'projects', 'layout'];
export function mergeImportedPrefs(incoming, parts) {
  const inc = cleanPrefs(incoming), pick = new Set(parts);
  const before = prefsForExport(), next = prefsForExport();
  ['typography', 'lenses', 'goals', 'layout'].forEach(k => { if (pick.has(k)) next[k] = inc[k]; });
  const merge = (kind) => { const ids = new Set(next.library[kind].map(x => x.id)); next.library[kind].push(...inc.library[kind].filter(x => !ids.has(x.id))); };
  if (pick.has('templates')) { merge('sceneTemplates'); merge('beatSheets'); }
  if (pick.has('presets')) merge('exportPresets');
  if (pick.has('projects')) merge('projectTemplates');
  if (!replacePrefs(next)) { replacePrefs(before); return null; }
  return before;
}
// A one-line account of what a set of settings holds, for restore and import screens.
export function describePrefs(p) {
  const lib = p.library, n = (k) => lib[k].length;
  const bits = [];
  if (n('sceneTemplates') + n('beatSheets')) bits.push(`${n('sceneTemplates') + n('beatSheets')} template${n('sceneTemplates') + n('beatSheets') === 1 ? '' : 's'}`);
  if (n('exportPresets')) bits.push(`${n('exportPresets')} export preset${n('exportPresets') === 1 ? '' : 's'}`);
  if (n('projectTemplates')) bits.push(`${n('projectTemplates')} project template${n('projectTemplates') === 1 ? '' : 's'}`);
  if (p.lenses.watchWords.length) bits.push(`${p.lenses.watchWords.length} lens word${p.lenses.watchWords.length === 1 ? '' : 's'}`);
  bits.push('text, goals and layout');
  return bits.join(', ');
}

// What goes in a backup or a settings file: everything, without bookkeeping.
export function prefsForExport() { const { _lsLibrary, ...rest } = prefs(); return JSON.parse(JSON.stringify(rest)); }

/* ---------- Scope: this project or all projects ---------- */
export const SCOPED = {
  typography: { key: 'typography', label: 'Text', clean: cleanTypography, defaults: () => ({ ...TYPE_DEFAULTS }) },
  lenses: { key: 'lensPrefs', label: 'Lens words', clean: cleanLensPrefs, defaults: () => cleanLensPrefs(LENS_DEFAULTS) },
  goals: { key: 'goals', label: 'Goals', clean: cleanGoals, defaults: () => cleanGoals(GOAL_DEFAULTS) }
};
export function scopeOf(meta, area) {
  const s = meta?.settings || {};
  const chosen = s.scope?.[area];
  if (chosen === 'project' || chosen === 'all') return chosen;
  // Projects from before the choice existed keep the text they already had: their own
  // typography, or a legacy font or size other than the defaults.
  if (area === 'typography') {
    if (s.typography) return 'project';
    if ((s.font && s.font !== 'serif' && FONTS[s.font]) || (s.fontSize && s.fontSize !== 'md')) return 'project';
  }
  return s[SCOPED[area].key] ? 'project' : 'all';
}
export function scopedValue(meta, area) {
  const a = SCOPED[area];
  if (scopeOf(meta, area) === 'project') return area === 'typography' ? typographyOf(meta.settings) : a.clean(meta.settings[a.key]);
  return a.clean(prefs()[area]);
}
// Writes to wherever the setting currently lives. Returns false if all-projects storage
// refused the write.
export function setScopedValue(meta, area, value) {
  const a = SCOPED[area], clean = a.clean(value);
  if (scopeOf(meta, area) === 'project') {
    meta.settings[a.key] = clean;
    meta.settings.scope = { ...(meta.settings.scope || {}), [area]: 'project' };
    return true;
  }
  prefs()[area] = clean;
  return savePrefs();
}
// "Just this project" copies what's in effect into the project, so nothing changes on
// screen. "All my projects" drops the project's copy and follows the shared settings.
export function setScope(meta, area, scope) {
  const a = SCOPED[area], current = scopedValue(meta, area);
  meta.settings.scope = { ...(meta.settings.scope || {}), [area]: scope };
  if (scope === 'project') meta.settings[a.key] = current;
  else {
    delete meta.settings[a.key];
    if (area === 'typography') { meta.settings.font = 'serif'; meta.settings.fontSize = 'md'; }
  }
}
// Copies this project's own setting to all projects, leaving the project as it is.
export function shareScoped(meta, area) { prefs()[area] = SCOPED[area].clean(scopedValue(meta, area)); return savePrefs(); }

/* ---------- Library ---------- */
export function projectLibrary(meta) {
  const lib = meta.library && typeof meta.library === 'object' ? meta.library : (meta.library = {});
  Object.keys(LIBRARY_KINDS).forEach(k => { if (!Array.isArray(lib[k])) lib[k] = []; });
  return lib;
}
// Items from this project first, then the writer's own, each marked with where it lives.
export function libraryItems(meta, kind) {
  const mine = (meta?.library?.[kind] || []).map(x => ({ ...x, home: 'project' }));
  const all = (prefs().library[kind] || []).map(x => ({ ...x, home: 'all' }));
  return [...mine, ...all];
}
export function addLibraryItem(meta, kind, item, home) {
  const clean = LIBRARY_KINDS[kind].clean(item); if (!clean) return null;
  if (home === 'project') { projectLibrary(meta)[kind].push(clean); return { item: clean, saved: true }; }
  prefs().library[kind].push(clean);
  return { item: clean, saved: savePrefs() };
}
export function updateLibraryItem(meta, kind, id, patch) {
  const where = (meta.library?.[kind] || []).some(x => x.id === id) ? meta.library[kind] : prefs().library[kind];
  const i = where.findIndex(x => x.id === id); if (i < 0) return false;
  const next = LIBRARY_KINDS[kind].clean({ ...where[i], ...patch, id }); if (!next) return false;
  where[i] = next;
  return where === prefs().library[kind] ? savePrefs() : true;
}
export function removeLibraryItem(meta, kind, id) {
  if ((meta.library?.[kind] || []).some(x => x.id === id)) { meta.library[kind] = meta.library[kind].filter(x => x.id !== id); return { home: 'project' }; }
  const before = prefs().library[kind].length;
  prefs().library[kind] = prefs().library[kind].filter(x => x.id !== id);
  return before === prefs().library[kind].length ? null : { home: 'all', saved: savePrefs() };
}
