// Italics and bold written the way writers type them in plain text, read once for every
// export format (and the preview), so a book's emphasis reaches Word, EPUB and print.
//
//   *italic*  _italic_   **bold**  __bold__   ***bold italic***  ___bold italic___
//
// The rules keep ordinary text safe:
//   • A marker must touch the word it wraps: "* * *" (a scene break), "2 * 3" and a lone
//     "*" for a footnote stay as typed.
//   • Underscores only count at word edges, so snake_case and file_names stay as typed.
//   • A marker with no partner is left as typed. Nothing is ever lost: joining the runs'
//     text back with their markers gives the original line.
// Emphasis can nest one level (*a **b** c*), and never runs past the paragraph or line
// it's given.

const STAR = /(?<!\*)(\*{1,3})(?=[^\s*])([\s\S]*?[^\s*])\1(?!\*)/;
const UNDER = /(?<![\p{L}\p{N}_])(_{1,3})(?=[^\s_])([\s\S]*?[^\s_])\1(?![\p{L}\p{N}_])/u;

function firstMatch(text) {
  const a = STAR.exec(text), b = UNDER.exec(text);
  if (a && b) return a.index <= b.index ? a : b;
  return a || b;
}

// [{ text, i, b }] in order. Runs with the same styling are merged.
export function inlineRuns(text, i = false, b = false, depth = 0) {
  const out = [];
  const push = (t, ii, bb) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.i === ii && last.b === bb) last.text += t; else out.push({ text: t, i: ii, b: bb });
  };
  let rest = String(text || '');
  while (rest) {
    const m = depth < 2 ? firstMatch(rest) : null;
    if (!m) { push(rest, i, b); break; }
    push(rest.slice(0, m.index), i, b);
    const n = m[1].length;
    const ii = i || n === 1 || n === 3, bb = b || n >= 2;
    inlineRuns(m[2], ii, bb, depth + 1).forEach(r => push(r.text, r.i, r.b));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}


// The text as it reads once the markers are gone, with where each character came from:
// map[i] is the index in the original of character i. It follows the same rules as
// inlineRuns, so it gives exactly the text that inlineRuns' runs join to.
export function stripEmphasis(text) {
  const chars = [], map = [];
  const walk = (s, base, depth) => {
    let rest = s, off = 0;
    while (rest) {
      const m = depth < 2 ? firstMatch(rest) : null;
      if (!m) { for (let k = 0; k < rest.length; k++) { chars.push(rest[k]); map.push(base + off + k); } break; }
      for (let k = 0; k < m.index; k++) { chars.push(rest[k]); map.push(base + off + k); }
      walk(m[2], base + off + m.index + m[1].length, depth + 1);
      const step = m.index + m[0].length;
      rest = rest.slice(step); off += step;
    }
  };
  walk(String(text || ''), 0, 0);
  return { text: chars.join(''), map };
}

// HTML / XHTML. escape is the caller's escaper (esc for HTML, escXml for EPUB and Word).
// from/to pick out part of the text by its position once the markers are gone (as in
// stripEmphasis), so a paragraph split across two pages keeps its styling on both.
export function emphasisHtml(text, escape, from = 0, to = Infinity) {
  let pos = 0;
  return inlineRuns(text).map(r => {
    const part = r.text.slice(Math.max(0, from - pos), Math.max(0, to - pos));
    pos += r.text.length;
    if (!part) return '';
    let h = escape(part);
    if (r.i) h = `<em>${h}</em>`;
    if (r.b) h = `<strong>${h}</strong>`;
    return h;
  }).join('');
}

// The other way: styled runs back to typed markers, for text read from another app. Spaces
// at a run's edges go outside its markers, since a marker must touch the word it wraps. If
// the result wouldn't read back as the same text and styling (styles that meet mid-word,
// or stray asterisks in the original), the words are kept and the styling is dropped.
export function runsToMarkers(runs) {
  const merged = [];
  const push = (text, i, b) => {
    if (!text) return;
    const last = merged[merged.length - 1];
    if (last && last.i === i && last.b === b) last.text += text; else merged.push({ text, i, b });
  };
  runs.forEach(r => {
    const m = String(r.text || '').match(/^(\s*)([\s\S]*?)(\s*)$/);
    push(m[1], false, false); push(m[2], !!r.i, !!r.b); push(m[3], false, false);
  });
  // A plain space between two stretches in the same style belongs to that style.
  const joined = [];
  merged.forEach(r => {
    const gap = joined[joined.length - 1], prev = joined[joined.length - 2];
    if ((r.i || r.b) && gap && prev && !gap.i && !gap.b && !gap.text.trim() && prev.i === r.i && prev.b === r.b) { joined.pop(); prev.text += gap.text + r.text; }
    else joined.push({ ...r });
  });
  const plain = joined.map(r => r.text).join('');
  const text = joined.map(r => { const k = '*'.repeat((r.b ? 2 : 0) + (r.i ? 1 : 0)); return k + r.text + k; }).join('');
  const back = inlineRuns(text);
  const same = back.length === joined.length && back.every((r, n) => r.text === joined[n].text && r.i === joined[n].i && r.b === joined[n].b);
  return same ? text : plain;
}

// Link brackets are an authoring aid, not part of what's read: [[Name]] prints as Name.
export const stripLinks = (t) => String(t || '').replace(/\[\[([^\]]+)\]\]/g, '$1');
