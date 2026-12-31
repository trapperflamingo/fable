// Report a Problem: shows the writer exactly what a report holds, then lets them copy it, save
// it, or start a GitHub issue with it. Nothing leaves the device unless they send it.
import { craftOf } from '../core/craft.js';
import { $, downloadBlob, toast } from '../core/dom.js';
import { clearErrorLog, clean, errorLog, onUnexpected, restoreErrorLog } from '../core/error-log.js';
import { ManuscriptIndexer } from '../core/indexer.js';
import { S } from '../core/state.js';
import { inMemory } from '../core/storage.js';
import { dayKey, fmtBytes } from '../core/utils.js';
import { VERSION } from '../core/version.js';
import { SOURCE_URL } from './about.js';
import { closeModal, openModal } from './modal.js';
import { runChecks } from './self-check.js';

const ISSUE_MOST = 7000; // GitHub refuses longer addresses
const minute = (iso) => String(iso).slice(0, 16).replace('T', ' ');

async function aboutThisDevice() {
  const lines = [`Fable ${VERSION}`, `Browser: ${navigator.userAgent}`];
  const touch = window.matchMedia('(pointer: coarse)').matches, app = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  lines.push(`Window: ${innerWidth} × ${innerHeight}, ${touch ? 'touch' : 'mouse'}, ${window.fableDesktop ? 'desktop app' : app ? 'installed app' : 'browser tab'}`);
  let offline = false;
  try { offline = !!navigator.serviceWorker?.controller; } catch (_) { /* not allowed here */ }
  lines.push(`Connection: ${navigator.onLine ? 'online' : 'offline'}, offline copy ${offline ? 'ready' : 'not in use'}`);
  let room = '';
  try { const e = await navigator.storage?.estimate?.(); if (e?.quota) room = `, ${fmtBytes(e.usage)} used of ${fmtBytes(e.quota)}`; } catch (_) { /* not known */ }
  lines.push(`Storage: ${inMemory ? `in memory only (${inMemory})` : 'this browser'}${room}`);
  try {
    const docs = S.state.documents;
    lines.push(`Project: ${craftOf(S.state.meta.projectType).label || S.state.meta.projectType}, ${docs.length} documents, ${
      ManuscriptIndexer.totalManuscriptWords(docs).toLocaleString('en')} words`);
  } catch (_) { lines.push('Project: none open'); }
  return lines;
}

const entryText = (e) => [
  `${minute(e.at)} UTC · ${e.unexpected ? 'unexpected' : 'handled'} · ${e.version} · ${e.view}${e.count > 1 ? ` · ${e.count} times, last ${minute(e.last)}` : ''}`,
  `  ${e.text}`, ...(e.where || []).map(w => `    ${w}`)].join('\n');

// The report as text. most is how many errors to include.
function reportText({ device, checks, errors }, said, most = errors.length) {
  const shown = errors.slice(0, most), left = errors.length - shown.length;
  return [
    said && `What happened\n${said}`,
    `This device\n${device.join('\n')}`,
    errors.length ? `Errors, newest first\n${shown.map(entryText).join('\n')}${left ? `\n(${left} more left out to fit)` : ''}` : 'Errors\nNone logged on this device.',
    `Self-check\n${checks.map(c => `${c.ok ? 'PASS' : 'WARN'}  ${c.name}: ${clean(c.detail)}`).join('\n')}`
  ].filter(Boolean).join('\n\n');
}

function issueLink(parts, said) {
  const url = (text) => `${SOURCE_URL}/issues/new?title=${encodeURIComponent(`Problem in Fable ${VERSION}`)}&body=${encodeURIComponent(text)}`;
  const body = (n, words) => url(`${words ? `${words}\n\n` : ''}\`\`\`text\n${reportText(parts, '', n)}\n\`\`\`\n`);
  for (let n = parts.errors.length; n >= 0; n--) if (body(n, said).length <= ISSUE_MOST) return body(n, said);
  // Cut whole characters, so an emoji isn't left in half.
  const chars = [...said];
  while (chars.length && body(0, `${chars.join('')}…`).length > ISSUE_MOST) chars.splice(-Math.max(1, Math.ceil(chars.length / 10)));
  return body(0, `${chars.join('')}…`);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (_) { // not allowed here: the older way, from a box
    const box = document.createElement('textarea');
    box.value = text; box.className = 'sr-only'; box.setAttribute('aria-label', 'Report'); $('modal-bg').appendChild(box); box.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (__) { /* they can still select it */ }
    box.remove(); return ok;
  }
}

export async function openReportProblem() {
  const [device, checks] = await Promise.all([aboutThisDevice(), runChecks()]);
  const parts = { device, checks, errors: errorLog() };
  openModal(`<div class="modal-head"><strong id="rp-title">Report a Problem</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div><label class="label-xs mb-1" for="rp-said">What happened? (optional)</label>
          <textarea id="rp-said" class="textarea" rows="3" placeholder="What you did, and what Fable did"></textarea></div>
        <div class="muted fs-sm"><strong>Nothing is sent by itself.</strong> Fable takes out your text, titles and names, but read the report before you share it.</div>
        <div><div class="label-xs mb-1">The report</div>
          <pre id="rp-text" class="report-text" tabindex="0" role="region" aria-label="The report"></pre></div>
        ${SOURCE_URL ? '<div class="muted fs-sm">GitHub issues are public, and you need a GitHub account. Otherwise, copy the report and send it to whoever gave you Fable.</div>' : ''}
      </div>
      <div class="modal-foot report-foot">
        ${parts.errors.length ? '<button id="rp-clear" class="btn">Clear Errors</button>' : ''}
        <button id="rp-save" class="btn btn-surface">Save as File</button>
        ${SOURCE_URL ? '<a id="rp-issue" class="btn btn-surface" target="_blank" rel="noopener">Open GitHub Issue</a>' : ''}
        <button id="rp-copy" class="btn btn-pink">Copy Report</button>
      </div>`, { large: true });
  const said = () => $('rp-said').value.trim(), text = () => reportText(parts, said());
  const draw = () => { $('rp-text').textContent = text(); if ($('rp-issue')) $('rp-issue').href = issueLink(parts, said()); };
  draw();
  $('rp-said').oninput = draw;
  $('rp-copy').onclick = async () => { toast(await copyText(text()) ? 'Report copied' : 'Couldn’t copy it here. Use Save as File instead.'); };
  $('rp-save').onclick = () => { downloadBlob(new Blob([text()], { type: 'text/plain' }), `fable-problem-${dayKey()}.txt`); toast('Report saved'); };
  if ($('rp-clear')) $('rp-clear').onclick = () => {
    clearErrorLog(); closeModal();
    toast('Errors cleared', 'Undo', () => restoreErrorLog(parts.errors));
  };
}

// The first time something unexpected goes wrong, say so. Once a visit is enough: one
// problem often sets off several errors.
export function offerReports() {
  let said = false;
  onUnexpected(() => {
    if (said || !('shown' in document.documentElement.dataset) || $('in-use')) return;
    said = true;
    toast('Something went wrong in Fable', 'Report…', () => { void openReportProblem(); });
  });
}
