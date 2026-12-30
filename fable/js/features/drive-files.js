// Google Drive as the place for .fable project files, for browsers that can't save to real
// files (Firefox, Safari). It offers the same calls and results as web-files.js and the
// desktop app's window.fableDesktop.files, so file-link.js works the same way with all three.
//
// Sign-in uses Google Identity Services. Fable asks only for the "drive.file" scope, which
// covers files Fable created and files you choose in Google's file picker. Nothing else in
// your Drive is visible to it. Access tokens last about an hour and are kept for this tab
// only. Getting a new one opens a Google window, which browsers allow only right after a
// click, so expired calls return { needsPermission } and the page asks you to click.
//
// A file's "path" is "gdrive:<fileId>/<name>". The hash Fable compares is Drive's own
// md5Checksum, so any change made elsewhere (another computer, the Drive website, the desktop
// app writing into a Drive for desktop folder) is detected.
//
// In the desktop app (window.fableDesktop.drive) sign-in happens in the system browser and the
// main process keeps the tokens (electron/drive.js). This file then sends its Drive requests
// through that bridge instead of calling fetch itself, and you stay signed in between launches.
import { logged } from '../core/problems.js';
import { $, toast } from '../core/dom.js';
import { local, session } from '../core/storage.js';
import { esc, relTime } from '../core/utils.js';
import { closeModal, openModal } from '../ui/modal.js';
import { conflictName, suggestedFileName } from './web-files.js';
import builtInConfig from '../../drive-config.js';

export const PREFIX = 'gdrive:';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const GSI_SRC = 'https://accounts.google.com/gsi/client';
const GAPI_SRC = 'https://apis.google.com/js/api.js';
const FIELDS = 'id,name,md5Checksum,modifiedTime,size,trashed,parents,mimeType';
const MIME = 'application/x-fable';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FOLDER_NAME = 'Fable';
const CONFIG_KEY = 'fable_drive_config';
const TOKEN_KEY = 'fable_drive_token';
const FOLDER_KEY = 'fable_drive_folder';
const MAX_BYTES = 256 * 1024 * 1024;

export const isDrivePath = (p) => typeof p === 'string' && p.startsWith(PREFIX);
export const drivePath = (id, name) => `${PREFIX}${id}/${name}`;
export const driveIdOf = (p) => (isDrivePath(p) ? p.slice(PREFIX.length).split('/')[0] : null);
export const driveFileUrl = (id) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
export const looksLikeClientId = (s) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(String(s || '').trim());

/* ---------- Settings ---------- */
// The Google Cloud client ID can be built in (web/drive-config.js) or pasted in the app.
const builtIn = builtInConfig || {};

function lsGet(k, d) { try { const v = local.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } }
function lsSet(k, v) { try { if (v == null) local.removeItem(k); else local.setItem(k, JSON.stringify(v)); } catch (err) { logged(`couldn’t store ${k}`)(err); } }
function ssGet(k) { try { const v = session.getItem(k); return v ? JSON.parse(v) : null; } catch (_) { return null; } }
function ssSet(k, v) { try { if (v == null) session.removeItem(k); else session.setItem(k, JSON.stringify(v)); } catch (err) { logged(`couldn’t store ${k}`)(err); } }

export function driveConfig() {
  const saved = lsGet(CONFIG_KEY, {});
  return {
    clientId: String(saved.clientId || builtIn.clientId || '').trim(),
    apiKey: String(saved.apiKey || builtIn.apiKey || '').trim(),
    appId: String(saved.appId || builtIn.appId || '').trim()
  };
}
/* ---------- Desktop bridge ---------- */
const desk = () => (typeof window !== 'undefined' && window.fableDesktop && window.fableDesktop.drive) || null;
// Last known desktop status; refreshed on start and after every sign-in step.
let deskState = { configured: false, signedIn: false, clientId: '', hasSecret: false, remembers: true };
async function refreshDesk() {
  try { const st = await desk().status(); if (st) deskState = st; } catch (err) { logged('couldn’t check Google Drive')(err); }
  return deskState;
}

export const driveConfigured = () => (desk() ? !!deskState.configured : looksLikeClientId(driveConfig().clientId));
// Google's file picker needs a web page address, so it's web-only.
const pickerConfigured = () => { if (desk()) return false; const c = driveConfig(); return !!(c.apiKey && c.appId); };

/* ---------- Script loading ---------- */
const scripts = new Map();
function loadScript(src) {
  if (!scripts.has(src)) scripts.set(src, new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => res(); s.onerror = () => { scripts.delete(src); rej(new Error(`Couldn't load ${new URL(src).host}`)); };
    document.head.appendChild(s);
  }));
  return scripts.get(src);
}
const loadGsi = () => loadScript(GSI_SRC);

/* ---------- Tokens ---------- */
let token = ssGet(TOKEN_KEY); // { access, exp, email? }
let tokenClient = null, tokenClientFor = '';
const tokenValid = () => (desk() ? !!deskState.signedIn : !!(token && token.access && token.exp > Date.now() + 60000));
const signedIn = () => tokenValid();

function getTokenClient() {
  const { clientId } = driveConfig();
  if (!window.google?.accounts?.oauth2) throw new Error("Google sign-in didn't load");
  if (!tokenClient || tokenClientFor !== clientId) {
    tokenClient = window.google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: SCOPE, callback: () => {} });
    tokenClientFor = clientId;
  }
  return tokenClient;
}

// Opens Google's sign-in window. Must run straight from a click (no slow work first).
function requestToken({ prompt = '' } = {}) {
  if (desk()) return desk().signIn().then(async (r) => { await refreshDesk(); return r || { ok: false, error: 'Sign-in failed' }; }, (err) => ({ ok: false, error: String(err?.message || err) }));
  return new Promise((resolve) => {
    let tc;
    try { tc = getTokenClient(); } catch (err) { resolve({ ok: false, error: err.message }); return; }
    tc.callback = (r) => {
      if (r && r.access_token && (!window.google.accounts.oauth2.hasGrantedAllScopes || window.google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE))) {
        token = { access: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        ssSet(TOKEN_KEY, token);
        resolve({ ok: true });
      } else resolve({ ok: false, error: r?.error === 'access_denied' || r?.access_token ? 'Google Drive access wasn\'t allowed' : (r?.error_description || r?.error || 'Sign-in failed') });
    };
    tc.error_callback = (err) =>
      resolve({ ok: false, canceled: err?.type === 'popup_closed',
      error: err?.type === 'popup_failed_to_open' ? 'Your browser blocked the Google sign-in window' : (err?.message || 'Sign-in was canceled') });
    tc.requestAccessToken({ prompt });
  });
}

export async function signOut() {
  if (desk()) { lsSet(FOLDER_KEY, null); try { await desk().signOut(); } catch (err) { logged('couldn’t sign out of Google Drive')(err); } await refreshDesk(); return; }
  if (token?.access && window.google?.accounts?.oauth2?.revoke) {
    try { window.google.accounts.oauth2.revoke(token.access, () => {}); } catch (err) { logged('couldn’t revoke Google’s access')(err); }
  }
  token = null; ssSet(TOKEN_KEY, null); lsSet(FOLDER_KEY, null);
}

/* ---------- Drive REST ---------- */
class DriveError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// The desktop app's main process makes the request and adds the token.
async function deskApi(url, opts) {
  let r;
  try { r = await desk().fetch(url, { method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body }); }
  catch (_) { r = { status: 0, text: '' }; }
  const status = Number(r?.status) || 0, text = String(r?.text ?? '');
  if (!status) throw new DriveError(0, "Couldn't reach Google Drive. Check your connection.");
  if (status === 401) deskState = { ...deskState, signedIn: false };
  return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => JSON.parse(text) };
}

async function api(url, opts = {}) {
  if (!tokenValid()) throw new DriveError(401, 'Not signed in');
  let res;
  if (desk()) {
    res = await deskApi(url, opts);
    if (!res.ok) {
      let msg = `Google Drive error ${res.status}`;
      try { const j = await res.json(); if (j?.error?.message) msg = j.error.message; } catch (_) { /* no details: the status says enough */ }
      throw new DriveError(res.status, msg);
    }
    return res;
  }
  try { res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token.access}` } }); }
  catch (_) { throw new DriveError(0, "Couldn't reach Google Drive. Check your connection."); }
  if (res.status === 401) { token = null; ssSet(TOKEN_KEY, null); }
  if (!res.ok) {
    let msg = `Google Drive error ${res.status}`;
    try { const j = await res.json(); if (j?.error?.message) msg = j.error.message; } catch (_) { /* no details: the status says enough */ }
    throw new DriveError(res.status, msg);
  }
  return res;
}
const getMeta = async (id) => (await api(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}&supportsAllDrives=true`)).json();
const getText = async (id) => (await api(`${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`)).text();

function multipart(meta, content) {
  const b = 'fable' + Math.random().toString(36).slice(2);
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${MIME}\r\n\r\n${content}\r\n--${b}--`;
  return { body, type: `multipart/related; boundary=${b}` };
}
async function createFile(name, parentId, content = '') {
  const m = multipart({ name, mimeType: MIME, ...(parentId ? { parents: [parentId] } : {}) }, content);
  return (await api(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': m.type }, body: m.body })).json();
}
async function updateContent(id, content) {
  return (await api(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=${FIELDS}&supportsAllDrives=true`,
    { method: 'PATCH', headers: { 'Content-Type': MIME }, body: content })).json();
}

// Fable keeps new files in a "Fable" folder in My Drive (one Fable created, so drive.file covers it).
async function fableFolder() {
  const known = lsGet(FOLDER_KEY, null);
  if (known) {
    try { const m = await getMeta(known); if (!m.trashed) return m.id; } catch (err) { if (err.status !== 404) throw err; }
  }
  const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='${FOLDER_MIME}' and trashed=false and 'root' in parents`);
  const found = (await (await api(`${API}/files?q=${q}&fields=files(id)&spaces=drive`)).json()).files || [];
  const id = found[0]?.id || (await (await api(`${API}/files?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME })
  })).json()).id;
  lsSet(FOLDER_KEY, id);
  return id;
}

async function listFableFiles() {
  const q = encodeURIComponent("name contains '.fable' and trashed=false and mimeType != 'application/vnd.google-apps.folder'");
  const r = await (await api(`${API}/files?q=${q}&orderBy=modifiedTime desc&pageSize=50&fields=files(${FIELDS})&spaces=drive`)).json();
  return (r.files || []).filter(f => /\.fable$/i.test(f.name) && !/\(conflicted copy /.test(f.name));
}

const stat = (m) => ({ hash: m.md5Checksum || `${m.modifiedTime}:${m.size}`, mtimeMs: Date.parse(m.modifiedTime) || 0, size: Number(m.size) || 0 });
function fail(err) {
  if (err.status === 401) return { ok: false, needsPermission: true };
  if (err.status === 404) return { ok: false, missing: true };
  if (err.status === 403) return { ok: false, error: `${err.message}` };
  return { ok: false, error: err.message || String(err) };
}
async function readFile(id, p) {
  const m = await getMeta(id);
  if (m.trashed) return { ok: false, missing: true, path: p };
  if (Number(m.size) > MAX_BYTES) return { ok: false, error: 'The file is too large', path: p };
  const content = await getText(id);
  return { ok: true, path: drivePath(m.id, m.name), content, ...stat(m) };
}

/* ---------- Dialogs ---------- */
// Every dialog step that opens a Google window is wired straight to a button click.
function deskSetupHtml() {
  const st = deskState;
  return `<div class="muted fs-base">Fable needs a Google Cloud client ID before it can save to your Drive. It takes about five minutes, once:</div>
    <ol class="drive-steps">
      <li>Sign in to <a href="https://console.cloud.google.com/" target="_blank"
        rel="noopener">Google Cloud Console</a> with the Google account whose Drive you'll use, and open
        <a href="https://support.google.com/cloud/answer/15544987" target="_blank"
        rel="noopener">Personal mode setup</a>. Create a new project, or pick the one you made for Fable on the web.</li>
      <li>Choose the application type <strong>Desktop app</strong>. No addresses are needed.</li>
      <li>Copy the client ID and client secret, or click Download JSON, before closing the dialog. Google shows the secret only once.</li>
      <li>Make sure the <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener">Google Drive API</a> is enabled for that project.</li>
      <li>Paste the client ID and client secret here.</li>
    </ol>
    <div class="muted fs-sm">Personal mode works only for the account that created it, and it keeps you signed in. Other setups that are
      still in testing sign you out every 7 days. If you'll share Fable with other people, use an External project instead.</div>
    <label class="label-xs" for="gd-client">OAuth client ID</label>
    <input id="gd-client" class="input mono" placeholder="1234-abc.apps.googleusercontent.com" value="${esc(st.clientId || '')}" autocomplete="off" spellcheck="false">
    <label class="label-xs" for="gd-secret">Client secret</label>
    <input id="gd-secret" class="input mono" type="password" placeholder="${st.hasSecret ? 'Saved. Paste a new one to replace it.' : 'GOCSPX-…'}" autocomplete="off" spellcheck="false">
    <div class="muted fs-sm">Google gives every Desktop app client a secret. It stays on this computer. Files you save from the desktop app
      open on the web too, and the other way around, as long as both use the same Google Cloud project.</div>`;
}

function setupHtml() {
  if (desk()) return deskSetupHtml();
  const c = driveConfig();
  return `<div class="muted fs-base">Fable needs a Google Cloud client ID before it can save to your Drive. It takes about five minutes, once:</div>
    <ol class="drive-steps">
      <li>Sign in to <a href="https://console.cloud.google.com/" target="_blank"
        rel="noopener">Google Cloud Console</a> with the Google account whose Drive you'll use, and open
        <a href="https://support.google.com/cloud/answer/15544987" target="_blank"
        rel="noopener">Personal mode setup</a>. Create a new project, or pick the one you made for the Fable desktop app.</li>
      <li>Choose the application type <strong>Web application</strong>, and add <code>${esc(location.origin)}</code> under Authorized JavaScript origins.</li>
      <li>Make sure the <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank"
        rel="noopener">Google Drive API</a> is enabled for that project (and the Google Picker API if you want to open files Fable didn't
        create).</li>
      <li>Paste the client ID here.</li>
    </ol>
    <div class="muted fs-sm">Personal mode works only for the account that created it and skips Google's test-user setup. If you'll share
      Fable with other people, use an External project instead.</div>
    <label class="label-xs" for="gd-client">OAuth client ID</label>
    <input id="gd-client" class="input mono" placeholder="1234-abc.apps.googleusercontent.com" value="${esc(c.clientId)}" autocomplete="off" spellcheck="false">
    <details${c.apiKey ? ' open' : ''}><summary class="muted fs-base cursor-pointer">Optional: open any .fable file in your Drive</summary>
      <div class="muted fs-sm my-2 mx-0">Without these, Fable can open only files it saved. Add an API key and your project number (from the project's dashboard) to use Google's file picker.</div>
      <input id="gd-key" class="input mono" placeholder="API key" value="${esc(c.apiKey)}" autocomplete="off" spellcheck="false">
      <input id="gd-app" class="input mono mt-2" placeholder="Project number" value="${esc(c.appId)}" autocomplete="off" spellcheck="false">
    </details>`;
}
async function saveSetup() {
  const clientId = $('gd-client').value.trim();
  if (desk()) {
    const secret = $('gd-secret').value.trim();
    if (!looksLikeClientId(clientId)) { toast('That doesn\'t look like a client ID. It ends in .apps.googleusercontent.com'); return false; }
    if (!secret && !(deskState.hasSecret && clientId === deskState.clientId)) { toast('Paste the client secret too. It\'s shown next to the client ID in Google Cloud.'); return false; }
    const r = await desk().setConfig({ clientId, clientSecret: secret || undefined, keepSecret: !secret });
    if (!r?.ok) { toast(r?.error || 'Couldn\'t save the setup'); return false; }
    await refreshDesk();
    return true;
  }
  if (!looksLikeClientId(clientId)) { toast('That doesn\'t look like a client ID. It ends in .apps.googleusercontent.com'); return false; }
  lsSet(CONFIG_KEY, { clientId, apiKey: $('gd-key').value.trim(), appId: $('gd-app').value.trim() });
  tokenClient = null;
  return true;
}

// Shows setup if needed, then a "Connect" step, then runs `then` once signed in.
function withDrive(title, then, onCancel) {
  const step = async () => {
    if (desk()) await refreshDesk();
    if (!driveConfigured()) {
      openModal(`<div class="modal-head"><strong>Set Up Google Drive</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
        <div class="modal-body">${setupHtml()}
          <div class="flex gap-1 justify-end"><button class="btn btn-surface" data-close-modal>Cancel</button><button id="gd-save"
            class="btn btn-cyan">Continue</button></div></div>`, { onClose: onCancel });
      $('gd-save').onclick = async () => { if (await saveSetup()) step(); };
      return;
    }
    if (signedIn()) { then(); return; }
    openModal(`<div class="modal-head"><strong>${esc(title)}</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="fs-base">Connect Google Drive to keep this project in a .fable file there. Fable can see only files it saves and files you choose.</div>
        <div id="gd-status" class="muted fs-base">Loading Google sign-in…</div>
        <div class="flex gap-1 wrap justify-end">
          <button id="gd-setup" class="btn btn-surface">Change Setup…</button>
          <button class="btn btn-surface" data-close-modal>Cancel</button>
          <button id="gd-connect" class="btn btn-cyan" disabled>Connect Google Drive</button>
        </div></div>`, { onClose: () => { if (desk()) void desk().cancelSignIn(); if (onCancel) onCancel(); } });
    $('gd-setup').onclick = () => { if (desk()) deskState = { ...deskState, configured: false }; else lsSet(CONFIG_KEY, { ...driveConfig(), clientId: '' }); step(); };
    if (desk()) {
      $('gd-status').textContent = 'Your web browser opens so you can choose your Google account. Fable remembers it after that.';
      $('gd-connect').disabled = false;
      $('gd-connect').onclick = async () => {
        $('gd-connect').disabled = true;
        $('gd-status').textContent = 'Finish signing in in your web browser, then come back here.';
        const r = await requestToken();
        if (r.ok) { if ($('gd-connect')) then(); return; }
        if ($('gd-connect')) { $('gd-connect').disabled = false; $('gd-status').textContent = r.canceled ? (r.error || 'Sign-in was canceled.') : r.error; }
      };
      return;
    }
    loadGsi().then(() => {
      if (!$('gd-connect')) return;
      $('gd-status').textContent = 'A Google window opens so you can choose your account.';
      $('gd-connect').disabled = false;
      $('gd-connect').onclick = async () => {
        const r = await requestToken({ prompt: 'consent' });
        if (r.ok) then();
        else if ($('gd-status')) $('gd-status').textContent = r.canceled ? 'Sign-in was canceled.' : r.error;
      };
    }, (err) => { if ($('gd-status')) $('gd-status').textContent = `${err.message}. Check your connection or content blocker.`; });
  };
  step();
}

function pickWithGooglePicker() {
  return new Promise((resolve) => {
    const c = driveConfig();
    loadScript(GAPI_SRC).then(() => new Promise((r) => window.gapi.load('picker', r))).then(() => {
      const P = window.google.picker;
      const view = new P.DocsView(P.ViewId.DOCS).setIncludeFolders(true).setMode(P.DocsViewMode.LIST).setQuery('.fable');
      new P.PickerBuilder().addView(view).setOAuthToken(token.access).setDeveloperKey(c.apiKey).setAppId(c.appId)
        .setTitle('Open a Fable project').setCallback((d) => {
          if (d.action === P.Action.PICKED) resolve(d.docs?.[0]?.id || null);
          else if (d.action === P.Action.CANCEL) resolve(null);
        }).build().setVisible(true);
    }, () => { toast("Google's file picker didn't load"); resolve(null); });
  });
}

/* ---------- The API (same shape as web-files.js) ---------- */
const listeners = [];

export const DriveFiles = {
  kind: 'drive',
  canShow: true,
  get configured() { return driveConfigured(); },
  get signedIn() { return signedIn(); },
  init() { if (desk()) return refreshDesk(); if (driveConfigured()) loadGsi().catch(logged('couldn’t load Google sign-in')); },
  refresh() { return desk() ? refreshDesk() : Promise.resolve(); },

  openDialog() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => { if (!done) { done = true; resolve(r); } };
      withDrive('Open from Google Drive', async () => {
        openModal(`<div class="modal-head"><strong>Open from Google Drive</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
          <div class="modal-body"><div id="gd-list" class="drive-list"><div class="muted fs-base">Loading your Fable files…</div></div>
            <div class="flex gap-1 wrap justify-between">
              <div class="flex gap-1 wrap">${pickerConfigured() ? '<button id="gd-pick" class="btn btn-surface">Browse Drive…</button>' : ''}
                <button id="gd-upload" class="btn btn-surface" title="Copy a .fable file from this computer into your Fable folder in Drive">Upload from Computer…</button></div>
              <button class="btn btn-surface" data-close-modal>Cancel</button>
            </div>
            ${pickerConfigured() ? ''
              : '<div class="muted fs-sm">Fable can list only the .fable files it saved to Drive. To open others, upload them here or add a '
              + 'Google Picker key in Drive setup.</div>'}
            <input id="gd-upload-input" type="file" accept=".fable,application/json" class="hidden"></div>`, { onClose: () => finish({ ok: false, canceled: true }) });
        const open = async (id) => {
          let r;
          try { r = await readFile(id, drivePath(id, '')); } catch (err) { r = fail(err); }
          done = true; closeModal(); resolve(r);
        };
        if ($('gd-pick')) $('gd-pick').onclick = async () => { const id = await pickWithGooglePicker(); if (id) await open(id); };
        $('gd-upload').onclick = () => $('gd-upload-input').click();
        $('gd-upload-input').onchange = async (ev) => {
          const f = ev.target.files?.[0]; if (!f) return;
          try {
            const m = await createFile(f.name.endsWith('.fable') ? f.name : `${f.name}.fable`, await fableFolder(), await f.text());
            await open(m.id);
          } catch (err) { toast(`Couldn't upload ${f.name}: ${fail(err).error || 'sign in again'}`); }
        };
        try {
          const files = await listFableFiles();
          const box = $('gd-list'); if (!box) return;
          box.innerHTML = files.length
            ? files.map(f => `<button class="drive-row"
            data-gd="${esc(f.id)}"><span class="drive-row-name">${esc(f.name)}</span><span
            class="muted">${esc(relTime(f.modifiedTime))}</span></button>`).join('')
            : '<div class="muted fs-base">No .fable files from Fable in your Drive yet.</div>';
          box.querySelectorAll('[data-gd]').forEach(b => { b.onclick = () => open(b.dataset.gd); });
        } catch (err) { const box = $('gd-list'); if (box) box.innerHTML = `<div class="pink fs-base">${esc(fail(err).error || 'Sign in again to see your files')}</div>`; }
      }, () => finish({ ok: false, canceled: true }));
    });
  },

  saveDialog(title) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (r) => { if (!done) { done = true; resolve(r); } };
      withDrive('Save to Google Drive', () => {
        openModal(`<div class="modal-head"><strong>Save to Google Drive</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
          <div class="modal-body">
            <label class="label-xs" for="gd-name">File name</label>
            <input id="gd-name" class="input" value="${esc(suggestedFileName(title))}" spellcheck="false">
            <div class="muted fs-base">Saved in the Fable folder in your My Drive. You can move it in Drive later and Fable will still find it.</div>
            <div class="flex gap-1 justify-end"><button class="btn btn-surface" data-close-modal>Cancel</button><button id="gd-do-save" class="btn btn-cyan">Save</button></div>
          </div>`, { onClose: () => finish({ ok: false, canceled: true }) });
        const input = $('gd-name'); input.focus(); input.setSelectionRange(0, input.value.replace(/\.fable$/i, '').length);
        const go = async () => {
          $('gd-do-save').disabled = true;
          try {
            const m = await createFile(suggestedFileName(input.value), await fableFolder(), '');
            done = true; closeModal(); resolve({ ok: true, path: drivePath(m.id, m.name) });
          } catch (err) { $('gd-do-save').disabled = false; const f = fail(err); toast(f.needsPermission ? 'Google sign-in expired. Try again.' : `Couldn't save to Drive: ${f.error}`); }
        };
        $('gd-do-save').onclick = go;
        input.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); void go(); } };
      }, () => finish({ ok: false, canceled: true }));
    });
  },

  async read(p) {
    const id = driveIdOf(p); if (!id) return { ok: false, missing: true, path: p };
    if (!tokenValid()) return { ok: false, needsPermission: true, path: p };
    try { return await readFile(id, p); } catch (err) { return { ...fail(err), path: p }; }
  },

  async check(p, known) {
    const id = driveIdOf(p); if (!id) return { ok: false, missing: true };
    if (!tokenValid()) return { ok: false, needsPermission: true };
    try {
      const m = await getMeta(id);
      if (m.trashed) return { ok: false, missing: true };
      const s = stat(m);
      return { ok: true, changed: !known || s.hash !== known.hash, ...s };
    } catch (err) { return fail(err); }
  },

  async write(p, content, opts = {}) {
    const id = driveIdOf(p); if (!id) return { ok: false, missing: true };
    if (!tokenValid()) return { ok: false, needsPermission: true };
    try {
      if (opts.mustExist || opts.expectHash) {
        const m = await getMeta(id);
        if (m.trashed) return { ok: false, missing: true };
        const s = stat(m);
        if (opts.expectHash && s.hash !== opts.expectHash) return { ok: false, conflict: true, ...s };
      }
      const m = await updateContent(id, content);
      return { ok: true, path: drivePath(m.id, m.name), ...stat(m) };
    } catch (err) { return fail(err); }
  },

  // Saved next to the file in Drive; no picker needed.
  async writeConflictCopy(p, content) {
    const id = driveIdOf(p);
    try {
      const m = await getMeta(id);
      const c = await createFile(conflictName(m.name), m.parents?.[0] || await fableFolder(), content);
      return { ok: true, path: drivePath(c.id, c.name) };
    } catch (err) { const f = fail(err); return { ...f, error: f.error || 'Google sign-in expired' }; }
  },

  // Sign in again. Must run straight from a click or key press.
  async requestAccess() {
    if (desk()) await refreshDesk();
    if (!driveConfigured()) return { ok: false, error: 'Google Drive isn\'t set up' };
    if (tokenValid()) return { ok: true };
    if (desk()) return requestToken();
    if (!window.google?.accounts?.oauth2) {
      loadGsi().catch(logged('couldn’t load Google sign-in'));
      return { ok: false, error: 'Google sign-in is still loading. Check you’re online and try again in a moment.' };
    }
    return requestToken({ prompt: '' });
  },
  async needsAccess() { if (desk()) await refreshDesk(); return !tokenValid(); },

  show(p) {
    const id = driveIdOf(p);
    if (id) window.open(driveFileUrl(id), '_blank', 'noopener');
    return Promise.resolve({ ok: !!id });
  },
  recent() { return Promise.resolve([]); },
  remember() { return Promise.resolve(); },
  takePending() { return Promise.resolve([]); },
  onOpenPath(fn) { listeners.push(fn); },

  async openSettings() {
    if (desk()) await refreshDesk();
    const c = driveConfigured();
    const connected = desk()
      ? (deskState.remembers ? '<span class="green">●</span> Connected. Fable stays signed in on this computer until you disconnect.'
      : '<span class="green">●</span> Connected until you quit Fable. This computer has no keychain Fable can use, so you sign in again next time.')
      : '<span class="green">●</span> Connected for this tab';
    openModal(`<div class="modal-head"><strong>Google Drive</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">${setupHtml()}
        <div class="fs-base">${c ? (signedIn() ? connected : '<span class="muted">●</span> Not connected right now. Fable asks when it needs to save.') : ''}</div>
        <div class="flex gap-1 wrap justify-end">
          ${signedIn() ? '<button id="gd-signout" class="btn btn-surface">Disconnect</button>' : ''}
          <button class="btn btn-surface" data-close-modal>Close</button><button id="gd-save" class="btn btn-cyan">Save Setup</button>
        </div></div>`);
    $('gd-save').onclick = async () => { if (await saveSetup()) { closeModal(); toast('Google Drive setup saved'); if (!desk()) loadGsi().catch(logged('couldn’t load Google sign-in')); } };
    if ($('gd-signout')) $('gd-signout').onclick = async () => { await signOut(); closeModal(); toast('Disconnected Google Drive. Your projects are still in Fable.'); };
  }
};
