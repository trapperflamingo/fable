// Prose lenses (adverbs, passive, filter/echo words) and editor mirror HTML.
import { ManuscriptIndexer } from './indexer.js';
import { esc } from './utils.js';

/* ==========================================================================
   5. PROSE LENSES & SYNCHRONIZED MIRROR BACKDROP
   ========================================================================== */
export const ADVERB_ALLOW = new Set(['only','early','likely','lovely','lonely','friendly','family','daily','weekly','monthly','yearly','reply','supply','apply','july','italy','ally','belly','bully','chilly','curly','fly','holy','jelly','jolly','lily','silly','ugly','rally','tally','folly']);

export const STOP_WORDS = new Set(['the','and','that','with','from','this','they','them','were','been','have','into','over','then','than','when','what','where','which','while','there','their','about','would','could','should','your','just','like','onto','back','down','more','some','very','still','only']);

export const ADVERB_RE = /\b([a-z]{3,}ly)\b/gi;

export const PASSIVE_RE = /\b(?:am|is|are|was|were|be|been|being)\s+(?:[a-z]+ly\s+)?([a-z]+ed|found|seen|known|taken|given|made|done|laid|heard|held|kept|left|lost|sent|set|shown|told|written|driven|broken|stolen)\b/gi;

export const FILTER_RE = /\b(saw|see|seen|heard|hear|felt|feel|noticed|notice|realized|realize|knew|know|thought|think|wondered|watched|watch|looked|seemed|seem|decided|began to|started to)\b/gi;

/* ---------- The writer's own lens settings ----------
   Set from Customize › Lenses (js/core/prefs.js) whenever they change or a project opens:
   the watch words for the My Words lens, and how far apart a repeated word may be before
   Echo Words marks it. Kept here so every caller of analyzeProse sees the same values. */
const personal = { echoDistance: 40, re: null, words: [] };
const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function setPersonalLenses({ watchWords = [], echoDistance = 40 } = {}) {
  personal.echoDistance = echoDistance;
  personal.words = watchWords;
  // Longest first, so "ran out" is matched before "ran". Straight and curly apostrophes
  // match each other, and spaces in a phrase match any run of spaces or a line break.
  const parts = [...watchWords].sort((a, b) => b.word.length - a.word.length)
    .map(w => escapeRe(w.word).replace(/['’]/g, "['’]").replace(/ /g, '\\s+'));
  personal.re = parts.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
}
export const watchWordList = () => personal.words;
// Every use of each watch word in the text: [{ word, note, n }], most used first.
export function countWatchWords(text) {
  if (!personal.re || !text) return [];
  const counts = new Map();
  personal.re.lastIndex = 0; let m;
  while ((m = personal.re.exec(text)) !== null) {
    const k = m[0].toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return personal.words.map(w => ({ ...w, n: counts.get(w.word.replace(/’/g, "'")) || 0 })).filter(w => w.n).sort((a, b) => b.n - a.n);
}

export function findEchoWords(text) {
  const words = (text.toLowerCase().match(/\b[a-z]{4,}\b/g) || []);
  const echoes = new Set();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (STOP_WORDS.has(w)) continue;
    const end = Math.min(words.length, i + personal.echoDistance);
    for (let j = i + 1; j < end; j++) { if (words[j] === w) { echoes.add(w); break; } }
  }
  return echoes;
}

// The words an author leans on across a whole manuscript. Echo detection catches a word
// repeated inside one scene; this catches the tic repeated across a book — the adjective
// used three hundred times, the gesture every character makes.
export function wordFrequency(texts, limit = 20) {
  const counts = new Map();
  let total = 0;
  texts.forEach(t => {
    const words = String(t || '').toLowerCase().match(/[a-z][a-z'’-]{3,}/g) || [];
    words.forEach(w => {
      total++;
      if (STOP_WORDS.has(w)) return;
      counts.set(w, (counts.get(w) || 0) + 1);
    });
  });
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, n]) => ({ word, n, per1k: total ? Math.round((n / total) * 1000 * 10) / 10 : 0 }));
  return { total, top };
}

export function analyzeProse(text, lenses) {
  const matches = [];
  if (!text) return matches;
  if (lenses.adverbs) {
    ADVERB_RE.lastIndex = 0; let m;
    while ((m = ADVERB_RE.exec(text)) !== null) if (!ADVERB_ALLOW.has(m[1].toLowerCase())) matches.push({ start: m.index, end: m.index + m[0].length, cls: 'hl-adverb', p: 50 });
  }
  if (lenses.passive) {
    PASSIVE_RE.lastIndex = 0; let m;
    while ((m = PASSIVE_RE.exec(text)) !== null) matches.push({ start: m.index, end: m.index + m[0].length, cls: 'hl-passive', p: 50 });
  }
  if (lenses.filterWords) {
    FILTER_RE.lastIndex = 0; let m;
    while ((m = FILTER_RE.exec(text)) !== null) matches.push({ start: m.index, end: m.index + m[0].length, cls: 'hl-filter', p: 50 });
  }
  if (lenses.watchWords && personal.re) {
    personal.re.lastIndex = 0; let m;
    while ((m = personal.re.exec(text)) !== null) matches.push({ start: m.index, end: m.index + m[0].length, cls: 'hl-watch', p: 55 });
  }
  if (lenses.echoWords) {
    const echoes = findEchoWords(text);
    if (echoes.size) {
      const re = /\b[a-z]{4,}\b/gi; let m;
      while ((m = re.exec(text)) !== null) if (echoes.has(m[0].toLowerCase())) matches.push({ start: m.index, end: m.index + m[0].length, cls: 'hl-echo', p: 45 });
    }
  }
  return matches;
}

// The highlight layer is built in pieces, one per paragraph (each with the blank lines
// after it), each a <span class="mc"> shown as a block. Every piece starts at the start of
// a line, so the blocks wrap exactly as the flowing text did and the layer stays aligned
// with the textarea. Because each is its own block, the browser re-wraps only a piece that
// changed; and while typing the editor replaces only those pieces (paintMirror). On a long
// scene, re-wrapping the whole layer was most of the cost of a keystroke.
// A piece ends just after the last line break of a blank-line run, so each piece ends at
// the start of a line; spaces that open the next paragraph belong to that paragraph.
const CHUNK_END = /\n[ \t]*\n(?:[ \t]*\n)*/g;
function chunkBounds(text) {
  const b = [0]; CHUNK_END.lastIndex = 0; let m;
  while ((m = CHUNK_END.exec(text)) !== null) { const e = m.index + m[0].length; if (e < text.length) b.push(e); }
  return b;
}
export function buildMirrorHtml(text, caret, settings, includeHeavyLenses, ttsRange) {
  return buildMirrorChunks(text, caret, settings, includeHeavyLenses, ttsRange).map(c => `<span class="mc">${c.html}</span>`).join('');
}
// [{ text, html }], one per paragraph; joined, the texts give back the whole text.
export function buildMirrorChunks(text, caret, settings, includeHeavyLenses, ttsRange) {
  if (!text) return [{ text: '', html: '\n' }];
  let focusStart = 0, focusEnd = text.length;
  const useFocus = settings.focusMode !== 'off';
  if (useFocus) {
    if (settings.focusMode === 'paragraph') {
      const pb = text.lastIndexOf('\n', Math.max(0, caret - 1)), nb = text.indexOf('\n', caret);
      focusStart = pb === -1 ? 0 : pb + 1; focusEnd = nb === -1 ? text.length : nb;
    } else {
      const bef = text.slice(0, caret);
      const ms = Math.max(bef.lastIndexOf('.'), bef.lastIndexOf('!'), bef.lastIndexOf('?'), bef.lastIndexOf('\n'));
      focusStart = ms === -1 ? 0 : ms + 1;
      const rel = text.slice(caret).search(/[.!?\n]/);
      focusEnd = rel === -1 ? text.length : caret + rel + 1;
    }
  }
  const dlgRanges = [];
  if (settings.dialogueMode !== 'off') {
    const dre = /["“][^"”\n]+["”]/g; let m;
    while ((m = dre.exec(text)) !== null) dlgRanges.push({ s: m.index, e: m.index + m[0].length });
  }
  const spans = [];
  if (ttsRange && ttsRange.end > ttsRange.start) spans.push({ start: ttsRange.start, end: ttsRange.end, cls: 'hl-tts', p: 100 });
  const tkRe = /\[TK[^\]]*\]/gi; let tm;
  while ((tm = tkRe.exec(text)) !== null) spans.push({ start: tm.index, end: tm.index + tm[0].length, cls: 'hl-tk', p: 90 });
  if (settings.lenses.wikiLinks && ManuscriptIndexer.cachedRegex) {
    ManuscriptIndexer.cachedRegex.lastIndex = 0; let wm;
    while ((wm = ManuscriptIndexer.cachedRegex.exec(text)) !== null) spans.push({ start: wm.index, end: wm.index + wm[0].length, cls: 'hl-wiki', p: 70 });
  }
  const anyLens = settings.lenses.adverbs || settings.lenses.passive || settings.lenses.filterWords || settings.lenses.echoWords || settings.lenses.watchWords;
  if (includeHeavyLenses && anyLens) {
    analyzeProse(text, settings.lenses).forEach(s => spans.push(s));
  }
  spans.sort((a, b) => a.start - b.start || b.p - a.p);
  const resolved = []; let cur = 0;
  for (const s of spans) if (s.start >= cur) { resolved.push(s); cur = s.end; }
  // A highlight that runs across a paragraph break (a [TK] note with a blank line in it, a
  // read-aloud passage) keeps the paragraphs on either side together in one piece.
  let bounds = chunkBounds(text);
  if (resolved.some(s => bounds.some(x => x > s.start && x < s.end))) {
    bounds = bounds.filter(x => !resolved.some(s => x > s.start && x < s.end));
  }
  const parts = bounds.map(() => '');
  let ci = 0;
  const at = (pos) => { while (ci + 1 < bounds.length && pos >= bounds[ci + 1]) ci++; };

  const emit = (s, e, html) => {
    if (s >= e) return '';
    let dim = useFocus && (e <= focusStart || s >= focusEnd);
    if (!dim && settings.dialogueMode !== 'off') {
      const inDlg = dlgRanges.some(r => s >= r.s && e <= r.e);
      if (settings.dialogueMode === 'focus' && !inDlg) dim = true;
      if (settings.dialogueMode === 'dim' && inDlg) dim = true;
    }
    return dim ? `<span class="hl-dim">${html}</span>` : html;
  };
  let pos = 0;
  const pushPlain = (from, to) => {
    if (from >= to) return;
    const cuts = new Set([from, to]);
    bounds.forEach(x => { if (x > from && x < to) cuts.add(x); });
    if (useFocus) { if (focusStart > from && focusStart < to) cuts.add(focusStart); if (focusEnd > from && focusEnd < to) cuts.add(focusEnd); }
    dlgRanges.forEach(r => { if (r.s > from && r.s < to) cuts.add(r.s); if (r.e > from && r.e < to) cuts.add(r.e); });
    const pts = Array.from(cuts).sort((a, b) => a - b);
    for (let i = 0; i < pts.length - 1; i++) { at(pts[i]); parts[ci] += emit(pts[i], pts[i + 1], esc(text.slice(pts[i], pts[i + 1]))); }
  };
  for (const s of resolved) {
    pushPlain(pos, s.start);
    const seg = text.slice(s.start, s.end);
    // In a [[wiki-link]] the brackets are dimmed and only the name is underlined. Colour
    // only: the same characters stay in the same places, so the layers stay aligned.
    const inner = s.cls === 'hl-wiki' && seg.startsWith('[[') && seg.endsWith(']]') && seg.length > 4
      ? `<span class="wl-br">[[</span><span class="wl-name">${esc(seg.slice(2, -2))}</span><span class="wl-br">]]</span>`
      : esc(seg);
    at(s.start);
    parts[ci] += emit(s.start, s.end, `<span class="${s.cls}${inner !== esc(seg) ? ' hl-wiki-b' : ''}">${inner}</span>`);
    pos = s.end;
  }
  pushPlain(pos, text.length);
  // The trailing newline gives the layer the same last line the textarea has.
  parts[parts.length - 1] += '\n';
  return bounds.map((x, i) => ({ text: text.slice(x, i + 1 < bounds.length ? bounds[i + 1] : text.length), html: parts[i] }));
}

// Puts the layer into the backdrop. A light pass (while typing, with Focus and Read Aloud
// off) works out which paragraphs changed from the text alone, builds only those, and
// swaps them in; the rest of the layer isn't touched. The light highlights ([TK], wiki
// links, dialogue) never look beyond their own paragraph, so a paragraph built on its own
// comes out exactly as it would in the whole. Anything else repaints the whole layer.
export function paintMirror(bd, text, caret, settings, heavy, ttsRange) {
  const prev = bd._mirrorTexts, kids = bd.children;
  const partial = !heavy && !ttsRange && settings.focusMode === 'off' && prev && kids.length === prev.length && text;
  if (!partial) {
    const chunks = buildMirrorChunks(text, caret, settings, heavy, ttsRange);
    bd.innerHTML = chunks.map(c => `<span class="mc">${c.html}</span>`).join('');
    bd._mirrorTexts = chunks.map(c => c.text);
    return;
  }
  const bounds = chunkBounds(text), n = bounds.length;
  const piece = (i) => text.slice(bounds[i], i + 1 < n ? bounds[i + 1] : text.length);
  // Reused from the start: never the last piece of either version, because the last
  // piece carries the closing newline. Reused from the end: last matches last.
  const maxA = Math.min(prev.length, n) - 1;
  let a = 0;
  while (a < maxA && prev[a] === piece(a)) a++;
  let z = 0;
  while (z < prev.length - a && z < n - a && prev[prev.length - 1 - z] === piece(n - 1 - z)) z++;
  const start = bounds[a], end = n - z < n ? bounds[n - z] : text.length;
  let made = [];
  if (end > start) {
    made = buildMirrorChunks(text.slice(start, end), 0, settings, false, null);
    // Only the true last piece keeps the closing newline.
    if (z > 0) { const l = made[made.length - 1]; l.html = l.html.slice(0, -1); }
  }
  for (let i = prev.length - z - 1; i >= a; i--) kids[i].remove();
  if (made.length) {
    const tpl = document.createElement('template');
    tpl.innerHTML = made.map(c => `<span class="mc">${c.html}</span>`).join('');
    bd.insertBefore(tpl.content, kids[a] || null);
  }
  bd._mirrorTexts = [...prev.slice(0, a), ...made.map(c => c.text), ...prev.slice(prev.length - z)];
}
