// Scripts as Word files (.docx).
//
// A screenplay flows from page to page, so it can be edited in Word. Each element has a real
// Word style (Scene Heading, Character, Dialogue…), so changing the style changes them all,
// Word's rules keep a name with its speech, and scene headings show in its Navigation pane.
// The breaks are therefore Word's own: there are no fixed ones and no (MORE) lines, which
// would end up mid-page after an edit. The PDF is the copy whose pages match the editor.
//
// AV scripts are one table per section, with a row per shot, as in the PDF.
import {
  METRICS, PAGE, avRowSeconds, contdFlags, formatRuntime, parseAV, scriptSequence, wrapCount
} from '../core/screenplay.js';
import { S, getManuscriptOutline } from '../core/state.js';
import { escXml } from '../core/utils.js';
import { inlineRuns, stripLinks } from '../core/inline-format.js';
import { buildZip } from '../core/zip.js';

// Word measures in twentieths of a point: 1440 to the inch, and 144 to a Courier character.
const IN = 1440, CH = IN / PAGE.cpi, LINE = 240;
const TEXT_W = (PAGE.widthIn - PAGE.left - PAGE.right) * IN;
// Courier New is a hair wider than a tenth of an inch. Without this a full line would wrap.
const SLACK = 10;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const run = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${String(text).split('\n').map(l => `<w:t xml:space="preserve">${escXml(l)}</w:t>`).join('<w:br/>')}</w:r>`;
const para = (style, runs, props = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${props}</w:pPr>${runs}</w:p>`;
const TAB = '<w:r><w:tab/></w:r>';

// ---------------------------------------------------------------------------------------
// Styles

const STYLE_NAMES = {
  scene: ['SceneHeading', 'Scene Heading', 'Action'], action: ['Action', 'Action', 'Action'],
  character: ['Character', 'Character', 'Dialogue'], paren: ['Parenthetical', 'Parenthetical', 'Dialogue'],
  dialogue: ['Dialogue', 'Dialogue', 'Character'], transition: ['Transition', 'Transition', 'SceneHeading'],
  act: ['ActHeading', 'Act Heading', 'SceneHeading']
};
// The order inside pPr is Word's: keepNext, keepLines, tabs, spacing, ind, jc, outlineLvl.
function elementStyle(t) {
  const [id, name, next] = STYLE_NAMES[t], m = METRICS[t];
  const keep = t === 'scene' || t === 'act' || t === 'character' || t === 'paren';
  // Scene numbers sit in both margins, so headings reach a little way into the right one.
  const right = t === 'scene' ? -0.4 * IN : TEXT_W - (m.indent + m.width) * CH - SLACK;
  const caps = t === 'scene' || t === 'character' || t === 'transition' || t === 'act';
  const bold = t === 'scene' || t === 'act';
  return `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>`
    + `<w:next w:val="${next}"/><w:qFormat/><w:pPr>${keep ? '<w:keepNext/>' : ''}${keep ? '<w:keepLines/>' : ''}${t === 'scene'
    ? `<w:tabs><w:tab w:val="right" w:pos="${TEXT_W + 0.4 * IN}"/></w:tabs>`
    : ''}<w:spacing w:before="${m.before * LINE}"/><w:ind w:left="${m.indent * CH}" w:right="${Math.round(right)}"/>${t === 'transition'
    ? '<w:jc w:val="right"/>' : t === 'act' ? '<w:jc w:val="center"/>' : ''}${t === 'act' ? '<w:outlineLvl w:val="0"/>'
    : t === 'scene' ? '<w:outlineLvl w:val="1"/>' : ''}</w:pPr>`
    + `<w:rPr>${bold ? '<w:b/>' : ''}${caps ? '<w:caps/>' : ''}${t === 'act' ? '<w:u w:val="single"/>' : ''}</w:rPr></w:style>`;
}

const stylesXml = (size, line, extra) =>
  `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>`
  + `<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:eastAsia="Courier New" w:cs="Courier New"/><w:sz w:val="${size}"/>`
  + `<w:szCs w:val="${size}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${line}</w:pPr></w:pPrDefault></w:docDefaults>`
  + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl/></w:pPr>`
  + `</w:style>${extra}</w:styles>`;

function pack(body, styles, header = '') {
  const type = (part, kind) => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`;
  const rel = (n, kind, target) => `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="${target}"/>`;
  const RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
  return buildZip([
    { name: '[Content_Types].xml',
      data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>${type('document', 'document.main')}${type(
      'styles', 'styles')}${header ? type('header1', 'header') : ''}</Types>` },
    { name: '_rels/.rels', data: `${HEAD}<Relationships ${RELS}>${rel(1, 'officeDocument', 'word/document.xml')}</Relationships>` },
    { name: 'word/_rels/document.xml.rels', data: `${HEAD}<Relationships ${RELS}>${rel(1, 'styles', 'styles.xml')}${header ? rel(2, 'header', 'header1.xml') : ''}</Relationships>` },
    { name: 'word/styles.xml', data: styles },
    ...(header ? [{ name: 'word/header1.xml', data: header }] : []),
    { name: 'word/document.xml', data: `${HEAD}<w:document ${W} ${R}><w:body>${body}</w:body></w:document>` }
  ]);
}

const pageSetup = (left, inside = '', after = '') =>
  `<w:sectPr>${inside}<w:pgSz w:w="${PAGE.widthIn * IN}" w:h="${PAGE.heightIn * IN}"/>`
  + `<w:pgMar w:top="${PAGE.top * IN}" w:right="${PAGE.right * IN}" w:bottom="${PAGE.bottom * IN}" w:left="${left * IN}" w:header="720" w:footer="720" w:gutter="0"/>${after}</w:sectPr>`;

// ---------------------------------------------------------------------------------------
// Screenplays

// Its own section, so the script's pages count from 1. The contact details are pushed to the
// foot of the page by the space above them, which every word processor understands.
function titlePageXml({ title, author, basedOn, contact, draft }) {
  const width = TEXT_W / CH;
  const parts = [[title.toUpperCase(), 18, '<w:u w:val="single"/>'], ['written by', 2], [author, 1], ...(basedOn ? [[basedOn, 3]] : [])];
  let used = 0;
  let out = parts.map(([text, before, props]) => {
    used += before + wrapCount(text, width);
    return para('TitlePage', run(text, props), `<w:spacing w:before="${before * LINE}"/><w:jc w:val="center"/>`);
  }).join('');
  // The draft shares the last contact line when both fit on it.
  const foot = String(contact || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => ({ l, r: '' }));
  const last = foot[foot.length - 1];
  if (draft && last && last.l.length + draft.length + 2 <= width) last.r = draft;
  else foot.push({ l: '', r: draft || '' });
  const lines = foot.reduce((n, f) => n + (f.l && f.r ? 1 : wrapCount(f.l || f.r, width)), 0);
  const push = Math.max(1, PAGE.lines - used - lines - 1);
  out += foot.map((f, i) => para('TitlePage', `${f.l ? run(f.l) : ''}${f.r ? TAB + run(f.r) : ''}`,
    `<w:tabs><w:tab w:val="right" w:pos="${TEXT_W}"/></w:tabs>${i ? '' : `<w:spacing w:before="${push * LINE}"/>`}${i === foot.length - 1 ? pageSetup(PAGE.left) : ''}`)).join('');
  return out;
}

export function buildScriptDocx({ title, author, basedOn, contact, draft, titlePage = true, sceneNumbers = false }) {
  const seq = scriptSequence(getManuscriptOutline(), S.state.meta.scriptFormat);
  const contd = contdFlags(seq);
  let sceneNo = 0;
  const body = seq.map((b, i) => {
    const t = METRICS[b.t] ? b.t : 'action';
    const upper = t === 'scene' || t === 'character' || t === 'transition' || t === 'act';
    let runs = inlineRuns(b.src ?? b.x).map(r => run(upper ? r.text.toUpperCase() : r.text, `${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}`)).join('');
    if (t === 'paren') runs = run('(') + runs + run(')');
    if (contd[i]) runs += run(" (CONT'D)");
    let props = t === 'act' && i > 0 ? '<w:pageBreakBefore/>' : '';
    if (t === 'scene' && sceneNumbers) {
      const n = run(String(++sceneNo));
      runs = n + TAB + runs + TAB + n;
      props = `<w:ind w:left="0" w:hanging="${0.75 * IN}"/>`;
    }
    return para(STYLE_NAMES[t][0], runs, props);
  }).join('') || para('Action', '');
  const header = `${HEAD}<w:hdr ${W}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r>`
    + `<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r>`
    + `<w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>.</w:t></w:r></w:p></w:hdr>`;
  // titlePg leaves the number off the script's first page.
  const setup = pageSetup(PAGE.left, '<w:headerReference w:type="default" r:id="rId2"/>', '<w:pgNumType w:start="1"/><w:titlePg/>');
  const extra = Object.keys(STYLE_NAMES).map(elementStyle).join('')
    + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="TitlePage"><w:name w:val="Title Page"/><w:basedOn w:val="Normal"/></w:style>';
  const styles = stylesXml(24, `<w:spacing w:before="0" w:after="0" w:line="${LINE}" w:lineRule="exact"/>`, extra);
  return pack((titlePage ? titlePageXml({ title, author, basedOn, contact, draft }) : '') + body + setup, styles, header);
}

// ---------------------------------------------------------------------------------------
// AV scripts

const AV_COLS = [4300, 4120, 940];

export function buildAvDocx({ title, author }) {
  const cell = (i, runs, style = 'AVText') => `<w:tc><w:tcPr><w:tcW w:w="${AV_COLS[i]}" w:type="dxa"/></w:tcPr>${para(style, runs, i === 2 ? '<w:jc w:val="right"/>' : '')}</w:tc>`;
  const row = (cells, props, style) => `<w:tr><w:trPr>${props}</w:trPr>${cells.map((c, i) => cell(i, run(c), style)).join('')}</w:tr>`;
  const table = (rows) => `<w:tbl><w:tblPr><w:tblW w:w="${AV_COLS.reduce((a, b) => a + b)}" w:type="dxa"/><w:tblBorders>`
    + `<w:bottom w:val="dashed" w:sz="4" w:space="0" w:color="999999"/><w:insideH w:val="dashed" w:sz="4" w:space="0" w:color="999999"/>`
    + `</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="100" w:type="dxa"/><w:left w:w="110" w:type="dxa"/>`
    + `<w:bottom w:w="100" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr>`
    + `<w:tblGrid>${AV_COLS.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
  let total = 0;
  const sections = getManuscriptOutline().map(it => {
    if (it.type === 'folder') return para('AVSection', run(it.doc.title));
    const rows = parseAV(it.doc.content);
    if (!rows.length) return '';
    // The column titles repeat on every page, and a shot is never split across two. Without
    // the paragraph after it, Word would join this table to the next.
    return table(row(['VIDEO', 'AUDIO', 'TIME'], '<w:cantSplit/><w:tblHeader/>', 'AVHead') + rows.map(r => {
      const s = avRowSeconds(r); total += s;
      return row([stripLinks(r.v), stripLinks(r.a), formatRuntime(s / 60)], '<w:cantSplit/>');
    }).join('')) + '<w:p/>';
  }).join('');
  const style = (id, name, pPr, rPr) =>
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>`
    + `<w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
  const styles = stylesXml(22, '<w:spacing w:before="0" w:after="0" w:line="264" w:lineRule="auto"/>',
    style('AVTitle', 'AV Title', '<w:keepNext/><w:spacing w:after="80"/>', '<w:b/><w:caps/><w:sz w:val="28"/>')
    + style('AVSection', 'AV Section', '<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/>', '<w:b/><w:caps/><w:sz w:val="24"/>')
    + style('AVHead', 'AV Column Title', '<w:keepNext/>', '<w:b/>') + style('AVText', 'AV Text', '', ''));
  const head = para('AVTitle', run(title)) + para('Normal', run(`${author ? `${author} · ` : ''}runs about ${formatRuntime(total / 60)}`), '<w:spacing w:after="240"/>');
  return pack(head + sections + pageSetup(1), styles);
}
