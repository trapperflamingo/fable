// Breaks over-long lines of JavaScript at safe points, and refuses any file whose meaning would change.
// npm install --prefix tools, then: node tools/wrap_lines.mjs [--max 200] [--to 140] [--check] files…
import { createRequire } from 'node:module'; import fs from 'node:fs';
const { parse } = createRequire(import.meta.url)('acorn');
const args = process.argv.slice(2), num = (f, d) => { const i = args.indexOf(f); return i < 0 ? d : +args.splice(i, 2)[1]; };
const MAX = num('--max', 200), TO = num('--to', 140), check = args.includes('--check');
const RAW = /<\/?w:|<\?xml|xmlns(?!="http:\/\/www\.w3\.org\/2000\/svg)|<Paragraph|<Types|<Default|<Override|<item |<container|<\/?pre\b/;  // files for other apps: kept exactly, only joined with +
const CODE = /\bfunction ?\w*\(|\bvar \w+ ?=/;                       // code held as text: never touched
const read = s => { const tokens = [], comments = []; return { tokens, comments, ast: parse(s, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, onToken: tokens, onComment: comments }) }; };

// What a file means: its tree, with joined strings folded together and whitespace in text treated as one space.
const flat = n => n.type === 'TemplateLiteral' ? n.quasis.flatMap((q, i) => i ? [n.expressions[i - 1], q.value.cooked] : [q.value.cooked])
  : n.type === 'Literal' && typeof n.value === 'string' ? [n.value]
  : n.type === 'BinaryExpression' && n.operator === '+' ? (r => r && [...(flat(n.left) || [n.left]), ...r])(flat(n.right) || (flat(n.left) ? [n.right] : null)) : null;
const tidy = s => s.replace(/\s+/g, ' ').replace(/> </g, '><').replace(/([;}]) /g, '$1');
const meaning = n => {
  if (Array.isArray(n)) return n.map(meaning);
  if (!n || typeof n !== 'object') return n;
  if (n instanceof RegExp) return String(n);
  const parts = n.type && flat(n);
  if (parts) { const out = []; for (const p of parts) typeof p === 'string' && typeof out.at(-1) === 'string' ? out[out.length - 1] += p : out.push(typeof p === 'string' ? p : meaning(p)); const exact = out.some(p => typeof p === 'string' && (RAW.test(p) || CODE.test(p))); return { text: out.filter(p => p !== '').map(p => typeof p === 'string' && !exact ? tidy(p) : p) }; }
  return Object.fromEntries(Object.entries(n).filter(([k]) => !['start', 'end', 'raw', 'loc'].includes(k)).map(([k, v]) => [k, meaning(v)]));
};

// Every place on the line [a, b) where a break is safe, with how deeply nested it is.
function places(src, { ast, tokens }, a, b) {
  const out = [], blocks = []; const add = (pos, depth, kind = 'fill') => { if (pos > a && pos < b) out.push({ pos, depth, kind }); };
  const token = (from, to, ...labels) => tokens.find(t => t.start >= from && t.end <= to && labels.includes(src.slice(t.start, t.end)));
  const list = (els, d) => els.slice(1).forEach(e => e && add(e.start, d));
  const splitOk = new Set(['Property', 'VariableDeclarator', 'AssignmentExpression', 'ReturnStatement', 'CallExpression', 'NewExpression', 'ArrayExpression', 'ConditionalExpression', 'ArrowFunctionExpression']);
  const walk = (n, d, p) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(x => walk(x, d, p)); return; }
    if (!n.type || n.end <= a || n.start >= b) return;
    const same = p && ((n.type === 'BinaryExpression' || n.type === 'LogicalExpression') && p.type === n.type && p.operator === n.operator
      || n.type === 'MemberExpression' && p.type === 'CallExpression' || n.type === 'CallExpression' && p.type === 'MemberExpression' || n.type === 'ConditionalExpression' && p.type === n.type && p.alternate === n);
    const depth = (same ? d : d + 1), size = n.end - n.start, far = size < 60 ? 12 : 0; // what fits on a line shouldn't be split
    switch (n.type) {
      case 'Program': case 'BlockStatement': case 'StaticBlock': {
        const st = n.body.filter(s => s.start >= a && s.start < b);
        if (n.type !== 'Program' && n.start >= a && st.length) { if (st.length > 1 || Math.min(n.end, b) - n.start > 60) blocks.push({ depth, at: [...st.map(s => s.start), ...(n.end <= b ? [n.end - 1] : [])], close: n.end <= b }); }
        else if (st.length && (n.body.some(s => s.start < b && s.end > a && s.start < st.at(-1).start))) blocks.push({ depth: -1, at: st.map(s => s.start).filter(x => src.slice(a, x).trim()), sibling: true });
        break; }
      case 'SwitchCase': if (n.start >= a && n.consequent.length && n.consequent[0].type !== 'BlockStatement') blocks.push({ depth, at: n.consequent.map(s => s.start), sibling: true, deeper: true }); break;
      case 'CallExpression': case 'NewExpression': list(n.arguments, depth + far); if (n.arguments[0]) add(n.arguments[0].start, depth + 6);
        break;
      case 'ArrayExpression': case 'ArrayPattern': list(n.elements.filter(Boolean), depth + (n.type === 'ArrayPattern' ? 20 : far)); break;
      case 'ObjectExpression': case 'ObjectPattern': list(n.properties, depth + (n.type === 'ObjectPattern' && p?.type !== 'VariableDeclarator' ? 20 : far)); break;
      case 'ImportDeclaration': case 'ExportNamedDeclaration': if (n.specifiers) list(n.specifiers, depth); break;
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': list(n.params, depth + 20); if (n.expression) add(n.body.start - (src[n.body.start - 1] === '(' ? 1 : 0), depth + (n.body.type === 'TemplateLiteral' ? 0.5 : 2)); break;
      case 'VariableDeclaration': list(n.declarations, depth); break;
      case 'VariableDeclarator': if (n.init) { const t = token(n.id.end, n.init.start + 1, '='); if (t) add(t.end, depth + 3); } break;
      case 'SequenceExpression': list(n.expressions, depth); break;
      case 'IfStatement': if (n.consequent.type !== 'BlockStatement') add(n.consequent.start, depth); { const t = n.alternate && token(n.consequent.end, n.alternate.start + 1, 'else'); if (t) add(t.start, depth - 1); } break;
      case 'ForStatement': case 'ForOfStatement': case 'WhileStatement': if (n.body.type !== 'BlockStatement') add(n.body.start, depth); break;
      case 'ConditionalExpression': { const q = token(n.test.end, n.consequent.start + 1, '?'), c = token(n.consequent.end, n.alternate.start + 1, ':'); if (q) add(q.start, depth + far); if (c) add(c.start, depth + far); break; }
      case 'BinaryExpression': case 'LogicalExpression': { const t = token(n.left.end, n.right.start + 1, n.operator); if (t && (n.type[0] === 'L' || n.operator === '+')) add(t.start, depth + far); break; }
      case 'MemberExpression': if (n.object.type === 'CallExpression' && p?.type === 'CallExpression') { const t = token(n.object.end, n.property.end, '.', '?.'); if (t) add(t.start, depth); } break;
      case 'Literal': if (typeof n.value === 'string' && n.end - n.start > 90 && (splitOk.has(p?.type) && p.key !== n && p.callee !== n || p?.type === 'BinaryExpression' && p.right === n && p.operator === '+'))
        for (let i = n.start + 25; i < n.end - 25; i++) if (src[i] === ' ' && src[i - 1] !== '\\') add(i + 1, depth + 40, `${src[n.start]} + ${src[n.start]}`); break;
      case 'TemplateLiteral': template(n, depth, p); break;
    }
    for (const k in n) if (!['type', 'start', 'end'].includes(k)) walk(n[k], k === 'body' && n.type === 'ArrowFunctionExpression' ? depth + 1 : depth, n);
  };
  // In HTML: between a tag's attributes, or at a space in running text, where one space or a line break look the same.
  function template(n, depth, p) {
    const whole = src.slice(n.start, n.end), raw = RAW.test(whole); if (CODE.test(n.quasis.map(q => q.value.raw).join(' '))) return; let tag = false, quote = '', seen = false, style = !/<\w/.test(whole) && /\{[^}]*(border-radius|font-size):/.test(whole), area = false;
    for (const q of n.quasis) for (let i = q.start; i < q.end; i++) {
      const c = src[i];
      if (tag) { if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') tag = false; else if (c === ' ' && !raw && /[\w:-]/.test(src[i + 1])) add(i + 1, depth + (/<[\w:]+$/.test(src.slice(Math.max(0, i - 30), i)) ? 3 : 1), 'space');
        if (c === ' ' && quote && /\bd="[^"]*$/.test(src.slice(Math.max(0, i - 300), i))) add(i + 1, depth + 4, 'space'); continue; }
      if (c === '<' && /[\w/!?]/.test(src[i + 1])) { tag = true; seen = true; const m = src.slice(i, i + 10); if (/^<style/.test(m)) style = true; if (/^<\/style/.test(m)) style = false; if (/^<textarea/.test(m)) area = true; if (/^<\/textarea/.test(m)) area = false;
        if (src[i - 1] === '>' && /^<(div|section|p|h\d|ul|li|fieldset|footer)\b/.test(m) && !raw) add(i, depth + 0.5, 'space');
        if (src[i - 1] === '>' && /^<(path|circle|rect|line|polyline|\/symbol)/.test(m) && /<symbol/.test(src.slice(src.lastIndexOf('\n', i), i))) add(i, depth + 1, 'svg'); continue; }
      if (style && (c === ';' || c === '}') && src[i + 1] !== '\n' && src[i + 1] !== '}') add(i + 1, depth + (c === '}' ? 1 : 2), 'space');
      else if (c === ' ' && seen && !raw && !style && !area && src[i + 1] !== ' ' && src[i - 1] !== ' ' && src[i - 1] !== '\n' && i > q.start && i < q.end - 1) add(i + 1, depth + 2, 'space');
    }
    if (!seen && !style && (splitOk.has(p?.type) && p.callee !== n)) for (const q of n.quasis) for (let i = q.start; i < q.end; i++) if (src[i] === ' ' && i > n.start + 25 && i < n.end - 25) add(i + 1, depth + 40, '` + `');
    if (seen && raw && (splitOk.has(p?.type) || p?.type === 'BinaryExpression' && p.operator === '+')) for (const q of n.quasis) for (let i = q.start + 1; i < q.end; i++) if (src[i] === '<' && src[i - 1] === '>') add(i, depth + 2, '` + `');
  }
  walk(ast, 0, null); return { out, blocks };
}

function wrap(src) {
  const cont = new Set(), stuck = new Set(); // starts of lines this made, by text
  for (let guard = 0; guard < 4000; guard++) {
    const lines = src.split('\n'); let at = 0, i = 0;
    for (; i < lines.length; at += lines[i].length + 1, i++) if (lines[i].length > (cont.has(lines[i]) ? TO + 10 : MAX) && !stuck.has(lines[i])) break;
    if (i === lines.length) return { src, stuck };
    const line = lines[i], a = at, b = at + line.length, indent = line.match(/^ */)[0].length, tree = read(src);
    const note = tree.comments.find(c => c.type === 'Line' && c.start >= a && c.end === b);
    if (note) { // a comment goes above the line, folded
      const words = note.value.trim().split(' '), rows = ['']; for (const w of words) (rows.at(-1) + ' ' + w).length > 105 - indent ? rows.push(w) : rows[rows.length - 1] += (rows.at(-1) ? ' ' : '') + w;
      const code = src.slice(a, note.start).trimEnd(); if (rows.length === 1 && !code) { stuck.add(line); continue; }
      src = src.slice(0, a) + rows.map(r => ' '.repeat(indent) + '// ' + r).join('\n') + (code ? '\n' + code : '') + src.slice(b); continue;
    }
    const { out, blocks } = places(src, tree, a, b), cuts = [];
    const block = blocks.filter(x => x.at.length).sort((x, y) => x.depth - y.depth)[0];
    if (block) block.at.forEach((pos, k) => cuts.push({ pos, indent: block.sibling && !block.deeper ? indent : block.close && k === block.at.length - 1 ? indent : indent + 2 }));
    else {
      const fit = out.filter(o => o.pos - a <= TO && o.pos - a > indent + 24 && b - o.pos > 12); const depth = Math.min(...fit.map(o => o.depth));
      const pick = fit.filter(o => o.depth === depth).sort((x, y) => y.pos - x.pos)[0] || out.filter(o => o.pos - a > indent + 24 && b - o.pos > 12).sort((x, y) => x.pos - y.pos)[0];
      if (!pick) { stuck.add(line); continue; }
      cuts.push({ pos: pick.pos, kind: pick.kind, indent: cont.has(line) ? indent : indent + 2 });
    }
    let next = src; const made = [];
    for (const c of cuts.sort((x, y) => y.pos - x.pos)) {
      let l = c.pos; const join = c.kind?.includes(' + ');
      if (!join) while (next[l - 1] === ' ') l--;
      const mid = join ? c.kind[0] + '\n' + ' '.repeat(c.indent) + '+ ' + c.kind.at(-1) : '\n' + ' '.repeat(c.indent);
      next = next.slice(0, l) + mid + next.slice(c.pos);
    }
    if (!block) { const rows = next.split('\n'); cont.add(rows[i + 1]); }
    src = next;
  }
  throw new Error('gave up');
}
let left = 0, changed = 0;
for (const f of args.filter(x => !x.startsWith('--'))) {
  const before = fs.readFileSync(f, 'utf8'); if (!before.split('\n').some(l => l.length > MAX)) continue;
  if (check) { before.split('\n').forEach((l, i) => l.length > MAX && (left++, console.log(`${f}:${i + 1} ${l.length}`))); continue; }
  const { src, stuck } = wrap(before);
  if (JSON.stringify(meaning(read(before).ast)) !== JSON.stringify(meaning(read(src).ast))) { console.log('CHANGED MEANING, left alone:', f); if (process.env.SHOW) fs.writeFileSync('/tmp/changed.js', src); left++; continue; }
  fs.writeFileSync(f, src); changed++; stuck.forEach(l => l.length > MAX && (left++, console.log(`still long ${f}: ${l.trim().slice(0, 150)}`)));
}
console.log(`${changed} files wrapped, ${left} left`); process.exitCode = left ? 1 : 0;
