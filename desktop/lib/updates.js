// Whether there's a newer Fable. It only looks: nothing is downloaded or installed from here.
// The page decides when, and only asks if the writer has turned it on or pressed the button.
//
// GitHub answers the address of the latest release by sending you on to one with its version
// in it, so that address is all that's read. No cookies, and nothing about the writer, are sent.
const path = require('node:path');
const { app, net } = require('electron');

const LATEST = 'https://github.com/trapperflamingo/fable/releases/latest';
const WAIT = 15000;

// How this copy got here decides how it's updated.
const kind = () => (process.env.APPIMAGE ? 'appimage' : __dirname.startsWith(`${path.sep}usr${path.sep}`) ? 'package' : 'source');

function latest() {
  return new Promise((res) => {
    const from = process.env.FABLE_UPDATE_URL || LATEST; // the tests use their own
    let req, done = false;
    const end = (answer) => { if (done) return; done = true; clearTimeout(timer); res(answer); };
    const timer = setTimeout(() => { end({ ok: false, error: 'GitHub didn’t answer' }); req?.abort(); }, WAIT);
    try {
      req = net.request({ url: from, redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', partition: 'updates' });
      req.setHeader('User-Agent', `Fable/${app.getVersion()}`);
      req.on('redirect', (_status, _method, url) => {
        const m = /\/releases\/tag\/v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(url);
        end(m ? { ok: true, version: m[1] } : { ok: false, error: 'There’s no release to compare with yet' });
      });
      req.on('response', (r) => { r.on('data', () => {}); r.on('error', () => {}); end({ ok: false, error: `GitHub answered with an error (${r.statusCode})` }); });
      req.on('error', () => end({ ok: false, error: 'GitHub couldn’t be reached. Check your connection.' }));
      req.end();
    } catch { end({ ok: false, error: 'GitHub couldn’t be reached' }); }
  });
}

module.exports = { updates: { kind: async () => kind(), latest } };
