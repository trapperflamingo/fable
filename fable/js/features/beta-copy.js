// Beta readers — a copy of the manuscript readers can mark up, and their notes coming back.
//
// "Make a reader copy" writes one HTML file that opens in any browser, phone or computer,
// with nothing to install. The reader selects words and adds a note, or leaves a note on a
// whole scene. Notes are kept in that browser as they go, so closing the file loses
// nothing, and "Send notes" saves them as one small .json file to email back.
//
// "Import reader notes" reads that file and turns each note into an ordinary margin
// comment on the right scene, pinned to the exact passage where the passage is still in
// the text (the same matching Read Through uses, italics and all). Importing the same file
// twice adds nothing the second time, and the whole import can be undone.
import { renderInspector } from '../core/calls.js';
import { craftOf } from '../core/craft.js';
import { $, downloadBlob, toast } from '../core/dom.js';
import { S, getDoc, getManuscriptOutline, markDoc } from '../core/state.js';
import { UndoStack } from '../core/undo.js';
import { esc, fileSafe, uid, verseBlocks } from '../core/utils.js';
import { emphasisHtml, stripLinks } from '../core/inline-format.js';
import { locateInContent } from '../ui/rt-comment.js';
import { parseAV, parseFountain } from '../core/screenplay.js';
import { SCRIPT_CSS, scriptElementsHtml } from './script-export.js';
import { closeModal, openModal } from '../ui/modal.js';

export const NOTES_FORMAT = 'fable-beta-notes';
const MAX_QUOTE = 1000, MAX_NOTE = 8000, MAX_NOTES = 5000;

// ---------------------------------------------------------------------------------------
// The reader's copy

// The manuscript as the reader sees it: the same text Read Through shows. Every paragraph
// is a <p class="t">; verse keeps its line breaks as <br> plus a newline, so a selection
// across lines reads with the line break the scene's text has.
function manuscriptHtml() {
  const c = craftOf(S.state.meta.projectType);
  return getManuscriptOutline().map(it => {
    const d = it.doc;
    if (it.type === 'folder') return `<h2 class="chapter">${esc(d.title)}</h2>`;
    const text = stripLinks(d.content);
    let body;
    if (!text.trim()) body = '';
    else if (c.script && S.state.meta.scriptFormat === 'av')
      body = parseAV(d.content).map(r => `<p class="t av-row"><span>${esc(stripLinks(r.v))}</span><span>${esc(stripLinks(r.a))}</span></p>`).join('');
    else if (c.script) body = `<div class="script">${scriptElementsHtml(parseFountain(d.content), { pClass: 't ' })}</div>`;
    else if (c.reflow) body = text.split(/\n\n+/).map(p => p.trim()).filter(Boolean).map(p => `<p class="t">${emphasisHtml(p, esc)}</p>`).join('');
    else body = verseBlocks(text).map(lines => `<p class="t verse">${lines.map(l => emphasisHtml(l, esc)).join('<br>\n')}</p>`).join('');
    if (!body) return '';
    return `<section class="scene" data-doc="${esc(d.id)}"><div class="scene-head">
      <h3>${esc(d.title)}</h3><button type="button" class="whole"
      data-whole>Note on this ${esc(c.docNoun.toLowerCase())}</button></div>${body}</section>`;
  }).join('\n');
}

export function buildReaderCopy(message = '') {
  const m = S.state.meta, c = craftOf(m.projectType);
  const cfg = { copy: uid('copy'), project: { id: m.id || '', title: m.title || c.work }, author: m.author || '', noun: c.docNoun.toLowerCase() };
  // JSON inside a <script> tag: "<" escaped so no text can close the tag early.
  const cfgJson = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<!-- Made with Fable. The writing belongs to its author. Fable's code in this file may be shared freely with it. -->
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(cfg.project.title)} — reader copy</title>
<style>${READER_CSS}${SCRIPT_CSS}</style></head>
<body>
<header class="top"><div class="in">
  <div class="name">${esc(cfg.project.title)}${m.author ? ` <span>by ${esc(m.author)}</span>` : ''}</div>
  <button type="button" id="theme" aria-label="Switch light or dark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round"
    aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
</div></header>
<main>
  <div class="intro">
    <h1>${esc(cfg.project.title)}</h1>
    ${m.author ? `<div class="by">by ${esc(m.author)}</div>` : ''}
    ${message.trim() ? `<blockquote class="msg">${esc(message.trim()).replace(/\n/g, '<br>')}</blockquote>` : ''}
    <div class="how"><strong>Leaving notes.</strong> Select any words and choose <b>Add note</b>. For thoughts on a whole ${esc(cfg.noun)},
      use the button beside its title. Your notes are kept in this browser as you go. When you’re done, choose <b>Send notes</b> and email
      the file it saves${m.author ? ` to ${esc(m.author)}` : ''}.</div>
  </div>
  <article id="book">${manuscriptHtml() || '<p class="t">There is nothing in this copy yet.</p>'}</article>
</main>
<button type="button" id="add" class="add" hidden>Add note</button>
<div class="bar"><button type="button" id="open-notes">Your notes <span id="count">0</span></button><button type="button" id="send" class="primary">Send notes</button></div>
<div id="warn" class="warn" hidden>This browser won’t keep notes after the page closes. Send them before you close it.</div>
<div id="sheet" class="sheet" hidden role="dialog" aria-modal="true" aria-labelledby="sheet-h"><div class="card"></div></div>
<script type="application/json" id="fable-cfg">${cfgJson}</script>
<script>${READER_JS}</script>
</body></html>`;
}

export function openBetaReadersModal() {
  const m = S.state.meta;
  openModal(`<div class="modal-head"><strong>Beta Readers</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-3">
      <div class="card bg-0 p-3 flex flex-col gap-2">
        <div class="font-semibold">Make a reader copy</div>
        <div class="muted fs-sm">One file with all your ${craftOf(S.state.meta.projectType).docPlural.toLowerCase()} that opens in any
          browser. Readers select words to leave notes, then send you their notes as a small file.</div>
        <label class="fs-sm muted" for="bt-msg">A note for your readers (optional)</label>
        <textarea id="bt-msg" class="textarea" rows="3" placeholder="Thanks for reading! I’d love to know where you got bored or confused."></textarea>
        <div><button id="bt-make" class="btn btn-cyan">Download reader copy</button></div>
      </div>
      <div class="card bg-0 p-3 flex flex-col gap-2">
        <div class="font-semibold">Import reader notes</div>
        <div class="muted fs-sm">Choose the notes file a reader sent back. Each note becomes a margin comment on
          its ${esc(craftOf(m.projectType).docNoun.toLowerCase())}, marked with the reader’s name.</div>
        <div><button id="bt-import" class="btn btn-surface">Choose notes file…</button></div>
      </div>
    </div>`, { sheet: true });
  $('bt-make').onclick = () => {
    const html = buildReaderCopy($('bt-msg').value);
    downloadBlob(new Blob([html], { type: 'text/html' }), `${fileSafe(m.title, craftOf(m.projectType).work)} - reader copy.html`);
    toast('Reader copy saved. Send it to your readers.');
  };
  $('bt-import').onclick = () => pickNotesFile();
}

// ---------------------------------------------------------------------------------------
// Bringing notes back

export function pickNotesFile() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast('That file is too large to be a notes file.'); return; }
    reviewNotes(await f.text());
  };
  input.click();
}

// Checks a notes file and returns its notes cleaned, or an error to show.
export function parseNotes(text) {
  let d;
  try { d = JSON.parse(text); } catch { return { error: 'That file isn’t a reader notes file.' }; }
  if (!d || d.format !== NOTES_FORMAT || !Array.isArray(d.notes)) return { error: 'That file isn’t a reader notes file.' };
  if (d.version > 1) return { error: 'These notes come from a newer version of Fable.' };
  const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
  const notes = d.notes.slice(0, MAX_NOTES).map(n => n && typeof n === 'object' ? {
    id: str(n.id, 80), doc: str(n.doc, 120), quote: str(n.quote, MAX_QUOTE).trim(), note: str(n.note, MAX_NOTE).trim(),
    whole: n.whole === true, at: str(n.at, 40)
  } : null).filter(n => n && n.id && n.doc && n.note);
  return { reader: str(d.reader, 80).trim() || 'A reader', project: d.project && typeof d.project === 'object' ? { id: str(d.project.id, 120), title: str(d.project.title, 200) } : null, notes };
}

// Works out where each note goes, without changing anything.
export function planNotes(parsed) {
  const verse = !craftOf(S.state.meta.projectType).reflow;
  const out = { add: [], dup: 0, missing: 0, unpinned: 0 };
  for (const n of parsed.notes) {
    const doc = getDoc(n.doc);
    if (!doc || doc.deleted) { out.missing++; continue; }
    if ((doc.comments || []).some(c => c.betaId === n.id)) { out.dup++; continue; }
    const whole = n.whole || !n.quote || n.quote === doc.title;
    const found = whole ? null : locateInContent(doc.content, n.quote, verse);
    if (!whole && !found) out.unpinned++;
    out.add.push({
      docId: doc.id,
      comment: {
        id: uid('c'), quote: whole ? doc.title : (found?.quote || n.quote), note: n.note,
        createdAt: /^\d{4}-\d\d-\d\dT/.test(n.at) ? n.at : new Date().toISOString(), resolved: false,
        by: parsed.reader, betaId: n.id, ...(found ? { at: found.start } : {})
      }
    });
  }
  return out;
}

export function applyPlan(plan, reader) {
  const added = plan.add.map(a => ({ docId: a.docId, comment: a.comment }));
  const put = () => added.forEach(a => { const d = getDoc(a.docId); if (!d) return; d.comments = d.comments || []; d.comments.unshift({ ...a.comment }); markDoc(d.id); });
  const take = () => added.forEach(a => { const d = getDoc(a.docId); if (!d) return; d.comments = (d.comments || []).filter(c => c.id !== a.comment.id); markDoc(d.id); });
  put();
  UndoStack.push({ label: `import notes from ${reader}`, undo: take, redo: put });
  renderInspector();
}

function reviewNotes(text) {
  const parsed = parseNotes(text);
  if (parsed.error) { toast(parsed.error); return; }
  const plan = planNotes(parsed);
  const scenes = new Set(plan.add.map(a => a.docId)).size;
  const other = parsed.project && parsed.project.id && S.state.meta.id && parsed.project.id !== S.state.meta.id;
  const noun = craftOf(S.state.meta.projectType);
  const lines = [];
  if (plan.add.length) lines.push(`${plan.add.length} new ${plan.add.length === 1 ? 'note' : 'notes'} on ${scenes} ${scenes === 1 ? noun.docNoun.toLowerCase() : noun.docPlural.toLowerCase()}.`);
  if (plan.unpinned) lines.push(
    `${plan.unpinned} quote ${plan.unpinned === 1 ? 'passage has' : 'passages have'} changed since the copy was made; ${plan.unpinned === 1
    ? 'it' : 'they'} will be added without a link to the exact spot.`);
  if (plan.dup) lines.push(`${plan.dup} ${plan.dup === 1 ? 'note was' : 'notes were'} imported before and will be skipped.`);
  if (plan.missing) lines.push(`${plan.missing} ${plan.missing === 1 ? 'note is' : 'notes are'} for ${noun.docPlural.toLowerCase()} that are no longer in this project and will be skipped.`);
  openModal(`<div class="modal-head"><strong>Notes from ${esc(parsed.reader)}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
    <div class="modal-body flex flex-col gap-2">
      ${other ? `<div class="card bg-0 p-2 gold fs-sm">These notes were made on a copy of “${esc(parsed.project.title)}”, not this project.
        Only notes on ${esc(noun.docPlural.toLowerCase())} this project shares will be added.</div>` : ''}
      ${lines.map(l => `<div class="fs-base">${esc(l)}</div>`).join('') || '<div class="muted">There are no notes in this file.</div>'}
    </div>
    <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button>${plan.add.length
      ? `<button id="bt-apply" class="btn btn-cyan">Add ${plan.add.length === 1 ? 'Comment' : `${plan.add.length} Comments`}</button>`
      : ''}</div>`, { sheet: true });
  const go = $('bt-apply');
  if (go) go.onclick = () => {
    applyPlan(plan, parsed.reader);
    closeModal();
    toast(`Added ${plan.add.length} ${plan.add.length === 1 ? 'comment' : 'comments'} from ${parsed.reader}`, 'Undo', () => UndoStack.undo());
  };
}

// ---------------------------------------------------------------------------------------
// The reader page's own style and script. Self-contained: the copy must work from a file,
// offline, with no access to the app.

const READER_CSS = `
:root{--bg:#fbf8f2;--ink:#1d1a24;--soft:#6b6578;--line:#e4ddd0;--card:#fff;--accent:#c2185b;--accent2:#00838f;--mark:#ffe08a;--mark-on:#1d1a24}
:root.dark{--bg:#15121c;--ink:#ece8f4;--soft:#a39cb3;--line:#2e2838;--card:#1e1a27;--accent:#ff4d9d;--accent2:#3be8f0;--mark:#5b4a12;--mark-on:#fff4cf}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:19px/1.7 Georgia,'Iowan Old Style',serif;padding-bottom:96px}
button{font:inherit;color:inherit;cursor:pointer}
.top{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);font:600 15px/1.2 system-ui,-apple-system,sans-serif;padding-top:env(safe-area-inset-top)}
.top .in{max-width:40em;margin:0 auto;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.top .name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.top .name span{color:var(--soft);font-weight:400}
#theme{background:none;border:1px solid var(--line);border-radius:10px;min-width:44px;min-height:40px;display:grid;place-items:center}
main{max-width:36em;margin:0 auto;padding:24px 20px}
.intro{margin-bottom:28px}h1{font-size:2em;line-height:1.2;margin:.6em 0 .1em}.by{color:var(--soft);font-style:italic}
.msg{margin:18px 0;padding:12px 16px;border-left:3px solid var(--accent2);background:var(--card);border-radius:0 10px 10px 0}
.how{font:15px/1.55 system-ui,-apple-system,sans-serif;color:var(--soft);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:18px}
.how strong{color:var(--ink)}
h2.chapter{text-align:center;font-size:1.4em;margin:2.2em 0 .6em}
.scene{margin:1.6em 0}.scene-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
.scene-head h3{font-size:1.1em;margin:0}
.whole{font:13px system-ui,-apple-system,sans-serif;background:none;border:1px solid var(--line);border-radius:999px;padding:6px 12px;color:var(--soft);min-height:36px}
.whole:hover{color:var(--accent);border-color:var(--accent)}
p.t{margin:0 0 1em}p.verse{margin:0 0 1.2em}
mark.n{background:var(--mark);color:var(--mark-on);border-radius:2px;cursor:pointer}
.add{position:fixed;z-index:20;font:600 15px system-ui,-apple-system,sans-serif;background:var(--accent);color:#fff;border:0;
  border-radius:999px;padding:10px 18px;min-height:44px;box-shadow:0 6px 20px rgba(0,0,0,.25)}
.bar{position:fixed;left:0;right:0;bottom:0;z-index:10;display:flex;gap:10px;justify-content:center;
  padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line);
  font:15px system-ui,-apple-system,sans-serif}
.bar button{min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--card);padding:0 16px}
.bar .primary,.card .primary{background:var(--accent2);color:#06181a;border-color:transparent;font-weight:600}
#count{display:inline-block;min-width:1.6em;padding:0 6px;border-radius:999px;background:var(--line);text-align:center;margin-left:4px}
.warn{position:fixed;left:12px;right:12px;bottom:76px;z-index:11;font:14px system-ui,sans-serif;background:#7a1f3d;color:#fff;border-radius:10px;padding:10px 14px;text-align:center}
.sheet{position:fixed;inset:0;z-index:30;background:rgba(10,8,14,.55);display:flex;align-items:flex-end;justify-content:center}
.sheet[hidden]{display:none}
.card{background:var(--card);color:var(--ink);width:100%;max-width:560px;max-height:88vh;overflow:auto;border-radius:16px 16px 0 0;
  padding:18px 18px calc(18px + env(safe-area-inset-bottom));font:16px/1.5 system-ui,-apple-system,sans-serif}
@media (min-width:640px){.sheet{align-items:center}.card{border-radius:16px}}
.card h2{font-size:18px;margin:0 0 10px}
  .card .q{font-family:Georgia,serif;font-style:italic;color:var(--soft);border-left:3px solid var(--mark);padding-left:10px;
  margin:0 0 12px;max-height:8em;overflow:auto}
.card label{display:block;font-size:14px;color:var(--soft);margin:8px 0 4px}
.card textarea,.card input{width:100%;font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px}
.card .row{display:flex;gap:10px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}
.card .row button{min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--bg);padding:0 16px}
.card .row .del{margin-right:auto;color:var(--accent);border-color:transparent;background:none}
.list{display:flex;flex-direction:column;gap:10px;margin:12px 0}
.item{border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.item .s{font-size:13px;color:var(--soft)}
  .item .iq{font-family:Georgia,serif;font-style:italic;color:var(--soft);margin:4px 0;overflow:hidden;text-overflow:ellipsis;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.item .acts{display:flex;gap:14px;margin-top:6px;font-size:14px}.item .acts button{background:none;border:0;padding:6px 0;color:var(--accent2)}
.item .acts .del{color:var(--accent)}
.empty{color:var(--soft)}
@media print{.top,.bar,.add,.how,.whole{display:none}body{padding:0}}
.script{font-family:'Courier Prime','Courier New',Courier,monospace;font-size:15px;line-height:1.5;overflow-x:auto}.script p.t{margin:0}
.script .sc-character{margin-left:min(2.2in,28%)}.script .sc-paren{margin-left:min(1.6in,18%)}.script .sc-dialogue{margin-left:min(1in,10%)}.script .sc-transition{margin-left:auto}
.script .sc-scene,.script .sc-action,.script .sc-character,.script .sc-paren,.script .sc-dialogue,.script .sc-transition{width:auto;max-width:60ch}
.av-row{display:grid;grid-template-columns:1fr 1fr;gap:16px;font-family:'Courier Prime','Courier New',monospace;font-size:15px;border-bottom:1px dashed var(--line);padding-bottom:8px}

`;

const READER_JS = String.raw`(function(){
'use strict';
var cfg = JSON.parse(document.getElementById('fable-cfg').textContent);
var KEY = 'fable-beta-' + cfg.copy;
var store = null;
try { localStorage.setItem(KEY + '-t', '1'); localStorage.removeItem(KEY + '-t'); store = localStorage; } catch (e) {}
var data = { reader: '', notes: [] };
try { var saved = store && store.getItem(KEY); if (saved) { var d = JSON.parse(saved); if (d && Array.isArray(d.notes)) data = d; } } catch (e) {}
if (!store) document.getElementById('warn').hidden = false;
try { if (store && store.getItem('fable-beta-theme') === 'dark') document.documentElement.classList.add('dark'); } catch (e) {}

var $ = function (id) { return document.getElementById(id); };
var addBtn = $('add'), sheet = $('sheet'), card = sheet.querySelector('.card');
var paras = Array.prototype.slice.call(document.querySelectorAll('#book p.t'));
var pending = null, lastFocus = null;

function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function uid() { return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
function persist() { if (store) { try { store.setItem(KEY, JSON.stringify(data)); } catch (e) { $('warn').hidden = false; } } }
function sceneOf(el) { var s = el.closest('.scene'); return s ? s.getAttribute('data-doc') : ''; }
function sceneTitle(doc) { var s = document.querySelector('.scene[data-doc="' + (window.CSS && CSS.escape ? CSS.escape(doc) : doc) + '"] h3'); return s ? s.textContent : ''; }

// Highlights: each note keeps its paragraph and where its words start, so they can be
// marked again when the page is opened later.
function textNodes(p) { var w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), out = [], n; while ((n = w.nextNode())) out.push(n); return out; }
function mark(p, start, end, id) {
  var pos = 0;
  textNodes(p).forEach(function (node) {
    var a = pos, b = pos + node.data.length; pos = b;
    var s = Math.max(start, a), e = Math.min(end, b);
    if (e <= s) return;
    var r = document.createRange(); r.setStart(node, s - a); r.setEnd(node, e - a);
    var m = document.createElement('mark'); m.className = 'n'; m.setAttribute('data-n', id); m.tabIndex = 0;
    try { r.surroundContents(m); } catch (err) {}
  });
}
function clearMarks() {
  Array.prototype.slice.call(document.querySelectorAll('mark.n')).forEach(function (m) {
    var parent = m.parentNode; while (m.firstChild) parent.insertBefore(m.firstChild, m); parent.removeChild(m); parent.normalize();
  });
}
function drawMarks() {
  clearMarks();
  data.notes.forEach(function (n) {
    if (n.whole || n.p == null) return;
    var p = paras[n.p]; if (!p) return;
    var text = p.textContent, start = n.start;
    var want = n.quote.replace(/\s+/g, ' ');
    var got = text.substr(start, n.len).replace(/\s+/g, ' ').trim();
    if (got !== want) { start = text.replace(/\s+/g, ' ').indexOf(want); if (start < 0) return; }
    mark(p, start, start + n.len, n.id);
  });
  $('count').textContent = data.notes.length;
}

// Selecting words shows the Add note button beside them.
function offsetIn(p, node, off) { var r = document.createRange(); r.setStart(p, 0); r.setEnd(node, off); return r.toString().length; }
function readSelection() {
  var sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  var r = sel.getRangeAt(0), p = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode).closest('p.t');
  if (!p || paras.indexOf(p) < 0) return null;
  // A selection that runs on into later paragraphs keeps only its first paragraph.
  var endNode = r.endContainer, endOff = r.endOffset;
  if (!p.contains(endNode)) { endNode = p; endOff = p.childNodes.length; }
  var start = offsetIn(p, r.startContainer, r.startOffset), end = offsetIn(p, endNode, endOff);
  var raw = p.textContent.slice(start, end);
  var lead = raw.length - raw.replace(/^\s+/, '').length, trail = raw.length - raw.replace(/\s+$/, '').length;
  start += lead; end -= trail;
  if (end - start < 2) return null;
  return { p: paras.indexOf(p), start: start, len: end - start, quote: p.textContent.slice(start, end).slice(0, 1000), doc: sceneOf(p), rect: r.getBoundingClientRect() };
}
var selTimer = null;
function onSelection() {
  clearTimeout(selTimer);
  selTimer = setTimeout(function () {
    if (!sheet.hidden) return;
    pending = readSelection();
    if (!pending) { addBtn.hidden = true; return; }
    addBtn.hidden = false;
    var r = pending.rect, bw = addBtn.offsetWidth || 120, bh = 44, vh = window.innerHeight;
    // Below the words, where the phone's own copy menu (which sits above) won't cover it.
    var top = r.bottom + 10; if (top + bh > vh - 80) top = Math.max(60, r.top - bh - 10);
    addBtn.style.top = top + 'px';
    addBtn.style.left = Math.max(10, Math.min(window.innerWidth - bw - 10, r.left + r.width / 2 - bw / 2)) + 'px';
  }, 160);
}
document.addEventListener('selectionchange', onSelection);
window.addEventListener('scroll', function () { if (!addBtn.hidden) onSelection(); }, { passive: true });
addBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
addBtn.addEventListener('click', function () { if (pending) editNote({ id: '', doc: pending.doc, quote: pending.quote, p: pending.p, start: pending.start, len: pending.len, note: '' }); });

document.getElementById('book').addEventListener('click', function (e) {
  var w = e.target.closest('[data-whole]');
  if (w) { var doc = sceneOf(w); editNote({ id: '', doc: doc, quote: sceneTitle(doc), whole: true, note: '' }); return; }
  var m = e.target.closest('mark.n');
  if (m && window.getSelection().isCollapsed) { var n = find(m.getAttribute('data-n')); if (n) editNote(n); }
});
document.getElementById('book').addEventListener('keydown', function (e) {
  var m = e.target.closest && e.target.closest('mark.n');
  if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); var n = find(m.getAttribute('data-n')); if (n) editNote(n); }
});
function find(id) { for (var i = 0; i < data.notes.length; i++) if (data.notes[i].id === id) return data.notes[i]; return null; }

// The sheet: one note, or the list of all of them.
function openSheet(html, focusSel) {
  lastFocus = document.activeElement;
  card.innerHTML = html; sheet.hidden = false; addBtn.hidden = true;
  var f = focusSel && card.querySelector(focusSel); if (f) f.focus();
}
function closeSheet() { sheet.hidden = true; card.innerHTML = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeSheet(); } });

function editNote(n) {
  var isNew = !n.id;
  openSheet('<h2 id="sheet-h">' + (n.whole ? 'Note on “' + esc(sceneTitle(n.doc)) + '”' : (isNew ? 'Add note' : 'Your note')) + '</h2>' +
    (n.whole ? '' : '<div class="q">“' + esc(n.quote.length > 400 ? n.quote.slice(0, 400) + '…' : n.quote) + '”</div>') +
    (data.reader ? '' : '<label for="rn">Your name, so the author knows who wrote this</label><input id="rn" autocomplete="name">') +
    '<label for="nt">Note</label><textarea id="nt" rows="5" placeholder="What did you think here?">' + esc(n.note) + '</textarea>' +
    '<div class="row">' + (isNew ? '' : '<button type="button" class="del" id="nd">Delete</button>') +
    '<button type="button" id="nc">Cancel</button><button type="button" class="primary" id="ns">Save note</button></div>', '#nt');
  $('nc').onclick = closeSheet;
  if ($('nd')) $('nd').onclick = function () { if (confirm('Delete this note?')) { data.notes = data.notes.filter(function (x) { return x.id !== n.id; }); persist(); drawMarks(); closeSheet(); } };
  $('ns').onclick = function () {
    var text = $('nt').value.trim();
    if (!text) { $('nt').focus(); return; }
    if ($('rn')) { var name = $('rn').value.trim(); if (name) data.reader = name.slice(0, 80); }
    if (isNew) { n.id = uid(); n.at = new Date().toISOString(); n.note = text; data.notes.push(n); }
    else { n.note = text; }
    persist(); window.getSelection().removeAllRanges(); drawMarks(); closeSheet();
  };
}

function order(a, b) {
  var pa = a.whole ? -1 : (a.p == null ? 1e9 : a.p), pb = b.whole ? -1 : (b.p == null ? 1e9 : b.p);
  var sa = Array.prototype.indexOf.call(document.querySelectorAll('.scene'), document.querySelector('.scene[data-doc="' + a.doc + '"]'));
  var sb = Array.prototype.indexOf.call(document.querySelectorAll('.scene'), document.querySelector('.scene[data-doc="' + b.doc + '"]'));
  return sa - sb || pa - pb || (a.start || 0) - (b.start || 0);
}
function showList() {
  var notes = data.notes.slice().sort(order);
  openSheet('<h2 id="sheet-h">Your notes</h2>' +
    '<label for="rn2">Your name</label><input id="rn2" autocomplete="name" value="' + esc(data.reader) + '">' +
    '<div class="list">' + (notes.length ? notes.map(function (n) {
      return '<div class="item"><div class="s">' + esc(sceneTitle(n.doc)) + (n.whole ? ' · whole ' + esc(cfg.noun) : '') + '</div>' +
        (n.whole ? '' : '<div class="iq">“' + esc(n.quote) + '”</div>') + '<div>' + esc(n.note) + '</div>' +
        '<div class="acts">' + (n.whole ? '' : '<button type="button" data-go="' + n.id + '">Show in text</button>') +
        '<button type="button" data-ed="' + n.id + '">Edit</button><button type="button" class="del" data-del="' + n.id + '">Delete</button></div></div>';
    }).join('') : '<div class="empty">No notes yet. Select some words in the text to add one.</div>') + '</div>' +
    '<div class="row"><button type="button" id="lc">Close</button>' + (notes.length ? '<button type="button" class="primary" id="ls">Send notes</button>' : '') + '</div>', null);
  $('rn2').onchange = function () { data.reader = this.value.trim().slice(0, 80); persist(); };
  $('lc').onclick = closeSheet;
  if ($('ls')) $('ls').onclick = function () { data.reader = $('rn2').value.trim().slice(0, 80); persist(); send(); };
  card.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () {
    var id = b.getAttribute('data-go'); closeSheet();
    var m = document.querySelector('mark.n[data-n="' + id + '"]'); if (m) { m.scrollIntoView({ block: 'center' }); m.focus(); }
  }; });
  card.querySelectorAll('[data-ed]').forEach(function (b) { b.onclick = function () { var n = find(b.getAttribute('data-ed')); if (n) editNote(n); }; });
  card.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () {
    if (!confirm('Delete this note?')) return;
    data.notes = data.notes.filter(function (x) { return x.id !== b.getAttribute('data-del'); }); persist(); drawMarks(); showList();
  }; });
}

function send() {
  if (!data.notes.length) { showList(); return; }
  if (!data.reader) {
    openSheet('<h2 id="sheet-h">Your name</h2><label for="rn3">So the author knows whose notes these are</label><input id="rn3" autocomplete="name">' +
      '<div class="row"><button type="button" id="sc">Cancel</button><button type="button" class="primary" id="so">Save notes file</button></div>', '#rn3');
    $('sc').onclick = closeSheet;
    $('so').onclick = function () { var v = $('rn3').value.trim(); if (!v) { $('rn3').focus(); return; } data.reader = v.slice(0, 80); persist(); closeSheet(); send(); };
    return;
  }
  var out = { format: 'fable-beta-notes', version: 1, copy: cfg.copy, project: cfg.project, reader: data.reader, exportedAt: new Date().toISOString(),
    notes: data.notes.map(function (n) { return { id: n.id, doc: n.doc, quote: n.quote, note: n.note, whole: !!n.whole, at: n.at }; }) };
  var safe = function (s) { return String(s).replace(/[\\/:*?"<>|#&'\x60]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); };
  var name = safe(cfg.project.title || 'Manuscript') + ' - notes from ' + safe(data.reader) + '.json';
  var blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  var file = null; try { file = new File([blob], name, { type: 'application/json' }); } catch (e) {}
  // Phones can hand the file straight to Mail or Messages; elsewhere it's saved.
  if (file && navigator.canShare && navigator.canShare({ files: [file] }) && window.matchMedia('(pointer: coarse)').matches) {
    navigator.share({ files: [file], title: name }).catch(function () { save(blob, name); });
  } else save(blob, name);
}
function save(blob, name) {
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  openSheet('<h2 id="sheet-h">Notes saved</h2><p>Your notes are in <b>' + esc(name) + '</b>, in your downloads. Email that file' + (cfg.author ? ' to ' + esc(cfg.author) : ' to the author') + '. ' +
    'You can keep adding notes and send again later; nothing is counted twice.</p>' +
    '<div class="row"><button type="button" class="primary" id="ok">Done</button></div>', '#ok');
  $('ok').onclick = closeSheet;
}

$('open-notes').onclick = showList;
$('send').onclick = send;
$('theme').onclick = function () {
  var dark = document.documentElement.classList.toggle('dark');
  try { store && store.setItem('fable-beta-theme', dark ? 'dark' : 'light'); } catch (e) {}
};
drawMarks();
})();`;
