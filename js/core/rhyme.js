// Rhyme and syllable analysis for verse.
//
// The pronunciation list (js/data/rhymes.js) loads on first use, only in poetry and song
// projects. Words it knows get their real syllable count and the sound of their ending,
// from the last stressed vowel on: "night", "delight" and "tonight" share one ending,
// "rough" and "though" don't. Words it doesn't know (names, coinages, rare words) fall back
// to a spelling guess, so every line still gets a letter and a count.
import { countSyllables } from './utils.js';

let dict = null, loading = null;

export function rhymesReady() { return !!dict; }

export function loadRhymes() {
  if (dict) return Promise.resolve(dict);
  if (!loading) {
    loading = import('../data/rhymes.js').then(({ RHYME_DATA }) => {
      const words = new Map(), groups = new Map(), byVowel = new Map();
      RHYME_DATA.split('\n').forEach(line => {
        const tab = line.indexOf('\t');
        const key = line.slice(0, tab), list = [];
        line.slice(tab + 1).split(' ').forEach(t => {
          const w = t.slice(0, -1), s = +t.slice(-1);
          list.push(w);
          words.set(w, { key, syl: s });
        });
        groups.set(key, list);
        const v = key.split(' ')[0];
        if (!byVowel.has(v)) byVowel.set(v, []);
        byVowel.get(v).push(key);
      });
      dict = { words, groups, byVowel };
      return dict;
    }).catch(err => { loading = null; throw err; });
  }
  return loading;
}

const clean = (w) => String(w || '').toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '').replace(/^'+|'+$/g, '');

export function syllablesOf(word) {
  const w = clean(word);
  if (!w) return 0;
  const hit = dict?.words.get(w) || (w.endsWith("'s") ? dict?.words.get(w.slice(0, -2)) : null);
  return hit ? hit.syl : countSyllables(w);
}

export function lineSyllableCount(line) {
  return String(line || '').split(/[\s\-—–]+/).reduce((n, w) => n + syllablesOf(w), 0);
}

// The ending sound of a word. Unknown words: the last vowel group and what follows it in
// the spelling, with a few common spellings of one sound folded together.
export function rhymeKey(word) {
  const w = clean(word);
  if (!w) return '';
  const hit = dict?.words.get(w) || (w.endsWith("'s") ? dict?.words.get(w.slice(0, -2)) : null);
  if (hit) return hit.key;
  let s = w.replace(/'/g, '').replace(/igh(t?)$/, 'ite$1').replace(/ph/g, 'f').replace(/ck$/, 'k').replace(/([^aeiou])e$/, '$1');
  const m = s.match(/[aeiouy]+[^aeiouy]*$/);
  return `~${m ? m[0] : s}`;
}

// The last word of a line, past closing punctuation.
export function endWord(line) {
  const words = String(line || '').replace(/[)\]"”’'.,;:!?…—–-]+\s*$/, '').trim().split(/\s+/);
  return clean(words[words.length - 1] || '');
}

// A line that only labels a section ("[Chorus]", "(Bridge)") or is blank isn't verse.
export const isLabelLine = (line) => /^\s*[[(][^\])]*[\])]\s*$/.test(line);

// Line-by-line analysis of a poem or lyric. Letters run on across stanzas (a sonnet is
// ABAB CDCD EFEF GG); a line whose ending matches no other line still gets a letter but is
// marked alone. A line is flagged when its syllable count is two or more away from the
// same line of the stanza it echoes: the last earlier stanza with the same label, or else
// with the same number of lines.
export function analyzeVerse(text) {
  const lines = String(text || '').split('\n');
  const out = [], stanzas = [];
  let offset = 0, stanza = [];
  const flush = () => { if (stanza.length) stanzas.push(stanza); stanza = []; };
  const labelOf = (line) => line.replace(/[\[\]()\d]/g, '').trim().toLowerCase();
  let label = '';
  lines.forEach((line, i) => {
    const start = offset; offset += line.length + 1;
    if (!line.trim()) { if (stanza.length) label = ''; flush(); return; }
    // A label names the stanza right below it.
    if (isLabelLine(line)) { flush(); label = labelOf(line); return; }
    if (!stanza.length) stanza.label = label;
    const info = { line: i, start, end: start + line.length, word: endWord(line), syl: lineSyllableCount(line) };
    info.key = rhymeKey(info.word);
    out.push(info);
    stanza.push(info);
  });
  flush();
  // Rhyme letters.
  const counts = new Map();
  out.forEach(o => { if (o.key) counts.set(o.key, (counts.get(o.key) || 0) + 1); });
  const letters = new Map();
  let n = 0;
  out.forEach(o => {
    if (!o.key) { o.letter = ''; return; }
    if (!letters.has(o.key)) letters.set(o.key, letterFor(n++));
    o.letter = letters.get(o.key);
    o.alone = counts.get(o.key) === 1;
    o.group = [...letters.keys()].indexOf(o.key);
  });
  // Syllable drift against the stanza each one echoes.
  stanzas.forEach((st, si) => {
    let match = null;
    for (let j = si - 1; j >= 0; j--) {
      const prev = stanzas[j];
      if (st.label ? prev.label === st.label && prev.length === st.length : !prev.label && prev.length === st.length) { match = prev; break; }
    }
    if (!match) return;
    st.forEach((o, k) => {
      const want = match[k].syl;
      if (Math.abs(o.syl - want) >= 2) { o.drift = want; o.driftLine = match[k].line; }
    });
  });
  return out;
}

function letterFor(i) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return i < 26 ? A[i] : A[Math.floor(i / 26) - 1] + A[i % 26];
}

// Rhymes for a word, commonest first: perfect rhymes share the whole ending sound; near
// rhymes share the stressed vowel but end differently ("night" / "time").
export function rhymesFor(word, limit = 60) {
  const w = clean(word);
  if (!w || !dict) return { known: false, perfect: [], near: [] };
  const hit = dict.words.get(w);
  if (!hit) return { known: false, perfect: [], near: [] };
  const perfect = (dict.groups.get(hit.key) || []).filter(x => x !== w && !w.endsWith(x) && !x.endsWith(w)).slice(0, limit);
  const vowel = hit.key.split(' ')[0];
  const nearKeys = (dict.byVowel.get(vowel) || []).filter(k => k !== hit.key && k.split(' ').length <= hit.key.split(' ').length + 1);
  const near = [];
  // Interleave the groups so the list isn't all one ending: take the commonest of each in turn.
  for (let round = 0; near.length < limit / 2 && round < 6; round++) {
    for (const k of nearKeys) {
      const g = dict.groups.get(k);
      const x = g[round];
      if (x && x !== w && x.length > 1 && !x.includes("'")) near.push(x);
      if (near.length >= limit / 2) break;
    }
  }
  return { known: true, syl: hit.syl, perfect, near };
}
