// One tab at a time for each project. Every tab keeps the whole open project in memory and
// saves its own copy, so the same project open twice would mean the last one to save wins.
//
// The tab using a project holds a lock on it, which the browser lets go of when the tab
// closes or crashes. Another tab can ask for it: the first saves, stops, and hands it over.
// Where the browser has no locks (an address without HTTPS), Fable works as if alone.
import { logged } from './problems.js';
import { inMemory } from './storage.js';

const locks = (!inMemory && navigator.locks) || null;
const channel = locks && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fable-projects') : null;
const lockName = (db) => `fable-project:${db}`;
const held = new Map(); // database name → lets go of its lock
let onAsked = async () => {}, onTaken = () => {};

// asked(db) runs, and is waited for, before a project is handed to another tab. taken(db)
// runs if it's taken without waiting, which happens when this tab was too slow to answer.
export function onHandOver({ asked, taken }) { onAsked = asked; onTaken = taken; }

// Resolves to whether this tab now holds the lock. wait: how long to wait for it.
function ask(db, { wait = 0, steal = false } = {}) {
  return new Promise((res) => {
    let letGo; const until = new Promise(r => { letGo = r; });
    const stop = new AbortController(), timer = wait ? setTimeout(() => stop.abort(), wait) : 0;
    const how = steal ? { steal: true } : wait ? { signal: stop.signal } : { ifAvailable: true };
    locks.request(lockName(db), how, (lock) => {
      clearTimeout(timer);
      if (!lock) { res(false); return undefined; }
      held.set(db, letGo); res(true);
      return until;
    }).catch((err) => {
      clearTimeout(timer);
      if (held.get(db) === letGo) { held.delete(db); onTaken(db); return; }
      if (err?.name !== 'AbortError') { logged('couldn’t check for other tabs')(err); res(true); return; }
      res(false);
    });
  });
}

// Whether another tab has it, without asking for it.
export async function inUse(db) {
  if (holds(db)) return false;
  try { return (await locks.query()).held.some(l => l.name === lockName(db)); } catch (_) { return false; /* claim() decides */ }
}
export const holds = (db) => !locks || held.has(db);
// False if another tab has it. The short wait is for a tab that's just closing or reloading.
export async function claim(db) { return holds(db) || await ask(db) || ask(db, { wait: 800 }); }
// Takes it from the tab that has it, after giving that tab time to save.
export async function takeOver(db) {
  if (holds(db)) return;
  channel?.postMessage({ give: db });
  if (!await ask(db, { wait: 4000 })) await ask(db, { steal: true });
}
export function release(db) { const letGo = held.get(db); held.delete(db); letGo?.(); }
export function releaseOthers(db) { [...held.keys()].forEach(k => { if (k !== db) release(k); }); }

if (channel) channel.onmessage = async ({ data }) => {
  const db = data?.give; if (!db || !held.has(db)) return;
  try { await onAsked(db); } catch (err) { logged('couldn’t finish saving before handing over')(err); }
  release(db);
};
