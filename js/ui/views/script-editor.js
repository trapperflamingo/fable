// The screenplay editor: the script laid out on the page while you type.
//
// Each line is an element (scene heading, action, character, parenthetical, dialogue,
// transition) at its real indent and width, in Courier 12 at ten characters an inch, on
// page sheets with page breaks where js/core/screenplay.js puts them. The same layout rules
// drive the page count, the screen time and the PDF, so all three always agree.
//
// Typing goes straight to the browser inside one element, which keeps spelling, dictation
// and the phone keyboard's own behaviour intact. Moving between elements is Fable's:
//   Enter      next element in the usual order (character → dialogue → character …),
//              or on an empty element, back to action;
//   Tab        change the element: action → character → transition → scene heading;
//              dialogue ↔ parenthetical (Shift+Tab goes the other way);
//   Backspace  at the start of an element joins it to the one above.
// Typing "int." or "ext." turns a line into a scene heading. Character names, locations,
// times of day and transitions are offered as you type them.
//
// What's saved is Fountain text (see screenplay.js), so the rest of Fable reads a script
// like any other text. Undo here is the editor's own, element-aware history.
import { $, announce, toast } from '../../core/dom.js';
import { bindStarter, starterHtml } from '../starter.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { ELEMENT_LABELS, FORMATS, METRICS, PAGE, contdFlags, formatOf, paginate, parseFountain, toFountain } from '../../core/screenplay.js';
import { S, markDoc, markMeta, recordWordDelta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { scriptTotalsNow } from '../script-stats.js';
import { updateInPlaceMetrics } from '../tome.js';

const NEXT = { scene: 'action', action: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'character', transition: 'scene' };
const EMPTY_ENTER = { scene: 'action', character: 'action', dialogue: 'action', paren: 'dialogue', transition: 'action' };
const TAB = { action: 'character', character: 'transition', transition: 'scene', scene: 'action', dialogue: 'paren', paren: 'dialogue' };
const SHIFT_TAB = { action: 'scene', scene: 'transition', transition: 'character', character: 'action', dialogue: 'paren', paren: 'dialogue' };
const PLACEHOLDER = { scene: 'INT. LOCATION - DAY', action: 'Action', character: 'CHARACTER', paren: 'beat', dialogue: 'Dialogue', transition: 'CUT TO:' };
const TIMES = ['DAY', 'NIGHT', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'MORNING', 'AFTERNOON', 'EVENING', 'DUSK', 'DAWN', 'SAME'];
const TRANSITIONS = ['CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'DISSOLVE TO:', 'JUMP CUT TO:', 'INTERCUT WITH:', 'FADE OUT.', 'FADE TO BLACK.'];
const EXTENSIONS = ['V.O.', 'O.S.', 'O.C.', "CONT'D"];
const SCENE_START = /^(int|ext|est|i\/e|int\.?\/ext)[.\s]/i;
const GAP_IN = 0.4; // space between page sheets, in inches

export const isScriptDoc = (doc) => !!doc && doc.category === 'manuscript' && doc.type !== 'folder';

export function scriptToolbarHtml() {
  const s = S.state.meta.settings, fmt = formatOf(S.state.meta.scriptFormat);
  const els = fmt.id === 'av' ? [] : Object.keys(ELEMENT_LABELS);
  return `<div class="editor-toolbar sp-toolbar">
      <div class="flex items-center gap-1 sp-els" role="toolbar" aria-label="Script element">
        ${els.map(t => `<button class="btn btn-surface sp-el-btn" data-el="${t}" aria-pressed="false" title="${ELEMENT_LABELS[t]}">${ELEMENT_LABELS[t]}</button>`).join('')}
      </div>
      <div class="flex items-center gap-1">
        <label class="sr-only" for="sp-format">Format</label>
        <select id="sp-format" class="select sp-format">${Object.values(FORMATS).map(f => `<option value="${f.id}" ${f.id === fmt.id ? 'selected' : ''}>${esc(f.short)}</option>`).join('')}</select>
        <button id="sp-paper" class="btn btn-surface" aria-pressed="${s.scriptPaper ? 'true' : 'false'}" title="Switch between white paper and dark pages">${s.scriptPaper ? 'Paper' : 'Dark'}</button>
      </div>
    </div>`;
}

export function wireScriptToolbar() {
  $('sp-paper').onclick = () => {
    S.state.meta.settings.scriptPaper = !S.state.meta.settings.scriptPaper;
    markMeta();
    const on = S.state.meta.settings.scriptPaper;
    $('sp-paper').setAttribute('aria-pressed', String(on)); $('sp-paper').textContent = on ? 'Paper' : 'Dark';
    document.querySelector('.sp-wrap')?.classList.toggle('paper', on);
  };
  $('sp-format').onchange = async (e) => {
    const was = S.state.meta.scriptFormat, to = e.target.value;
    const { setScriptFormat } = await import('../script-stats.js');
    setScriptFormat(to);
    if ((was === 'av') !== (to === 'av')) toast(to === 'av' ? 'Now a two-column AV script. Each scene’s lines become rows you can sort into video and audio.' : 'Now a screenplay. AV rows read as action lines.');
  };
}

// ---------------------------------------------------------------------------------------

export function mountScriptEditor(host, doc) {
  const paper = !!S.state.meta.settings.scriptPaper;
  host.innerHTML = `<div class="sp-wrap${paper ? ' paper' : ''}">
      <div class="sp-stage">
        <div id="script-page" class="sp-page" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Script for ${esc(doc.title)}" autocapitalize="sentences"></div>
        <div class="sp-overlay" aria-hidden="true"></div>
        ${starterHtml(doc, true)}
        <ul class="sp-ac hidden" role="listbox" aria-label="Suggestions"></ul>
      </div>
    </div>`;
  const wrap = host.firstElementChild, stage = wrap.firstElementChild;
  const page = $('script-page'), overlay = stage.querySelector('.sp-overlay'), ac = stage.querySelector('.sp-ac');
  const ed = new ScriptEditor(doc, wrap, stage, page, overlay, ac);
  bindStarter(host);
  S.scriptEd = ed;
  ed.load(doc.content);
  return ed;
}

class ScriptEditor {
  constructor(doc, wrap, stage, page, overlay, ac) {
    Object.assign(this, { doc, wrap, stage, page, overlay, ac });
    this.hist = []; this.fut = []; this.lastPush = 0; this.lastKind = '';
    this.acItems = []; this.acAt = 0;
    this.layoutRaf = 0;
    this.bind();
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this.size()); this.ro.observe(wrap); }
    this.size();
  }

  // ---- model <-> DOM
  load(text) {
    const blocks = parseFountain(text);
    if (!blocks.length) blocks.push({ t: 'scene', x: '' });
    this.render(blocks);
    this.layout();
  }
  elHtml(b) { return `<div class="el el-${b.t}" data-t="${b.t}">${b.x ? esc(b.x) : '<br>'}</div>`; }
  render(blocks) { this.page.innerHTML = blocks.map(b => this.elHtml(b)).join(''); this.decorate(); }
  els() { return [...this.page.children]; }
  textOf(el) { return (el.textContent || '').replace(/\u200b/g, ''); }
  blocks() { return this.els().map(el => ({ t: el.dataset.t || 'action', x: this.textOf(el) })); }

  // The browser can leave stray nodes (a pasted span, a merged line); fold them back into
  // plain elements, keeping the caret where it was.
  normalize() {
    const sel = this.caret();
    let changed = false;
    [...this.page.childNodes].forEach(n => {
      if (n.nodeType === 1 && n.classList.contains('el') && n.tagName === 'DIV') {
        if ([...n.childNodes].some(c => c.nodeType === 1 && c.tagName !== 'BR' && !c.classList.contains('pg-split'))) { const t = n.textContent; n.textContent = t; if (!t) n.innerHTML = '<br>'; changed = true; }
        return;
      }
      const t = n.textContent || '';
      if (n.nodeType === 3 && !t.trim()) { n.remove(); changed = true; return; }
      const prev = n.previousElementSibling;
      const d = document.createElement('div');
      d.className = `el el-${prev?.dataset.t || 'action'}`; d.dataset.t = prev?.dataset.t || 'action';
      d.textContent = t; if (!t) d.innerHTML = '<br>';
      n.replaceWith(d); changed = true;
    });
    if (!this.page.children.length) { this.page.innerHTML = this.elHtml({ t: 'action', x: '' }); changed = true; }
    if (changed && sel) this.setCaret(sel.b, sel.o);
    return changed;
  }

  decorate() {
    const blocks = this.blocks(), contd = contdFlags(blocks);
    this.els().forEach((el, i) => {
      const t = el.dataset.t, empty = !blocks[i].x;
      if (el.className !== `el el-${t}`) el.className = `el el-${t}`;
      el.classList.toggle('is-empty', empty);
      el.classList.toggle('contd', !!contd[i]);
      if (empty) el.dataset.ph = PLACEHOLDER[t]; else delete el.dataset.ph;
      if (empty && !el.querySelector('br')) el.innerHTML = '<br>';
    });
  }

  // ---- caret
  caret() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || !this.page.contains(s.focusNode)) return null;
    const node = s.focusNode, off = s.focusOffset;
    const el = (node.nodeType === 1 ? node : node.parentNode).closest?.('.el');
    if (!el || el.parentNode !== this.page) {
      // The caret sits between elements (the page itself): use the element at that index.
      if (node === this.page) { const i = Math.min(off, this.page.children.length - 1); return { b: Math.max(0, i), o: 0 }; }
      return null;
    }
    const r = document.createRange(); r.setStart(el, 0);
    try { r.setEnd(node, off); } catch { return { b: this.els().indexOf(el), o: 0 }; }
    return { b: this.els().indexOf(el), o: r.toString().replace(/\u200b/g, '').length };
  }
  setCaret(b, o) {
    const el = this.els()[Math.max(0, Math.min(b, this.page.children.length - 1))];
    if (!el) return;
    const s = window.getSelection(), r = document.createRange();
    let rest = Math.max(0, o), placed = false;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walk.nextNode())) {
      if (rest <= n.data.length) { r.setStart(n, rest); placed = true; break; }
      rest -= n.data.length;
    }
    if (!placed) { r.selectNodeContents(el); r.collapse(false); if (el.firstChild?.nodeName === 'BR') r.setStart(el, 0); }
    r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  }
  current() { const c = this.caret(); return c ? { ...c, el: this.els()[c.b] } : null; }

  // ---- history
  snap() { return { blocks: this.blocks(), sel: this.caret() || { b: 0, o: 0 } }; }
  push(kind = 'edit') {
    const now = Date.now();
    if (kind === 'type' && this.lastKind === 'type' && now - this.lastPush < 900) { this.lastPush = now; return; }
    this.hist.push(this.snap()); if (this.hist.length > 300) this.hist.shift();
    this.fut = []; this.lastPush = now; this.lastKind = kind;
  }
  restore(sn) { this.render(sn.blocks); this.setCaret(sn.sel.b, sn.sel.o); this.commit(); }
  undo() { const sn = this.hist.pop(); if (!sn) return; this.fut.push(this.snap()); this.lastKind = ''; this.restore(sn); }
  redo() { const sn = this.fut.pop(); if (!sn) return; this.hist.push(this.snap()); this.lastKind = ''; this.restore(sn); }

  // ---- saving
  commit() {
    this.decorate();
    const text = toFountain(this.blocks());
    const doc = this.doc;
    if (text !== doc.content) {
      const prev = ManuscriptIndexer.get(doc.id)?.wordCount || 0;
      doc.content = text;
      doc.updatedAt = new Date().toISOString();
      const entry = ManuscriptIndexer.indexDoc(doc);
      recordWordDelta(doc, prev, entry.wordCount || 0);
      markDoc(doc.id);
      updateInPlaceMetrics(doc);
    }
    this.layout();
    this.syncBar();
  }

  setType(el, t) {
    if (!el || el.dataset.t === t) return;
    el.dataset.t = t;
    if (t === 'paren') { const x = this.textOf(el); if (/^\(.*\)$/.test(x)) el.textContent = x.slice(1, -1); }
    announce(ELEMENT_LABELS[t]);
  }

  // ---- layout: sizes, page breaks, page numbers
  size() {
    const w = this.wrap.clientWidth;
    const compact = w < 8.5 * 62 + 24;
    this.compact = compact;
    this.wrap.classList.toggle('sp-compact', compact);
    // A whole number of pixels to the line (six lines an inch), so page breaks land exactly
    // where the page count puts them however long the script runs.
    const inch = compact ? 0 : 6 * Math.floor(Math.min(96, (w - 24) / 8.5) / 6);
    this.inch = inch;
    this.wrap.style.setProperty('--in', `${inch}px`);
    this.layout();
  }
  layout() {
    cancelAnimationFrame(this.layoutRaf);
    this.wrap.classList.toggle('is-blank', !this.textOf(this.page).trim());
    this.layoutRaf = requestAnimationFrame(() => this.doLayout());
  }
  // A spacer inside an element carries it across the gap between pages when a speech or
  // a long action paragraph splits at a sentence. It holds no text, so the element's words,
  // the caret and what's saved are untouched.
  clearSplits() {
    this.page.querySelectorAll('.pg-split').forEach(sp => { const p = sp.parentNode; sp.remove(); p.normalize(); });
  }
  insertSplit(el, at, height, label) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, rest = at;
    while ((n = walk.nextNode())) {
      if (rest <= n.data.length) {
        const after = rest < n.data.length ? n.splitText(rest) : n.nextSibling;
        const sp = document.createElement('span');
        sp.className = 'pg-split'; sp.contentEditable = 'false'; sp.setAttribute('aria-hidden', 'true');
        if (height != null) sp.style.height = `${height}px`;
        if (label) sp.dataset.label = label;
        n.parentNode.insertBefore(sp, after);
        return sp;
      }
      rest -= n.data.length;
    }
    return null;
  }
  doLayout() {
    this.clearSplits();
    const blocks = this.blocks(), els = this.els();
    const totals = scriptTotalsNow();
    const me = totals?.per?.find(p => p.id === this.doc.id);
    const first = me?.startPage || 1;
    const r = paginate(blocks);
    els.forEach(el => { if (el.style.marginTop) el.style.marginTop = ''; el.classList.remove('pg-start'); });
    const L = PAGE.lines;
    const pages = Math.max(1, (r.endPage || 0) + 1);
    let marks = '';
    if (!this.compact) {
      const inch = this.inch, lh = inch / 6, sheet = PAGE.heightIn * inch, gap = GAP_IN * inch;
      const top = (p) => p * (sheet + gap) + PAGE.top * inch;
      const cueX = (PAGE.left + METRICS.character.indent / 10) * inch;
      r.breaks.forEach(br => {
        // The space from the last line used to the top of the next page, plus a line for the
        // repeated name when the speech continues.
        const fill = (L - Math.min(L, br.end)) * lh + (PAGE.bottom + PAGE.top) * inch + gap + (br.more ? lh : 0);
        if (br.at > 0) this.insertSplit(els[br.i], br.at, fill);
        else { els[br.i].style.marginTop = `${fill}px`; els[br.i].classList.add('pg-start'); }
        if (br.more) {
          marks += `<span class="sp-more" style="top:${top(br.page - 1) + br.end * lh}px;left:${cueX}px">(MORE)</span>`;
          marks += `<span class="sp-more" style="top:${top(br.page)}px;left:${cueX}px">${esc(br.cue)}</span>`;
        }
      });
      this.page.style.minHeight = `${pages * (sheet + gap) - gap}px`;
      for (let p = 0; p < pages; p++) {
        const n = first + p;
        if (n > 1) marks += `<span class="sp-num" style="top:${p * (sheet + gap) + 0.5 * inch}px">${n}.</span>`;
      }
      this.overlay.innerHTML = marks;
    } else {
      // Phones: the text reflows to fit, so pages are shown as dividers at the same breaks;
      // a split inside a speech gets its divider in place, with (MORE) and the name.
      this.page.style.minHeight = '';
      const divs = [];
      r.breaks.forEach((br, k) => {
        const label = `Page ${first + k + 1}`;
        if (br.at > 0) this.insertSplit(els[br.i], br.at, null, br.more ? `(MORE) · ${label} · ${br.cue}` : label);
        else { els[br.i].classList.add('pg-start'); divs.push({ el: els[br.i], label: br.more ? `(MORE) · ${label} · ${br.cue}` : label }); }
      });
      this.overlay.innerHTML = divs.map(d => `<span class="sp-div" style="top:${d.el.offsetTop - 22}px"><span>${esc(d.label)}</span></span>`).join('');
    }
  }

  // ---- toolbar state
  syncBar() {
    const c = this.current();
    const t = c?.el?.dataset.t;
    document.querySelectorAll('[data-el]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.el === t)));
  }

  // ---- autocomplete
  names() {
    const set = new Set();
    S.state.documents.forEach(d => {
      if (d.deleted) return;
      if (d.category === 'characters') set.add(String(d.title || '').toUpperCase().trim());
      if (d.category === 'manuscript' && d.type !== 'folder') parseFountain(d.content).forEach(b => { if (b.t === 'character') set.add(b.x.replace(/\s*\(.*$/, '').trim()); });
    });
    this.blocks().forEach(b => { if (b.t === 'character') set.add(b.x.toUpperCase().replace(/\s*\(.*$/, '').trim()); });
    set.delete('');
    return [...set];
  }
  places() {
    const set = new Set();
    const add = (x) => { const m = String(x).toUpperCase().match(/^(?:INT\.?\/EXT|INT\/EXT|I\/E|INT|EXT|EST)\.?\s+(.+?)(?:\s+-\s+.*)?$/); if (m) set.add(m[1].trim()); };
    S.state.documents.forEach(d => {
      if (d.deleted) return;
      if (d.category === 'locations') set.add(String(d.title || '').toUpperCase().trim());
      if (d.category === 'manuscript' && d.type !== 'folder') parseFountain(d.content).forEach(b => { if (b.t === 'scene') add(b.x); });
    });
    set.delete('');
    return [...set];
  }
  suggest() {
    const c = this.current();
    if (!c || !c.el) return this.hideAc();
    const t = c.el.dataset.t, x = this.textOf(c.el);
    if (c.o !== x.length) return this.hideAc();
    const up = x.toUpperCase();
    let items = [];
    if (t === 'character') {
      const m = up.match(/^(.*?)\s*\(([^)]*)$/);
      if (m) items = EXTENSIONS.filter(e => e.startsWith(m[2])).map(e => ({ label: `(${e})`, text: `${m[1]} (${e})` }));
      else if (up.trim()) items = this.names().filter(n => n.startsWith(up) && n !== up).slice(0, 6).map(n => ({ label: n, text: n }));
    } else if (t === 'scene') {
      const m = up.match(/^((?:INT\.?\/EXT|INT\/EXT|I\/E|INT|EXT|EST)\.?\s+)(.*)$/);
      if (m && !/\s-\s/.test(m[2])) items = this.places().filter(p => p.startsWith(m[2].trim()) && p !== m[2].trim()).slice(0, 6).map(p => ({ label: p, text: `${m[1]}${p} - `, more: true }));
      else if (m) { const k = up.lastIndexOf(' - '); const part = up.slice(k + 3); items = TIMES.filter(tm => tm.startsWith(part) && tm !== part).slice(0, 6).map(tm => ({ label: tm, text: up.slice(0, k + 3) + tm })); }
      else if (up && !/\s/.test(up) && up.length <= 4) items = ['INT. ', 'EXT. ', 'INT./EXT. '].filter(p => p.startsWith(up) || (up === 'I' && p.startsWith('I'))).map(p => ({ label: p.trim(), text: p, more: true }));
    } else if (t === 'transition' && up.trim()) {
      items = TRANSITIONS.filter(tr => tr.startsWith(up) && tr !== up).map(tr => ({ label: tr, text: tr }));
    }
    if (!items.length) return this.hideAc();
    this.acItems = items; this.acAt = 0;
    this.ac.innerHTML = items.map((it, i) => `<li role="option" id="sp-ac-${i}" class="sp-ac-item${i === 0 ? ' on' : ''}" aria-selected="${i === 0}" data-i="${i}">${esc(it.label)}</li>`).join('');
    this.ac.classList.remove('hidden');
    this.page.setAttribute('aria-activedescendant', 'sp-ac-0');
    const s = window.getSelection(); const rr = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
    const box = this.stage.getBoundingClientRect(), er = c.el.getBoundingClientRect();
    const left = (rr && rr.width + rr.height ? rr.left : er.left) - box.left, top = (rr && rr.height ? rr.bottom : er.bottom) - box.top + 4;
    this.ac.style.left = `${Math.max(0, Math.min(left, box.width - 220))}px`;
    this.ac.style.top = `${top}px`;
  }
  hideAc() { this.acItems = []; this.ac.classList.add('hidden'); this.page.removeAttribute('aria-activedescendant'); }
  pickAc(i) {
    const it = this.acItems[i], c = this.current();
    if (!it || !c) return;
    this.push('edit');
    c.el.textContent = it.text;
    this.setCaret(c.b, it.text.length);
    this.hideAc();
    this.commit();
    if (it.more) this.suggest();
  }
  moveAc(d) {
    if (!this.acItems.length) return;
    this.acAt = (this.acAt + d + this.acItems.length) % this.acItems.length;
    this.ac.querySelectorAll('.sp-ac-item').forEach((li, i) => { li.classList.toggle('on', i === this.acAt); li.setAttribute('aria-selected', String(i === this.acAt)); });
    this.page.setAttribute('aria-activedescendant', `sp-ac-${this.acAt}`);
  }

  // ---- editing commands
  enter(sameType = false) {
    const s = window.getSelection();
    if (s.rangeCount && !s.isCollapsed) { document.execCommand('delete'); this.normalize(); }
    const c = this.current(); if (!c) return;
    this.push('edit');
    const t = c.el.dataset.t, x = this.textOf(c.el);
    if (!x.trim() && !sameType && EMPTY_ENTER[t]) { this.setType(c.el, EMPTY_ENTER[t]); this.commit(); this.setCaret(c.b, 0); return; }
    const left = x.slice(0, c.o), right = x.slice(c.o);
    let nt = sameType ? t : (right ? t : NEXT[t]);
    const d = document.createElement('div'); d.className = `el el-${nt}`; d.dataset.t = nt;
    if (!left && right) {
      // At the start of a line: open an empty element above, as the other script apps do.
      d.className = `el el-${t}`; d.dataset.t = t; d.innerHTML = '<br>';
      c.el.before(d); this.commit(); this.setCaret(c.b + 1, 0); return;
    }
    c.el.textContent = left; if (!left) c.el.innerHTML = '<br>';
    d.textContent = right; if (!right) d.innerHTML = '<br>';
    c.el.after(d);
    this.commit();
    this.setCaret(c.b + 1, 0);
    if (!right) announce(ELEMENT_LABELS[nt]);
  }
  tab(back) {
    const c = this.current(); if (!c) return;
    this.push('edit');
    this.setType(c.el, (back ? SHIFT_TAB : TAB)[c.el.dataset.t] || 'action');
    this.commit();
    this.setCaret(c.b, Math.min(c.o, this.textOf(c.el).length));
  }
  joinBack() {
    const c = this.current(); if (!c || c.o !== 0 || c.b === 0) return false;
    const s = window.getSelection(); if (!s.isCollapsed) return false;
    this.push('edit');
    const prev = this.els()[c.b - 1], at = this.textOf(prev).length, x = this.textOf(c.el);
    if (x) { prev.textContent = this.textOf(prev) + x; }
    c.el.remove();
    this.commit(); this.setCaret(c.b - 1, at);
    return true;
  }
  joinForward() {
    const c = this.current(); if (!c) return false;
    const s = window.getSelection(); if (!s.isCollapsed) return false;
    const x = this.textOf(c.el), next = this.els()[c.b + 1];
    if (c.o !== x.length || !next) return false;
    this.push('edit');
    c.el.textContent = x + this.textOf(next); if (!c.el.textContent) c.el.innerHTML = '<br>';
    next.remove();
    this.commit(); this.setCaret(c.b, x.length);
    return true;
  }
  paste(text) {
    text = String(text || '').replace(/\r\n?/g, '\n');
    if (!text.includes('\n')) { this.push('edit'); document.execCommand('insertText', false, text); return; }
    this.push('edit');
    const s = window.getSelection();
    if (s.rangeCount && !s.isCollapsed) { document.execCommand('delete'); this.normalize(); }
    const c = this.current(); if (!c) return;
    const t = c.el.dataset.t, x = this.textOf(c.el), left = x.slice(0, c.o), right = x.slice(c.o);
    const incoming = parseFountain(text);
    if (!incoming.length) return;
    const frag = document.createElement('div');
    frag.innerHTML = incoming.map(b => this.elHtml(b)).join('') + (right ? this.elHtml({ t, x: right }) : '');
    const added = [...frag.children];
    c.el.after(...added);
    if (left) c.el.textContent = left; else c.el.remove();
    this.commit();
    const last = added[incoming.length - 1];
    this.setCaret(this.els().indexOf(last), this.textOf(last).length);
  }
  setTypeFromBar(t) {
    const c = this.current() || { b: this.page.children.length - 1, o: 0, el: this.page.lastElementChild };
    if (!c.el) return;
    this.push('edit');
    this.setType(c.el, t);
    this.commit();
    this.page.focus();
    this.setCaret(c.b, Math.min(c.o, this.textOf(c.el).length));
  }

  bind() {
    const p = this.page;
    const mod = (e) => e.metaKey || e.ctrlKey;
    p.addEventListener('keydown', (e) => {
      if (this.acItems.length) {
        if (e.key === 'ArrowDown') { e.preventDefault(); this.moveAc(1); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); this.moveAc(-1); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this.pickAc(this.acAt); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hideAc(); return; }
      }
      if (e.key === 'Enter' && !mod(e) && !e.altKey) { e.preventDefault(); this.enter(e.shiftKey); return; }
      if (e.key === 'Tab' && !mod(e) && !e.altKey) { e.preventDefault(); this.tab(e.shiftKey); return; }
      if (e.key === 'Backspace' && !mod(e) && !e.altKey) { if (this.joinBack()) e.preventDefault(); return; }
      if (e.key === 'Delete' && !mod(e) && !e.altKey) { if (this.joinForward()) e.preventDefault(); return; }
      if (mod(e) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (mod(e) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); e.stopPropagation(); this.redo(); return; }
      if (mod(e) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) e.preventDefault();
    });
    p.addEventListener('beforeinput', (e) => {
      switch (e.inputType) {
        case 'historyUndo': e.preventDefault(); this.undo(); return;
        case 'historyRedo': e.preventDefault(); this.redo(); return;
        // Phone keyboards send Enter here rather than as a key.
        case 'insertParagraph': e.preventDefault(); this.enter(false); return;
        case 'insertLineBreak': e.preventDefault(); this.enter(true); return;
        case 'insertFromDrop': case 'insertFromYank': {
          e.preventDefault(); const t = e.dataTransfer?.getData('text/plain'); if (t) this.paste(t); return;
        }
        default:
          if (/^format/.test(e.inputType)) { e.preventDefault(); return; }
          if (/^(insert|delete)/.test(e.inputType)) this.push(e.inputType === 'insertText' || e.inputType.startsWith('deleteContent') ? 'type' : 'edit');
      }
    });
    p.addEventListener('input', () => {
      this.normalize();
      // "int." or "ext." at the start of a line makes it a scene heading.
      const c = this.current();
      if (c?.el && c.el.dataset.t === 'action' && SCENE_START.test(this.textOf(c.el))) this.setType(c.el, 'scene');
      this.commit();
      this.suggest();
    });
    p.addEventListener('paste', (e) => { e.preventDefault(); this.paste(e.clipboardData?.getData('text/plain')); });
    document.addEventListener('selectionchange', this.onSel = () => {
      if (!this.page.isConnected) { document.removeEventListener('selectionchange', this.onSel); return; }
      if (document.activeElement === this.page) this.syncBar();
    });
    p.addEventListener('blur', () => setTimeout(() => this.hideAc(), 150));
    this.ac.addEventListener('pointerdown', (e) => { e.preventDefault(); const li = e.target.closest('[data-i]'); if (li) this.pickAc(+li.dataset.i); });
    document.querySelectorAll('[data-el]').forEach(b => {
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.onclick = () => this.setTypeFromBar(b.dataset.el);
    });
  }
}
