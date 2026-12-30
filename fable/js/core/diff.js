// Comparing two versions of a document: what a snapshot said against what's there now, or
// two snapshots against each other (the Compare view, js/ui/compare.js).
//
// Paragraphs are matched first, so a rewritten paragraph lines up with the one it replaced
// and moved text doesn't smear changes across the page. Inside each changed paragraph the
// words are compared, so the reader sees exactly which words went and which came in.
// Both steps use Myers' difference algorithm, which finds the fewest changes and stays
// fast when two versions are mostly alike, as drafts are.
//
// Splitting keeps the separators, so a single paragraph can be put back into the current
// text without touching anything around it (putBack).

/* ---------- Myers' algorithm over any two arrays ---------- */
// Returns ops: ['=', i, j] same, ['-', i, null] only in a, ['+', null, j] only in b.
// Past maxD changes it gives up on fine detail and reports the middle as replaced, so a
// complete rewrite can't stall the page.
export function diffArrays(a, b, maxD = 1500) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const head = [], tail = [];
  for (let i = 0; i < s; i++) head.push(['=', i, i]);
  for (let i = ea, j = eb; i < a.length; i++, j++) tail.push(['=', i, j]);
  const A = a.slice(s, ea), B = b.slice(s, eb);
  let mid = myers(A, B, maxD);
  if (!mid) mid = [...A.map((_, i) => ['-', i, null]), ...B.map((_, j) => ['+', null, j])];
  return [...head, ...mid.map(([t, i, j]) => [t, i == null ? null : i + s, j == null ? null : j + s]), ...tail];
}

function myers(A, B, maxD) {
  const N = A.length, M = B.length;
  if (!N) return B.map((_, j) => ['+', null, j]);
  if (!M) return A.map((_, i) => ['-', i, null]);
  const max = N + M, off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = []; // trace[d] holds v[-d..d] as it was before step d
  for (let d = 0; d <= max; d++) {
    if (d > maxD) return null;
    trace.push(v.slice(off - d, off + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= N && y >= M) return backtrack(trace, N, M);
    }
  }
  return null;
}
function backtrack(trace, N, M) {
  const ops = [];
  let x = N, y = M;
  for (let d = trace.length - 1; d >= 0; d--) {
    const t = trace[d], at = (k) => t[k + d]; // t covers k = -d..d
    const k = x - y;
    const prevK = (k === -d || (k !== d && at(k - 1) < at(k + 1))) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : at(prevK), prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push(['=', x - 1, y - 1]); x--; y--; }
    if (d > 0) { if (x === prevX) ops.push(['+', null, y - 1]); else ops.push(['-', x - 1, null]); }
    x = prevX; y = prevY;
  }
  return ops.reverse();
}

/* ---------- Paragraphs ---------- */
// Lossless: parts alternate paragraph, separator, paragraph… and join back to the text.
const SEP = /(\n[ \t]*(?:\n[ \t]*)+)/;
export function splitParas(text) {
  const parts = String(text || '').split(SEP);
  const paras = [], seps = [];
  parts.forEach((p, i) => (i % 2 ? seps : paras).push(p));
  return { paras, seps };
}
const joinParas = ({ paras, seps }) => paras.map((p, i) => p + (i < paras.length - 1 ? (seps[i] ?? '\n\n') : '')).join('');

/* ---------- Words ---------- */
const TOKEN = /\s+|[\p{L}\p{N}][\p{L}\p{N}'’-]*|[^\s\p{L}\p{N}]/gu;
export const tokens = (t) => String(t || '').match(TOKEN) || [];
const isWord = (t) => /[\p{L}\p{N}]/u.test(t);
const wordCount = (t) => tokens(t).filter(isWord).length;
const wordSet = (t) => new Set(tokens(t.toLowerCase()).filter(isWord));
function similarity(a, b) {
  const A = wordSet(a), B = wordSet(b);
  if (!A.size && !B.size) return 1;
  let both = 0; A.forEach(w => { if (B.has(w)) both++; });
  return both / (A.size + B.size - both);
}

// Word-level parts for one changed paragraph: [{ t: '=', '-', '+', text }].
export function wordParts(oldText, newText) {
  const a = tokens(oldText), b = tokens(newText);
  const raw = [];
  diffArrays(a, b).forEach(([t, i, j]) => {
    const text = t === '+' ? b[j] : a[i];
    const last = raw[raw.length - 1];
    if (last && last.t === t) last.text += text; else raw.push({ t, text });
  });
  // A lone space between two changes reads better as part of them: "big red" → "small
  // blue" shows as one change, not two with a stray space kept in the middle.
  const out = [];
  raw.forEach((p, i) => {
    const prev = raw[i - 1], next = raw[i + 1];
    if (p.t === '=' && /^\s+$/.test(p.text) && !p.text.includes('\n') && prev && next && prev.t !== '=' && next.t !== '=') {
      out.push({ t: '-', text: p.text }, { t: '+', text: p.text });
    } else out.push({ ...p });
  });
  // Gather each run of changes into its removals then its additions.
  const merged = [];
  for (let i = 0; i < out.length;) {
    if (out[i].t === '=') { merged.push(out[i]); i++; continue; }
    let del = '', ins = '';
    while (i < out.length && out[i].t !== '=') { if (out[i].t === '-') del += out[i].text; else ins += out[i].text; i++; }
    if (del) merged.push({ t: '-', text: del });
    if (ins) merged.push({ t: '+', text: ins });
  }
  return merged;
}

/* ---------- The comparison ---------- */
// rows, in reading order:
//   { kind: 'same', oldIndex, newIndex, text }
//   { kind: 'changed', oldIndex, newIndex, old, new, parts }
//   { kind: 'removed', oldIndex, newPos, old }   newPos: where it would go back in the new text
//   { kind: 'added', newIndex, new }
// stats: { added, removed } words, and { changed } paragraphs that differ.
export function compareTexts(oldText, newText) {
  const o = splitParas(oldText).paras, n = splitParas(newText).paras;
  const ops = diffArrays(o, n, 4000);
  const rows = [];
  let newSeen = 0;
  for (let i = 0; i < ops.length;) {
    const [t, oi, ni] = ops[i];
    if (t === '=') { rows.push({ kind: 'same', oldIndex: oi, newIndex: ni, text: n[ni] }); newSeen = ni + 1; i++; continue; }
    // A block of removals and additions between two unchanged paragraphs.
    const rem = [], add = [];
    while (i < ops.length && ops[i][0] !== '=') { if (ops[i][0] === '-') rem.push(ops[i][1]); else add.push(ops[i][2]); i++; }
    // Pair a removed paragraph with an added one when they share enough words to be two
    // versions of the same paragraph; the rest are wholly removed or added.
    let r = 0, a = 0;
    while (r < rem.length || a < add.length) {
      const ro = rem[r], an = add[a];
      if (r < rem.length && a < add.length) {
        if (similarity(o[ro], n[an]) >= 0.3) {
          rows.push({ kind: 'changed', oldIndex: ro, newIndex: an, old: o[ro], new: n[an], parts: wordParts(o[ro], n[an]) });
          newSeen = an + 1;
          r++;
          a++;
          continue;
        }
        if (a + 1 < add.length && similarity(o[ro], n[add[a + 1]]) >= 0.3) { rows.push({ kind: 'added', newIndex: an, new: n[an] }); newSeen = an + 1; a++; continue; }
      }
      if (r < rem.length) { rows.push({ kind: 'removed', oldIndex: ro, newPos: newSeen, old: o[ro] }); r++; }
      else { rows.push({ kind: 'added', newIndex: an, new: n[an] }); newSeen = an + 1; a++; }
    }
  }
  const stats = { added: 0, removed: 0, changed: 0 };
  rows.forEach(row => {
    if (row.kind === 'same') return;
    stats.changed++;
    if (row.kind === 'added') stats.added += wordCount(row.new);
    else if (row.kind === 'removed') stats.removed += wordCount(row.old);
    else row.parts.forEach(p => { if (p.t === '+') stats.added += wordCount(p.text); else if (p.t === '-') stats.removed += wordCount(p.text); });
  });
  return { rows, stats };
}

// The current text with one row put back as it was in the older version. Only the rows of
// a comparison whose newer side is the current text make sense here.
export function putBack(currentText, row) {
  const s = splitParas(currentText);
  if (row.kind === 'changed') s.paras[row.newIndex] = row.old;
  else if (row.kind === 'added') {
    s.paras.splice(row.newIndex, 1);
    s.seps.splice(row.newIndex > 0 ? row.newIndex - 1 : 0, 1);
  } else if (row.kind === 'removed') {
    s.paras.splice(row.newPos, 0, row.old);
    s.seps.splice(Math.min(row.newPos, s.seps.length), 0, '\n\n');
  }
  return joinParas(s);
}
