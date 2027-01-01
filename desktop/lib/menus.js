// The menu bar (Alt shows it) and the right-click menu for text, which a browser would bring itself.
const { Menu, clipboard, shell } = require('electron');

function menuBar({ send, window, spelling, help }) {
  const act = (label, action, accelerator) => ({ label, click: () => send(action), ...(accelerator && { accelerator, registerAccelerator: false }) }); // the page has its own shortcuts
  return Menu.buildFromTemplate([
    { label: '&File', submenu: [
      act('All Projects…', 'projects'), { type: 'separator' },
      act('Open…', 'file-open', 'Ctrl+O'), act('Save', 'file-save', 'Ctrl+S'), act('Save As…', 'file-save-as', 'Ctrl+Shift+S'), act('Show in Folder', 'file-show'), { type: 'separator' },
      act('Back Up Now', 'backup-now'), act('Automatic Backups…', 'auto-backup'), act('Restore from Backup…', 'restore'), { type: 'separator' },
      { role: 'quit', label: 'Quit' }] },
    { label: '&Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
      { role: 'pasteAndMatchStyle', label: 'Paste Without Formatting' }, { role: 'selectAll' }, { type: 'separator' },
      { label: 'Check Spelling', type: 'checkbox', checked: spelling.on(), click: (item) => spelling.set(item.checked) }] },
    { label: '&View', submenu: [{ role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'Ctrl+=', visible: false }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' },
      { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'reload' }, { label: 'Developer Tools', accelerator: 'Ctrl+Shift+I', click: () => window()?.webContents.toggleDevTools() }] },
    { label: '&Help', submenu: [act('Updates…', 'updates'), { label: 'Fable on GitHub', click: () => void shell.openExternal(help) }] }
  ]);
}

function textMenu(page, p) {
  const items = [], line = () => { if (items.length && items.at(-1).type !== 'separator') items.push({ type: 'separator' }); };
  if (p.misspelledWord) {
    p.dictionarySuggestions.forEach(word => items.push({ label: word, click: () => page.replaceMisspelling(word) }));
    if (!p.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false });
    line(); items.push({ label: 'Add to Dictionary', click: () => page.session.addWordToSpellCheckerDictionary(p.misspelledWord) }); line();
  }
  if (p.isEditable) items.push({ role: 'undo', enabled: p.editFlags.canUndo }, { role: 'redo', enabled: p.editFlags.canRedo }, { type: 'separator' }, { role: 'cut', enabled: p.editFlags.canCut });
  if (p.isEditable || p.selectionText) items.push({ role: 'copy', enabled: p.editFlags.canCopy });
  if (p.isEditable) items.push({ role: 'paste', enabled: p.editFlags.canPaste }, { role: 'pasteAndMatchStyle', label: 'Paste Without Formatting', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
  if (/^https:/.test(p.linkURL)) { line(); items.push({ label: 'Copy Link', click: () => clipboard.writeText(p.linkURL) }); }
  return items.length ? Menu.buildFromTemplate(items) : null;
}
module.exports = { menuBar, textMenu };
