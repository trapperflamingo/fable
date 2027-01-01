// The error log: the last errors on this device, for the writer to look at and send if they
// choose (ui/report-problem.js). Fable never sends it anywhere. It isn't in backups or files.
//
// It must never hold a writer's words, so clean() takes out titles, anything in quotes, file
// names and addresses before an error is stored.
import { atHome } from './dom.js';
import { keepWith } from './problems.js';
import { Projects } from './registry.js';
import { S } from './state.js';
import { local } from './storage.js';
import { escRe } from './utils.js';
import { VERSION } from './version.js';

export const LOG_KEY = 'fable_errors_v1';
const MOST = 50, MOST_TEXT = 300, MOST_PLACES = 8, MOST_READ = 2000;

/* ---- Taking out what's private ---- */
const HIDDEN = '[…]';
// The names a writer has made up. Short ones are left, because they'd match parts of ordinary messages.
function madeUpNames() {
  const meta = S.state?.meta || {}, docs = S.state?.documents || [];
  const all = [meta.title, meta.author, ...docs.flatMap(d => [d.title, d.pov, ...(d.tags || [])]), ...Projects.list().map(p => p.title)];
  // "3. The Storm" is hidden without its number too.
  const names = all.filter(n => typeof n === 'string').flatMap(n => [n.trim(), n.trim().replace(/^\d+[.:)]?\s+/, '')]);
  return [...new Set(names.filter(n => n.length > 3))].sort((a, b) => b.length - a.length);
}

// Code errors quote names from Fable's own code, such as 'classList', which are what makes them
// useful. Every other kind can quote the text it failed on, which can hold more quotes.
const CODE_ERRORS = ['TypeError', 'ReferenceError', 'RangeError'];
const CODE_NAME = /^[\w$.#()[\]-]{1,60}$/;
const keepCode = (whole, inside) => (CODE_NAME.test(inside) ? whole : HIDDEN);

export function clean(text, kind = '', names = madeUpNames()) {
  // Only the start of a very long message: these patterns get slow on one. What's cut might have
  // closed a quote, so then everything from the first quote on goes.
  let s = String(text ?? ''); const cut = s.length > MOST_READ;
  if (cut) s = s.slice(0, MOST_READ).replace(/["'`][^]*$/, HIDDEN).replace(/\S*$/, HIDDEN);
  // One pattern for them all, and only for names that are in there: projects can have thousands.
  const found = names.filter(n => s.includes(n));
  if (found.length) s = s.replace(new RegExp(found.map(escRe).join('|'), 'g'), HIDDEN);
  s = s.split(location.origin).join('').replace(/\bblob:\S*/g, 'blob').replace(/\b(https?:\/\/[^/\s"')]+)[^\s"')]*/g, '$1/…');
  s = s.replace(/[^\s"'(<]+@[^\s"')>]+\.\w+/g, HIDDEN);
  s = s.replace(/“[^”]*”?/g, HIDDEN);
  // Older Safari can't read (?<=…) at all, so the character before a ' is matched and put back.
  if (CODE_ERRORS.includes(kind)) {
    s = s.replace(/"([^"]*)"/g, keepCode).replace(/`([^`]*)`/g, keepCode)
      .replace(/(^|[^\w])'([^']*)'(?!\w)/g, (whole, before, inside) => (CODE_NAME.test(inside) ? whole : before + HIDDEN));
  } else {
    s = s.replace(/"[^]*"/g, HIDDEN).replace(/`[^]*`/g, HIDDEN).replace(/(^|[^\w])'[^]*'(?!\w)/g, `$1${HIDDEN}`);
  }
  s = s.replace(/\S+\.(fable|fablebackup|docx?|fdx|fountain|epub|pdf|txt|md|csv|html?|png|jpe?g|webp|gif)\b/gi, HIDDEN);
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > MOST_TEXT ? `${s.slice(0, MOST_TEXT)}…` : s;
}

// Where in Fable's code it happened, from what each browser writes: "at name (file:1:2)" in
// Chrome, "name@file:1:2" in Safari and Firefox. Lines that aren't places are dropped.
export function placesIn(stack) {
  const out = [];
  for (const line of String(stack || '').split('\n')) {
    const m = /^\s*at (?:(.*?) \()?(\S+?):(\d+):(\d+)\)?$/.exec(line) || /^([^@\s]*)@(\S+?):(\d+):(\d+)$/.exec(line);
    if (!m) continue;
    const file = /\/((?:js\/)?[\w-]+(?:\/[\w-]+)*\.js)(?:\?.*)?$/.exec(m[2]);
    const name = (m[1] || '').replace(/[^\w$.<> ]/g, '').slice(0, 60);
    out.push(`${name ? `${name} ` : ''}${file && m[2].startsWith(location.origin) ? file[1] : 'outside Fable'}:${m[3]}:${m[4]}`);
    if (out.length === MOST_PLACES) break;
  }
  return out;
}

/* ---- Keeping them ---- */
let held = null; // used when storage is full or blocked
function read() {
  try {
    const list = JSON.parse(local.getItem(LOG_KEY) || '[]');
    return Array.isArray(list) ? list.filter(e => e && typeof e === 'object' && typeof e.text === 'string') : [];
  } catch (_) { return []; /* damaged: start again */ }
}
function write(list) {
  try { local.setItem(LOG_KEY, JSON.stringify(list)); held = null; }
  catch (_) { held = list; /* a full disk is often what's being logged */ }
}

// Newest first.
export const errorLog = () => (held || read()).slice();
export function clearErrorLog() { write([]); }
export function restoreErrorLog(list) { write([...errorLog(), ...list].slice(0, MOST)); }

const VIEW = () => (atHome() ? 'home' : String(S.state?.meta?.activeView || 'starting'));
// An error that repeats, on every key say, is one entry with a count, stored at most once a second.
let last = null, timer = 0;
function storeRepeats() {
  clearTimeout(timer); timer = 0;
  if (!last?.more) return;
  const list = errorLog(), e = list.find(x => x.id === last.id);
  if (e) { e.count += last.more; e.last = last.at; write(list); }
  last.more = 0;
}
function add(what, err, unexpected, place = '') {
  const kind = typeof err?.name === 'string' ? err.name.replace(/[^\w]/g, '').slice(0, 40) : '';
  const now = new Date().toISOString(), names = madeUpNames();
  const text = [what && clean(what, '', names), [kind, clean(err?.message ?? (err == null ? '' : err), kind, names)].filter(Boolean).join(': ')].filter(Boolean).join('. ');
  const places = placesIn(err?.stack), where = places.length || !place ? places : [place.replace(/^.*?(?=js\/)/, '')];
  const same = `${text}|${where[0] || ''}`;
  if (last?.same === same) { last.more++; last.at = now; if (!timer) timer = setTimeout(storeRepeats, 1000); return; }
  storeRepeats();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  last = { same, id, more: 0, at: now };
  write([{ id, at: now, last: now, count: 1, unexpected, text, where, view: VIEW(), version: VERSION }, ...errorLog()].slice(0, MOST));
}

let tellUnexpected = () => {};
export function onUnexpected(fn) { tellUnexpected = fn; }

export function startErrorLog() {
  // Logging an error must never cause another.
  const safely = (...args) => { try { add(...args); } catch (err) { console.warn('Fable couldn’t log an error:', err); } };
  keepWith((what, err) => safely(what, err, false));
  const early = window.fableEarly; if (!early) return;
  const take = ({ err, message, place }) => { safely('', err || { message }, true, place); tellUnexpected(); };
  early.tell = take;
  early.seen.forEach(take);
  window.addEventListener('pagehide', storeRepeats);
}
