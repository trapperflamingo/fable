// Reads a Word, Markdown or text file into plain blocks, for importing (ui/import-writing.js).
//
//   { title, author, blocks, left }
//   blocks: { kind: 'head', level: 1–6, text } | { kind: 'para', text } | { kind: 'blank' } | { kind: 'break', text }
//   left: what couldn't be brought in, as { pictures: 2, … }, so the writer can be told
//
// A para's text may hold line breaks and Fable's *italic* and **bold**. Nothing here decides
// what a chapter or a scene is: that's core/prose-split.js.
import { inlineRuns } from './inline-format.js';
import { readZip } from './zip.js';

export const WRITING_TYPES = ['docx', 'md', 'markdown', 'txt', 'text'];
export const extOf = (name) => (/\.([^.\\/]+)$/.exec(String(name || ''))?.[1] || '').toLowerCase();
export const nameOf = (name) => String(name || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
const MOST_BYTES = 100e6;

// A line of nothing but marks is a break between scenes.
const BREAK = /^(?:[*＊⁂•·●~∼#\-–—_=+§❦❧◆◇■□]\s*){1,12}$/u;
const isBreak = (t) => { const s = t.trim(); return !!s && BREAK.test(s) && !/^[-–—+=_·•●]$/.test(s); };

/* ---------- Emphasis ---------- */
// Runs of { text, i, b } as one string with markers, such that Fable reads the same runs back.
// Spaces go outside the markers, which have to touch a word.
export function withEmphasis(runs) {
  const merged = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = merged.at(-1), blank = !r.text.trim();
    if (last && (blank || (last.i === r.i && last.b === r.b))) last.text += r.text; else merged.push({ text: r.text, i: !blank && !!r.i, b: !blank && !!r.b });
  }
  if (!merged.some(r => r.i || r.b)) return merged.map(r => r.text).join('');
  const wrap = (mark) => merged.map((r, k) => {
    if (!r.i && !r.b) return r.text;
    const [, before, inside, after] = /^(\s*)([^]*?)(\s*)$/.exec(r.text), m = mark(k).repeat((r.i ? 1 : 0) + (r.b ? 2 : 0));
    // Each line gets its own markers, because verse is read a line at a time.
    return before + inside.split('\n').map(l => (l.trim() ? l.replace(/^(\s*)([^]*?)(\s*)$/, `$1${m}$2${m}$3`) : l)).join('\n') + after;
  }).join('');
  const plain = merged.map(r => r.text).join('');
  const shape = (rs) => rs.flatMap(r => [...r.text].filter(c => c.trim()).map(c => c + (r.i ? 'i' : '') + (r.b ? 'b' : ''))).join('');
  const want = shape(merged);
  for (const mark of [() => '*', () => '_', (k) => (k % 2 ? '_' : '*'), (k) => (k % 2 ? '*' : '_')]) {
    const text = wrap(mark); if (shape(inlineRuns(text)) === want) return text;
  }
  return plain; // no way to write it that reads back the same: the words matter more
}

/* ---------- Word ---------- */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const kids = (el, name) => [...(el?.children || [])].filter(c => c.localName === name);
const kid = (el, name) => kids(el, name)[0];
const val = (el) => el?.getAttributeNS(W, 'val') ?? el?.getAttribute('w:val') ?? '';
// <w:i/> is on, <w:i w:val="0"/> is off, and nothing at all is undefined.
const flag = (props, name) => { const el = kid(props, name); return el ? !/^(0|false|off|none)$/.test(val(el)) : undefined; };
function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('damaged');
  return doc;
}

function readStyles(xml) {
  const styles = new Map();
  if (xml) for (const s of kids(parseXml(xml).documentElement, 'style')) {
    const id = s.getAttributeNS(W, 'styleId') || '', r = kid(s, 'rPr'), p = kid(s, 'pPr'), lvl = kid(p, 'outlineLvl');
    styles.set(id, { name: val(kid(s, 'name')).toLowerCase(), based: val(kid(s, 'basedOn')), i: flag(r, 'i'), b: flag(r, 'b'), level: lvl ? +val(lvl) + 1 : 0 });
  }
  const look = (id, pick, n = 0) => { const s = styles.get(id); if (!s || n > 20) return undefined; const v = pick(s); return v !== undefined ? v : look(s.based, pick, n + 1); };
  return {
    level: (id) => look(id, s => { const m = /^heading (\d)$/.exec(s.name); return m ? +m[1] : s.level > 0 && s.level < 7 ? s.level : undefined; }) || 0,
    is: (id, test) => !!look(id, s => (test.test(s.name) ? true : undefined)),
    i: (id) => look(id, s => s.i), b: (id) => look(id, s => s.b)
  };
}

async function readDocx(bytes) {
  const zip = readZip(bytes);
  const main = zip.names.includes('word/document.xml') ? 'word/document.xml' : zip.names.find(n => /^word\/document\d*\.xml$/.test(n));
  if (!main) throw new Error('not Word');
  const styles = readStyles(await zip.text('word/styles.xml')), body = kid(parseXml(await zip.text(main)).documentElement, 'body');
  const left = { pictures: 0, footnotes: 0, comments: 0 }, blocks = [];
  let title = '', author = '';

  function runsOf(el, style, out) {
    for (const c of el.children) {
      switch (c.localName) {
        case 'r': {
          const props = kid(c, 'rPr'), rs = val(kid(props, 'rStyle'));
          if (flag(props, 'vanish')) break;
          // A paragraph style that's bold or italic throughout, such as a quotation, isn't emphasis.
          const on = (name, from) => flag(props, name) ?? from(rs) ?? false;
          const run = { text: '', i: on('i', styles.i), b: on('b', styles.b) };
          for (const t of c.children) {
            if (t.localName === 't') run.text += t.textContent;
            else if (t.localName === 'tab') run.text += '\t';
            else if (t.localName === 'br' && !/^(page|column)$/.test(t.getAttributeNS(W, 'type') || '')) run.text += '\n';
            else if (t.localName === 'cr') run.text += '\n';
            else if (t.localName === 'noBreakHyphen') run.text += '‑';
            else if (t.localName === 'sym') run.text += /^f0?(2d|b7)$/i.test(t.getAttributeNS(W, 'char') || '') ? '•' : '';
            else if (t.localName === 'footnoteReference' || t.localName === 'endnoteReference') left.footnotes++;
            else if (t.localName === 'commentReference') left.comments++;
            else if (t.localName === 'drawing' || t.localName === 'pict' || t.localName === 'object') left.pictures++;
            else if (t.localName === 'AlternateContent') left.pictures++;
          }
          out.push(run); break;
        }
        // Changes still being tracked: what was added is in, what was deleted isn't.
        case 'ins': case 'moveTo': case 'hyperlink': case 'smartTag': case 'fldSimple': case 'customXml': case 'dir': case 'bdo': runsOf(c, style, out); break;
        case 'sdt': { const inner = kid(c, 'sdtContent'); if (inner) runsOf(inner, style, out); break; }
        default: break;
      }
    }
    return out;
  }
  function para(p) {
    const props = kid(p, 'pPr'), style = val(kid(props, 'pStyle')), own = kid(props, 'outlineLvl');
    if (styles.is(style, /^toc( |$)/)) return;
    // A line drawn across the page.
    if ([...p.getElementsByTagName('*')].some(x => x.getAttribute('o:hr') === 't')) { blocks.push({ kind: 'break', text: '* * *' }); return; }
    const runs = runsOf(p, style, []), plain = runs.map(r => r.text).join('');
    if (!plain.trim()) { blocks.push({ kind: 'blank' }); return; }
    const line = plain.replace(/\s+/g, ' ').trim();
    if (!title && !blocks.some(b => b.kind !== 'blank') && styles.is(style, /^title$/)) { title = line; return; }
    if (title && !author && !blocks.some(b => b.kind !== 'blank') && styles.is(style, /^author$/)) { author = line; return; }
    const level = own && +val(own) < 6 ? +val(own) + 1 : styles.level(style);
    if (level) { blocks.push({ kind: 'head', level: Math.min(6, level), text: line }); return; }
    if (isBreak(plain)) { blocks.push({ kind: 'break', text: line }); return; }
    // A tab at the start is an indent, which Fable does by itself.
    const first = runs.find(r => r.text); if (first) first.text = first.text.replace(/^\t+/, '');
    const text = withEmphasis(runs).replace(/\t/g, ' ').replace(/[ \u00a0]+$/gm, '').replace(/^\n+|\n+$/g, '');
    blocks.push({ kind: 'para', text: kid(props, 'numPr') || styles.is(style, /^list (bullet|number)/) ? `- ${text}` : text });
  }
  function walk(el) {
    for (const c of el.children) {
      if (c.localName === 'p') para(c);
      else if (c.localName === 'tbl') kids(c, 'tr').forEach(r => kids(r, 'tc').forEach(walk));
      else if (c.localName === 'sdt') { const inner = kid(c, 'sdtContent'); if (inner) walk(inner); }
      else if (['ins', 'moveTo', 'customXml'].includes(c.localName)) walk(c);
    }
  }
  if (!body) throw new Error('damaged');
  walk(body);
  try {
    const core = parseXml(await zip.text('docProps/core.xml')).documentElement;
    const by = kid(core, 'creator')?.textContent.trim() || '';
    if (!author && !/docx|word|google|openoffice|libreoffice|^(user|admin|owner|unknown)$/i.test(by)) author = by;
    const named = kid(core, 'title')?.textContent.trim() || '';
    if (!title && named && !/^(untitled|document\d*|microsoft word|title)/i.test(named)) title = named;
  } catch (_) { /* no details in this one */ }
  return { title, author, blocks, left };
}

/* ---------- Text ---------- */
function decode(bytes) {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : '';
  if (mark) return new TextDecoder(mark).decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (_) { return new TextDecoder('windows-1252').decode(bytes); /* an older Windows file */ }
}
const tidy = (t) => t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\f/g, '\n\n');

// verse keeps every line. Prose saved with a break at the end of each line is joined up.
function readText(text, verse) {
  const lines = tidy(text).split('\n').map(l => l.trimEnd()), full = lines.filter(l => l.trim()), blocks = [];
  const gaps = lines.filter((l, k) => !l.trim() && k && lines[k - 1].trim()).length;
  const longest = full.reduce((m, l) => Math.max(m, l.length), 0), near = full.filter(l => l.length > longest * 0.7).length;
  const wrapped = !verse && longest <= 100 && gaps > 0 && full.length > gaps * 1.8 && near > full.length * 0.4;
  let held = [];
  const flush = () => { if (held.length) blocks.push({ kind: 'para', text: held.join(wrapped ? ' ' : '\n') }); held = []; };
  for (const l of lines) {
    const t = l.trim();
    if (!t) { flush(); blocks.push({ kind: 'blank' }); continue; }
    if (isBreak(t)) { flush(); blocks.push({ kind: 'break', text: t }); continue; }
    if (wrapped || verse) held.push(verse ? l : t);
    else blocks.push({ kind: 'para', text: t });
  }
  flush();
  return { title: '', author: '', blocks, left: {} };
}

/* ---------- Markdown ---------- */
function readMarkdown(text, verse) {
  const left = { pictures: 0 }, blocks = [], meta = {};
  let src = tidy(text);
  const front = /^---\n([^]*?)\n(?:---|\.\.\.)\s*(?:\n|$)/.exec(src);
  if (front && /^\s*[\w-]+\s*:/m.test(front[1])) {
    front[1].split('\n').forEach(l => { const m = /^(title|author)\s*:\s*(.+)$/i.exec(l); if (m) meta[m[1].toLowerCase()] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2'); });
    src = src.slice(front[0].length);
  }
  src = src.replace(/<!--[^]*?-->/g, '');
  const inline = (s) => s.replace(/!\[([^\]]*)\]\([^)]*\)/g, () => { left.pictures++; return ''; }).replace(/(?<!\[)\[([^[\]]+)\]\((?:[^()\s]|\([^)]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/<(https?:[^>\s]+)>/g, '$1').replace(/<\/?(?:br|i|b|em|strong|u|span|p|div)\b[^>]*>/gi, t => (/^<br/i.test(t) ? '\n' : '')).replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1');
  let held = [], fence = false;
  const flush = () => {
    if (!held.length) return;
    // A line ending in two spaces or a backslash breaks there. Other line ends are only wrapping.
    const joined = held.map((l, k) => { const hard = / {2,}$|\\$/.test(l), t = l.replace(/\\$/, '').trim(); return k === held.length - 1 ? t : t + (hard || verse ? '\n' : ' '); }).join('');
    const out = inline(joined).trim(); if (out) blocks.push({ kind: 'para', text: out });
    held = [];
  };
  for (const raw of src.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) { flush(); fence = !fence; continue; }
    if (fence) { held.push(`${raw}  `); continue; }
    const l = raw.replace(/^\s{0,3}>\s?/, ''), t = l.trim();
    if (!t) { flush(); blocks.push({ kind: 'blank' }); continue; }
    const h = /^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(l.trimEnd());
    if (h) { flush(); blocks.push({ kind: 'head', level: h[1].length, text: inline(h[2]).replace(/[*_]{1,3}(\S[^*_]*)[*_]{1,3}/g, '$1').trim() }); continue; }
    if (/^(=+|-{3,})$/.test(t) && held.length === 1) { const head = inline(held[0]).trim(); held = []; blocks.push({ kind: 'head', level: t[0] === '=' ? 1 : 2, text: head }); continue; }
    if (isBreak(t)) { flush(); blocks.push({ kind: 'break', text: t }); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) flush();
    held.push(l);
  }
  flush();
  return { title: meta.title || '', author: meta.author || '', blocks, left };
}

// Reads one File. Throws an Error whose message can be shown to the writer.
export async function readWriting(file, { verse = false } = {}) {
  const ext = extOf(file.name), say = (m) => Object.assign(new Error(m), { said: true });
  const other = { doc: 'It’s an older Word file. Open it in Word and save it as .docx first.', odt: 'Save it as .docx first.',
    rtf: 'Save it as .docx first.', pages: 'Export it from Pages as Word first.',
    pdf: 'A PDF holds pages, not writing. Use the file it was made from.' };
  if (!WRITING_TYPES.includes(ext)) throw say(other[ext] || 'Fable can import .docx, .md and .txt files.');
  if (file.size > MOST_BYTES) throw say('It’s too large.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext !== 'docx') { const text = decode(bytes); return /^(md|markdown)$/.test(ext) ? readMarkdown(text, verse) : readText(text, verse); }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw say('It has a password, or it’s an older Word file. Save it from Word as an ordinary .docx first.');
  try { return await readDocx(bytes); }
  catch (err) { throw say(err.message === 'too large' ? 'It’s too large.' : 'It’s damaged, or isn’t really a Word file.'); }
}
