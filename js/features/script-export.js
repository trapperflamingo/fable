// Exporting and importing scripts.
//
// Out:
//   PDF          the print view, US Letter, laid out page by page from the same layout as the
//                editor and the page count, with a title page, page numbers and, if wanted,
//                scene numbers. Choose "Save as PDF" in the print dialog.
//   Word         a .docx to edit, in the same layout (script-word.js).
//   Fountain     the open plain-text format, readable by Highland, Slugline, WriterSolo,
//                Fade In and others.
//   Final Draft  an .fdx file, which Final Draft, Fade In, WriterDuet and Celtx open.
//   AV scripts   a two-column PDF and Word file, and a spreadsheet file (.csv) with a row per shot.
// In:
//   A .fountain or .fdx file becomes scenes in this project: a new act (or section) holds
//   them, each scene heading starts a new scene, and Fountain's "#" sections become acts.
//   One Undo takes the whole import back.
import { isUntitled } from '../core/craft.js';
import { refreshAll } from '../core/calls.js';
import { newDoc } from '../core/documents.js';
import { $, downloadBlob, showOwnFiles, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { emphasisHtml, inlineRuns, runsToMarkers, stripLinks } from '../core/inline-format.js';
import {
  METRICS, PAGE, PRINTS_ACTS, avRowSeconds, contdFlags, formatOf, formatRuntime, paginate,
  parseAV, parseFountain, scriptSequence, toFountain
} from '../core/screenplay.js';
import { S, delta, getManuscriptOutline, markDoc, markMeta, scheduleSave } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, fileSafe, uid } from '../core/utils.js';
import { closeModal, openModal } from '../ui/modal.js';
import { buildAvDocx, buildScriptDocx } from './script-word.js';

const today = () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

// ---------------------------------------------------------------------------------------
// Shared: elements as HTML, for print, Read Through and the beta reader copy.

export const SCRIPT_CSS = `
.sc{margin:0;white-space:pre-wrap;overflow-wrap:break-word}
.sc-scene,.sc-action{width:60ch}.sc-scene{text-transform:uppercase;font-weight:700}
.sc-character{margin-left:2.2in;width:38ch;text-transform:uppercase}.sc-character.contd::after{content:" (CONT'D)"}
.sc-paren{margin-left:1.6in;width:25ch}.sc-dialogue{margin-left:1in;width:35ch}
.sc-transition{margin-left:4in;width:20ch;text-align:right;text-transform:uppercase}
.sc-act{width:60ch;text-align:center;text-decoration:underline;font-weight:700}
.sc-gap{margin-top:1em}`;

export function scriptElementsHtml(blocks, { pClass = '' } = {}) {
  const contd = contdFlags(blocks);
  return blocks.map((b, i) => {
    const gap = i > 0 && METRICS[b.t]?.before ? ' sc-gap' : '';
    const text = b.t === 'paren' ? `(${stripLinks(b.x)})` : stripLinks(b.x);
    return `<p class="${pClass}sc sc-${b.t}${contd[i] ? ' contd' : ''}${gap}">${emphasisHtml(text, esc)}</p>`;
  }).join('');
}

// ---------------------------------------------------------------------------------------
// PDF (print view)

export function scriptPrintHtml({ title, author, basedOn, contact, draft, titlePage = true, sceneNumbers = false }) {
  const fmt = S.state.meta.scriptFormat;
  const seq = scriptSequence(getManuscriptOutline(), fmt);
  const r = paginate(seq);
  const contd = r.contd;
  // Pages as runs of items: whole elements, the halves of a split one, and the (MORE) and
  // repeated-name lines a split speech adds.
  const byBlock = new Map(r.breaks.map(br => [br.i, br]));
  const pages = [[]];
  const add = (item) => pages[pages.length - 1].push(item);
  seq.forEach((b, i) => {
    const br = byBlock.get(i);
    const src = b.src ?? b.x;
    if (br && br.at > 0) {
      add({ b, i, html: emphasisHtml(src, esc, 0, br.at) });
      if (br.more) add({ more: true });
      pages.push([]);
      if (br.more) add({ cue: br.cue });
      add({ b, i, html: emphasisHtml(src, esc, br.at), cont: true });
      return;
    }
    if (br) {
      if (br.more) add({ more: true });
      pages.push([]);
      if (br.more) add({ cue: br.cue });
    }
    const html = emphasisHtml(src, esc);
    add({ b, i, html: b.t === 'paren' ? `(${html})` : html });
  });
  let sceneNo = 0;
  const lineIn = 1 / 6;
  const body = pages.map((items, p) => `<section class="pg">${p > 0 ? `<div class="num">${p + 1}.</div>` : ''}${items.map((it, k) => {
    if (it.more) return '<p class="sc sc-more">(MORE)</p>';
    if (it.cue) return `<p class="sc sc-character">${esc(it.cue)}</p>`;
    const b = it.b, m = METRICS[b.t] || METRICS.action;
    const prev = items[k - 1];
    const top = k === 0 || it.cont || prev?.cue ? 0 : (m.before || 0) * lineIn;
    const sn = b.t === 'scene' && sceneNumbers ? ++sceneNo : 0;
    return `<p class="sc sc-${b.t}${contd[it.i] && !it.cont ? ' contd' : ''}"
      style="margin-top:${top}in">${sn ? `<span class="sn sn-l">${sn}</span>` : ''}${it.html}${sn ? `<span class="sn sn-r">${sn}</span>` : ''}</p>`;
  }).join('')}</section>`).join('');
  const tp = titlePage ? `<section class="pg tp">
      <div class="tp-main"><div class="tp-title">${esc(title)}</div>
      <div class="tp-by">written by</div><div class="tp-author">${esc(author)}</div>
      ${basedOn ? `<div class="tp-based">${esc(basedOn)}</div>` : ''}</div>
      <div class="tp-contact">${esc(contact).replace(/\n/g, '<br>')}</div>
      <div class="tp-draft">${esc(draft)}</div></section>` : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: letter; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: #888; }
    body { font-family: 'Courier Prime', 'Courier New', Courier, monospace; font-size: 12pt; line-height: 12pt; color: #000; }
    .pg { position: relative; width: 8.5in; height: 11in; padding: ${PAGE.top}in ${PAGE.right}in ${PAGE.bottom}in ${PAGE.left}in;
       background: #fff; margin: 0 auto 0.3in; overflow: hidden; page-break-after: always; break-after: page; }
    .num { position: absolute; top: 0.5in; right: ${PAGE.right}in; }
    ${SCRIPT_CSS.replace(/\.sc-gap\{[^}]*\}/, '')}
    .sn { position: absolute; } .sn-l { left: 0.75in; } .sn-r { right: 0.6in; }
    .sc-more { margin-left: 2.2in; }
    .sc-scene { position: static; }
    .tp { display: flex; flex-direction: column; }
    .tp-main { margin-top: 3in; text-align: center; } .tp-title { text-transform: uppercase; text-decoration: underline; }
    .tp-by { margin-top: 2em; } .tp-author { margin-top: 1em; } .tp-based { margin-top: 3em; }
    .tp-contact { position: absolute; left: ${PAGE.left}in; bottom: 1in; } .tp-draft { position: absolute; right: ${PAGE.right}in; bottom: 1in; }
    @media print { html, body { background: #fff; } .pg { margin: 0; } }
  </style></head><body>${tp}${body}</body></html>`;
}

function avPrintHtml({ title, author }) {
  const items = getManuscriptOutline();
  let total = 0;
  const sections = items.map(it => {
    if (it.type === 'folder') return `<h2>${esc(it.doc.title)}</h2>`;
    const rows = parseAV(it.doc.content);
    if (!rows.length) return '';
    return `<table><thead><tr><th>VIDEO</th><th>AUDIO</th><th class="t">TIME</th></tr></thead><tbody>${rows.map(r => {
      const s = avRowSeconds(r);
      total += s;
      return `<tr><td>${esc(stripLinks(r.v)).replace(/\n/g, '<br>')}</td><td>${esc(stripLinks(r.a)).replace(/\n/g, '<br>')}</td><td class="t">${formatRuntime(s / 60)}</td></tr>`;
    }).join('')}</tbody></table>`;
  }).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: letter; margin: 1in; }
    body { font-family: 'Courier Prime', 'Courier New', Courier, monospace; font-size: 11pt; line-height: 1.25; color: #000; max-width: 6.5in; margin: 0 auto; }
    h1 { font-size: 14pt; text-transform: uppercase; margin: 0 0 4pt; } .by { margin-bottom: 14pt; } h2 { font-size: 12pt; text-transform: uppercase; margin: 18pt 0 6pt; }
    table { width: 100%; border-collapse: collapse; } th { text-align: left; border-bottom: 1pt solid #000; padding: 4pt 6pt; }
    td { vertical-align: top; padding: 6pt; border-bottom: 0.5pt dashed #999; } td:first-child, th:first-child { width: 46%; } .t { width: 9%; text-align: right; white-space: nowrap; }
    tr { break-inside: avoid; page-break-inside: avoid; }
  </style></head><body><h1>${esc(title)}</h1><div class="by">${esc(author)} · runs about ${formatRuntime(total / 60)}</div>${sections}</body></html>`;
}

function openPrint(html) {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for Fable to open the print view'); return false; }
  w.document.write(html); w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* the view stays open to print by hand */ } }, 300);
  return true;
}

// ---------------------------------------------------------------------------------------
// Fountain and Final Draft

export function buildFountain({ title, author, basedOn, contact, draft, titlePage = true }) {
  const head = titlePage ? [
    `Title: ${title}`, 'Credit: written by', `Author: ${author}`,
    basedOn ? `Source: ${basedOn}` : '', draft ? `Draft date: ${draft}` : '',
    contact ? `Contact:\n${contact.split('\n').map(l => `    ${l}`).join('\n')}` : ''
  ].filter(Boolean).join('\n') + '\n\n' : '';
  const parts = getManuscriptOutline().map(it => it.type === 'folder' ? `# ${it.doc.title}` : (it.doc.content || '').trim()).filter(Boolean);
  return `${head}${parts.join('\n\n')}\n`;
}

const FDX_TYPES = { scene: 'Scene Heading', action: 'Action', character: 'Character', paren: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition', act: 'New Act' };
const xml = (s) => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
export function buildFDX({ title, author, basedOn, contact, draft, titlePage = true }) {
  const seq = scriptSequence(getManuscriptOutline(), PRINTS_ACTS(S.state.meta.scriptFormat) ? S.state.meta.scriptFormat : 'feature');
  const para = (type, text, align) => `    <Paragraph${align ? ` Alignment="${align}"` : ''} Type="${type}"><Text>${xml(text)}</Text></Paragraph>`;
  // Italics and bold: a <Text> of its own for each stretch, as Final Draft writes them.
  const styled = (type, text) =>
    `    <Paragraph Type="${type}">${inlineRuns(text)
    .map(r => `<Text${r.i || r.b ? ` Style="${[r.b && 'Bold', r.i && 'Italic'].filter(Boolean).join('+')}"` : ''}>${xml(r.text)}</Text>`)
    .join('')}</Paragraph>`;
  const body = seq.map(b => styled(FDX_TYPES[b.t] || 'Action', b.t === 'paren' ? `(${b.src ?? b.x})` : (b.src ?? b.x))).join('\n');
  const tp = titlePage ? `  <TitlePage>\n   <Content>\n${[
    para('Title', title.toUpperCase(), 'Center'), para('Title', ''), para('Title', 'written by', 'Center'), para('Title', author, 'Center'),
    basedOn ? para('Title', basedOn, 'Center') : '', ...String(contact || '').split('\n').filter(Boolean).map(l => para('Title', l, 'Left')), draft ? para('Title', draft, 'Right') : ''
  ].filter(Boolean).join('\n')}\n   </Content>\n  </TitlePage>\n` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="5">\n  <Content>\n${body}\n  </Content>\n${tp}</FinalDraft>\n`;
}

function avCSV() {
  const q = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
  const lines = [['Section', 'Row', 'Video', 'Audio', 'Seconds'].map(q).join(',')];
  getManuscriptOutline().filter(it => it.type !== 'folder')
    .forEach(it => parseAV(it.doc.content)
    .forEach((r, i) => lines.push([it.doc.title, i + 1, stripLinks(r.v), stripLinks(r.a), Math.round(avRowSeconds(r))].map(q).join(','))));
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------------------
// The dialog

export function openScriptExportModal() {
  const m = S.state.meta, av = m.scriptFormat === 'av', f = formatOf(m.scriptFormat);
  const sp = m.scriptPage || {};
  openModal(`<div class="modal-head"><strong>Export ${esc(f.label)}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-3">
      <div class="grid-2">
        <label class="flex flex-col gap-1"><span class="label-xs">Title</span><input id="sx-title" class="input" value="${esc(m.title || '')}"></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Written by</span><input id="sx-author" class="input" value="${esc(m.author || '')}"></label>
      </div>
      ${av ? '' : `<div class="grid-2">
        <label class="flex flex-col gap-1"><span class="label-xs">Based on (optional)</span><input id="sx-based" class="input"
          value="${esc(sp.basedOn || '')}" placeholder="Based on the novel by…"></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Draft</span><input id="sx-draft" class="input" value="${esc(sp.draft || `First draft, ${today()}`)}"></label>
      </div>
      <label class="flex flex-col gap-1"><span class="label-xs">Contact (bottom of the title page)</span><textarea id="sx-contact"
        class="textarea" rows="3" placeholder="Agent or email, phone">${esc(sp.contact || '')}</textarea></label>
      <div class="flex gap-4 wrap fs-base">
        <label class="flex items-center gap-2"><input id="sx-tp" type="checkbox" ${sp.titlePage === false ? '' : 'checked'}> Title page</label>
        <label class="flex items-center gap-2"><input id="sx-sn" type="checkbox" ${sp.sceneNumbers ? 'checked' : ''}> Number the scenes</label>
      </div>`}
      <div class="flex gap-2 wrap">
        <button class="btn btn-pink" data-sx="pdf">PDF (Print)</button>
        <button class="btn btn-cyan" data-sx="docx">Word (.docx)</button>
        ${av ? `<button class="btn btn-cyan" data-sx="csv">Spreadsheet (.csv)</button><button class="btn btn-surface" data-sx="txt">Plain Text</button>`
          : `<button class="btn btn-cyan" data-sx="fdx">Final Draft (.fdx)</button><button class="btn btn-surface" data-sx="fountain">Fountain</button>`}
      </div>
      ${av ? '' : `<div class="flex items-center gap-2 fs-sm"><span class="muted">Have a script from another
        app?</span><button class="cyan" id="sx-import">Import Fountain or Final Draft…</button></div>`}
      <div class="muted fs-sm">${av
        ? 'The PDF and Word file lay out video and audio side by side with each row’s time. The spreadsheet has a row per shot.'
        : 'The PDF pages break exactly where the editor shows them. In the print dialog, choose “Save as PDF”. Word chooses its own breaks, '
        + 'so its page count can differ a little.'}</div>
    </div>`, { sheet: true });
  const opts = () => ({
    title: $('sx-title').value.trim() || 'Untitled', author: $('sx-author').value.trim(),
    basedOn: $('sx-based')?.value.trim() || '', draft: $('sx-draft')?.value.trim() || '', contact: $('sx-contact')?.value.trim() || '',
    titlePage: $('sx-tp') ? $('sx-tp').checked : true, sceneNumbers: !!$('sx-sn')?.checked
  });
  if ($('sx-import')) $('sx-import').onclick = () => pickScriptFile();
  document.querySelectorAll('[data-sx]').forEach(b => b.onclick = () => {
    const o = opts(), name = fileSafe(o.title, 'Script');
    if (!av) { m.scriptPage = { basedOn: o.basedOn, draft: o.draft, contact: o.contact, titlePage: o.titlePage, sceneNumbers: o.sceneNumbers }; markMeta(); }
    switch (b.dataset.sx) {
      case 'pdf': if (openPrint(av ? avPrintHtml(o) : scriptPrintHtml(o))) toast('Opened the print view. Choose Save as PDF to keep a file.'); break;
      case 'docx': downloadBlob(av ? buildAvDocx(o) : buildScriptDocx(o), `${name}.docx`); toast(`Exported ${name}.docx`); break;
      case 'fdx': downloadBlob(new Blob([buildFDX(o)], { type: 'application/xml' }), `${name}.fdx`); toast(`Exported ${name}.fdx`); break;
      case 'fountain': downloadBlob(new Blob([buildFountain(o)], { type: 'text/plain' }), `${name}.fountain`); toast(`Exported ${name}.fountain`); break;
      case 'csv': downloadBlob(new Blob([avCSV()], { type: 'text/csv' }), `${name}.csv`); toast(`Exported ${name}.csv`); break;
      case 'txt':
        downloadBlob(new Blob([getManuscriptOutline().map(it => it.type === 'folder' ? `# ${it.doc.title}` : it.doc.content).join('\n\n')], { type: 'text/plain' }), `${name}.txt`);
        toast(`Exported ${name}.txt`);
        break;
    }
  });
}

// ---------------------------------------------------------------------------------------
// Import

// A Fountain file: its title page, then its text split into acts (from "#" sections) and
// scenes (from scene headings).
export function readFountainFile(text) {
  let src = String(text || '').replace(/\r\n?/g, '\n').replace(/^\ufeff/, '');
  const meta = {};
  const tp = src.match(/^(?:[A-Za-z][A-Za-z ]*:[^\n]*\n(?:(?: {3,}|\t)[^\n]*\n)*)+\n/);
  if (tp && /^\s*(title|credit|author|authors|source|draft date|contact|notes|copyright)\s*:/im.test(tp[0])) {
    tp[0].split(/\n(?=[A-Za-z][A-Za-z ]*:)/).forEach(chunk => {
      const m = chunk.match(/^([A-Za-z][A-Za-z ]*):\s*([\s\S]*)$/);
      if (m) meta[m[1].toLowerCase().trim()] = m[2].trim().replace(/\n\s+/g, '\n');
    });
    src = src.slice(tp[0].length);
  }
  src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*={3,}\s*$/gm, '').replace(/^\s*=(?!=).*$/gm, '');
  const acts = [];
  let act = null;
  src.split('\n').forEach(line => {
    const sec = line.match(/^\s*#+\s*(.+)$/);
    if (sec) { act = { title: sec[1].trim(), lines: [] }; acts.push(act); return; }
    if (!act) { act = { title: '', lines: [] }; acts.push(act); }
    act.lines.push(line.replace(/^\s*>\s*(.*?)\s*<\s*$/, '$1').replace(/^~\s?/, ''));
  });
  return { meta, acts: acts.map(a => ({ title: a.title, blocks: parseFountain(a.lines.join('\n')) })).filter(a => a.blocks.length || a.title) };
}

export function readFDXFile(text) {
  const docx = new DOMParser().parseFromString(String(text || ''), 'application/xml');
  if (docx.querySelector('parsererror') || !docx.querySelector('FinalDraft')) return null;
  const map = { 'scene heading': 'scene', action: 'action', general: 'action', character: 'character', parenthetical: 'paren',
    dialogue: 'dialogue', transition: 'transition', shot: 'action', 'new act': 'act', 'end of act': 'skip' };
  const acts = [{ title: '', blocks: [] }];
  const content = docx.querySelector('FinalDraft > Content');
  [...(content ? content.querySelectorAll(':scope > Paragraph') : [])].forEach(p => {
    const t = map[String(p.getAttribute('Type') || 'Action').toLowerCase()] || 'action';
    const runs = [...p.querySelectorAll('Text')].map(n => {
      const st = (n.getAttribute('Style') || '').split('+');
      return { text: n.textContent.replace(/\s+/g, ' '), i: st.includes('Italic'), b: st.includes('Bold') };
    });
    let x = runs.map(r => r.text).join('').replace(/\s+/g, ' ').trim();
    if (t === 'skip') return;
    if (t === 'act') { acts.push({ title: x, blocks: [] }); return; }
    if (!x) return;
    // Styling is kept where it's part of the writing. Headings, names and transitions are
    // often bold or underlined by a template, and Fable styles those itself.
    if (t === 'action' || t === 'dialogue' || t === 'paren') {
      if (t === 'paren') { runs[0].text = runs[0].text.replace(/^\s*\(+/, ''); const z = runs[runs.length - 1]; z.text = z.text.replace(/\)+\s*$/, ''); }
      x = runsToMarkers(runs).replace(/\s+/g, ' ').trim();
      if (!x) return;
    }
    acts[acts.length - 1].blocks.push({ t, x: t === 'scene' || t === 'character' || t === 'transition' ? x.toUpperCase() : x });
  });
  const meta = {};
  const tpTexts = [...docx.querySelectorAll('TitlePage Paragraph')].map(p => [...p.querySelectorAll('Text')].map(n => n.textContent).join('').trim()).filter(Boolean);
  if (tpTexts.length) { meta.title = tpTexts[0]; const by = tpTexts.findIndex(t => /written by|screenplay by|by$/i.test(t)); if (by >= 0 && tpTexts[by + 1]) meta.author = tpTexts[by + 1]; }
  return { meta, acts: acts.filter(a => a.blocks.length || a.title) };
}

const sceneTitle = (heading, n) => {
  const m = String(heading || '').match(/^(?:INT\.?\/EXT|INT\/EXT|I\/E|INT|EXT|EST)\.?\s+(.+?)(?:\s+-\s+.*)?$/i);
  const place = (m ? m[1] : heading || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).trim();
  return place ? `${n}. ${place}` : `Scene ${n}`;
};

// Turns a read file into Book documents: one act folder per section, a scene per heading.
export function planImport(parsed, fileName) {
  const now = new Date().toISOString();
  const docs = [];
  const base = S.state.documents.reduce((n, d) => Math.max(n, d.order || 0), 0) + 1;
  const top = S.state.documents.filter(d => !d.deleted && d.category === 'manuscript' && !d.parentId).length;
  let n = 0, order = 0;
  const fallback = parsed.meta.title || String(fileName || 'Imported script').replace(/\.[^.]+$/, '');
  parsed.acts.forEach((a, ai) => {
    const folder = newDoc({ id: uid('folder'), title: a.title || (parsed.acts.length === 1 ? fallback : `Part ${ai + 1}`), type: 'folder', order: top + ai, updatedAt: now });
    docs.push(folder);
    let cur = null, k = 0;
    a.blocks.forEach(b => {
      if (b.t === 'scene' || !cur) {
        n++;
        cur = newDoc({ id: uid('scene'), title: b.t === 'scene' ? sceneTitle(b.x, n) : 'Opening', parentId: folder.id, order: k++, blocks: [], updatedAt: now });
        docs.push(cur);
      }
      cur.blocks.push(b);
    });
    order++;
  });
  docs.forEach(d => { if (d.blocks) { d.content = toFountain(d.blocks); delete d.blocks; } });
  return { docs, scenes: docs.filter(d => d.type === 'scene').length, acts: order, meta: parsed.meta, base };
}

export function applyImport(plan) {
  const ids = plan.docs.map(d => d.id);
  const m = S.state.meta, prevTitle = m.title, prevAuthor = m.author;
  const put = () => {
    plan.docs.forEach(d => { if (!S.state.documents.some(x => x.id === d.id)) S.state.documents.push({ ...d }); markDoc(d.id); });
    if (isUntitled(m.title) && plan.meta.title) m.title = plan.meta.title;
    if ((!m.author || m.author === 'Author Name') && plan.meta.author) m.author = plan.meta.author;
    m.activeDocId = plan.docs.find(d => d.type === 'scene')?.id || m.activeDocId;
    markMeta(); ManuscriptIndexer.indexAll(S.state.documents); refreshAll();
  };
  const take = () => {
    S.state.documents = S.state.documents.filter(d => !ids.includes(d.id));
    ids.forEach(id => delta.deletedDocIds.add(id));
    m.title = prevTitle; m.author = prevAuthor;
    if (ids.includes(m.activeDocId)) m.activeDocId = S.state.documents.find(d => !d.deleted && d.category === 'manuscript' && d.type !== 'folder')?.id || null;
    markMeta(); scheduleSave(); ManuscriptIndexer.indexAll(S.state.documents); refreshAll();
  };
  put();
  UndoStack.push({ label: 'import script', undo: take, redo: put });
}

export function pickScriptFile() {
  if (S.state.meta.scriptFormat === 'av') { toast('Importing works for screenplays; switch the format from AV to import a script'); return; }
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.fountain,.spmd,.txt,.fdx,text/plain,application/xml'; showOwnFiles(input);
  input.onchange = async () => {
    const f = input.files?.[0]; if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast('That file is too large to import'); return; }
    const text = await f.text();
    const parsed = /\.fdx$/i.test(f.name) || /^\s*<\?xml[\s\S]{0,200}<FinalDraft/.test(text) ? readFDXFile(text) : readFountainFile(text);
    if (!parsed || !parsed.acts.length) { toast('Fable couldn’t find a script in that file'); return; }
    const plan = planImport(parsed, f.name);
    applyImport(plan);
    closeModal();
    toast(`Imported ${plan.scenes} ${plan.scenes === 1 ? 'scene' : 'scenes'} in ${plan.acts} ${plan.acts === 1 ? 'part' : 'parts'}`, 'Undo', () => UndoStack.undo());
  };
  input.click();
}

