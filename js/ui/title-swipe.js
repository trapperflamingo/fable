// Swipe the scene title sideways to move to the next or previous scene (touch only).
//
// Only the title row answers, never the text, so a swipe can't fight with selecting words.
// The title follows the finger and a hint names where it leads; past SWIPE_PX it moves
// there in reading order, short of that it springs back. A swipe that starts while the
// keyboard is up is ignored: you're writing, not navigating.
import { craftOf } from '../core/craft.js';
import { S, getManuscriptScenes } from '../core/state.js';
import { esc } from '../core/utils.js';
import { selectDoc } from './actions.js';

export const SWIPE_PX = 70;

// The scene before and after the open one, in reading order.
export function neighbours(docId) {
  const list = getManuscriptScenes();
  const i = list.findIndex(d => d.id === docId);
  return i < 0 ? { prev: null, next: null } : { prev: list[i - 1] || null, next: list[i + 1] || null };
}

export function bindTitleSwipe() {
  const row = document.querySelector('.editor-col:not(.secondary) .ed-title-row');
  const doc = S.state.documents.find(d => d.id === S.state.meta.activeDocId);
  if (!row || !doc || doc.category !== 'manuscript') return;
  const hint = document.createElement('div');
  hint.className = 'title-swipe-hint';
  hint.setAttribute('aria-hidden', 'true');
  row.appendChild(hint);
  const noun = craftOf(S.state.meta.projectType).docNoun.toLowerCase();
  let x0 = 0, y0 = 0, dx = 0, active = false, swiping = false;

  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || document.body.classList.contains('kbd-writing') || e.target.closest('button')) return;
    active = true; swiping = false; dx = 0; x0 = e.clientX; y0 = e.clientY;
  });
  row.addEventListener('pointermove', (e) => {
    if (!active || e.pointerType !== 'touch') return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!swiping) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { active = false; return; }
      if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      swiping = true; row.classList.add('title-swiping');
    }
    const { prev, next } = neighbours(doc.id);
    const target = mx < 0 ? next : prev;
    // With nowhere to go, the title moves less: it reads as the end of the line.
    dx = target ? mx : mx * 0.25;
    row.style.setProperty('--swipe', `${dx * 0.6}px`);
    const armed = !!target && Math.abs(mx) >= SWIPE_PX;
    hint.className = `title-swipe-hint show ${mx < 0 ? 'to-next' : 'to-prev'}${armed ? ' armed' : ''}`;
    hint.innerHTML = target ? `${mx < 0 ? '' : '‹ '}${esc(target.title)}${mx < 0 ? ' ›' : ''}` : `No ${mx < 0 ? 'next' : 'previous'} ${esc(noun)}`;
  });
  const end = () => {
    if (!active) return;
    active = false;
    row.classList.remove('title-swiping');
    row.style.removeProperty('--swipe');
    hint.className = 'title-swipe-hint';
    if (!swiping) return;
    const { prev, next } = neighbours(doc.id);
    const target = dx < 0 ? next : prev;
    if (target && Math.abs(dx) >= SWIPE_PX) {
      document.activeElement?.blur?.();
      selectDoc(target.id);
    }
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
}
