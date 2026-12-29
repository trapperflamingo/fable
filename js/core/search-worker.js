// Find & replace engine (inline Web Worker with sync fallback).
import { docsRev } from './state.js';
import { escRe } from './utils.js';

/* ==========================================================================
   6. CSP/SANDBOX-HARDENED INLINE BLOB WEB WORKER FOR FIND & REPLACE
   ========================================================================== */
// The worker keeps its own copy of the manuscript. Find & Replace searches as you type, so
// shipping every document's text with each keystroke meant structure-cloning the whole book
// per character. The corpus is sent once and re-sent only when a document actually changes,
// tracked by the docsRev counter that markDoc() bumps; after that a keystroke costs one
// short message.
export const SearchWorker = {
  worker: null, disabled: false, reqId: 0, pending: new Map(),
  sentRev: -1, sentProject: null,

  // Documents worth searching: live, and not folders (folders hold no prose).
  collect(docs) {
    return docs.filter(d => !d.deleted && d.type !== 'folder').map(d => ({ id: d.id, title: d.title, content: d.content }));
  },

  syncSearch(payload) {
    const { query, cs, rx, docs } = payload;
    const pat = rx ? query : escRe(query);
    const re = new RegExp(pat, cs ? 'g' : 'gi');
    const out = [];
    docs.forEach(d => {
      if (!d.content) return;
      re.lastIndex = 0; let m, g = 0;
      while ((m = re.exec(d.content)) !== null && g++ < 500) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        const s = Math.max(0, m.index - 26), en = Math.min(d.content.length, m.index + m[0].length + 38);
        out.push({ docId: d.id, docTitle: d.title, index: m.index, length: m[0].length, snippet: (s > 0 ? '…' : '') + d.content.slice(s, en).replace(/\n+/g, ' ') + (en < d.content.length ? '…' : '') });
      }
    });
    return out;
  },

  failoverAll() {
    this.disabled = true;
    if (this.worker) { try { this.worker.terminate(); } catch (_) { /* already gone */ } this.worker = null; }
    this.sentRev = -1; this.sentProject = null;
    const jobs = Array.from(this.pending.values());
    this.pending.clear();
    jobs.forEach(job => {
      clearTimeout(job.timer);
      try { job.res(this.syncSearch(job.payload)); } catch (err) { job.rej(err); }
    });
  },

  init() {
    if (this.disabled || this.worker || typeof Worker === 'undefined') return this.worker;
    const src = `var CORPUS=[];self.onmessage=function(e){var msg=e.data;if(msg.type==='corpus'){CORPUS=msg.docs;return;}var id=msg.id,query=msg.query,cs=msg.cs,rx=msg.rx;try{var pat=rx?query:query.replace(/[.*+?^\${}()|[\\]\\\\]/g,'\\\\$&');var re=new RegExp(pat,cs?'g':'gi');var out=[];for(var i=0;i<CORPUS.length;i++){var d=CORPUS[i];if(!d.content)continue;re.lastIndex=0;var m,g=0;while((m=re.exec(d.content))!==null&&g++<500){if(!m[0].length){re.lastIndex++;continue;}var s=Math.max(0,m.index-26),en=Math.min(d.content.length,m.index+m[0].length+38);out.push({docId:d.id,docTitle:d.title,index:m.index,length:m[0].length,snippet:(s>0?'…':'')+d.content.slice(s,en).replace(/\\n+/g,' ')+(en<d.content.length?'…':'')});}}self.postMessage({id:id,ok:true,out:out});}catch(err){self.postMessage({id:id,ok:false,err:String(err)});}};`;
    try {
      const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
      const w = new Worker(url);
      URL.revokeObjectURL(url);
      w.onmessage = (ev) => {
        const { id, ok, out, err } = ev.data, job = this.pending.get(id);
        if (!job) return;
        clearTimeout(job.timer);
        this.pending.delete(id);
        if (ok) job.res(out); else job.rej(new Error(err));
      };
      w.onerror = () => this.failoverAll();
      w.onmessageerror = () => this.failoverAll();
      this.worker = w;
      this.sentRev = -1; this.sentProject = null;
    } catch (_) {
      this.disabled = true;
      this.worker = null;
    }
    return this.worker;
  },

  // Called when the project changes, so the next search re-sends rather than searching
  // the previous manuscript.
  invalidate() { this.sentRev = -1; this.sentProject = null; },

  search(docs, query, cs, rx, projectId = null) {
    if (!query) return Promise.resolve([]);
    if (rx) {
      try { new RegExp(query, cs ? 'g' : 'gi'); } catch (err) { return Promise.reject(err); }
    }
    const w = this.init();
    if (!w || this.disabled) {
      try { return Promise.resolve(this.syncSearch({ query, cs, rx, docs: this.collect(docs) })); } catch (err) { return Promise.reject(err); }
    }

    const stale = this.sentRev !== docsRev || this.sentProject !== projectId;
    if (stale) {
      try {
        w.postMessage({ type: 'corpus', docs: this.collect(docs) });
        this.sentRev = docsRev; this.sentProject = projectId;
      } catch (_) { this.failoverAll(); return Promise.resolve(this.syncSearch({ query, cs, rx, docs: this.collect(docs) })); }
    }

    const id = ++this.reqId;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.failoverAll();
      }, 1500);
      // The fallback payload is built only if the worker actually fails.
      this.pending.set(id, { res, rej, timer, get payload() { return { query, cs, rx, docs: SearchWorker.collect(docs) }; } });
      try { w.postMessage({ id, query, cs, rx }); } catch (_) { this.failoverAll(); }
    });
  }
};
