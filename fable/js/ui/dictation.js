// Dictation into the editor, using the browser's own speech recognition.
//
// Recognised phrases are typed in at the cursor through the browser's insertText command,
// so they behave exactly like typing: the browser's undo removes them, and the editor's
// usual input handling updates counts, highlighting and the daily log.
//
// Where the speech is processed is up to the browser, not Fable. Chrome and Edge send the
// audio to Google or Microsoft; Safari uses Apple's service or on-device recognition. The
// first use says so plainly and asks before the microphone is opened.
import { prefs } from '../core/prefs.js';
import { $, toast } from '../core/dom.js';
import { getActiveDoc } from '../core/state.js';
import { local } from '../core/storage.js';
import { esc } from '../core/utils.js';
import { closeModal, openModal } from './modal.js';
import { icon } from './icons.js';

const NOTICE_KEY = 'fable_dictation_notice_v1';
// The desktop app has the name but not the service behind it, so dictation can't work there.
const Recognition = () => (window.fableDesktop ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

export const Dictation = {
  get available() { return !!Recognition(); },
  active: false,
  rec: null,
  docId: null,
  interim: ''
};

// Spoken punctuation and layout, for English. Longest phrases first so "new paragraph"
// wins over "new". Matched as whole words, case-insensitive.
const SPOKEN = [
  ['new paragraph', '\n\n'], ['next paragraph', '\n\n'], ['new line', '\n'], ['next line', '\n'],
  ['question mark', '?'], ['exclamation point', '!'], ['exclamation mark', '!'],
  ['full stop', '.'], ['period', '.'], ['comma', ','], ['semicolon', ';'], ['colon', ':'],
  ['open quote', '“'], ['close quote', '”'], ['em dash', ' — '], ['dash', ' — '], ['ellipsis', '…']
];
const SPOKEN_RE = new RegExp(`\\b(${SPOKEN.map(([w]) => w.replace(' ', '\\s+')).join('|')})\\b`, 'gi');
const SPOKEN_MAP = new Map(SPOKEN.map(([w, v]) => [w, v]));

// Turns one recognised phrase into text to insert after `before` (the text up to the
// cursor). Spoken punctuation becomes symbols, spacing is fixed around them, and a word
// starting a sentence, a paragraph or a quotation gets a capital letter.
export function shapeDictation(phrase, before, lang = navigator.language || 'en') {
  let t = String(phrase || '').trim();
  if (!t) return '';
  const english = /^en\b/i.test(lang);
  const tokens = english
    ? t.split(SPOKEN_RE).filter(x => x && x.trim()).map(x => SPOKEN_MAP.get(x.toLowerCase().replace(/\s+/g, ' ')) ?? x.trim())
    : [t];
  const CLOSE = /^[.,;:?!…”]$/, BREAK = /^\n+$/;
  // Whether the next word starts a sentence, judged from the text before the cursor.
  const prev = before.replace(/[ \t]+$/, '');
  let cap = !prev || /[.?!]["”’)]?$/.test(prev) || /\n\s*$/.test(before);
  let out = '', last = before;
  tokens.forEach(tok => {
    const tail = (out || last).slice(-1);
    if (BREAK.test(tok)) { out = out.replace(/ +$/, '') + tok; cap = true; return; }
    if (CLOSE.test(tok)) { out = out.replace(/ +$/, '') + tok; if (/[.?!]/.test(tok)) cap = true; return; }
    if (tok === ' — ') { out = out.replace(/ +$/, '') + ' — '; return; }
    if (tok === '“') { out += (tail && !/[\s“(—]/.test(tail) ? ' ' : '') + '“'; cap = true; return; }
    // English "I" is always a capital, wherever it falls.
    let w = english ? tok.replace(/\bi(?=$|\s|['’](?:m|d|ll|ve)\b)/g, 'I') : tok;
    if (cap) w = w.replace(/^(\p{Ll})/u, ch => ch.toUpperCase());
    cap = false;
    out += (tail && !/[\s“(]/.test(tail) ? ' ' : '') + w;
  });
  return out;
}

function textarea() { return $('mirror-textarea'); }

function insertAtCursor(ta, text) {
  ta.focus();
  // insertText keeps the change in the browser's own undo history and fires input.
  const ok = document.execCommand && document.execCommand('insertText', false, text);
  if (!ok) {
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.setRangeText(text, s, e, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function paintBar() {
  const btn = $('ed-dict'), bar = $('dict-bar'), live = $('dict-live');
  if (btn) { btn.classList.toggle('is-on', Dictation.active); btn.innerHTML = Dictation.active ? '● Dictating' : `${icon('mic')} Dictate`; btn.setAttribute('aria-pressed', String(Dictation.active)); }
  if (bar) bar.classList.toggle('hidden', !Dictation.active);
  if (live) live.textContent = Dictation.interim || 'Listening…';
}

export function stopDictation() {
  Dictation.active = false; Dictation.interim = '';
  const r = Dictation.rec; Dictation.rec = null;
  try { r?.stop(); } catch (_) { /* already stopped */ }
  paintBar();
}

function begin() {
  const SR = Recognition(), ta = textarea(), doc = getActiveDoc();
  if (!SR || !ta || !doc) return;
  const rec = new SR();
  rec.continuous = true; rec.interimResults = true;
  // A language chosen in Customize › Layout wins; otherwise the page's or the device's.
  const chosen = prefs().layout.dictationLang;
  rec.lang = chosen !== 'auto' ? chosen : document.documentElement.lang && document.documentElement.lang !== 'en' ? document.documentElement.lang : (navigator.language || 'en-US');
  Dictation.rec = rec; Dictation.active = true; Dictation.docId = doc.id;
  rec.onresult = (e) => {
    const area = textarea();
    // Switching document ends dictation rather than typing into the wrong place.
    if (!area || getActiveDoc()?.id !== Dictation.docId) { stopDictation(); toast('Dictation stopped: you switched document'); return; }
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) {
        const before = area.value.slice(0, area.selectionStart);
        const text = shapeDictation(res[0].transcript, before, rec.lang);
        if (text) insertAtCursor(area, text);
      } else interim += res[0].transcript;
    }
    Dictation.interim = interim.trim();
    paintBar();
  };
  rec.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    const msg = {
      'not-allowed': 'Microphone access is blocked. Allow it for this site in the browser’s settings.',
      'service-not-allowed': 'This browser’s speech service isn’t available here.',
      'audio-capture': 'No microphone was found.',
      network: 'Dictation needs an internet connection in this browser.',
      'language-not-supported': 'Dictation doesn’t support this language here.'
    }[e.error] || 'Dictation stopped unexpectedly.';
    stopDictation(); toast(msg);
  };
  // Browsers end a session after a pause even when continuous; carry on until stopped.
  rec.onend = () => {
    if (Dictation.active && Dictation.rec === rec) { try { rec.start(); } catch (_) { stopDictation(); } }
  };
  try { rec.start(); } catch (_) { stopDictation(); toast('Dictation couldn’t start.'); return; }
  paintBar();
  ta.focus();
}

function vendorNote() {
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'In Microsoft Edge, your speech is sent to Microsoft to be turned into text.';
  if (/Chrome\//.test(ua)) return 'In Chrome, your speech is sent to Google to be turned into text.';
  if (/Safari\//.test(ua)) return 'In Safari, your speech is turned into text by Apple, on this device where it can.';
  return 'Your browser decides where speech is turned into text, which may be its maker’s servers.';
}

export function toggleDictation() {
  if (Dictation.active) { stopDictation(); return; }
  if (!Dictation.available) {
    toast(window.fableDesktop ? 'The desktop app doesn’t have dictation. Your system may have its own.' : 'This browser doesn’t offer dictation. Try Chrome, Edge or Safari.');
    return;
  }
  if (!textarea()) { toast('Open a document in the editor to dictate'); return; }
  let seen = false;
  try { seen = !!local.getItem(NOTICE_KEY); } catch (_) { /* show it again */ }
  if (seen) { begin(); return; }
  openModal(`<div class="modal-head"><strong>Before you dictate</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div class="fs-base">${esc(vendorNote())} Fable never records or keeps any audio; only the text appears in your document.</div>
        <div class="muted fs-sm">Say “comma”, “period”, “question mark”, “new line” or “new paragraph” for punctuation and layout. Click <strong>● Dictating</strong> again to stop.</div>
      </div>
      <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="dict-ok" class="btn btn-cyan">Start Dictating</button></div>`);
  $('dict-ok').onclick = () => {
    try { local.setItem(NOTICE_KEY, '1'); } catch (_) { /* it shows again next time */ }
    closeModal(); begin();
  };
}

// The toolbar is rebuilt with each editor render; this restores its state.
export function bindDictationUi() {
  const btn = $('ed-dict');
  if (btn) btn.onclick = toggleDictation;
  const stop = $('dict-stop');
  if (stop) stop.onclick = stopDictation;
  if (Dictation.active && getActiveDoc()?.id !== Dictation.docId) stopDictation();
  paintBar();
}

