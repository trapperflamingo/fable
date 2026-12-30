// Screenplays: the script as elements, as Fountain text, as pages, and as screen time.
//
// A scene's text is stored as Fountain, the open plain-text screenplay format, so snapshots,
// compare, takes, search and backups all keep working on ordinary text, and a script can be
// handed to any Fountain app. The editor works on elements (scene heading, action, character,
// parenthetical, dialogue, transition) and converts both ways through this module.
//
// Pagination follows the conventions screenwriting software uses: US Letter, Courier 12 pt
// at ten characters an inch, 54 lines of text a page, a 1.5-inch left margin, and each
// element at its standard indent and width. One page is about one minute of screen time.
// Page breaks follow Final Draft's rules: a speech or a long action paragraph can split at
// the end of a sentence (a speech with (MORE) and (CONT'D)), with at least two lines on each
// side; a scene heading, a lone character name or a parenthetical never ends a page.
//
// Two-column audio/visual scripts (ads, documentaries, YouTube) are stored as rows of
// "VIDEO:" and "AUDIO:" lines and timed from the narration: about 150 spoken words a minute.
//
// Plain functions, no DOM, so the editor, Compile, Read Through and tests all share them.

import { stripEmphasis, stripLinks } from './inline-format.js';

export const ELEMENT_LABELS = { scene: 'Scene Heading', action: 'Action', character: 'Character', paren: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition' };

export const FORMATS = {
  feature: { id: 'feature', label: 'Feature film', short: 'Feature', minutes: [90, 120], blurb: '90 to 120 pages, in three or four acts.' },
  tv60: { id: 'tv60', label: 'TV drama (one hour)', short: 'One-hour TV', minutes: [50, 62], blurb: 'About 55 pages: a teaser, four or five acts and a tag.' },
  tv30: { id: 'tv30', label: 'TV comedy (half hour)', short: 'Half-hour TV', minutes: [22, 35], blurb: 'About 30 pages: a cold open, two or three acts and a tag.' },
  short: { id: 'short', label: 'Short film', short: 'Short', minutes: [3, 20], blurb: 'Usually 5 to 15 pages.' },
  vertical: { id: 'vertical', label: 'Web or vertical series', short: 'Web / vertical', minutes: [1, 5], blurb: 'Episodes of a few minutes or less for YouTube, TikTok and the like.' },
  av: { id: 'av', label: 'Audio/visual (two-column)', short: 'AV script', minutes: [0.5, 10], blurb: 'Video on the left, audio on the right, for ads, documentaries and online video.' }
};
export const DEFAULT_FORMAT = 'feature';
export const formatOf = (id) => FORMATS[id] || FORMATS[DEFAULT_FORMAT];

// ---------------------------------------------------------------------------------------
// Fountain <-> elements

const SCENE_RE = /^(?:INT\.?\/EXT|INT\/EXT|I\/E|INT|EXT|EST)[.\s]/i;
const TRANSITION_RE = /^[A-Z0-9 .'’-]*TO:$/;
const hasLower = (s) => /[a-z]/.test(s);
const looksCharacter = (s) => /[A-Z]/.test(s) && !hasLower(s.replace(/\(.*?\)/g, '').replace(/\bMc(?=[A-Z])/g, 'MC'));

export function parseFountain(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inDialogue = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    if (!line) { inDialogue = false; continue; }
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextLine = (lines[i + 1] || '').trim();
    if (inDialogue) {
      if (/^\(.*\)$/.test(line)) out.push({ t: 'paren', x: line.slice(1, -1).trim() });
      else out.push({ t: 'dialogue', x: line });
      continue;
    }
    if (line.startsWith('!')) { out.push({ t: 'action', x: line.slice(1) }); continue; }
    if (line.startsWith('@')) { out.push({ t: 'character', x: line.slice(1).trim().toUpperCase() }); inDialogue = !!nextLine; continue; }
    if (line.startsWith('.') && !line.startsWith('..')) { out.push({ t: 'scene', x: line.slice(1).trim().toUpperCase() }); continue; }
    if (line.startsWith('>') && !line.endsWith('<')) { out.push({ t: 'transition', x: line.slice(1).trim().toUpperCase() }); continue; }
    if (prevBlank && SCENE_RE.test(line)) { out.push({ t: 'scene', x: line.toUpperCase() }); continue; }
    if (prevBlank && TRANSITION_RE.test(line) && !nextLine) { out.push({ t: 'transition', x: line }); continue; }
    if (prevBlank && nextLine && looksCharacter(line) && !SCENE_RE.test(line)) { out.push({ t: 'character', x: line }); inDialogue = true; continue; }
    out.push({ t: 'action', x: line });
  }
  return out;
}

function lineFor(b, next) {
  const x = String(b.x || '').replace(/\n/g, ' ').trim();
  switch (b.t) {
    case 'scene': { const u = x.toUpperCase(); return SCENE_RE.test(u) ? u : `.${u}`; }
    case 'character': {
      const u = x.toUpperCase();
      const speaks = next && (next.t === 'dialogue' || next.t === 'paren');
      return speaks && looksCharacter(u) && !SCENE_RE.test(u) && !/^[!@.>#=~]/.test(u) ? u : `@${u}`;
    }
    case 'paren': return `(${x.replace(/^\(+|\)+$/g, '')})`;
    case 'dialogue': return x;
    case 'transition': { const u = x.toUpperCase(); return TRANSITION_RE.test(u) ? u : `>${u}`; }
    default: {
      // Action that would read as something else gets Fountain's "this is action" mark.
      const risky = /^[!@.>#=~\[]/.test(x) || SCENE_RE.test(x) || (looksCharacter(x) && x.length < 60) || TRANSITION_RE.test(x);
      return risky ? `!${x}` : x;
    }
  }
}
const joined = (prev, cur) => prev && (prev.t === 'character' || prev.t === 'paren' || prev.t === 'dialogue') && (cur.t === 'paren' || cur.t === 'dialogue');

export function toFountain(blocks) {
  const list = blocks.filter(b => String(b.x || '').trim() || b.t === 'character');
  let out = '';
  list.forEach((b, i) => {
    if (!String(b.x || '').trim()) return;
    const prev = list[i - 1];
    if (i > 0) out += joined(prev, b) ? '\n' : '\n\n';
    out += lineFor(b, list[i + 1]);
  });
  return out;
}

// ---------------------------------------------------------------------------------------
// Two-column AV scripts

export function parseAV(text) {
  const rows = [];
  let cur = null, field = 'v';
  String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(line => {
    if (!line.trim()) { cur = null; return; }
    const m = line.match(/^\s*(VIDEO|VISUAL|AUDIO)\s*:\s?(.*)$/i);
    if (m) {
      field = /^a/i.test(m[1]) ? 'a' : 'v';
      if (!cur || (cur[field] && field === 'v')) { cur = { v: '', a: '' }; rows.push(cur); }
      cur[field] = cur[field] ? `${cur[field]}\n${m[2]}` : m[2];
      return;
    }
    // A line with no label continues the cell above it; plain text starts a picture cell.
    if (!cur) { cur = { v: '', a: '' }; rows.push(cur); field = 'v'; }
    const t = line.replace(/^ {2}/, '');
    cur[field] = cur[field] ? `${cur[field]}\n${t}` : t;
  });
  return rows;
}

export function toAV(rows) {
  const cell = (label, s) => {
    const parts = String(s || '').split('\n');
    return `${label}: ${parts[0]}${parts.slice(1).map(p => `\n  ${p}`).join('')}`;
  };
  return rows.filter(r => String(r.v || '').trim() || String(r.a || '').trim())
    .map(r => `${cell('VIDEO', r.v.trim())}\n${cell('AUDIO', r.a.trim())}`).join('\n\n');
}

const SPOKEN_WPS = 150 / 60;
// Seconds a row runs: its narration at 150 words a minute, at least two seconds a shot.
export function avRowSeconds(row) {
  const spoken = String(row.a || '').replace(/^[A-Z][A-Z .'’-]+(\([^)]*\))?\s*:/gm, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');
  const words = (spoken.match(/[A-Za-z0-9’']+/g) || []).length;
  const explicit = String(row.v || '').match(/\b(\d{1,3})\s*(?:s|sec|secs|seconds)\b/i);
  if (explicit) return Math.max(+explicit[1], words / SPOKEN_WPS);
  return Math.max(2, Math.round(words / SPOKEN_WPS * 10) / 10);
}
export const avSeconds = (rows) => rows.reduce((n, r) => n + avRowSeconds(r), 0);

// ---------------------------------------------------------------------------------------
// Pagination

export const PAGE = { lines: 54, cpi: 10, widthIn: 8.5, heightIn: 11, left: 1.5, right: 1, top: 1, bottom: 1 };
// Indent from the left margin and width, both in characters (10 to an inch).
export const METRICS = {
  scene: { indent: 0, width: 60, before: 1 },
  action: { indent: 0, width: 60, before: 1 },
  character: { indent: 22, width: 38, before: 1 },
  paren: { indent: 16, width: 25, before: 0 },
  dialogue: { indent: 10, width: 35, before: 0 },
  transition: { indent: 40, width: 20, before: 1 },
  // TV scripts print each act on a fresh page under a centred heading (TEASER, ACT ONE…).
  act: { indent: 0, width: 60, before: 0 }
};

// Greedy word wrap, breaking at spaces and after hyphens, as a browser does.
export function wrapCount(text, width) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return 1;
  const tokens = s.match(/[^\s-]*-|[^\s-]+|\s+/g) || [s];
  let lines = 1, col = 0;
  for (const tk of tokens) {
    if (/^\s+$/.test(tk)) { if (col > 0) col += 1; continue; }
    let w = tk.length;
    if (col > 0 && col + w > width) { lines++; col = 0; }
    while (w > width) { lines++; w -= width; }
    col += w;
  }
  return lines;
}

// Which character cues get an automatic (CONT'D): the same speaker again with only action
// between, inside one scene.
export function contdFlags(blocks) {
  const flags = new Array(blocks.length).fill(false);
  let last = null;
  blocks.forEach((b, i) => {
    if (b.t === 'scene') last = null;
    else if (b.t === 'character') {
      const name = String(b.x || '').toUpperCase().replace(/\s*\(.*$/, '').trim();
      if (name && name === last && !/CONT['’]D/.test(String(b.x).toUpperCase())) flags[i] = true;
      last = name;
    }
  });
  return flags;
}

// Measured once for each element, and again only if its text or kind changes: a whole script
// is laid out several times a second while typing.
const measured = new WeakMap();
export function blockLines(b, contd = false) {
  const was = measured.get(b);
  if (was && was.x === b.x && was.t === b.t && was.contd === contd) return was.n;
  const n = countLines(b, contd);
  measured.set(b, { x: b.x, t: b.t, contd, n });
  return n;
}
function countLines(b, contd) {
  const m = METRICS[b.t] || METRICS.action;
  const text = b.t === 'paren' ? `(${b.x || ''})` : b.t === 'character' && contd ? `${b.x || ''} (CONT'D)` : b.x;
  return wrapCount(text, m.width);
}

// Where a new sentence starts inside a line of text: after . ! ? or …, any closing quote or
// bracket, then a space. Offsets point at the first character of the next sentence.
export function sentenceStops(text) {
  const t = String(text || ''), out = [];
  const re = /[.!?…]+["'’”)\]]*\s+(?=\S)/g;
  let m;
  while ((m = re.exec(t))) out.push(m.index + m[0].length);
  return out;
}

// How a page break may fall inside a unit, as Final Draft does it:
//   · a speech splits at the end of a sentence, or between its parts; the first page ends
//     with (MORE) and the next continues under the character's name with (CONT'D);
//   · a long action paragraph splits between sentences;
//   · at least two lines stay on each side of a split; a character's name never ends a
//     page alone, and a parenthetical never ends one.
// Returns the split that fills the most of the room left, or null.
const MIN_SPLIT = 2;
function findSplit(blocks, lines, a, b, room) {
  const first = blocks[a];
  if (first.t === 'action' && b === a + 1) {
    const w = METRICS.action.width, x = first.x || '';
    let best = null;
    for (const at of sentenceStops(x)) {
      const f = wrapCount(x.slice(0, at), w), r = wrapCount(x.slice(at), w);
      if (f >= MIN_SPLIT && r >= MIN_SPLIT && f <= room && (!best || f > best.used)) best = { k: a, at, used: f, firstLines: f, restLines: r, more: false };
    }
    return best;
  }
  if (first.t !== 'character' || b - a < 2) return null;
  const restFrom = (j) => { let n = 0; for (let k = j; k < b; k++) n += lines[k]; return n; };
  let used = lines[a], said = 0, best = null;
  const keep = (c) => { if (!best || c.used > best.used) best = c; };
  for (let j = a + 1; j < b; j++) {
    // Between two parts: never straight after a parenthetical.
    if (j > a + 1 && blocks[j - 1].t !== 'paren' && said >= MIN_SPLIT && restFrom(j) >= MIN_SPLIT && used + 1 <= room) keep({ k: j, at: 0, used, more: true });
    // Inside a speech, at the end of a sentence.
    if (blocks[j].t === 'dialogue') {
      const w = METRICS.dialogue.width, x = blocks[j].x || '';
      for (const at of sentenceStops(x)) {
        const f = wrapCount(x.slice(0, at), w), r = wrapCount(x.slice(at), w);
        if (said + f >= MIN_SPLIT && r + restFrom(j + 1) >= MIN_SPLIT && used + f + 1 <= room) keep({ k: j, at, used: used + f, firstLines: f, restLines: r, more: true });
      }
    }
    used += lines[j]; said += lines[j];
  }
  return best;
}

// Lays out elements on pages. startLine lets a run start part-way down a page. Returns:
//   breaks     every page break: the element it falls at, the character it falls before
//              (0 = the element starts the new page), whether it carries (MORE)/(CONT'D),
//              the name to repeat, and how many lines the page above had used;
//   pageStarts the elements that start a page whole (the breaks with at = 0);
//   pos        the page and line each element starts on; pages, the page count, the last
//              page counted by how full it is.
export function paginate(blocks, { startLine = 0 } = {}) {
  const L = PAGE.lines;
  const contd = contdFlags(blocks);
  const lines = blocks.map((b, i) => blockLines(b, contd[i]));
  // Units that stay together unless split by the rules above: a character with what they
  // say; any other element on its own.
  const units = [];
  for (let i = 0; i < blocks.length;) {
    let j = i + 1;
    if (blocks[i].t === 'character') while (j < blocks.length && (blocks[j].t === 'paren' || blocks[j].t === 'dialogue')) j++;
    units.push([i, j]);
    i = j;
  }
  const unitLines = units.map(([a, b]) => { let n = 0; for (let k = a; k < b; k++) n += (k > a ? METRICS[blocks[k].t].before : 0) + lines[k]; return n; });
  const before = (u) => METRICS[blocks[units[u][0]].t]?.before ?? 1;
  const cueOf = (a) => { const x = String(blocks[a].x || '').toUpperCase(); return /CONT['’]D/.test(x) ? x : `${x} (CONT'D)`; };
  const pos = new Array(blocks.length);
  const breaks = [];
  let page = 0, line = startLine;
  const turn = (i, at, more, cue, end) => { page++; line = 0; breaks.push({ i, at, more, cue, end, page }); };
  units.forEach(([a, b], u) => {
    if (blocks[a].brk && line > 0) turn(a, 0, false, '', line);
    const gap = line > 0 ? before(u) : 0;
    let need = gap + unitLines[u];
    // A scene heading never ends a page: it travels with at least two lines of what follows.
    if (blocks[a].t === 'scene' && u + 1 < units.length) need += before(u + 1) + Math.min(unitLines[u + 1], 2);
    if (line > 0 && line + need > L) {
      const sp = blocks[a].t === 'scene' ? null : findSplit(blocks, lines, a, b, L - line - gap);
      if (!sp) turn(a, 0, false, '', line);
      else {
        line += gap;
        const cue = sp.more ? cueOf(a) : '', cueLines = sp.more ? wrapCount(cue, METRICS.character.width) : 0;
        for (let k = a; k < b; k++) {
          if (k > a) line += METRICS[blocks[k].t].before;
          if (k === sp.k) {
            if (sp.at > 0) {
              pos[k] = { page, line };
              line += sp.firstLines;
              const end = line;
              if (sp.more) line += 1;
              turn(k, sp.at, sp.more, cue, end);
              line += cueLines + sp.restLines;
            } else {
              const end = line;
              if (sp.more) line += 1;
              turn(k, 0, sp.more, cue, end);
              line += cueLines;
              pos[k] = { page, line };
              line += lines[k];
            }
          } else {
            pos[k] = { page, line };
            line += lines[k];
          }
        }
        return;
      }
    }
    line += line > 0 ? before(u) : 0;
    for (let k = a; k < b; k++) {
      if (k > a) line += METRICS[blocks[k].t].before;
      pos[k] = { page, line };
      line += lines[k];
    }
    while (line > L) { line -= L; page++; }
  });
  const pages = blocks.length ? page + line / L : 0;
  const pageStarts = breaks.filter(x => x.at === 0).map(x => x.i);
  return { breaks, pageStarts, pos, lines, contd, pages, endLine: line, endPage: page };
}

// Text lines a run of elements fills on its own, from which a scene's length in eighths of
// a page comes: the way schedules and call sheets measure scenes.
export function eighthsOf(blocks) {
  if (!blocks.some(b => String(b.x || '').trim())) return 0;
  const { pages } = paginate(blocks);
  return Math.max(1, Math.round(pages * 8));
}

export function formatEighths(e) {
  if (!e) return '0';
  const whole = Math.floor(e / 8), rest = e % 8;
  return `${whole ? whole : ''}${whole && rest ? ' ' : ''}${rest ? `${rest}/8` : ''}`;
}

// Screen time. A page is a minute.
export function formatRuntime(minutes) {
  const total = Math.round(minutes * 60);
  if (total < 60) return `${total} sec`;
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h) return `${h} hr ${m} min`;
  return s && m < 10 ? `${m}:${String(s).padStart(2, '0')}` : `${Math.round(total / 60)} min`;
}

// The whole script as one run of elements, in manuscript order. Each element remembers its
// scene; TV formats add their act headings, each starting a new page. Items are the Book's
// outline: { type: 'folder' | 'scene', doc }.
//
// Elements here hold the text as it prints: x without [[link]] brackets or italic and bold
// markers, so lines are counted, and pages split, on what's on the page. src keeps the
// markers, for styling it.
const printed = (b) => { const src = stripLinks(b.x); return { ...b, x: stripEmphasis(src).text, src }; };
// Each scene's elements and length, kept until its text changes. Read them, don't alter them.
const scenes = new Map(); // document id → { text, blocks, eighths }
function sceneOf(doc) {
  let s = scenes.get(doc.id);
  if (!s || s.text !== doc.content) { s = { text: doc.content, blocks: parseFountain(doc.content).map(b => ({ ...printed(b), doc: doc.id })), eighths: null }; scenes.set(doc.id, s); }
  return s;
}
function sceneEighths(doc) { const s = sceneOf(doc); return s.eighths ??= eighthsOf(s.blocks); }
export const PRINTS_ACTS = (fmt) => fmt === 'tv60' || fmt === 'tv30';
export function scriptSequence(items, fmt) {
  const out = [];
  // An act heading prints only once its act has something in it.
  let pending = null;
  items.forEach(it => {
    if (it.type === 'folder') {
      pending = PRINTS_ACTS(fmt) && String(it.doc.title || '').trim() ? { t: 'act', x: String(it.doc.title).trim().toUpperCase(), brk: true, folder: it.doc.id } : null;
      return;
    }
    const { blocks } = sceneOf(it.doc);
    if (blocks.length && pending) { out.push(pending); pending = null; }
    blocks.forEach(b => out.push(b));
  });
  return out;
}

// The whole script: where each scene starts, each scene's length, and the running time.
// AV scripts are timed from their narration instead of by the page.
export function scriptTotals(items, isAV, fmt) {
  const docs = items.filter(it => it.type !== 'folder').map(it => it.doc);
  if (isAV) {
    let secs = 0;
    const per = docs.map(d => { const s = avSeconds(parseAV(d.content)); secs += s; return { id: d.id, seconds: s }; });
    return { av: true, seconds: secs, minutes: secs / 60, per };
  }
  const seq = scriptSequence(items, fmt);
  const r = paginate(seq);
  const firstPage = {};
  seq.forEach((b, i) => { if (b.doc && firstPage[b.doc] == null) firstPage[b.doc] = r.pos[i].page + 1; });
  const per = docs.map(d => ({ id: d.id, startPage: firstPage[d.id] || null, eighths: sceneEighths(d) }));
  // Scenes that have gone, or belong to a project no longer open.
  const ids = new Set(docs.map(d => d.id));
  scenes.forEach((_, id) => { if (!ids.has(id)) scenes.delete(id); });
  return { av: false, pages: r.pages, minutes: r.pages, per, seq, layout: r };
}
