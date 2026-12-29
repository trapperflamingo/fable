// Analytics: progress and pacing, craft habits, and continuity.
//
// The view is split into three panels because it answers three different questions — am I on
// track, what are my habits, and is the manuscript self-consistent — and a single scroll had
// grown too long to scan. Every figure here is derived from the index the app already keeps;
// nothing new is stored.
import { renderWorkspace } from '../../core/calls.js';
import { countFieldFor, craftOf } from '../../core/craft.js';
import { firstStatus, itemNameOf, presenceKeys } from '../../core/customize.js';
import { $ } from '../../core/dom.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { wordFrequency } from '../../core/prose.js';
import { S, getManuscriptOutline, getManuscriptScenes, markMeta } from '../../core/state.js';
import { esc, todayKey } from '../../core/utils.js';
import { selectDoc, setView } from '../actions.js';
import { DAY_SHORT, allDays, finishFor, goalsOf, isWritingDay, streaksFor, writingDaysLeft } from '../../core/goals.js';
import { openCustomize } from '../customize-panel.js';
import { openFindModal } from '../find-replace.js';

const PANELS = [
  { id: 'progress', label: 'Progress' },
  { id: 'craft', label: 'Craft' },
  { id: 'continuity', label: 'Continuity' }
];

/* Analytics & Pacing (powered by ManuscriptIndexer) */
// The streak with every day a writing day. Progress uses streaksFor (js/core/goals.js),
// which skips the writer's rest days.
export function calcStreaks(log) {
  const days = Object.keys(log || {}).filter(k => log[k] > 0).sort();
  if (!days.length) return { cur: 0, longest: 0, avg: 0 };
  let longest = 1, run = 1;
  for (let i = 1; i < days.length; i++) {
    if (Math.round((new Date(days[i]) - new Date(days[i - 1])) / 86400000) === 1) { run++; longest = Math.max(longest, run); } else run = 1;
  }
  const today = todayKey(), yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  let cur = 0, d = new Date(log[today] > 0 ? today : (log[yest] > 0 ? yest : '1970-01-01'));
  while (log[d.toISOString().slice(0, 10)] > 0) { cur++; d.setDate(d.getDate() - 1); }
  return { cur, longest, avg: Math.round(days.reduce((s, k) => s + log[k], 0) / days.length) };
}

// What the writer is actually doing, rather than what they'd have to do. The existing
// "needed per day" figure only ever states an obligation; this says where the current pace
// lands, which is the number that changes a decision.
export function projectFinish(log, remaining, deadlineDate, windowDays = 7) {
  let sum = 0;
  for (let i = 0; i < windowDays; i++) {
    const k = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    sum += log[k] || 0;
  }
  const rate = sum / windowDays;
  if (!remaining) return { rate, done: true };
  if (rate <= 0) return { rate: 0, unknown: true };
  const daysNeeded = Math.ceil(remaining / rate);
  const finish = new Date(Date.now() + daysNeeded * 86400000);
  const target = deadlineDate ? new Date(deadlineDate) : null;
  const driftDays = target ? Math.round((finish - target) / 86400000) : null;
  return { rate: Math.round(rate), daysNeeded, finish, driftDays };
}

// Checks that need no new data: every one reads fields the Inspector already writes.
// Advisory only — a backwards story date may well be a deliberate flashback.
export function continuityIssues() {
  const scenes = getManuscriptScenes();
  const docs = S.state.documents.filter(d => !d.deleted);
  const tracked = presenceKeys(S.state.meta);
  const entities = docs.filter(d => tracked.includes(d.category));
  const byTitle = new Map(entities.map(e => [e.title.trim().toLowerCase(), e]));
  const usesPov = scenes.some(d => d.pov);
  const issues = [];

  let prevDated = null;
  scenes.forEach(d => {
    const entry = ManuscriptIndexer.get(d.id);
    const words = entry?.wordCount || 0;
    const mentions = entry?.entityMentions || {};

    // A viewpoint character who never appears in their own scene is usually a stale field.
    if (d.pov) {
      const ent = byTitle.get(d.pov.trim().toLowerCase());
      if (ent && words && !mentions[ent.id]) {
        issues.push({ kind: 'pov', docId: d.id, text: `“${d.title}” is told from ${d.pov}'s point of view, but ${d.pov} is never named in it.` });
      }
    } else if (usesPov && words) {
      issues.push({ kind: 'pov-missing', docId: d.id, text: `“${d.title}” has no point of view set, while the rest of the manuscript does.` });
    }

    // Status says it has been written; the page says otherwise.
    // The first status means "not started", so a document there isn't expected to have text.
    if (!words && d.status && d.status !== firstStatus(S.state.meta)) {
      issues.push({ kind: 'empty', docId: d.id, text: `“${d.title}” is marked ${d.status} but has no text yet.` });
    }

    if (d.storyDate) {
      // A scene the writer has already labelled a flashback is doing this on purpose.
      const declared = /flash ?back|flash ?forward|interlude|earlier|years? (?:before|earlier)/i
        .test(`${d.title} ${d.beatLabel || ''} ${d.synopsis || ''}`);
      if (prevDated && d.storyDate < prevDated.storyDate && !declared) {
        issues.push({ kind: 'date', docId: d.id, text: `“${d.title}” is dated ${d.storyDate}, earlier than “${prevDated.title}” (${prevDated.storyDate}) which comes before it. A flashback, or a typo.` });
      }
      prevDated = d;
    }
  });

  // An entity nobody refers to is either cut or never wired in.
  entities.forEach(e => {
    const used = scenes.some(d => (ManuscriptIndexer.get(d.id)?.entityMentions || {})[e.id]);
    if (!used) issues.push({ kind: 'orphan', docId: e.id, text: `${itemNameOf(S.state.meta, e.category)} “${e.title}” is never mentioned in any ${craftOf(S.state.meta.projectType).docNoun.toLowerCase()}.` });
  });

  return issues;
}

// Which entities appear where, straight from the mention counts the indexer already builds.
// The gap column is the point of it: a character absent for a long run of scenes is the kind
// of thing that is invisible while drafting.
export function presenceRows() {
  const scenes = getManuscriptScenes();
  const tracked = presenceKeys(S.state.meta);
  const entities = S.state.documents.filter(d => !d.deleted && tracked.includes(d.category));
  return entities.map(e => {
    const counts = scenes.map(d => (ManuscriptIndexer.get(d.id)?.entityMentions || {})[e.id] || 0);
    const present = counts.filter(Boolean).length;
    let first = -1, last = -1;
    counts.forEach((c, i) => { if (c) { if (first < 0) first = i; last = i; } });
    // Longest run of absence between a first and last appearance. Absence after the last
    // appearance isn't a gap inside the story, so it never counts.
    let gap = 0, gapFrom = -1, run = 0;
    for (let i = first; first >= 0 && i <= last; i++) {
      if (counts[i]) run = 0;
      else { run++; if (run > gap) { gap = run; gapFrom = i - run + 1; } }
    }
    return { entity: e, counts, present, gap, gapFrom, gapTo: gap ? gapFrom + gap - 1 : -1, first, last, total: counts.reduce((a, b) => a + b, 0) };
  }).filter(r => r.total > 0).sort((a, b) => b.total - a.total);
}

// Above this many scenes the map groups columns by chapter: past it each column gets too
// thin to read or tap on a desktop screen. Phones always group.
export const PRESENCE_GROUP_ABOVE = 60;

// Columns for the presence map. Ungrouped, one per scene. Grouped, one per run of scenes
// sharing a nearest chapter, in reading order; if that gives fewer than two groups or more
// than the threshold, scenes are split into equal blocks instead.
export function presenceGroups(scenes, grouped) {
  if (!grouped) return scenes.map((d, i) => ({ key: d.id, label: String(i + 1), title: d.title, from: i, to: i, single: true }));
  const folders = new Map(S.state.documents.filter(d => d.type === 'folder').map(d => [d.id, d]));
  const groups = [];
  scenes.forEach((d, i) => {
    const parent = d.parentId && folders.has(d.parentId) ? d.parentId : null;
    const g = groups[groups.length - 1];
    if (g && g.parent === parent) g.to = i;
    else groups.push({ parent, from: i, to: i });
  });
  let out;
  if (groups.length >= 2 && groups.length <= PRESENCE_GROUP_ABOVE && groups.some(g => g.parent)) {
    out = groups.map((g, n) => ({ key: g.parent ? `f:${g.parent}:${g.from}` : `loose:${g.from}`, label: String(n + 1), title: g.parent ? folders.get(g.parent).title : `${craftOf(S.state.meta.projectType).docPlural} ${g.from + 1}–${g.to + 1}`, from: g.from, to: g.to }));
  } else {
    const size = Math.max(1, Math.ceil(scenes.length / 40));
    out = [];
    for (let i = 0; i < scenes.length; i += size) {
      const to = Math.min(scenes.length - 1, i + size - 1);
      out.push({ key: `b:${i}`, label: String(out.length + 1), title: `${craftOf(S.state.meta.projectType).docPlural} ${i + 1}–${to + 1}`, from: i, to });
    }
  }
  out.forEach(g => { g.single = g.from === g.to; });
  return out;
}


export function renderAnalytics(root) {
  const tab = PANELS.some(p => p.id === S.analyticsTab) ? S.analyticsTab : 'progress';
  const c = craftOf(S.state.meta.projectType);
  const field = countFieldFor(S.state.meta.projectType);
  const scenes = getManuscriptScenes();
  const totalW = ManuscriptIndexer.totalManuscriptWords(S.state.documents, field);

  const strip = PANELS.map(p => `<button class="tab-btn ${p.id === tab ? 'active' : ''}" data-an-tab="${p.id}">${p.label}</button>`).join('');
  root.innerHTML = `<div class="view-scroll"><div class="flex flex-col gap-3 mx-auto container-wide">
      <div class="flex justify-between items-center wrap gap-2">
        <h2 class="m-0 fs-lg">Manuscript Analytics</h2>
        <div class="tab-bar">${strip}</div>
      </div>
      <div id="an-panel" class="flex flex-col gap-3"></div>
    </div></div>`;

  root.querySelectorAll('[data-an-tab]').forEach(b => b.onclick = () => {
    S.analyticsTab = b.dataset.anTab;
    renderWorkspace();
  });

  const panel = $('an-panel');
  if (tab === 'progress') renderProgress(panel, { c, field, scenes, totalW });
  else if (tab === 'craft') renderCraft(panel, { c, scenes, totalW, field });
  else renderContinuity(panel, { c });
}

/* ---------- Sessions ---------- */
const SESSION_LIST = 8;
const fmtMins = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const sessionMins = (x) => Math.max(1, Math.round((Date.parse(x.end) - Date.parse(x.start)) / 60000));
const PARTS = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 22], ['Night', 22, 29]];
const partOf = (iso) => { let h = new Date(iso).getHours(); if (h < 5) h += 24; return PARTS.find(([, a, b]) => h >= a && h < b)[0]; };

// Summary of the last 30 days and the most recent sessions. Averages of output only use
// sessions counted in the project's current unit, so a switch from words to lines doesn't
// mix the two.
export function sessionsSummary(list, unit, now = Date.now()) {
  const real = (list || []).filter(x => x.added > 0 || x.net !== 0);
  const month = real.filter(x => now - Date.parse(x.end) <= 30 * 86400000);
  const same = month.filter(x => x.unit === unit);
  const byPart = {};
  same.forEach(x => { const p = partOf(x.start); byPart[p] = (byPart[p] || 0) + x.added; });
  const best = Object.entries(byPart).sort((a, b) => b[1] - a[1])[0];
  return {
    all: real.length, month: month.length,
    avgMins: month.length ? Math.round(month.reduce((n, x) => n + sessionMins(x), 0) / month.length) : 0,
    avgNet: same.length ? Math.round(same.reduce((n, x) => n + x.net, 0) / same.length) : 0,
    best: best && same.length >= 3 ? best[0] : null,
    recent: real.slice(-SESSION_LIST).reverse()
  };
}

function sessionsCard(c) {
  const sm = sessionsSummary(S.state.meta.sessions, c.unit);
  const head = `<div class="flex justify-between items-center wrap gap-2 mb-3"><strong>Writing Sessions</strong><span class="muted fs-sm">${sm.all ? `${sm.all} recorded` : ''}</span></div>`;
  if (!sm.all) return `<div class="card">${head}<div class="muted fs-base">Your sessions will appear here. A session starts when you write in the manuscript and ends after 10 minutes without writing.</div></div>`;
  const title = (id) => S.state.documents.find(d => d.id === id && !d.deleted);
  const live = (x) => Date.now() - Date.parse(x.end) < 10 * 60000;
  const when = (x) => {
    const a = new Date(x.start), b = new Date(x.end);
    const day = a.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const t = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day} · ${t(a)}–${live(x) ? 'now' : t(b)}`;
  };
  const stat = (label, value, tone) => `<div><div class="label-xs">${label}</div><div class="mono ${tone} fs-lg font-bold mt-1">${value}</div></div>`;
  return `<div class="card">
      ${head}
      <div class="ses-stats">
        ${stat('Last 30 days', `${sm.month} session${sm.month === 1 ? '' : 's'}`, 'cyan')}
        ${stat('Typical length', sm.month ? fmtMins(sm.avgMins) : '—', 'gold')}
        ${stat(`Typical ${esc(c.unit)}`, sm.avgNet ? `${sm.avgNet > 0 ? '+' : ''}${sm.avgNet.toLocaleString()}` : '—', 'pink')}
        ${stat('Best time of day', sm.best || '<span class="muted fs-sm font-semibold">after 3 sessions</span>', 'violet')}
      </div>
      <div class="flex flex-col mt-3 ses-list">${sm.recent.map(x => {
        const docs = x.docs.map(title).filter(Boolean);
        return `<div class="ses-row">
          <span class="ses-when">${esc(when(x))}${live(x) ? ' <span class="pill pink">now</span>' : ''}</span>
          <span class="mono muted ses-len">${fmtMins(sessionMins(x))}</span>
          <span class="mono ses-net ${x.net > 0 ? 'green' : x.net < 0 ? 'pink' : 'muted'}">${x.net > 0 ? '+' : ''}${x.net.toLocaleString()} ${esc(x.unit)}</span>
          <span class="ses-docs truncate">${docs.slice(0, 2).map(d => `<button class="cyan" data-ses-doc="${d.id}">${esc(d.title)}</button>`).join('<span class="muted">, </span>')}${docs.length > 2 ? `<span class="muted"> +${docs.length - 2} more</span>` : ''}</span>
        </div>`;
      }).join('')}</div>
    </div>`;
}

/* ---------- Progress ---------- */
function renderProgress(panel, { c, field, scenes, totalW }) {
  // The log counts in whatever unit the project had on each day. After a type change only
  // days since the change are averaged or projected from; streaks span the whole history,
  // and the change day counts if anything was written before the switch.
  const log = S.state.writingLog, changes = S.state.meta.typeChanges || [];
  const since = changes.length ? changes[changes.length - 1].date : null;
  const sinceLog = since ? Object.fromEntries(Object.entries(log).filter(([k]) => k >= since)) : log;
  const streakLog = { ...log };
  changes.forEach(x => { if (x.dayBefore > 0) streakLog[x.date] = Math.max(streakLog[x.date] || 0, 1); });
  const goals = goalsOf(S.state.meta), days = goals.days, everyDay = allDays(days);
  const st = { ...streaksFor(streakLog, days), avg: calcStreaks(sinceLog).avg };
  // Which craft a day was logged under.
  const craftOn = (k) => {
    for (let i = changes.length - 1; i >= 0; i--) if (k >= changes[i].date) return craftOf(changes[i].to);
    return changes.length ? craftOf(changes[0].from) : c;
  };
  const changeOn = new Map(changes.map(x => [x.date, x]));
  // Shades are relative to the daily goal, so a poet's 12 lines read the way a novelist's
  // 1,000 words do (for a 1,000-word goal: 400, 800 and 1,200, as before).
  const now = new Date(); let hm = '';
  for (let i = 111; i >= 0; i--) {
    const dt = new Date(now); dt.setDate(now.getDate() - i);
    const k = dt.toISOString().slice(0, 10), w = log[k] || 0, dc = craftOn(k);
    const dg = (k >= (since || '') ? S.state.meta.dailyGoal : null) || dc.daily;
    const cls = w >= dg * 1.2 ? 'hm-4' : w >= dg * 0.8 ? 'hm-3' : w >= dg * 0.4 ? 'hm-2' : w > 0 ? 'hm-1' : '';
    const ch = changeOn.get(k);
    const note = ch ? ` · changed to ${craftOf(ch.to).label}` : '';
    const rest = !everyDay && !isWritingDay(days, k) ? ' hm-rest' : '';
    hm += `<div class="hm-cell ${cls}${ch ? ' hm-switch' : ''}${rest}" role="button" tabindex="-1" data-hm-day="${k}" data-hm-words="${w}" data-hm-unit="${dc.unit}" data-hm-one="${dc.unitOne}" data-hm-note="${esc(note)}" title="${k}: ${w.toLocaleString()} ${dc.unit}${esc(note)}"></div>`;
  }

  // Only writing days count toward the deadline.
  const daysLeft = writingDaysLeft(S.state.meta.deadlineDate, days);
  const remW = Math.max(0, (S.state.meta.wordGoal || c.goal) - totalW);
  const reqDay = daysLeft ? Math.ceil(remW / daysLeft) : null;
  const sinceDays = since ? Math.max(1, Math.round((Date.parse(todayKey()) - Date.parse(since)) / 86400000) + 1) : 7;
  const proj = everyDay ? projectFinish(sinceLog, remW, S.state.meta.deadlineDate, Math.min(7, sinceDays))
    : finishFor(sinceLog, remW, S.state.meta.deadlineDate, days, Math.min(7, sinceDays));

  let projHtml;
  if (proj.done) projHtml = `<span class="green">●</span> Goal reached — ${totalW.toLocaleString()} ${c.unit}.`;
  else if (proj.unknown) projHtml = `<span class="muted">●</span> No ${c.unit} logged ${since && sinceDays < 7 ? `since this became a ${esc(c.short)}` : 'in the last 7 days'}, so there's no pace to project from.`;
  else {
    const when = proj.finish.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const drift = proj.driftDays;
    const dot = drift == null ? 'cyan' : drift <= 0 ? 'green' : drift <= 7 ? 'gold' : 'pink';
    const verdict = drift == null ? ''
      : drift <= 0 ? ` — ${Math.abs(drift)} day${Math.abs(drift) === 1 ? '' : 's'} ahead of your target`
        : ` — ${drift} day${drift === 1 ? '' : 's'} past your target`;
    projHtml = `<span class="${dot}">●</span> At your recent pace of <strong>${proj.rate.toLocaleString()} ${c.unit}/${everyDay ? 'day' : 'writing day'}</strong> you'll finish about <strong>${esc(when)}</strong>${verdict}.`;
  }

  panel.innerHTML = `
      <div class="grid-4">
        <div class="card"><div class="label-xs">Current Streak</div><div class="mono pink fs-xl font-extrabold mt-1">${st.cur}d</div></div>
        <div class="card"><div class="label-xs">Longest Streak</div><div class="mono gold fs-xl font-extrabold mt-1">${st.longest}d</div></div>
        <div class="card"><div class="label-xs">Manuscript ${esc(c.unit[0].toUpperCase() + c.unit.slice(1))}</div><div class="mono cyan fs-xl font-extrabold mt-1">${totalW.toLocaleString()}</div></div>
        <div class="card"><div class="label-xs">Daily Average</div><div class="mono violet fs-xl font-extrabold mt-1">${st.avg.toLocaleString()}</div></div>
      </div>

      <div class="grid-2 grid-fit">
        <div class="card">
          <div class="flex justify-between mb-2"><strong>16-Week Activity Heatmap</strong><span id="hm-read" class="muted fs-sm">Select a day</span></div>
          <div id="hm-grid" class="heatmap-grid">${hm}</div>
        </div>
        <div class="card flex flex-col gap-2">
          <div class="flex justify-between items-center"><strong>Deadline Pacing</strong>${reqDay == null ? '' : `<span class="pill ${reqDay <= S.state.meta.dailyGoal ? 'cyan' : 'pink'}">${reqDay.toLocaleString()} ${c.unitShort}/${everyDay ? 'day' : 'writing day'} needed</span>`}</div>
          <div class="grid-2">
            <div><div class="label-xs mb-1">${esc(c.unit[0].toUpperCase() + c.unit.slice(1))} Goal</div><input id="an-goal" type="number" class="input mono" value="${S.state.meta.wordGoal}" /></div>
            <div><div class="label-xs mb-1">Target Date</div><input id="an-date" type="date" class="input mono" value="${esc(S.state.meta.deadlineDate || '')}" /></div>
          </div>
          <div class="muted fs-sm">${remW.toLocaleString()} ${c.unit} remaining${daysLeft ? ` across ${daysLeft} ${everyDay ? (daysLeft === 1 ? 'day' : 'days') : (daysLeft === 1 ? 'writing day' : 'writing days')}` : daysLeft === 0 ? ', and the target date has passed' : ''}.${everyDay ? '' : ` <button class="link-btn" id="an-days">Writing days: ${esc(days.map((on, i) => (on ? DAY_SHORT[i] : '')).filter(Boolean).join(', '))}</button>`}</div>
          <div class="fs-sm border-t pt-2">${projHtml}</div>
        </div>
      </div>

      <div class="card">
        <div class="font-bold mb-3">${esc(c.docNoun)} ${esc(c.unit[0].toUpperCase() + c.unit.slice(1))}-Count Pacing</div>
        <div id="pacing-host" class="overflow-x-auto"><svg id="pacing-svg" height="164" role="img" aria-label="${esc(c.unit)} per ${esc(c.docNoun.toLowerCase())}"></svg></div>
      </div>
      ${sessionsCard(c)}`;

  panel.querySelectorAll('[data-ses-doc]').forEach(b => b.onclick = () => { selectDoc(b.dataset.sesDoc); setView('editor'); });
  $('an-goal').onchange = (e) => { S.state.meta.wordGoal = Math.max(10, parseInt(e.target.value, 10) || c.goal); markMeta(); renderWorkspace(); };
  $('an-date').onchange = (e) => { S.state.meta.deadlineDate = e.target.value; markMeta(); renderWorkspace(); };
  const daysBtn = $('an-days');
  if (daysBtn) daysBtn.onclick = () => openCustomize('goals');

  const hmGrid = $('hm-grid'), hmRead = $('hm-read');
  if (hmGrid && hmRead) {
    const readCell = (e) => {
      const cell = e.target.closest('[data-hm-day]');
      if (!cell) return;
      const w = Number(cell.dataset.hmWords) || 0;
      hmRead.textContent = `${cell.dataset.hmDay} · ${w.toLocaleString()} ${w === 1 ? cell.dataset.hmOne : cell.dataset.hmUnit}${cell.dataset.hmNote || ''}`;
    };
    hmGrid.addEventListener('pointerdown', readCell);
    hmGrid.addEventListener('mousemove', readCell);
  }

  const maxW = Math.max(200, ...scenes.map(d => ManuscriptIndexer.get(d.id)?.[field] || 0));
  const drawPacing = () => {
    const host = $('pacing-host'), svg = $('pacing-svg');
    if (!host || !svg) return;
    const n = scenes.length;
    if (!n) { svg.innerHTML = ''; svg.setAttribute('width', 0); return; }
    const gap = 16, plotH = 140, padX = 16;
    const avail = Math.max(260, host.clientWidth);
    const bw = Math.min(110, Math.max(38, Math.floor((avail - padX * 2 - gap * (n - 1)) / n)));
    const width = Math.max(avail, padX * 2 + n * bw + gap * (n - 1));
    const chars = Math.max(6, Math.floor(bw / 6));
    svg.setAttribute('width', width);
    svg.setAttribute('height', plotH + 24);
    svg.innerHTML = scenes.map((d, i) => {
      const wc = ManuscriptIndexer.get(d.id)?.[field] || 0;
      const bh = Math.max(4, Math.round((wc / maxW) * (plotH - 20)));
      const x = padX + i * (bw + gap), y = plotH - bh, cx = x + bw / 2;
      const label = d.title.length > chars ? d.title.slice(0, chars - 1) + '…' : d.title;
      return `<g data-open-doc="${d.id}" class="cursor-pointer"><title>${esc(d.title)} — ${wc} ${esc(c.unit)}</title>
        <rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="6" fill="var(--cyan)" fill-opacity="0.78"/>
        <text x="${cx}" y="${y - 5}" text-anchor="middle" fill="var(--text-1)" font-size="11" class="mono">${wc}</text>
        <text x="${cx}" y="${plotH + 14}" text-anchor="middle" fill="var(--text-2)" font-size="11">${esc(label)}</text>
      </g>`;
    }).join('');
  };
  drawPacing();
  if (typeof ResizeObserver !== 'undefined') {
    S.activeResizeObs = new ResizeObserver(drawPacing);
    S.activeResizeObs.observe($('pacing-host'));
  }
  $('pacing-host').addEventListener('click', (e) => {
    const g = e.target.closest('[data-open-doc]');
    if (g) { selectDoc(g.dataset.openDoc); setView('editor'); }
  });
}

/* ---------- Craft ---------- */
function renderCraft(panel, { c, scenes, totalW, field }) {
  const totalDlg = scenes.reduce((s, d) => s + (ManuscriptIndexer.get(d.id)?.dialogueWords || 0), 0);
  const words = ManuscriptIndexer.totalManuscriptWords(S.state.documents, 'wordCount');
  const dlgPct = words ? Math.min(100, Math.round((totalDlg / words) * 100)) : 0;

  const povMap = {};
  scenes.forEach(d => { const p = d.pov || 'Unassigned'; povMap[p] = (povMap[p] || 0) + (ManuscriptIndexer.get(d.id)?.[field] || 0); });
  const povEnt = Object.entries(povMap).sort((a, b) => b[1] - a[1]);
  const cols = ['var(--cyan)', 'var(--pink)', 'var(--gold)', 'var(--violet)'];

  const freq = wordFrequency(scenes.map(d => d.content));
  const peak = freq.top[0]?.n || 1;

  panel.innerHTML = `
      ${c.reflow ? `<div class="grid-2 grid-fit">
        <div class="card">
          <div class="font-bold mb-3">POV Balance</div>
          <div class="flex rounded-pill overflow-hidden bg-2 mb-3 ratio-bar">
            ${povEnt.map(([p, w], i) => `<div style="width:${totalW ? (w / totalW) * 100 : 0}%;background:${cols[i % 4]};"></div>`).join('')}
          </div>
          ${povEnt.map(([p, w], i) => `<div class="flex justify-between fs-base mb-1"><span><span class="inline-block rounded-pill mr-2 dot" style="background:${cols[i % 4]};"></span>${esc(p)}</span><span class="mono muted">${w.toLocaleString()} (${totalW ? Math.round((w / totalW) * 100) : 0}%)</span></div>`).join('')}
        </div>
        <div class="card">
          <div class="font-bold mb-3">Dialogue vs. Narration</div>
          <div class="flex justify-between fs-base mb-2"><span class="cyan">Dialogue ${dlgPct}%</span><span class="pink">Narration ${100 - dlgPct}%</span></div>
          <div class="flex rounded-pill overflow-hidden ratio-bar"><div class="bg-cyan" style="width:${dlgPct}%;"></div><div class="bg-pink" style="width:${100 - dlgPct}%;"></div></div>
        </div>
      </div>` : ''}

      <div class="card">
        <div class="flex justify-between items-center wrap gap-2 mb-1">
          <strong>Most-Used Words</strong>
          <span class="muted fs-sm">Across the whole manuscript · common words excluded</span>
        </div>
        <div class="muted fs-sm mb-3">Select a word to find every use of it.</div>
        ${freq.top.length ? `<div class="freq-list">${freq.top.map(w => `
          <button class="freq-row" data-freq="${esc(w.word)}" title="Find “${esc(w.word)}”">
            <span class="freq-word">${esc(w.word)}</span>
            <span class="freq-bar"><span style="width:${Math.round((w.n / peak) * 100)}%"></span></span>
            <span class="mono muted freq-n">${w.n.toLocaleString()}</span>
            <span class="mono muted freq-rate">${w.per1k}/1k</span>
          </button>`).join('')}</div>` : '<div class="muted">Not enough text yet.</div>'}
      </div>`;

  panel.querySelectorAll('[data-freq]').forEach(b => b.onclick = () => {
    // Opens Find & Replace already searching for the word, so the next step is one click.
    openFindModal();
    const q = $('fr-q');
    if (q) { q.value = b.dataset.freq; q.dispatchEvent(new Event('input', { bubbles: true })); q.focus(); }
  });
}

/* ---------- Continuity ---------- */
// Chapters opened in the presence map; kept while the app is open.
const pmOpen = new Set();
// A long manuscript can raise dozens of prompts; the first few are shown until asked.
const ISSUES_SHOWN = 8;
let pmAllIssues = false;
function renderContinuity(panel, { c }) {
  const issues = continuityIssues();
  const rows = presenceRows();
  const scenes = getManuscriptScenes();
  const chapters = getManuscriptOutline().filter(i => i.type === 'folder').length;

  const KIND = { pov: 'Point of view', 'pov-missing': 'Point of view', empty: 'Empty', date: 'Story date', orphan: 'Unused' };
  const TONE = { pov: 'pink', 'pov-missing': 'gold', empty: 'gold', date: 'cyan', orphan: 'violet' };

  // Columns: one per scene, or per chapter when there are too many scenes or the screen
  // is a phone. Opened chapters show their scenes inline.
  const phone = window.matchMedia?.('(max-width: 640px)').matches;
  const grouped = scenes.length > PRESENCE_GROUP_ABOVE || phone;
  const groups = presenceGroups(scenes, grouped);
  const anyGrouped = groups.some(g => !g.single);
  const inGap = (r, i) => r.gap && i >= r.gapFrom && i <= r.gapTo;
  const sceneCell = (r, ri, i) => {
    const n = r.counts[i], lvl = !n ? 0 : n >= 8 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : 1;
    return `<span class="pm-cell${lvl ? ` pm-${lvl}` : ''}${!n && inGap(r, i) ? ' pm-gap' : ''}" data-pm="${ri}:${i}:${i}" title="${esc(scenes[i].title)}: ${n ? `${n} mention${n === 1 ? '' : 's'}` : 'not present'}"></span>`;
  };
  const groupCell = (r, ri, g) => {
    let here = 0;
    for (let i = g.from; i <= g.to; i++) if (r.counts[i]) here++;
    const len = g.to - g.from + 1, f = here / len;
    const lvl = !here ? 0 : f > 0.75 ? 4 : f > 0.5 ? 3 : f > 0.25 ? 2 : 1;
    const gapAll = !here && inGap(r, g.from) && inGap(r, g.to);
    return `<span class="pm-cell pm-wide${lvl ? ` pm-${lvl}` : ''}${gapAll ? ' pm-gap' : ''}" data-pm="${ri}:${g.from}:${g.to}" title="${esc(g.title)}: in ${here} of ${len}"></span>`;
  };
  const rowGrid = (r, ri) => groups.map(g => {
    if (g.single) return sceneCell(r, ri, g.from);
    if (!pmOpen.has(g.key)) return groupCell(r, ri, g);
    let h = '';
    for (let i = g.from; i <= g.to; i++) h += sceneCell(r, ri, i);
    return `<span class="pm-open">${h}</span>`;
  }).join('');
  // Header: chapter numbers, each the width of its column; an open chapter spans its scenes.
  const head = anyGrouped ? `<span class="pm-grid pm-head">${groups.map(g => {
    if (g.single) return '<span class="pm-cell pm-blank"></span>';
    const open = pmOpen.has(g.key), len = g.to - g.from + 1;
    return `<button class="pm-hbtn${open ? ' is-open' : ''}" data-pm-group="${esc(g.key)}" aria-expanded="${open}" title="${esc(g.title)} · ${len} ${esc(len === 1 ? c.docNoun.toLowerCase() : c.docPlural.toLowerCase())}${open ? ' · click to close' : ' · click to open'}" ${open ? `style="width:${len * 12 + (len - 1) * 2 + 4}px;"` : ''}>${esc(g.label)}${open ? ' ▾' : ''}</button>`;
  }).join('')}</span>` : 'Appearances in order';
  const unitDocs = esc(c.docPlural.toLowerCase()), unitDoc = esc(c.docNoun.toLowerCase());
  const folderWord = esc(c.folderNoun.toLowerCase());
  const explain = anyGrouped
    ? `Each column is a ${groups.some(g => g.key.startsWith('f:')) ? folderWord : `block of ${unitDocs}`}, in reading order; the brighter it is, the more of its ${unitDocs} they're in. Click a number to open it.`
    : `Each column is one ${unitDoc} in reading order.`;

  panel.innerHTML = `
      <div class="card">
        <div class="flex justify-between items-center wrap gap-2 mb-3">
          <strong>Continuity</strong>
          <span class="pill ${issues.length ? 'pink' : 'cyan'}">${issues.length || 'No'} thing${issues.length === 1 ? '' : 's'} to look at</span>
        </div>
        ${issues.length ? `<div class="flex flex-col gap-2">${(pmAllIssues ? issues : issues.slice(0, ISSUES_SHOWN)).map(i => `
          <button class="cont-row" data-jump="${i.docId}">
            <span class="pill ${TONE[i.kind] || ''} flex-none">${KIND[i.kind] || ''}</span>
            <span class="cont-text">${esc(i.text)}</span>
          </button>`).join('')}</div>
          ${issues.length > ISSUES_SHOWN ? `<button id="cont-more" class="btn btn-surface mt-2">${pmAllIssues ? 'Show fewer' : `Show all ${issues.length}`}</button>` : ''}
          <div class="muted fs-sm mt-3">These are prompts, not errors — a date that runs backwards may be exactly what you meant.</div>`
      : `<div class="muted fs-base">Nothing stands out. Point-of-view fields match who appears, story dates run forward, and every character and location is referred to somewhere.</div>`}
      </div>

      <div class="card">
        <div class="flex justify-between items-center wrap gap-2 mb-1">
          <strong>Who Appears Where</strong>
          <span class="muted fs-sm">${scenes.length} ${esc(scenes.length === 1 ? c.docNoun.toLowerCase() : c.docPlural.toLowerCase())}${chapters ? ` · ${chapters} ${esc(chapters === 1 ? c.folderNoun.toLowerCase() : c.folderPlural.toLowerCase())}` : ''}</span>
        </div>
        <div class="muted fs-sm mb-3">${explain} Longest absence counts the ${unitDocs} between a first and last appearance where they're missing, and is marked in pink along the row.</div>
        ${rows.length ? `<div class="scroll"><table class="presence-map">
          <thead><tr><th>Name</th><th class="pm-grid-head">${head}</th><th>In</th><th>Last seen</th><th>Longest absence</th></tr></thead>
          <tbody>${rows.map((r, ri) => `<tr>
            <td><button class="cyan font-semibold" data-jump="${r.entity.id}">${esc(r.entity.title)}</button></td>
            <td><span class="pm-grid">${rowGrid(r, ri)}</span></td>
            <td class="mono muted">${r.present}</td>
            <td class="pm-last-cell"><button class="pm-last" data-jump="${scenes[r.last].id}" title="${unitDoc} ${r.last + 1}: ${esc(scenes[r.last].title)}">${esc(scenes[r.last].title)}</button></td>
            <td class="mono ${r.gap >= 5 ? 'pink' : 'muted'}" ${r.gap ? `title="${unitDocs} ${r.gapFrom + 1}–${r.gapTo + 1}"` : ''}>${r.gap || '—'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <div id="pm-read" class="pm-read muted fs-sm" aria-live="polite">Select a square to see which ${unitDocs} it covers.</div>` : `<div class="muted fs-base">No characters or locations are referred to yet. Mention one with [[double brackets]] and it will show up here.</div>`}
      </div>`;

  const more = $('cont-more');
  if (more) more.onclick = () => { pmAllIssues = !pmAllIssues; renderContinuity(panel, { c }); };

  // A square lists the scenes it stands for, each a link straight to that scene.
  const map = panel.querySelector('.presence-map'), read = $('pm-read');
  if (map && read) map.addEventListener('click', (e) => {
    const hb = e.target.closest('[data-pm-group]');
    if (hb) { const k = hb.dataset.pmGroup; if (pmOpen.has(k)) pmOpen.delete(k); else pmOpen.add(k); renderContinuity(panel, { c }); return; }
    const cellEl = e.target.closest('[data-pm]');
    if (!cellEl) return;
    const [ri, from, to] = cellEl.dataset.pm.split(':').map(Number), r = rows[ri];
    const span = scenes.slice(from, to + 1).map((d, k) => ({ d, n: r.counts[from + k] }));
    const where = from === to ? `${c.docNoun} ${from + 1}` : (groups.find(g => g.from === from && g.to === to)?.title || `${unitDocs} ${from + 1}–${to + 1}`);
    const here = span.filter(x => x.n);
    read.innerHTML = `<strong class="text-1">${esc(r.entity.title)}</strong> · ${esc(where)}: ${here.length
      ? here.map(x => `<button class="cyan" data-jump="${x.d.id}">${esc(x.d.title)}</button>${span.length > 1 ? '' : ` <span class="muted">(${x.n} mention${x.n === 1 ? '' : 's'})</span>`}`).join('<span class="muted"> · </span>') + (span.length > 1 ? ` <span class="muted">— in ${here.length} of ${span.length}</span>` : '')
      : `not present${span.length === 1 ? ` in <button class="cyan" data-jump="${span[0].d.id}">${esc(span[0].d.title)}</button>` : ` in any of its ${span.length} ${unitDocs}`}.`}`;
    read.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => { selectDoc(b.dataset.jump); setView('editor'); });
  });

  panel.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => { selectDoc(b.dataset.jump); setView('editor'); });
}
