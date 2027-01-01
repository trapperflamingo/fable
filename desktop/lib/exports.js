// Files Fable makes, such as exports and backups: asks where each should go, and says what happened.
const path = require('node:path');
const { dialog } = require('electron');
const { reason, writeWhole } = require('./store');

const KINDS = { md: 'Markdown', txt: 'Text', html: 'Web page', docx: 'Word', epub: 'ePub', fdx: 'Final Draft', fountain: 'Fountain', csv: 'Spreadsheet', json: 'Settings', fable: 'Fable project', fablebackup: 'Fable backup' };
const tidy = (name) => String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(-120) || 'Untitled';

function makeExports({ window, downloads }) {
  let lastFolder = '';
  return async function saveFile({ name, bytes } = {}) {
    const ext = path.extname(String(name || '')).slice(1).toLowerCase();
    if (!Object.hasOwn(KINDS, ext) || !(bytes instanceof Uint8Array)) return { ok: false, error: 'Fable can’t save that kind of file' };
    const r = await dialog.showSaveDialog(window(), { title: 'Save', defaultPath: path.join(lastFolder || downloads(), tidy(name)),
      filters: [{ name: KINDS[ext], extensions: [ext] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try { await writeWhole(r.filePath, bytes); } catch (err) { return { ok: false, error: `Couldn’t save it: ${reason(err)}` }; }
    lastFolder = path.dirname(r.filePath);
    return { ok: true };
  };
}
module.exports = { makeExports };
