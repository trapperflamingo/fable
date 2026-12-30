// Incremental manuscript indexer and cached wiki-link regex.
import { countDialogueWords, countLines, countWords, escRe, findTkOffsets } from './utils.js';

/* ==========================================================================
   4. INCREMENTAL MANUSCRIPT INDEXER & CACHED WIKI-LINK REGEX
   ========================================================================== */
export const ManuscriptIndexer = {
  entries: new Map(),
  entityMap: new Map(),
  cachedRegex: null,
  sig: '',
  rebuildEntityRegex(docs) {
    const ents = docs.filter(d => !d.deleted && d.category !== 'manuscript' && (d.title || '').trim().length >= 2);
    const nextSig = ents.map(e => `${e.id}:${e.title.trim().toLowerCase()}`).sort().join('|');
    if (nextSig === this.sig) return;
    this.sig = nextSig;
    this.entityMap.clear();
    if (!ents.length) { this.cachedRegex = null; return; }
    const sorted = [...ents].sort((a, b) => b.title.length - a.title.length);
    sorted.forEach(e => this.entityMap.set(e.title.trim().toLowerCase(), e.id));
    const alts = sorted.map(e => escRe(e.title.trim())).join('|');
    this.cachedRegex = new RegExp(`(?:\\[\\[(${alts})\\]\\]|\\b(${alts})\\b)`, 'gi');
  },
  // Re-indexes only what changed: a document whose text is the same as when it was last
  // indexed, under the same set of character and place names, keeps its entry. A full
  // refresh after a rename or a status change used to re-read the whole book.
  indexAll(docs) {
    this.rebuildEntityRegex(docs);
    const keep = new Set();
    docs.forEach(d => {
      if (d.deleted) return;
      keep.add(d.id);
      const e = this.entries.get(d.id);
      if (!e || e.src !== d.content || e.sig !== this.sig) this.indexDoc(d);
    });
    [...this.entries.keys()].forEach(id => { if (!keep.has(id)) this.entries.delete(id); });
  },
  indexDoc(doc) {
    const mentions = {};
    if (this.cachedRegex && doc.content) {
      this.cachedRegex.lastIndex = 0;
      let m;
      while ((m = this.cachedRegex.exec(doc.content)) !== null) {
        const key = (m[1] || m[2] || '').toLowerCase();
        const tid = this.entityMap.get(key);
        if (tid && tid !== doc.id) mentions[tid] = (mentions[tid] || 0) + 1;
      }
    }
    const entry = {
      docId: doc.id,
      wordCount: countWords(doc.content),
      // Verse projects count lines; indexed here so no view has to re-parse the text.
      lineCount: countLines(doc.content),
      dialogueWords: countDialogueWords(doc.content),
      tkOffsets: findTkOffsets(doc.content),
      entityMentions: mentions,
      // What it was indexed from, so indexAll can tell when it's still current.
      src: doc.content, sig: this.sig
    };
    this.entries.set(doc.id, entry);
    return entry;
  },
  get(id) { return this.entries.get(id); },
  // field is 'wordCount' for prose or 'lineCount' for verse; see craft.js.
  totalManuscriptWords(docs, field = 'wordCount') {
    let tot = 0;
    docs.forEach(d => { if (!d.deleted && d.category === 'manuscript' && d.type === 'scene') tot += (this.entries.get(d.id)?.[field] || 0); });
    return tot;
  },
  totalTkCount(docs) {
    let tot = 0;
    docs.forEach(d => { if (!d.deleted && d.category === 'manuscript' && d.type === 'scene') tot += (this.entries.get(d.id)?.tkOffsets.length || 0); });
    return tot;
  },
  getBacklinks(entityId, docs) {
    const ent = docs.find(d => d.id === entityId);
    if (!ent) return [];
    const out = [];
    docs.forEach(d => {
      if (d.deleted || d.id === entityId || d.type === 'folder') return;
      const cnt = this.entries.get(d.id)?.entityMentions[entityId] || 0;
      if (cnt > 0) {
        const idx = d.content.toLowerCase().indexOf(ent.title.toLowerCase());
        const st = Math.max(0, idx - 28), en = Math.min(d.content.length, idx + ent.title.length + 42);
        out.push({ doc: d, count: cnt, idx: Math.max(0, idx), snippet: (st > 0 ? '…' : '') + d.content.slice(st, en).replace(/\n+/g, ' ') + (en < d.content.length ? '…' : '') });
      }
    });
    return out;
  }
};
