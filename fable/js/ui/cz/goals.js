// Customize › Goals: which days are writing days, whether the daily goal is counted in the
// project's unit or in minutes, and this project's own targets.
import { renderWorkspace } from '../../core/calls.js';
import { craftOf } from '../../core/craft.js';
import { $, toast } from '../../core/dom.js';
import { DAY_NAMES, DAY_SHORT, todayGoal, writingDaysLeft } from '../../core/goals.js';
import { GOAL_DEFAULTS, MINUTE_LIMITS, scopedValue, setScopedValue } from '../../core/prefs.js';
import { ManuscriptIndexer } from '../../core/indexer.js';
import { countFieldFor } from '../../core/craft.js';
import { S, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { updateInPlaceMetrics } from '../book.js';
import { bindScope, scopeBar, seg } from './common.js';

const cur = () => scopedValue(S.state.meta, 'goals');
function after(ctx) {
  markMeta(); updateInPlaceMetrics(null);
  if (S.state.meta.activeView === 'analytics') renderWorkspace();
  ctx.redraw();
}
function save(next, ctx) {
  if (!setScopedValue(S.state.meta, 'goals', next)) toast('Couldn’t save: this device’s storage is full');
  after(ctx);
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function goalsHtml() {
  const meta = S.state.meta, c = craftOf(meta.projectType), g = cur();
  const tg = todayGoal(meta, c, S.state.writingLog);
  const total = ManuscriptIndexer.totalManuscriptWords(S.state.documents, countFieldFor(meta.projectType));
  const left = Math.max(0, (meta.wordGoal || c.goal) - total), wd = writingDaysLeft(meta.deadlineDate, g.days);
  const n = g.days.filter(Boolean).length;
  return `${scopeBar('goals')}
    <section class="cz-sec">
      <div class="cz-title">Writing days</div>
      <div class="cz-hint">Days you mean to write. A day off doesn’t break your streak, writing on one still counts, and deadlines count only these days.</div>
      <div class="cz-days" role="group"
        aria-label="Writing days">${g.days.map((on, i) =>
        `<button class="cz-day${on ? ' on' : ''}" aria-pressed="${on}" data-day="${i}" title="${DAY_NAMES[i]}">${DAY_SHORT[i]}</button>`)
        .join('')}</div>
      <div class="cz-hint">${n === 7 ? 'Every day.' : `${n} day${n === 1 ? '' : 's'} a week.`}</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">Daily goal</div>
      ${seg('Daily goal measured in', g.unit, [['count', cap(c.unit)], ['minutes', 'Minutes writing']], 'data-goal-unit')}
      <div class="cz-row cz-goal-amt">
        ${g.unit === 'minutes'
          ? `<input id="gl-min" type="number" class="input mono" min="${MINUTE_LIMITS[0]}" max="${MINUTE_LIMITS[1]}" step="5"
            value="${g.minutes}" aria-label="Minutes a day" /><span>minutes a writing day</span>`
          : `<input id="gl-daily" type="number" class="input mono" min="1" step="${c.unit === 'lines' ? 1 : 50}"
            value="${+meta.dailyGoal || c.daily}"
            aria-label="${esc(cap(c.unit))} a day" /><span>${esc(c.unit)} a writing day <span class="cz-home project">This project</span></span>`}
      </div>
      <div class="cz-hint">${g.unit === 'minutes'
        ? `Time comes from your writing sessions: any stretch of writing in the ${c.work.toLowerCase()} with no pause longer than ten minutes.`
        : `Measured in ${esc(c.unit)}, like the rest of this ${esc(c.short.toLowerCase())}.`}
        Today: ${tg.rest ? 'a rest day' : `${tg.done.toLocaleString()} of ${tg.target.toLocaleString()} ${tg.unit === 'minutes' ? 'minutes' : esc(c.unit)}`}.</div>
    </section>
    <section class="cz-sec">
      <div class="cz-title">This project’s target <span class="cz-home project">This project</span></div>
      <div class="grid-2">
        <label class="flex flex-col gap-1"><span class="label-xs">${esc(cap(c.unit))} goal</span><input id="gl-total" type="number"
          class="input mono" min="10" value="${+meta.wordGoal || c.goal}" /></label>
        <label class="flex flex-col gap-1"><span class="label-xs">Finish by</span><input id="gl-date" type="date" class="input mono" value="${esc(meta.deadlineDate || '')}" /></label>
      </div>
      <div class="cz-hint">${left
        ? `${left.toLocaleString()} ${esc(c.unit)} to go${wd
        ? ` over ${wd.toLocaleString()} writing day${wd === 1 ? '' : 's'}: about <strong>${Math.ceil(left / wd)
        .toLocaleString()} ${esc(c.unit)}</strong> each` : wd === 0 ? ', and the date has passed' : ', with no date set'}.` : 'Goal reached.'}</div>
    </section>
    <div class="flex wrap gap-2"><button class="btn btn-surface btn-sm" id="gl-reset">Reset writing days and goal type</button></div>`;
}

export function bindGoals(body, ctx) {
  const meta = S.state.meta, c = craftOf(meta.projectType);
  bindScope(body, 'goals', () => after(ctx));
  body.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    const g = cur(), i = +b.dataset.day, days = g.days.map((on, j) => (j === i ? !on : on));
    if (!days.some(Boolean)) { toast('Keep at least one writing day'); return; }
    save({ ...g, days }, ctx);
  });
  body.querySelectorAll('[data-goal-unit]').forEach(b => b.onclick = () => save({ ...cur(), unit: b.dataset.goalUnit }, ctx));
  const min = $('gl-min');
  if (min) min.onchange = () => save({ ...cur(), minutes: +min.value }, ctx);
  const daily = $('gl-daily');
  if (daily) daily.onchange = () => { meta.dailyGoal = Math.max(1, Math.min(1e6, parseInt(daily.value, 10) || c.daily)); after(ctx); };
  $('gl-total').onchange = (e) => { meta.wordGoal = Math.max(10, Math.min(1e8, parseInt(e.target.value, 10) || c.goal)); after(ctx); };
  $('gl-date').onchange = (e) => { if (/^(\d{4}-\d{2}-\d{2})?$/.test(e.target.value)) { meta.deadlineDate = e.target.value; after(ctx); } };
  $('gl-reset').onclick = () => {
    const before = cur();
    save({ ...GOAL_DEFAULTS, days: [...GOAL_DEFAULTS.days] }, ctx);
    toast('Goals reset', 'Undo', () => save(before, ctx));
  };
}
