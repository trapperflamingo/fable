// Pure helpers: IDs, escaping, word counting, formatting.

export const uid = (p = 'id') => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// Days are kept as YYYY-MM-DD keys. A moment belongs to the day on the writer's own clock, so
// make keys with dayKey(), never toISOString(), which gives the day in London (UTC).
export const dayKey = (when = new Date()) => {
  const d = new Date(when), two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
export const todayKey = () => dayKey();
// Sums on keys go through UTC, where every day is 24 hours, so clock changes can't skip one.
const DAY_MS = 86400000;
export const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
// A key as a date to show.
export const dateOfKey = (key) => new Date(`${key}T00:00:00`);

export const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const stripXmlCtrl = (s) => String(s || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

export const escXml = (s) => esc(stripXmlCtrl(s)).replace(/'/g, '&apos;');

export const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const countWords = (t) => { const s = String(t || '').trim(); return s ? s.split(/\s+/).length : 0; };

// Verse is measured in lines, not words. Blank lines separate stanzas and aren't counted.
export const countLines = (t) => String(t || '').split('\n').filter(l => l.trim()).length;

// Stanzas (or verse/chorus blocks), each as an array of its lines. Export uses this to keep
// lineation intact, which paragraph-splitting on blank lines would destroy.
export const verseBlocks = (t) => String(t || '')
  .split(/\n\s*\n+/)
  .map(block => block.split('\n').map(l => l.trimEnd()).filter(l => l.trim()))
  .filter(block => block.length);

// Approximate English syllable count — a vowel-group heuristic, accurate enough to help a
// songwriter keep a line scanning but not a substitute for their ear.
export function countSyllables(word) {
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export const lineSyllables = (line) => String(line || '').trim().split(/\s+/).filter(Boolean)
  .reduce((sum, w) => sum + countSyllables(w), 0);

export const countDialogueWords = (t) => {
  const m = String(t || '').match(/["“][^"”\n]+["”]/g);
  return m ? m.reduce((a, q) => a + countWords(q.slice(1, -1)), 0) : 0;
};

export const findTkOffsets = (t) => {
  const out = [], re = /\[TK[^\]]*\]/gi;
  let m; while ((m = re.exec(String(t || ''))) !== null) out.push(m.index);
  return out;
};

export const relTime = (iso) => {
  const t = Date.parse(iso || ''); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(t).toLocaleDateString();
};

// A title as a file name.
export const fileSafe = (s, fallback) => String(s || '').replace(/[\\/:*?"<>|#&'`]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;

export const fmtBytes = (n) => n >= 1073741824
  ? `${(n / 1073741824).toFixed(1)} GB`
  : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
