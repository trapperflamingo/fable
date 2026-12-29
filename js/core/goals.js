// Goals that fit a writer's week (Customize › Goals; settings in js/core/prefs.js).
//
// Writing days: a day the writer didn't plan to write never breaks a streak, and writing on
// one still counts. Deadlines count writing days only, so "words needed per day" means per
// day the writer actually writes. A minutes goal measures time spent writing, taken from
// the writing sessions the app already records.
//
// Day keys are the YYYY-MM-DD keys the writing log uses (todayKey), and their weekday is
// read the same way, so the two never disagree about which day it is.
import { scopedValue } from './prefs.js';
import { todayKey } from './utils.js';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 86400000;
const keyTime = (k) => Date.parse(`${k}T00:00:00Z`);
const keyOf = (t) => new Date(t).toISOString().slice(0, 10);
export const weekdayOf = (k) => new Date(keyTime(k)).getUTCDay();

export const goalsOf = (meta) => scopedValue(meta, 'goals');
export const isWritingDay = (days, k) => !!days[weekdayOf(k)];
export const allDays = (days) => days.every(Boolean);

// Streaks over the log. Rest days are skipped: they neither extend nor break a run, unless
// the writer wrote on one, which counts.
export function streaksFor(log, days = [true, true, true, true, true, true, true]) {
  const written = Object.keys(log || {}).filter(k => log[k] > 0).sort();
  if (!written.length) return { cur: 0, longest: 0, avg: 0 };
  const avg = Math.round(written.reduce((s, k) => s + log[k], 0) / written.length);
  // Walk every calendar day from the first written day to today.
  const today = todayKey();
  let longest = 0, run = 0;
  for (let t = keyTime(written[0]), end = keyTime(today); t <= end; t += DAY_MS) {
    const k = keyOf(t);
    if (log[k] > 0) { run++; longest = Math.max(longest, run); }
    else if (isWritingDay(days, k) && k !== today) run = 0;
  }
  // The current run, counted back from today. Today itself doesn't break it before the
  // day is over.
  let cur = 0;
  for (let t = keyTime(today); t >= keyTime(written[0]); t -= DAY_MS) {
    const k = keyOf(t);
    if (log[k] > 0) cur++;
    else if (isWritingDay(days, k) && k !== today) break;
  }
  return { cur, longest: Math.max(longest, cur), avg };
}

// Writing days from today through the deadline, inclusive. At least 1, so "per day" is
// always a number.
// Null when there's no deadline, and 0 once it has passed.
export function writingDaysLeft(deadlineKey, days) {
  const today = todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadlineKey || '')) return null;
  if (deadlineKey < today) return 0;
  let n = 0;
  for (let t = keyTime(today), end = keyTime(deadlineKey); t <= end; t += DAY_MS) if (isWritingDay(days, keyOf(t))) n++;
  return Math.max(1, n);
}

// Where the recent pace lands, by writing day: the last windowDays calendar days' output is
// averaged over the writing days among them, and the finish is found by stepping forward
// writing days only.
export function finishFor(log, remaining, deadlineKey, days, windowDays = 7) {
  let sum = 0, wd = 0;
  for (let i = 0; i < windowDays; i++) {
    const k = keyOf(keyTime(todayKey()) - i * DAY_MS);
    sum += log[k] || 0;
    if (isWritingDay(days, k)) wd++;
  }
  const rate = sum / Math.max(1, wd);
  if (!remaining) return { rate, done: true };
  if (rate <= 0) return { rate: 0, unknown: true };
  const needed = Math.ceil(remaining / rate);
  let t = keyTime(todayKey()), counted = 0, guard = 0;
  while (counted < needed && guard < 3700) { if (isWritingDay(days, keyOf(t))) counted++; if (counted < needed) t += DAY_MS; guard++; }
  const finish = new Date(t);
  const driftDays = deadlineKey ? Math.round((t - keyTime(deadlineKey)) / DAY_MS) : null;
  return { rate: Math.round(rate), daysNeeded: needed, finish, driftDays };
}

// Minutes spent writing on a day, from the recorded sessions. A session with any writing
// in it counts for at least a minute.
export function minutesOn(meta, k = todayKey()) {
  let ms = 0;
  (meta.sessions || []).forEach(s => {
    if (String(s.start).slice(0, 10) !== k) return;
    const d = Math.max(0, Date.parse(s.end) - Date.parse(s.start));
    ms += Math.max(s.added > 0 || s.net !== 0 ? 60000 : 0, d);
  });
  return Math.round(ms / 60000);
}

// Today's goal, ready to show: what's measured, the amount so far and the target, and
// whether today is a rest day.
export function todayGoal(meta, craft, log) {
  const g = goalsOf(meta), k = todayKey();
  const rest = !isWritingDay(g.days, k);
  if (g.unit === 'minutes') return { unit: 'minutes', short: 'min', done: minutesOn(meta, k), target: g.minutes, rest, goals: g };
  return { unit: craft.unit, short: craft.unitShort, done: log[k] || 0, target: meta.dailyGoal || craft.daily, rest, goals: g };
}
