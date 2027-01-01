// Turns the blocks of a file (prose-files.js) into folders and pages. Every rule is a guess the
// writer can change, and nothing is dropped: a heading or break that stops being a start goes
// back into the text.
import { countWords } from './utils.js';

const NUMBER = '(?:\\d{1,3}|[ivxlc]{1,7}|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)?[- '
  + ']?(?:one|two|three|four|five|six|seven|eight|nine)?|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|first|last|final)';
const PART = new RegExp(`^(?:part|book|volume|act)\\s+${NUMBER}\\b.{0,80}$`, 'i');
const CHAPTER = new RegExp(`^(?:chapter\\s+${NUMBER}\\b.{0,100}|(?:prologue|epilogue|foreword|preface|afterword|interlude|introduction)\\b.{0,60})$`, 'i');
const plain = (t) => t.replace(/[*_]{1,3}/g, '').replace(/\s+/g, ' ').trim();

// A file with no real headings may still have lines that read like them: "Chapter One".
function findHeadings(blocks) {
  if (blocks.filter(b => b.kind === 'head').length > 1) return blocks;
  const kind = (b) => {
    if (b.kind !== 'para' || b.text.includes('\n')) return 0;
    const t = plain(b.text);
    return /[.,;]$/.test(t) && !/\d\.$/.test(t) ? 0 : PART.test(t) ? 1 : CHAPTER.test(t) ? 2 : 0;
  };
  const found = blocks.map(kind);
  return found.some(Boolean) ? blocks.map((b, k) => (found[k] ? { kind: 'head', level: found[k], text: plain(b.text) } : b)) : blocks;
}

// What a set of files holds, and the choices that suit it.
//   files: [{ name, title, blocks }]   verse: poems or songs
export function survey(files, verse) {
  const many = files.length > 1, all = [];
  let title = files.length === 1 ? files[0].title : '';
  files.forEach((f, n) => {
    let blocks = findHeadings(f.blocks);
    const heads = blocks.filter(b => b.kind === 'head');
    // One top heading before everything else is the work's own title.
    const first = blocks.findIndex(b => b.kind !== 'blank'), top = blocks[first];
    if (!many && top?.kind === 'head' && heads.length > 1 && heads.filter(h => h.level <= top.level).length === 1 && !PART.test(top.text) && !CHAPTER.test(top.text)) {
      title ||= top.text; blocks = blocks.filter((_, k) => k !== first);
    }
    // Each of several files starts something, whatever is inside it.
    if (many && !(blocks.find(b => b.kind !== 'blank')?.kind === 'head' && heads.length === 1)) all.push({ kind: 'head', level: 0, text: f.title || f.name });
    all.push(...(many && heads.length === 1 && blocks.find(b => b.kind !== 'blank') === heads[0] ? blocks.map(b => (b === heads[0] ? { ...b, level: 0 } : b)) : blocks));
  });
  const levels = [...new Set(all.filter(b => b.kind === 'head').map(b => b.level))].sort((a, b) => a - b);
  const of = (l) => all.filter(b => b.kind === 'head' && b.level === l);
  const parts = levels.find(l => of(l).length && of(l).every(h => PART.test(h.text)));
  let level = levels.find(l => l !== parts && of(l).length > 1) ?? levels.find(l => l !== parts) ?? levels[0];
  if (many && levels.includes(0)) level = 0;
  // Empty lines are breaks only where they're rare. Where there's one after every paragraph, or
  // the file is verse, they're just spacing.
  const paras = all.filter(b => b.kind === 'para').length;
  let gaps = 0; all.forEach((b, k) => { if (b.kind === 'blank' && all[k - 1]?.kind === 'para' && all.slice(k).find(x => x.kind !== 'blank')?.kind === 'para') gaps++; });
  const rare = !verse && gaps > 0 && gaps < paras * 0.2, breaks = all.filter(b => b.kind === 'break').length;
  return {
    blocks: all, title, levels: levels.map(l => ({ level: l, count: of(l).length, example: of(l)[0].text })), gaps: rare ? gaps : 0, breaks,
    choice: { level: level ?? null, smaller: !verse, breaks: !verse && breaks > 0, gaps: rare && !breaks && gaps > 1 }
  };
}

// [{ key, kind: 'part'|'chapter'|'page', depth, title, given, text, words }] in order. key is where
// it starts, and joined holds the keys the writer has joined to what's above.
//   prose: headings above `level` are parts, headings at it are chapters, and pages are scenes.
//   verse: headings above `level` are sections, and headings at it are the poems or songs.
export function split({ blocks }, choice, { verse, joined = new Set(), noun = 'Scene', opening = 'Opening' }) {
  const out = []; let page = null, depth = 0, chapter = null, number = 0;
  const begin = (key, title, given) => { page = { key, kind: 'page', depth, title, given, bits: [] }; out.push(page); };
  const scene = (key, title) => { number++; begin(key, title || (chapter ? `${noun} ${number}` : opening), !!title); };
  // A title with its own pages below it: [0] parts, [1] chapters.
  const folder = (key, kind, title, at) => { chapter = { key, kind, depth: at, title, given: true }; out.push(chapter); depth = at + 1; page = null; number = 0; };
  const hasParts = blocks.some(b => b.kind === 'head' && choice.level !== null && b.level < choice.level);
  let underPart = false;
  blocks.forEach((b, k) => {
    const key = `b${k}`, free = !joined.has(key);
    if (b.kind === 'head' && free) {
      if (choice.level !== null && b.level < choice.level) { folder(key, 'part', b.text, 0); underPart = true; return; }
      if (b.level === choice.level) {
        if (verse) { depth = underPart ? 1 : 0; begin(key, b.text, true); } else folder(key, 'chapter', b.text, underPart && hasParts ? 1 : 0);
        return;
      }
      if (choice.smaller) { scene(key, b.text); return; }
    }
    if (b.kind === 'break' && choice.breaks && free) { if (page?.bits.some(x => x.text)) scene(key, ''); return; }
    if (b.kind === 'blank') {
      if (choice.gaps && free && page?.bits.length && blocks.slice(k).find(x => x.kind !== 'blank')?.kind === 'para' && blocks[k - 1]?.kind !== 'blank') scene(key, '');
      else if (page?.bits.length) page.bits.push({ blank: true });
      return;
    }
    if (!page) scene(`${key}p`, '');
    page.bits.push({ text: b.text, line: b.kind === 'para' });
  });
  // Verse typed a line to a paragraph, with empty ones between stanzas, keeps its shape.
  const shape = (bits) => {
    while (bits.length && bits.at(-1).blank) bits.pop();
    if (!verse) return bits.filter(x => !x.blank).map(x => x.text).join('\n\n');
    const stanzas = !bits.some(x => x.blank) && bits.filter(x => x.text.includes('\n')).length > bits.length / 2;
    return bits.reduce((t, x, n) => t + (x.blank ? '' : (!n ? '' : bits[n - 1].blank || stanzas ? '\n\n' : '\n') + x.text), '');
  };
  return out.filter(x => x.kind !== 'page' || x.bits.length || x.given).map(({ bits, ...x }) => {
    const text = bits ? shape(bits) : ''; return { ...x, text, words: countWords(text) };
  });
}
