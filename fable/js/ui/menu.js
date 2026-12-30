// The menu that opens at the pointer or a button: one at a time, used by the right-click
// menu (doc-menu.js) and by the bar for several chosen items (multi-select.js).
import { esc } from '../core/utils.js';

let menu = null, closeFn = null;
export function closeMenu(refocus = false) {
  if (!menu) return;
  const el = menu, back = closeFn; menu = null; closeFn = null;
  el.remove();
  ['pointerdown', 'scroll', 'wheel'].forEach(t => document.removeEventListener(t, outside, true));
  window.removeEventListener('resize', dismiss); window.removeEventListener('blur', dismiss);
  if (refocus) back?.();
}
const dismiss = () => closeMenu();
const outside = (e) => { if (menu && !menu.contains(e.target)) closeMenu(); };

// Shows a menu at x, y; with above, its bottom edge sits at y. Items: { l: label, fn }, or
// 'line'. Also off (greyed out), bad (red), on (ticked or not), tone (a coloured dot), note,
// depth (indent), and sub, which returns the items of a second page.
export function openMenu(label, main, x, y, back, above = false) {
  closeMenu();
  menu = document.createElement('div');
  menu.className = 'doc-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', label);
  document.body.appendChild(menu);
  closeFn = back;
  let paged = false;

  function fill(items, focusOn) {
    menu.innerHTML = items.map((it, i) => it === 'line' ? '<div class="doc-menu-line" role="separator"></div>'
      : `<button tabindex="-1" data-mi="${i}"
        role="${'on' in it ? 'menuitemradio' : 'menuitem'}"${'on' in it ? ` aria-checked="${it.on}"` : ''}${it.sub && !it.back
        ? ' aria-haspopup="menu"' : ''}${it.off ? ' disabled' : ''}${it.bad ? ' class="danger"' : ''}${it.depth
        ? ` style="padding-left:${10 + it.depth * 14}px"` : ''}>${it.tone ? `<span class="label-dot" style="--tone:${it.tone};"></span>`
        : ''}<span class="truncate">${esc(it.l)}</span>${it.sub && !it.back ? `<span class="doc-menu-note">${esc(it.note || '')} ›</span>`
        : it.on ? '<span class="doc-menu-note" aria-hidden="true">✓</span>' : ''}</button>`).join('');
    menu.querySelectorAll('[data-mi]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const it = items[+b.dataset.mi];
      if (it.back) { paged = false; fill(main, it.back); return; }
      if (it.sub) { const sub = it.sub(); paged = true; fill([{ l: `‹ ${it.l}`, back: it.l }, 'line', ...sub], sub.find(s => s.on)?.l); return; }
      closeMenu(); it.fn();
    });
    // Kept on screen, whichever corner it was opened in.
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(above ? y - r.height : y, innerHeight - r.height - 8))}px`;
    const i = items.findIndex(it => it.l === focusOn);
    (menu.querySelector(`[data-mi="${i}"]`) || menu.querySelector('button:not(:disabled)')).focus({ preventScroll: true });
  }
  fill(main);

  menu.addEventListener('contextmenu', (e) => e.preventDefault());
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    const go = (n) => all[(n + all.length) % all.length].focus();
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'ArrowRight' && all[i]?.getAttribute('aria-haspopup')) all[i].click();
    else if (e.key === 'ArrowLeft' && paged) all[0].click();
    else if (e.key === 'Escape' || e.key === 'Tab') closeMenu(true);
    else if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase(), hit = [...all.slice(i + 1), ...all.slice(0, i + 1)].find(b => b.textContent.trim().toLowerCase().startsWith(k));
      hit?.focus();
    } else return;
    e.preventDefault(); e.stopPropagation();
  });
  ['pointerdown', 'scroll', 'wheel'].forEach(t => document.addEventListener(t, outside, true));
  window.addEventListener('resize', dismiss); window.addEventListener('blur', dismiss);
}
