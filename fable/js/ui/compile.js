// Compile & publish (md, txt, html, docx, epub, print).
//
// Italics and bold typed as *this* and **this** become real formatting in Word, EPUB,
// web and print (js/core/inline-format.js). Markdown and plain text keep the markers,
// which is how those formats show emphasis.
//
// Every export is driven by one set of options, which a preset can fill in (js/core/prefs.js:
// separator, chapter headings, font, front matter, contact block, format). With no preset
// the defaults reproduce the original behaviour exactly. exportManuscript() runs without the
// dialog, so a preset can export in one step from the command palette.
import { $, downloadBlob, toast } from '../core/dom.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { countFieldFor, craftOf } from '../core/craft.js';
import {
  CHAPTER_STYLES, EXPORT_FONTS, EXPORT_FORMATS, PRESET_DEFAULTS, SEPARATORS, SEPARATOR_TEXT, STARTER_PRESETS,
  addLibraryItem, cleanPreset, libraryItems
} from '../core/prefs.js';
import { S, getManuscriptOutline, markMeta } from '../core/state.js';
import { esc, escXml, verseBlocks } from '../core/utils.js';
import { buildZip } from '../core/zip.js';
import { emphasisHtml, inlineRuns, stripLinks } from '../core/inline-format.js';
import { closeModal, openModal } from './modal.js';
import { icon } from './icons.js';
import { openScriptExportModal } from '../features/script-export.js';

const paragraphs = (t) => stripLinks(t).split(/\n\n+/).map(p => p.trim()).filter(Boolean);
// Verse must keep every line break. Splitting on blank lines alone would reflow a poem into
// prose paragraphs and destroy its lineation, which is the form itself.
const stanzas = (t) => verseBlocks(stripLinks(t));

// Folders become chapter headings and scenes sit under them. Previously every scene was
// emitted as a peer heading and the folders vanished, so "Act I" never reached the file.
const headingLevel = (depth, base, max) => Math.min(max, base + depth);

/* ---------- options ---------- */
export const allPresets = () => [...libraryItems(S.state.meta, 'exportPresets'), ...STARTER_PRESETS.map(p => ({ ...p, home: 'starter' }))];

// The scene break. "auto" keeps each format's original mark: # in manuscript format,
// otherwise * * * (--- in Markdown, *** in plain text).
function breakText(o, fmt) {
  if (o.separator === 'custom') return o.customSep;
  if (o.separator && o.separator !== 'auto') return SEPARATOR_TEXT[o.separator];
  if (o.smf) return '#';
  return fmt === 'md' ? '---' : fmt === 'txt' ? '***' : '* * *';
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
export function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  return String(n);
}
// Top-level folders can be numbered; deeper folders keep their titles.
function chapterTitle(o, d, depth, n) {
  if (depth > 0 || !o.chapterStyle || o.chapterStyle === 'title') return d.title;
  const w = o.chapterWord || 'Chapter';
  switch (o.chapterStyle) {
    case 'number': return `${w} ${n}`;
    case 'number-title': return `${w} ${n}: ${d.title}`;
    case 'words': return `${w} ${numberWords(n)}`;
    case 'words-title': return `${w} ${numberWords(n)}: ${d.title}`;
    case 'upper': return d.title.toUpperCase();
    default: return d.title;
  }
}

// Rounded the way a submission states length: to the nearest thousand words for a book,
// the nearest hundred for shorter work. Verse counts lines.
function lengthLine() {
  const type = S.state.meta.projectType, c = craftOf(type);
  const n = ManuscriptIndexer.totalManuscriptWords(S.state.documents, countFieldFor(type));
  const r = n >= 10000 ? Math.round(n / 1000) * 1000 : n >= 1000 ? Math.round(n / 100) * 100 : n;
  return `About ${r.toLocaleString()} ${c.unit}`;
}
const contactLines = (o) => String(o.contact || '').split('\n').map(l => l.trim()).filter(Boolean);
const hasTop = (o) => o.title && (contactLines(o).length || o.wordCount);

// Walks the outline once and hands each piece to the format's own emitter, so every
// format keeps the same chapter structure.
function walk(o, { onChapter, onScene, onBreak }) {
  let prevWasScene = false, chapterN = 0;
  getManuscriptOutline().forEach(it => {
    if (it.type === 'folder') {
      if (o.chapters) { if (it.depth === 0) chapterN++; onChapter(it.doc, it.depth, chapterTitle(o, it.doc, it.depth, chapterN)); prevWasScene = false; }
      return;
    }
    // With scene titles off, scenes inside a chapter are divided by a break instead.
    if (!o.scenes && prevWasScene && onBreak) onBreak();
    onScene(it.doc, it.depth);
    prevWasScene = true;
  });
}

function htmlFont(o) { return EXPORT_FONTS[o.font]?.css || (o.smf ? "'Courier New',monospace" : 'Georgia,serif'); }

// limit: for the dialog's preview only, stop after about this many words of text, so a
// long book previews quickly. Exports always pass none and get everything.
export function buildHtml(o, limit = 0) {
  const m = S.state.meta, reflow = craftOf(m.projectType).reflow;
  let b = '', words = 0, cut = false;
  if (hasTop(o)) {
    b += `<div style="display:flex;justify-content:space-between;gap:24px;margin-bottom:36px;font-size:10pt;">
      <div>${contactLines(o).map(esc).join('<br/>')}</div><div>${o.wordCount ? esc(lengthLine()) : ''}</div></div>`;
  }
  if (o.title) b += `<div style="text-align:center;margin-bottom:24px;"><h1>${esc(m.title)}</h1><div>by ${esc(m.author)}</div></div>`;
  if (o.ded && m.dedication) b += `<div style="text-align:center;font-style:italic;margin-bottom:18px;">${esc(m.dedication)}</div>`;
  if (o.copy && m.copyright) b += `<div style="font-size:9pt;color:#555;margin-bottom:18px;">${esc(m.copyright)}</div>`;
  const sep = breakText(o, 'html');
  walk(o, {
    onChapter: (d, depth, title) => {
      if (cut) return;
      const h = headingLevel(depth, 2, 4);
      b += `<h${h} style="text-align:center;margin-top:26px;">${esc(title)}</h${h}>`;
    },
    onScene: (d, depth) => {
      if (limit && words >= limit) { cut = true; return; }
      words += ManuscriptIndexer.get(d.id)?.wordCount || 0;
      if (o.scenes) { const h = headingLevel(depth, 2, 5); b += `<h${h} style="text-align:center;">${esc(d.title)}</h${h}>`; }
      if (!reflow) {
        // One <p> per stanza, lines joined by <br> and never indented.
        b += stanzas(d.content).map(lines =>
          `<p style="line-height:1.5;text-indent:0;white-space:normal;">${lines.map(l => emphasisHtml(l, esc)).join('<br/>')}</p>`).join('');
        return;
      }
      b += paragraphs(d.content).map(p => `<p style="line-height:${o.smf ? 2 : 1.7};text-indent:${o.smf ? '0.5in' : '0'};">${emphasisHtml(p, esc)}</p>`).join('');
    },
    onBreak: () => { if (!cut) b += `<div style="text-align:center;margin:14px 0;">${sep ? esc(sep) : '&nbsp;'}</div>`; }
  });
  if (cut) b += `<p style="text-align:center;color:#888;font-family:sans-serif;font-size:11px;margin:18px 0;">The preview stops here. The
    export holds the whole ${esc(craftOf(m.projectType).short.toLowerCase())}.</p>`;
  if (o.bio && m.authorBio) b += `<hr/><h3>About the Author</h3><p>${emphasisHtml(m.authorBio, esc)}</p>`;
  return `<div style="font-family:${htmlFont(o)};">${b}</div>`;
}

// Writes the file (or opens the print view) for one format and set of options.
export function exportManuscript(fmt, opts) {
  const o = { ...PRESET_DEFAULTS, ...opts }, m = S.state.meta, title = m.title || craftOf(m.projectType).work;
  const reflow = craftOf(m.projectType).reflow;
  const sep = breakText(o, fmt);

  if (fmt === 'md') {
    let out = '';
    if (hasTop(o)) out += `${contactLines(o).join('  \n')}${o.wordCount ? `${contactLines(o).length ? '  \n' : ''}${lengthLine()}` : ''}\n\n`;
    out += `# ${title}\n\n`;
    walk(o, {
      onChapter: (d, depth, t) => { out += `${'#'.repeat(headingLevel(depth, 2, 5))} ${t}\n\n`; },
      onScene: (d, depth) => {
        if (o.scenes) out += `${'#'.repeat(headingLevel(depth, 2, 6))} ${d.title}\n\n`;
        // Two trailing spaces is Markdown's hard line break, which keeps verse lineated.
        out += reflow
          ? paragraphs(d.content).join('\n\n') + '\n\n'
          : stanzas(d.content).map(lines => lines.join('  \n')).join('\n\n') + '\n\n';
      },
      onBreak: () => { out += (sep || '&nbsp;') + '\n\n'; }
    });
    downloadBlob(new Blob([out], { type: 'text/markdown' }), `${title}.md`);

  } else if (fmt === 'txt') {
    let out = '';
    if (hasTop(o)) out += [...contactLines(o), ...(o.wordCount ? [lengthLine()] : [])].join('\n') + '\n\n';
    out += `${title.toUpperCase()}\n\n`;
    walk(o, {
      onChapter: (d, depth, t) => { out += `\n${t.toUpperCase()}\n\n`; },
      onScene: (d) => {
        if (o.scenes) out += `${d.title}\n\n`;
        out += (reflow ? paragraphs(d.content) : stanzas(d.content).map(l => l.join('\n'))).join('\n\n') + '\n\n';
      },
      onBreak: () => { out += sep + '\n\n'; }
    });
    downloadBlob(new Blob([out], { type: 'text/plain' }), `${title}.txt`);

  } else if (fmt === 'html') {
    downloadBlob(new Blob([`<!DOCTYPE
      html><html><head><meta charset="UTF-8"><title>${esc(title)}</title></head><body
      style="max-width:680px;margin:40px auto;">${buildHtml(o)}</body></html>`], { type: 'text/html' }), `${title}.html`);

  } else if (fmt === 'print') {
    const w = window.open('', '_blank');
    if (w) { w.document.write(`<!DOCTYPE html><html><head><title>${esc(title)}</title></head><body>${buildHtml(o)}</body></html>`); w.document.close(); w.print(); }

  } else if (fmt === 'docx') {
    const font = EXPORT_FONTS[o.font]?.word || (o.smf ? 'Courier New' : 'Georgia'), sp = o.smf ? '480' : '276';
    // One run per stretch of the same styling. Word's order inside rPr is fonts, bold,
    // italic, size. Headings and the title page pass rich: false and stay as written.
    const runs = (t, { bold = false, size = 24, rich = true } = {}) => (rich ? inlineRuns(t) : [{ text: t, i: false, b: false }]).map(r =>
      `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>${bold || r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>'
        : ''}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${escXml(r.text)}</w:t></w:r>`).join('');
    const mkP = (t, { bold = false, center = false, right = false, size = 24, indent = false, tight = false, rich = false } = {}) =>
      `<w:p><w:pPr>${center ? '<w:jc w:val="center"/>'
        : right ? '<w:jc w:val="right"/>' : ''}<w:spacing w:line="${tight ? '240' : sp}" w:lineRule="auto"/>${indent
        ? '<w:ind w:firstLine="720"/>' : ''}</w:pPr>${runs(t, { bold, size, rich })}</w:p>`;
    const mkVerse = (lines) =>
      `<w:p><w:pPr><w:spacing w:line="${sp}" w:lineRule="auto"/>`
        + `</w:pPr>${lines.map((l, i) =>
        `${i ? `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:sz w:val="24"/></w:rPr><w:br/></w:r>` : ''}${runs(l)}`)
        .join('')}</w:p>`;
    const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    let body = '';
    // A submission's first page: contact details top left, the length top right.
    if (hasTop(o)) {
      if (o.wordCount) body += mkP(lengthLine(), { right: true, tight: true });
      contactLines(o).forEach(l => { body += mkP(l, { tight: true }); });
      body += mkP('', { tight: true }) + mkP('', { tight: true });
    }
    body += o.title ? mkP(title, { bold: true, center: true, size: 32 }) + mkP('by ' + m.author, { center: true }) : '';
    let started = false;
    walk(o, {
      onChapter: (d, depth, t) => {
        // Chapters start on a fresh page, as a submitted manuscript does.
        if (started && depth === 0) body += pageBreak;
        body += mkP(t, { bold: true, center: true, size: depth === 0 ? 28 : 26 });
        started = true;
      },
      onScene: (d) => {
        if (o.scenes) body += mkP(d.title, { bold: true, center: true });
        if (reflow) paragraphs(d.content).forEach(p => { body += mkP(p, { indent: o.smf, rich: true }); });
        // Each stanza is one paragraph whose lines are separated by <w:br/>, so Word keeps
        // the lineation instead of reflowing the poem.
        else stanzas(d.content).forEach(lines => { body += mkVerse(lines); });
        started = true;
      },
      onBreak: () => { body += mkP(sep, { center: true }); }
    });
    if (o.bio && m.authorBio) body += pageBreak + mkP('About the Author', { bold: true, center: true, size: 28 }) + mkP(m.authorBio, { rich: true });
    downloadBlob(buildZip([
      { name: '[Content_Types].xml',
        data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default '
        + 'Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" '
        + 'ContentType="application/xml"/><Override PartName="/word/document.xml" '
        + 'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships '
        + 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" '
        + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml',
        data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
        + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr>`
        + `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>` }
    ]), `${title}.docx`);

  } else if (fmt === 'epub') {
    // One file per top-level item, so the reader's table of contents lists chapters
    // rather than every scene.
    const units = [];
    let cur = null, chapterN = 0;
    getManuscriptOutline().forEach(it => {
      if (it.depth === 0) {
        if (it.type === 'folder') chapterN++;
        cur = { title: it.type === 'folder' && o.chapters ? chapterTitle(o, it.doc, 0, chapterN) : it.doc.title, parts: [], n: chapterN };
        units.push(cur);
      }
      if (cur) cur.parts.push(it);
    });

    const files = [
      { name: 'mimetype', data: 'application/epub+zip' },
      { name: 'META-INF/container.xml',
        data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile '
        + 'full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' }
    ];
    let man = '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', spine = '', nav = '';
    units.forEach((u, i) => {
      const fn = `ch${i + 1}.xhtml`;
      man += `<item id="c${i}" href="${fn}" media-type="application/xhtml+xml"/>`;
      spine += `<itemref idref="c${i}"/>`;
      nav += `<li><a href="${fn}">${escXml(u.title)}</a></li>`;
      let inner = '', prevWasScene = false;
      u.parts.forEach(it => {
        if (it.type === 'folder') {
          if (o.chapters) { const h = headingLevel(it.depth, 1, 4); inner += `<h${h}>${escXml(it.depth === 0 ? u.title : chapterTitle(o, it.doc, it.depth, u.n))}</h${h}>`; prevWasScene = false; }
          return;
        }
        if (o.scenes) { const h = headingLevel(it.depth, 1, 5); inner += `<h${h}>${escXml(it.doc.title)}</h${h}>`; }
        else if (prevWasScene) inner += `<p style="text-align:center">${sep ? escXml(sep) : '&#160;'}</p>`;
        inner += reflow
          ? paragraphs(it.doc.content).map(p => `<p>${emphasisHtml(p, escXml)}</p>`).join('')
          : stanzas(it.doc.content).map(lines => `<p>${lines.map(l => emphasisHtml(l, escXml)).join('<br/>')}</p>`).join('');
        prevWasScene = true;
      });
      files.push({ name: 'OEBPS/' + fn,
        data: `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${escXml(u.title)}</title>`
        + `</head><body>${inner}</body></html>` });
    });
    files.push({ name: 'OEBPS/nav.xhtml',
      data: `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">`
      + `<head><title>TOC</title></head><body><nav epub:type="toc"><h1>${escXml(title)}</h1><ol>${nav}</ol></nav></body></html>` });
    files.push({ name: 'OEBPS/content.opf',
      data: `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">`
      + `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${escXml(m.id)}</dc:identifier>`
      + `<dc:title>${escXml(title)}</dc:title><dc:creator>${escXml(
      m.author)}</dc:creator><dc:language>en</dc:language></metadata><manifest>${man}</manifest><spine>${spine}</spine></package>` });
    downloadBlob(buildZip(files), `${title}.epub`);
  }

  toast(fmt === 'print' ? 'Opened the print view' : `Exported ${title}.${fmt}`);
}

// One-step export with a saved preset (command palette and the dialog's preset button).
export function exportWithPreset(p) {
  const o = cleanPreset(p) || { ...PRESET_DEFAULTS, ...p };
  // Manuscript format only applies where the craft supports it.
  if (!craftOf(S.state.meta.projectType).manuscriptFormat) o.smf = false;
  exportManuscript(o.format, o);
}

/* ---------- the dialog ---------- */
// About three chapters of a novel: enough to judge headings, breaks and the title page.
const PREVIEW_WORDS = 12000;
let chosen = null; // id of the preset the dialog was last filled from

export function openCompileModal() {
  // Scripts export in screenplay form (PDF, Word, Final Draft, Fountain; AV as two columns).
  if (craftOf(S.state.meta.projectType).script) { openScriptExportModal(); return; }
  const tkCnt = ManuscriptIndexer.totalTkCount(S.state.documents);
  const m = S.state.meta, c = craftOf(m.projectType);
  const presets = allPresets();
  const sel = (id, value, entries) => `<select id="${id}" class="select">${entries.map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const D = PRESET_DEFAULTS;
  // Presets first, then what's included beside a large preview. Everything finer (the
  // author's details, headings, breaks, font, title page) is folded into "Customize this
  // export" and opens by itself when a preset uses any of it.
  openModal(`<div class="modal-head"><strong>Compile &amp; Publish</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body cm-body">
        ${tkCnt ? `<div class="cm-tk">${icon('alert')} ${tkCnt} unresolved [TK] placeholder${tkCnt === 1 ? ' remains' : 's remain'} in
          your ${craftOf(S.state.meta.projectType).work.toLowerCase()}.</div>` : ''}
        <div class="cm-presets">
          <span class="label-xs">Start from</span>
          ${presets.map(p => `<button class="btn btn-sm ${chosen === p.id ? 'btn-cyan' : 'btn-surface'}" data-preset="${esc(p.id)}"
            title="${esc(EXPORT_FORMATS[p.format])}${p.home === 'starter' ? ' · built in'
            : p.home === 'project' ? ' · this project' : ''}">${p.home === 'starter' ? '' : '<span class="gold">★</span> '}${esc(
            p.name)}</button>`).join('')}
          <button class="btn btn-sm btn-surface" id="cm-save-preset">+ Save as preset</button>
        </div>
        <div id="cm-save-row" class="cm-save-row hidden">
          <input id="cm-preset-name" class="input" maxlength="60" placeholder="Preset name, e.g. Contest entry" />
          <select id="cm-preset-format" class="select" aria-label="Format">${Object.entries(EXPORT_FORMATS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
          <select id="cm-preset-home" class="select" aria-label="Keep it for"><option value="all">All my projects</option><option value="project">Just this project</option></select>
          <button class="btn btn-pink" id="cm-preset-ok">Save</button>
        </div>
        <div class="cm-main">
          <div class="cm-side">
            ${c.manuscriptFormat
        ? '<label class="cm-smf"><input id="cm-smf" type="checkbox" /> <span><strong>Standard Manuscript Format</strong><span '
          + 'class="cm-note">12pt Courier, double-spaced, # breaks</span></span></label>'
        : '<div class="cm-note">Lineation is preserved: every line break is kept, stanzas stay separate, and nothing is indented or '
          + 'reflowed.</div><input id="cm-smf" type="checkbox" class="hidden" />'}
            <fieldset class="cm-checks"><legend class="label-xs">Include</legend>
              <label><input id="cm-title" type="checkbox" checked /> Title page</label>
              <label><input id="cm-ded" type="checkbox" checked /> Dedication</label>
              <label><input id="cm-copy" type="checkbox" checked /> Copyright</label>
              <label><input id="cm-bio" type="checkbox" checked /> Author bio</label>
              <label><input id="cm-chapters" type="checkbox" checked /> ${esc(c.folderNoun)} headings</label>
              <label><input id="cm-scenes" type="checkbox" checked /> ${esc(c.docNoun)} titles</label>
            </fieldset>
            <details class="cm-more" id="cm-more">
              <summary>Customize this export</summary>
              <div class="cm-more-body">
                <div class="grid-2"><input id="cm-author" class="input" value="${esc(m.author)}" placeholder="Author"
                  aria-label="Author" /><input id="cm-sub" class="input" value="${esc(m.subtitle)}" placeholder="Subtitle"
                  aria-label="Subtitle" /></div>
                <input id="cm-ded-t" class="input" value="${esc(m.dedication)}" placeholder="Dedication" aria-label="Dedication" />
                <input id="cm-copy-t" class="input" value="${esc(m.copyright)}" placeholder="Copyright" aria-label="Copyright" />
                <textarea id="cm-bio-t" class="textarea" rows="2" placeholder="Author bio" aria-label="Author bio">${esc(m.authorBio)}</textarea>
                <div class="cm-more-grid">
                  <label class="flex flex-col gap-1"><span class="label-xs">${esc(c.folderNoun)} headings</span>${sel('cm-chstyle', D.chapterStyle, Object.entries(CHAPTER_STYLES))}</label>
                  <label class="flex flex-col gap-1"><span class="label-xs">Word for “Chapter”</span><input id="cm-chword" class="input" maxlength="20" value="${esc(D.chapterWord)}" /></label>
                  <label class="flex flex-col gap-1"><span class="label-xs">Scene break</span>${sel('cm-sep', D.separator, Object.entries(SEPARATORS))}</label>
                  <label class="flex flex-col gap-1"><span class="label-xs">Your break</span><input id="cm-sepc" class="input" maxlength="12" placeholder="e.g. ❦" /></label>
                  <label class="flex flex-col gap-1"><span class="label-xs">Font</span>${sel('cm-font', D.font, Object.entries(EXPORT_FONTS).map(([k, f]) => [k, f.name]))}</label>
                  <label class="flex items-center gap-2 self-end"><input id="cm-wc" type="checkbox" /> Length on the title page</label>
                </div>
                <label class="flex flex-col gap-1"><span class="label-xs">Contact block (top left of the title
                  page)</span><textarea id="cm-contact" class="textarea" rows="3"
                  placeholder="Name&#10;Email · phone&#10;Agent, if any"></textarea></label>
              </div>
            </details>
          </div>
          <div class="cm-preview-wrap"><div class="label-xs">Preview</div><div id="cm-prev" class="cm-prev" tabindex="0" role="region" aria-label="Preview"></div></div>
        </div>
      </div>
      <div class="modal-foot cm-foot">
        <span class="cm-note">Margin comments &amp; [[brackets]] stripped automatically.</span>
        <div class="flex gap-1 wrap">
          <button class="btn btn-cyan" data-exp="docx">.docx</button>
          <button class="btn btn-cyan" data-exp="epub">.epub</button>
          <button class="btn btn-surface" data-exp="md">.md</button>
          <button class="btn btn-surface" data-exp="txt">.txt</button>
          <button class="btn btn-surface" data-exp="html">.html</button>
          <button class="btn btn-pink" data-exp="print">Print / PDF</button>
        </div>
      </div>`, true);

  const opts = () => ({
    smf: $('cm-smf').checked, title: $('cm-title').checked, ded: $('cm-ded').checked,
    copy: $('cm-copy').checked, bio: $('cm-bio').checked,
    chapters: $('cm-chapters').checked, scenes: $('cm-scenes').checked,
    chapterStyle: $('cm-chstyle').value, chapterWord: $('cm-chword').value.trim() || 'Chapter',
    separator: $('cm-sep').value === 'custom' && !$('cm-sepc').value.trim() ? 'auto' : $('cm-sep').value, customSep: $('cm-sepc').value.trim(),
    font: $('cm-font').value, wordCount: $('cm-wc').checked, contact: $('cm-contact').value
  });
  const syncSep = () => { $('cm-sepc').closest('label').classList.toggle('hidden', $('cm-sep').value !== 'custom'); };
  // Fills the form from a preset. Manuscript format is skipped where the craft doesn't
  // support it, so a prose preset can't reflow a poem.
  const fill = (p) => {
    const f = { ...PRESET_DEFAULTS, ...p };
    $('cm-smf').checked = c.manuscriptFormat ? f.smf : false;
    ['title', 'ded', 'copy', 'bio', 'chapters', 'scenes'].forEach(k => { $(`cm-${k}`).checked = f[k]; });
    $('cm-chstyle').value = f.chapterStyle; $('cm-chword').value = f.chapterWord;
    $('cm-sep').value = f.separator; $('cm-sepc').value = f.customSep;
    $('cm-font').value = f.font; $('cm-wc').checked = f.wordCount; $('cm-contact').value = f.contact;
    if (f.chapterStyle !== 'title' || f.separator !== 'auto' || f.font !== 'auto' || f.wordCount || f.contact) $('cm-more').open = true;
    syncSep(); refresh();
  };

  // Typing in a field waits for a short pause before the preview redraws; ticking a box
  // redraws at once. The preview shows the opening of a long book, not all of it.
  let prevTimer = 0;
  const draw = () => { clearTimeout(prevTimer); prevTimer = 0; $('cm-prev') && ($('cm-prev').innerHTML = buildHtml(opts(), PREVIEW_WORDS)); };
  const refresh = (later) => {
    m.author = $('cm-author').value; m.subtitle = $('cm-sub').value; m.dedication = $('cm-ded-t').value; m.copyright = $('cm-copy-t').value; m.authorBio = $('cm-bio-t').value;
    markMeta();
    if (later === true) { clearTimeout(prevTimer); prevTimer = setTimeout(draw, 250); } else draw();
  };
  ['cm-smf', 'cm-title', 'cm-ded', 'cm-copy', 'cm-bio', 'cm-chapters', 'cm-scenes', 'cm-author', 'cm-sub', 'cm-ded-t', 'cm-copy-t', 'cm-bio-t',
    'cm-chstyle', 'cm-chword', 'cm-sep', 'cm-sepc', 'cm-font', 'cm-wc', 'cm-contact'].forEach(id => {
    const el = $(id);
    el.oninput = () => refresh(el.type !== 'checkbox' && el.tagName !== 'SELECT');
    if (el.type === 'checkbox' || el.tagName === 'SELECT') el.onchange = () => { if (id === 'cm-sep') syncSep(); refresh(); };
  });
  syncSep();
  const start = chosen && presets.find(p => p.id === chosen);
  if (start) fill(start); else refresh();

  $('modal-bg').querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    const p = presets.find(x => x.id === b.dataset.preset); if (!p) return;
    chosen = p.id; fill(p);
    $('modal-bg').querySelectorAll('[data-preset]').forEach(x => { x.classList.toggle('btn-cyan', x === b); x.classList.toggle('btn-surface', x !== b); });
    // The preset's own format is the highlighted export button.
    $('modal-bg').querySelectorAll('[data-exp]').forEach(x => x.classList.toggle('cm-suggested', x.dataset.exp === p.format));
  });
  $('cm-save-preset').onclick = () => {
    $('cm-save-row').classList.toggle('hidden');
    const cur = presets.find(p => p.id === chosen);
    $('cm-preset-format').value = cur ? cur.format : 'docx';
    $('cm-preset-name').focus();
  };
  $('cm-preset-ok').onclick = () => {
    const name = $('cm-preset-name').value.trim();
    if (!name) { $('cm-preset-name').focus(); return; }
    const home = $('cm-preset-home').value;
    const res = addLibraryItem(m, 'exportPresets', { ...opts(), name, format: $('cm-preset-format').value }, home);
    if (!res) { toast('That preset couldn’t be saved'); return; }
    if (home === 'project') markMeta();
    if (!res.saved) { toast('Couldn’t save: this device’s storage is full'); return; }
    chosen = res.item.id;
    toast(`Saved preset “${res.item.name}”`);
    openCompileModal();
  };

  $('modal-bg').querySelectorAll('[data-exp]').forEach(b => b.onclick = () => {
    exportManuscript(b.dataset.exp, opts());
    closeModal();
  });
}
