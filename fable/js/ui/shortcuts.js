// Keyboard shortcut reference (Ctrl/Cmd+/ or ? outside a text field).
//
// The list is written out rather than generated from the key handler, but it names only
// shortcuts that handler actually wires, and hides the file ones where file access isn't
// available, so it never promises a key that does nothing.
import { esc } from '../core/utils.js';
import { FileLink } from '../features/file-link.js';
import { openModal } from './modal.js';
import { ACTIONS, comboFor, keysHtml } from './keymap.js';

// Reassignable keys come from the key map, so this list shows the writer's own choices.
const keys = (combo) => keysHtml(combo, esc);

function groups() {
  const mapped = (group) => ACTIONS.filter(a => a.group === group && (!a.needsFiles || FileLink.available) && comboFor(a.id)).map(a => [comboFor(a.id), a.label]);
  return [
    { title: 'Anywhere', rows: [
      ...mapped('Anywhere'),
      ['Mod+Z', 'Undo the last structural change'],
      ['Mod+Shift+Z', 'Redo'],
      ['Esc', 'Close a dialog or menu, or leave Zen mode']
    ] },
    { title: 'Writing', rows: [
      ...mapped('Writing'),
      ['[[', 'Start a wiki-link to a character, place or note'],
      ['Enter', 'Insert the highlighted wiki-link (Tab works too)']
    ] },
    { title: 'Command palette', rows: [
      ['↑', 'Previous result'],
      ['↓', 'Next result'],
      ['Enter', 'Open the highlighted result']
    ] }
  ];
}

export function openShortcutsModal() {
  openModal(`<div class="modal-head"><strong>Keyboard Shortcuts</strong><button data-close-modal class="btn">✕</button></div>
      <div class="modal-body" tabindex="0" role="region" aria-label="Keyboard shortcuts">
        ${groups().map(g => `<section>
          <div class="label-xs mb-2">${esc(g.title)}</div>
          <dl class="shortcut-list">${g.rows.map(([k, d]) => `<div class="shortcut-row"><dt>${keys(k)}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>
        </section>`).join('')}
        <div class="muted fs-sm">Inside the editor, ${keys('Mod+Z')} is the browser's own undo for typing; the app's undo covers moves,
          deletions and replaces. Change shortcuts in Customize › Layout.</div>
      </div>`);
}
