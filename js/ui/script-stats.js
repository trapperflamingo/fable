// Whole-script figures for screenplay projects: where each scene starts, how long it runs,
// and the script's pages and screen time against its format's usual length.
//
// Worked out from every scene in manuscript order, so they're cached on the text that
// produced them and refreshed at most a few times a second while typing.
import { craftOf } from '../core/craft.js';
import { avSeconds, formatEighths, formatOf, formatRuntime, parseAV, scriptTotals } from '../core/screenplay.js';
import { S, getManuscriptOutline, markMeta } from '../core/state.js';
import { UndoStack } from '../core/undo.js';

export const isScriptProject = () => !!craftOf(S.state.meta.projectType).script;
export const isAVScript = () => isScriptProject() && S.state.meta.scriptFormat === 'av';

let cache = { sig: '', at: 0, value: null, timer: 0 };
let onRefresh = () => {};
// Whoever shows the figures (the status bar and Tome) redraws through this.
export function onScriptStats(fn) { onRefresh = fn; }
const outline = () => getManuscriptOutline();

export function scriptTotalsNow() {
  if (!isScriptProject()) return null;
  const items = outline();
  const av = isAVScript(), fmt = S.state.meta.scriptFormat;
  const sig = `${av}|${fmt}|${items.map(it => `${it.doc.id}:${it.type}:${it.doc.title.length}:${it.doc.content.length}:${it.doc.updatedAt || ''}`).join(',')}`;
  const now = Date.now();
  if (cache.value && (cache.sig === sig || now - cache.at < 250)) {
    // Typing faster than the figures refresh: catch up once it pauses.
    if (cache.sig !== sig && !cache.timer) cache.timer = setTimeout(() => { cache.timer = 0; cache.at = 0; onRefresh(); }, 280);
    return cache.value;
  }
  clearTimeout(cache.timer);
  cache = { sig, at: now, value: scriptTotals(items, av, fmt), timer: 0 };
  return cache.value;
}

// One scene's length, for the Tome and Outliner: eighths of a page, or seconds for AV.
export function sceneLength(doc) {
  const t = scriptTotalsNow();
  const p = t?.per.find(x => x.id === doc.id);
  if (!t) return '';
  if (t.av) return formatRuntime((p ? p.seconds : avSeconds(parseAV(doc.content))) / 60);
  return p ? formatEighths(p.eighths) : '';
}

export function sceneMinutes(doc) {
  const t = scriptTotalsNow();
  const p = t?.per.find(x => x.id === doc.id);
  return p && !t.av && p.eighths ? formatRuntime(p.eighths / 8) : '';
}

// The status line: this scene, then the whole script against the format's usual length.
export function statusLine(doc) {
  const t = scriptTotalsNow(); if (!t) return '';
  const f = formatOf(S.state.meta.scriptFormat);
  const p = t.per.find(x => x.id === doc?.id);
  const [lo, hi] = f.minutes;
  const range = lo < 1 ? `${Math.round(lo * 60)} sec–${hi} min` : `${lo}–${hi} min`;
  if (t.av) return `${p ? `This section ${formatRuntime(p.seconds / 60)} · ` : ''}Script ${formatRuntime(t.minutes)} (${f.short} ${range})`;
  const scene = p && p.eighths ? `This scene ${formatEighths(p.eighths)} pg · ${formatRuntime(p.eighths / 8)} · ` : '';
  return `${scene}Script ${Math.max(1, Math.ceil(t.pages - 0.001))} pp · ${formatRuntime(t.minutes)} (${f.short} ${range})`;
}

export function setScriptFormat(to) {
  const meta = S.state.meta, was = meta.scriptFormat;
  if (was === to) return;
  const apply = (v) => async () => { meta.scriptFormat = v; markMeta(); cache.at = 0; const { refreshAll } = await import('./actions.js'); refreshAll(); };
  apply(to)();
  UndoStack.push({ label: 'change script format', undo: apply(was), redo: apply(to) });
}
