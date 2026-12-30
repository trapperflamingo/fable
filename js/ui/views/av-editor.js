// The two-column audio/visual script editor: video on the left, audio on the right, a row
// per shot, laid out on the page while you type.
//
// Each row shows how long it runs, from its narration at about 150 spoken words a minute,
// at least two seconds a shot. Writing a length into the video cell ("Title card, 3 sec")
// sets it. The section's total and the whole script's runtime are in the status bar.
//
//   Tab / Shift+Tab   move between cells;
//   Ctrl/⌘ + Enter    new row after this one;
//   Backspace         in an empty row, removes it.
// Typing undoes with the cell's own undo; adding and removing rows go through Fable's undo.
import { announce } from '../../core/dom.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { PAGE, avRowSeconds, formatRuntime, parseAV, toAV } from '../../core/screenplay.js';
import { S, markDoc, recordWordDelta } from '../../core/state.js';
import { UndoStack } from '../../core/undo.js';
import { esc } from '../../core/utils.js';
import { updateInPlaceMetrics } from '../book.js';

const GAP_IN = 0.4;

export function mountAVEditor(host, doc) {
  const paper = !!S.state.meta.settings.scriptPaper;
  host.innerHTML = `<div class="sp-wrap av${paper ? ' paper' : ''}"><div class="sp-stage">
      <div id="av-page" class="av-page" role="group" aria-label="Two-column script for ${esc(doc.title)}"></div>
      <div class="sp-overlay" aria-hidden="true"></div>
    </div></div>`;
  const ed = new AVEditor(doc, host.firstElementChild);
  S.scriptEd = ed;
  return ed;
}

class AVEditor {
  constructor(doc, wrap) {
    this.doc = doc; this.wrap = wrap;
    this.page = wrap.querySelector('.av-page'); this.overlay = wrap.querySelector('.sp-overlay');
    this.raf = 0;
    const rows = parseAV(doc.content);
    this.render(rows.length ? rows : [{ v: '', a: '' }]);
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this.size()); this.ro.observe(wrap); }
    this.size();
    this.bind();
  }

  rowHtml(r, i) {
    return `<div class="av-row">
      <textarea class="av-cell av-v" rows="1" spellcheck="true" placeholder="${i === 0 ? 'What we see' : ''}" aria-label="Video, row ${i + 1}">${esc(r.v)}</textarea>
      <textarea class="av-cell av-a" rows="1" spellcheck="true" placeholder="${i === 0 ? 'What we hear: NARRATOR (V.O.): …' : ''}" aria-label="Audio, row ${i + 1}">${esc(r.a)}</textarea>
      <span class="av-time mono" aria-label="Runs about ${formatRuntime(avRowSeconds(r) / 60)}">${formatRuntime(avRowSeconds(r) / 60)}</span>
      <span class="av-tools"><button class="av-btn" data-av-add title="Add a row below"
        aria-label="Add a row below row ${i + 1}">+</button><button class="av-btn" data-av-del title="Remove this row"
        aria-label="Remove row ${i + 1}">×</button></span>
    </div>`;
  }
  render(rows) {
    this.page.innerHTML = `<div class="av-head"><span>VIDEO</span><span>AUDIO</span><span class="av-time">TIME</span><span class="av-tools"></span></div>
      ${rows.map((r, i) => this.rowHtml(r, i)).join('')}
      <button class="btn btn-surface av-add" data-av-end>+ Add Row</button>`;
    this.page.querySelectorAll('.av-cell').forEach(t => this.grow(t));
    this.layout();
  }
  rowsEls() { return [...this.page.querySelectorAll('.av-row')]; }
  rows() { return this.rowsEls().map(r => ({ v: r.querySelector('.av-v').value, a: r.querySelector('.av-a').value })); }
  grow(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

  save() {
    const doc = this.doc, text = toAV(this.rows());
    if (text === doc.content) return;
    const prev = ManuscriptIndexer.get(doc.id)?.wordCount || 0;
    doc.content = text; doc.updatedAt = new Date().toISOString();
    recordWordDelta(doc, prev, ManuscriptIndexer.indexDoc(doc).wordCount || 0);
    markDoc(doc.id);
    updateInPlaceMetrics(doc);
  }

  // Row changes are Fable undo steps: the text before and after.
  structural(label, change, focus) {
    const before = this.doc.content;
    change();
    this.save();
    const after = this.doc.content, id = this.doc.id;
    const put = (text) => () => {
      const d = S.state.documents.find(x => x.id === id); if (!d) return;
      d.content = text; ManuscriptIndexer.indexDoc(d); markDoc(id);
      if (S.scriptEd === this && this.page.isConnected) { const rows = parseAV(text); this.render(rows.length ? rows : [{ v: '', a: '' }]); }
      updateInPlaceMetrics(d);
    };
    UndoStack.push({ label, undo: put(before), redo: put(after) });
    if (focus) focus();
  }
  addAfter(row) {
    const i = row ? this.rowsEls().indexOf(row) : this.rowsEls().length - 1;
    this.structural('add row', () => {
      const rows = this.rows(); rows.splice(i + 1, 0, { v: '', a: '' });
      this.render(rows);
    }, () => { this.rowsEls()[i + 1]?.querySelector('.av-v').focus(); announce(`Row ${i + 2} added`); });
  }
  remove(row) {
    const i = this.rowsEls().indexOf(row);
    if (i < 0) return;
    this.structural('remove row', () => {
      const rows = this.rows(); rows.splice(i, 1);
      this.render(rows.length ? rows : [{ v: '', a: '' }]);
    }, () => {
      const r = this.rowsEls()[Math.max(0, i - 1)];
      const a = r?.querySelector('.av-a');
      if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
      announce(`Row ${i + 1} removed`);
    });
  }

  size() {
    const w = this.wrap.clientWidth;
    this.compact = w < 8.5 * 62 + 24;
    this.wrap.classList.toggle('sp-compact', this.compact);
    this.inch = this.compact ? 0 : 6 * Math.floor(Math.min(96, (w - 24) / 8.5) / 6);
    this.wrap.style.setProperty('--in', `${this.inch}px`);
    this.page.querySelectorAll('.av-cell').forEach(t => this.grow(t));
    this.layout();
  }
  layout() { cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.doLayout()); }
  // Rows break onto the next sheet when they'd cross the bottom margin; a row taller than a
  // page simply runs on.
  doLayout() {
    const rows = this.rowsEls();
    rows.forEach(r => { r.style.marginTop = ''; });
    if (this.compact) { this.page.style.minHeight = ''; this.overlay.innerHTML = ''; return; }
    const inch = this.inch, sheet = PAGE.heightIn * inch, gap = GAP_IN * inch, bodyTop = PAGE.top * inch, bodyH = (PAGE.heightIn - PAGE.top - PAGE.bottom) * inch;
    let pageNo = 0;
    rows.forEach(r => {
      const top = r.offsetTop, h = r.offsetHeight;
      const pageTop = pageNo * (sheet + gap) + bodyTop;
      if (top + h > pageTop + bodyH && top > pageTop + 4 && h < bodyH) {
        pageNo++;
        r.style.marginTop = `${pageNo * (sheet + gap) + bodyTop - top}px`;
      } else if (top >= pageTop + bodyH) { pageNo = Math.floor((top - bodyTop) / (sheet + gap)); }
    });
    const end = this.page.scrollHeight;
    const pages = Math.max(1, Math.ceil((end + gap) / (sheet + gap)));
    this.page.style.minHeight = `${pages * (sheet + gap) - gap}px`;
    this.overlay.innerHTML = Array.from({ length: pages }, (_, p) => p ? `<span class="sp-num" style="top:${p * (sheet + gap) + 0.5 * inch}px">${p + 1}.</span>` : '').join('');
  }

  bind() {
    this.page.addEventListener('input', (e) => {
      const t = e.target.closest('.av-cell'); if (!t) return;
      this.grow(t);
      const row = t.closest('.av-row');
      const r = { v: row.querySelector('.av-v').value, a: row.querySelector('.av-a').value };
      const tm = row.querySelector('.av-time'); const txt = formatRuntime(avRowSeconds(r) / 60);
      if (tm.textContent !== txt) { tm.textContent = txt; tm.setAttribute('aria-label', `Runs about ${txt}`); }
      this.save();
      this.layout();
    });
    this.page.addEventListener('keydown', (e) => {
      const t = e.target.closest('.av-cell'); if (!t) return;
      const row = t.closest('.av-row');
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.addAfter(row); return; }
      if (e.key === 'Backspace' && t.selectionStart === 0 && t.selectionEnd === 0) {
        const empty = !row.querySelector('.av-v').value && !row.querySelector('.av-a').value;
        if (empty && this.rowsEls().length > 1) { e.preventDefault(); this.remove(row); }
      }
    });
    this.page.addEventListener('click', (e) => {
      const add = e.target.closest('[data-av-add]'), del = e.target.closest('[data-av-del]'), end = e.target.closest('[data-av-end]');
      if (add) this.addAfter(add.closest('.av-row'));
      else if (del) this.remove(del.closest('.av-row'));
      else if (end) this.addAfter(null);
    });
  }
}

