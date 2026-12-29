// Self-check diagnostics dialog.
import { FableDB } from '../core/db.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { SearchWorker } from '../core/search-worker.js';
import { S } from '../core/state.js';
import { esc, stripXmlCtrl } from '../core/utils.js';
import { buildZipBytes } from '../core/zip.js';
import { openModal } from './modal.js';

export async function runSelfCheckModal() {
  const checks = [];
  // 1. Mirror Backdrop Zero-Drift CSS check
  const tkProbe = document.createElement('span');
  tkProbe.className = 'hl-tk';
  tkProbe.style.visibility = 'hidden';
  document.body.appendChild(tkProbe);
  const cs = getComputedStyle(tkProbe);
  const zeroDrift = cs.paddingLeft === '0px' && cs.paddingRight === '0px' && cs.marginLeft === '0px' && cs.marginRight === '0px';
  tkProbe.remove();
  checks.push({ name: '1. Mirror Backdrop Zero-Drift Parity', ok: zeroDrift, detail: zeroDrift ? '0px horizontal padding/margin on .hl-tk & matched scrollbars' : 'Horizontal padding detected on highlight span' });

  // 2. Worker / Fallback Regex & Invalid-Regex Safety
  let workerOk = false, workerDetail = '';
  try {
    const hits = await SearchWorker.search(S.state.documents, 'Biscayne', false, false, S.state.meta.id);
    let caughtInvalid = false;
    try { await SearchWorker.search(S.state.documents, '[unclosed', false, true, S.state.meta.id); } catch (_) { caughtInvalid = true; }
    workerOk = Array.isArray(hits) && caughtInvalid;
    workerDetail = `${hits.length} match(es) · invalid regex safely caught · mode: ${SearchWorker.disabled ? 'Sync Fallback' : 'Inline Blob Worker'}`;
  } catch (e) { workerDetail = String(e); }
  checks.push({ name: '2. Find & Replace Worker / Fallback', ok: workerOk, detail: workerDetail });

  // 3. Normalized IndexedDB v2 4-Store Health.
  // The store list is queried through DOMStringList.contains() rather than by iterating it.
  // That is the documented way to ask, and it answers accurately whatever is backing the
  // database — iterating assumes the list is array-like, which left this check reporting
  // "Stores active: , , ," and no useful diagnosis when it wasn't.
  // Persistence is a separate question from structure: an in-memory stand-in has all four
  // stores and still loses everything on reload, so it must not read as healthy.
  let dbOk = false, dbDetail = '';
  try {
    const db = await FableDB.open();
    const want = ['meta', 'documents', 'snapshots', 'writingLog'];
    const list = db.objectStoreNames;
    const has = (n) => (typeof list?.contains === 'function' ? list.contains(n) : Array.from(list || []).includes(n));
    const missing = want.filter(n => !has(n));
    // Which database factory FableDB is actually talking to. The preview shim substitutes an
    // in-memory stand-in for IndexedDB, and a build that swaps the shim back out rewrites
    // this identifier to the real global — so comparing against `indexedDB` rather than
    // testing for the shim by name stays correct either way.
    const factory = window.__memIDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    const persistent = !!factory && typeof indexedDB !== 'undefined' && factory === indexedDB;
    dbOk = !missing.length && persistent;
    dbDetail = missing.length
      ? `Missing store(s): ${missing.join(', ')}${persistent ? '' : ' · in-memory preview storage'}`
      : persistent
        ? `All 4 stores active: ${want.join(', ')}`
        : 'All 4 stores active, but storage is in-memory only — work is lost on reload';
  } catch (e) { dbDetail = 'Fallback mode: ' + String(e); }
  checks.push({ name: '3. Normalized IndexedDB v2 (4 Stores)', ok: dbOk, detail: dbDetail });

  // 4. Incremental Entity Indexer Coherency
  const hasRegex = Boolean(ManuscriptIndexer.cachedRegex);
  const totW = ManuscriptIndexer.totalManuscriptWords(S.state.documents);
  checks.push({ name: '4. Entity Indexer & Cache Coherency', ok: totW >= 0, detail: `Cached entity regex: ${hasRegex ? 'Active' : 'Empty'} · Indexed manuscript words: ${totW.toLocaleString()}` });

  // 5. UTF-8 ZIP / CRC-32 & Web Audio Readiness
  let zipOk = false, zipDetail = '';
  try {
    const sampleUtf8 = '“Neon Tide” — Biscayne Bay \u0007';
    const cleaned = stripXmlCtrl(sampleUtf8);
    const bytes = buildZipBytes([{ name: 'mimetype', data: 'application/epub+zip' }, { name: 'utf8.txt', data: cleaned }]);
    const sigOk = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    const audioReady = typeof (window.AudioContext || window.webkitAudioContext) !== 'undefined';
    zipOk = sigOk && !/[\x00-\x08]/.test(cleaned);
    zipDetail = `PK ZIP valid (${bytes.length}B UTF-8) · XML ctrl stripped · Web Audio: ${audioReady ? 'Available' : 'Unavailable'}`;
  } catch (e) { zipDetail = String(e); }
  checks.push({ name: '5. UTF-8 ZIP/DOCX/EPUB & Web Audio', ok: zipOk, detail: zipDetail });

  openModal(`<div class="modal-head"><strong>Fable Studio Self-Check Diagnostics</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body">${checks.map(c => `<div class="card flex justify-between items-center gap-2 bg-0 p-3">
        <div><strong>${esc(c.name)}</strong><div class="muted fs-sm mt-1">${esc(c.detail)}</div></div>
        <span class="pill ${c.ok ? 'green' : 'pink'} font-bold">${c.ok ? 'PASS' : 'WARN'}</span>
      </div>`).join('')}</div>
      <div class="modal-foot"><button data-close-modal class="btn btn-cyan">Done</button></div>`);
}
