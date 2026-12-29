// Swipe a Tome row left to move it to the Trash (touch only).
//
// The row follows the finger and a red "Trash" label shows from the right edge. Past the
// threshold it moves to the Trash through the row's own ✕ button, so it's the same action
// with the same Undo. Short of it, the row springs back. Vertical scrolling stays with the
// browser (touch-action: pan-y on rows), and the tap that ends a swipe doesn't also open
// the document. Mouse and pen are ignored: they have the ✕ button and drag-and-drop.
export const SWIPE_DELETE_PX = 96;

export function bindTomeSwipe(tree) {
  let row = null, x0 = 0, y0 = 0, dx = 0, swiping = false, swallowClick = false;

  const reset = (animate) => {
    if (!row) return;
    const r = row;
    r.classList.toggle('swipe-return', !!animate);
    r.style.transform = '';
    r.classList.remove('swiping', 'swipe-armed');
    setTimeout(() => r.classList.remove('swipe-return'), 200);
    row = null; swiping = false; dx = 0;
  };

  tree.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.target.closest('button, input')) return;
    const r = e.target.closest('.tome-row[data-doc-id]');
    if (!r) return;
    row = r; x0 = e.clientX; y0 = e.clientY; dx = 0; swiping = false;
  });

  tree.addEventListener('pointermove', (e) => {
    if (!row || e.pointerType !== 'touch') return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!swiping) {
      // Only a clearly sideways move to the left becomes a swipe.
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { row = null; return; }
      if (mx < -10 && Math.abs(mx) > Math.abs(my) * 1.5) { swiping = true; row.classList.add('swiping'); }
      else return;
    }
    dx = Math.max(-row.offsetWidth * 0.6, Math.min(0, mx));
    row.style.transform = `translateX(${dx}px)`;
    row.classList.toggle('swipe-armed', dx <= -SWIPE_DELETE_PX);
  });

  const finish = () => {
    if (!row) return;
    if (!swiping) { row = null; return; }
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
    if (dx <= -SWIPE_DELETE_PX) {
      const del = row.querySelector('[data-del-id]');
      reset(false);
      del?.click();
    } else reset(true);
  };
  tree.addEventListener('pointerup', finish);
  tree.addEventListener('pointercancel', () => reset(true));
  // The click a browser sends after a swipe would otherwise open the row's document.
  tree.addEventListener('click', (e) => { if (swallowClick && !e.target.closest('[data-del-id]')) { e.stopPropagation(); e.preventDefault(); } }, true);
}
