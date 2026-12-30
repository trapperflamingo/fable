// Keyboard shortcuts that can be reassigned (Customize › Layout). The global key handler
// (events.js) asks actionFor(event) which action a key press means; the shortcuts list
// and the Customize tab read the same table, so all three always agree.
//
// Combos are written "Mod+Shift+K": Mod is ⌘ on Apple devices and Ctrl elsewhere. Keys are
// read from the physical key (event.code) where possible, because Alt and Shift change
// the character a key types (⌥N is a dead key on a Mac, Shift+/ is ?).
import { prefs, savePrefs } from '../core/prefs.js';

export const ACTIONS = [
  { id: 'palette', label: 'Command palette', group: 'Anywhere', def: 'Mod+K' },
  { id: 'shortcuts', label: 'List of keyboard shortcuts (or ? when not typing)', group: 'Anywhere', def: 'Mod+/' },
  { id: 'save', label: 'Save now', group: 'Anywhere', def: 'Mod+S' },
  { id: 'saveAs', label: 'Save the project as a file…', group: 'Anywhere', def: 'Mod+Shift+S', needsFiles: true },
  { id: 'open', label: 'Open a project file…', group: 'Anywhere', def: 'Mod+O', needsFiles: true },
  { id: 'find', label: 'Find & replace across the project', group: 'Writing', def: 'Mod+Shift+F' },
  { id: 'comment', label: 'Add a margin comment on the selected passage', group: 'Writing', def: 'Mod+Alt+M' },
  { id: 'idea', label: 'Jot a quick note', group: 'Writing', def: 'Mod+Alt+N' },
  { id: 'zen', label: 'Zen focus mode on or off', group: 'Writing', def: 'Mod+\\' },
  { id: 'readThrough', label: 'Read Through', group: 'Writing', def: '' },
  { id: 'compile', label: 'Compile & Publish', group: 'Anywhere', def: '' },
  { id: 'customize', label: 'Customize', group: 'Anywhere', def: '' }
];
// Keys the app or the browser keeps for itself, which can't be reassigned.
export const RESERVED = new Set(['Mod+Z', 'Mod+Shift+Z', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+W', 'Mod+T', 'Mod+N', 'Mod+Q', 'Mod+R',
  'Mod+L', 'Mod+P', 'Mod+F', 'Mod+Shift+T', 'Mod+Shift+N', 'Mod+Shift+W']);

const CODE_KEYS = { Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backquote: '`' };
function keyOf(e) {
  const c = e.code || '';
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (CODE_KEYS[c]) return CODE_KEYS[c];
  if (/^F(?:[1-9]|1[0-2])$/.test(e.key)) return e.key;
  const k = e.key || '';
  return k.length === 1 ? k.toUpperCase() : null;
}
export function comboOf(e) {
  const k = keyOf(e); if (!k) return null;
  return [(e.metaKey || e.ctrlKey) && 'Mod', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}

export const comboFor = (id) => {
  const own = prefs().layout.shortcuts[id];
  return own !== undefined ? own : (ACTIONS.find(a => a.id === id)?.def || '');
};
export function actionFor(e) {
  const c = comboOf(e); if (!c) return null;
  return ACTIONS.find(a => comboFor(a.id) === c)?.id || null;
}
// The action already using a combo, if any.
export const ownerOf = (combo, exceptId) => ACTIONS.find(a => a.id !== exceptId && comboFor(a.id) === combo) || null;

export function setCombo(id, combo) {
  const a = ACTIONS.find(x => x.id === id); if (!a) return false;
  const s = prefs().layout.shortcuts;
  if (combo === a.def) delete s[id]; else s[id] = combo;
  return savePrefs();
}
export function resetCombos() { prefs().layout.shortcuts = {}; return savePrefs(); }

// While Customize is waiting for a new key, the global handler leaves key presses alone.
export const capture = { on: false };

// For display: ⌘⇧K on Apple devices, Ctrl+Shift+K elsewhere.
export const isApple = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
export function keysHtml(combo, esc) {
  if (!combo) return '<span class="muted">None</span>';
  const apple = isApple();
  const name = { Mod: apple ? '⌘' : 'Ctrl', Alt: apple ? '⌥' : 'Alt', Shift: apple ? '⇧' : 'Shift' };
  return combo.split('+').map(k => `<kbd>${esc(name[k] || k)}</kbd>`).join(apple ? '' : '<span class="kbd-plus">+</span>');
}
