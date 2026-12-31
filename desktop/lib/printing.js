// Print and PDF. Fable hands over a finished page; it's laid out in a window of its own that
// can't run any code, then saved as a PDF or sent to the printer.
const path = require('node:path');
const { BrowserWindow, app, dialog } = require('electron');
const { reason, writeWhole } = require('./store');

const pages = new Map();
let count = 0;
const RULE = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
// Answers for app://print/<number>. See main.js.
function printPage(id) {
  const html = pages.get(id);
  return html === undefined ? new Response('', { status: 404 })
    : new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': RULE } });
}

// Scripts say their own paper size. For everything else, the paper used where the writer is.
const paper = () => (['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE'].includes(app.getLocaleCountryCode()) ? 'Letter' : 'A4');

function makePrinting({ window, downloads }) {
  let busy = false, lastFolder = '';
  return async function print({ html, title } = {}) {
    if (busy || typeof html !== 'string') return { ok: false, canceled: true };
    busy = true;
    const id = String(++count); let page = null;
    try {
      const { response } = await dialog.showMessageBox(window(), { type: 'question', message: 'Save as a PDF, or print?', buttons: ['Cancel', 'Print…', 'Save as PDF…'], defaultId: 2, cancelId: 0 });
      if (response === 0) return { ok: false, canceled: true };
      let file = '';
      if (response === 2) {
        const name = `${String(title || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'}.pdf`;
        const r = await dialog.showSaveDialog(window(), { title: 'Save as PDF', defaultPath: path.join(lastFolder || downloads(), name), filters: [{ name: 'PDF', extensions: ['pdf'] }],
          properties: ['createDirectory', 'showOverwriteConfirmation'] });
        if (r.canceled || !r.filePath) return { ok: false, canceled: true };
        file = r.filePath; lastFolder = path.dirname(file);
      }
      pages.set(id, html);
      page = new BrowserWindow({ show: false, parent: window(), width: 900, height: 1000, title: String(title || 'Print'), backgroundColor: '#fff', autoHideMenuBar: true,
        webPreferences: { javascript: false, sandbox: true, contextIsolation: true, spellcheck: false } });
      page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await page.loadURL(`app://print/${id}`);
      if (file) {
        await writeWhole(file, await page.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, pageSize: paper(),
          ...(/@page/.test(html) ? {} : { margins: { top: 1, bottom: 1, left: 1, right: 1 } }), generateDocumentOutline: true, generateTaggedPDF: true }));
        return { ok: true, saved: true, name: path.basename(file) };
      }
      page.show();
      const answer = await new Promise(res => page.webContents.print({ silent: false, printBackground: true, pageSize: paper() }, (ok, why) => res(ok ? { ok: true } : { ok: false, why })));
      if (!answer.ok && !/cancel/i.test(answer.why || '')) return { ok: false, error: `Couldn’t print: ${answer.why || 'no printer was found'}` };
      return answer.ok ? { ok: true } : { ok: false, canceled: true };
    } catch (err) { return { ok: false, error: `Couldn’t make the PDF: ${reason(err)}` }; }
    finally { busy = false; pages.delete(id); if (page && !page.isDestroyed()) page.destroy(); }
  };
}
module.exports = { makePrinting, printPage };
