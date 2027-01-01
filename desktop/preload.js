// What the page may ask of the desktop app, and nothing else. fable/js looks for window.fableDesktop.
const { contextBridge, ipcRenderer } = require('electron');

const calls = (group, names) => Object.fromEntries(names.map(n => [n, (...args) => ipcRenderer.invoke('fable', group, n, args)]));
const hear = (channel, fn) => { ipcRenderer.removeAllListeners(channel); ipcRenderer.on(channel, (_event, value) => fn(value)); };

contextBridge.exposeInMainWorld('fableDesktop', {
  platform: process.platform,
  files: {
    ...calls('files', ['openDialog', 'saveDialog', 'read', 'check', 'write', 'writeConflictCopy', 'requestAccess', 'show', 'recent', 'remember', 'takePending']),
    onOpenPath: (fn) => hear('open-path', fn)
  },
  backup: calls('backup', ['get', 'set', 'write', 'list', 'read', 'chooseFolder', 'openFolder']),
  updates: calls('updates', ['kind', 'latest']),
  print: (page) => ipcRenderer.invoke('fable', 'page', 'print', [page]),
  saveFile: (file) => ipcRenderer.invoke('fable', 'page', 'saveFile', [file]),
  onMenu: (fn) => hear('menu', fn),
  lifecycle: {
    onBeforeQuit: (fn) => hear('before-quit', fn),
    enableQuitHook: () => ipcRenderer.send('quit-hook'),
    quitReady: () => ipcRenderer.send('quit-ready')
  }
});
