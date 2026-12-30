// Read-aloud (text to speech).
import { renderWorkspace } from '../core/calls.js';
import { $, toast } from '../core/dom.js';
import { paintMirror } from '../core/prose.js';
import { S } from '../core/state.js';
import { esc } from '../core/utils.js';
import { icon } from './icons.js';

export function wireTTSControls() {
  const vSel = $('tts-voice');
  if (vSel && window.speechSynthesis) {
    vSel.innerHTML = speechSynthesis.getVoices().map((v, i) => `<option value="${i}">${esc(v.name.slice(0, 22))}</option>`).join('') || '<option>Default</option>';
  }
  $('tts-play').onclick = () => {
    if (!window.speechSynthesis) return toast('Speech synthesis unavailable');
    if (S.ttsPlaying) { stopTTS(); return; }
    const ta = $('mirror-textarea'); if (!ta) return;
    const off = $('tts-from-cur').checked ? (ta.selectionStart || 0) : 0;
    S.ttsSents = []; const re = /[^.!?\n]+[.!?\n]*/g; let m;
    while ((m = re.exec(ta.value)) !== null) if (m.index + m[0].length > off && m[0].trim()) S.ttsSents.push({ t: m[0], start: m.index, end: m.index + m[0].length });
    if (!S.ttsSents.length) return;
    S.ttsPlaying = true; S.ttsIdx = 0; $('tts-play').innerHTML = `${icon('pause')} Pause`; speakNext();
  };
  $('tts-stop').onclick = () => stopTTS();
  $('tts-rate').onchange = (e) => { S.ttsRate = parseFloat(e.target.value) || 1; };
  $('tts-close').onclick = () => { S.ttsBarOpen = false; stopTTS(); renderWorkspace(); };
}

export function speakNext() {
  if (!S.ttsPlaying || S.ttsIdx >= S.ttsSents.length) { stopTTS(); return; }
  const s = S.ttsSents[S.ttsIdx]; S.ttsRange = { start: s.start, end: s.end };
  const ta = $('mirror-textarea'), bd = $('mirror-backdrop');
  if (ta && bd) paintMirror(bd, ta.value, ta.selectionStart || 0, S.state.meta.settings, true, S.ttsRange);
  const u = new SpeechSynthesisUtterance(s.t); u.rate = S.ttsRate;
  const vs = speechSynthesis.getVoices(), vi = parseInt($('tts-voice')?.value || '0', 10);
  if (vs[vi]) u.voice = vs[vi];
  u.onend = () => { S.ttsIdx++; speakNext(); }; u.onerror = () => stopTTS();
  speechSynthesis.speak(u);
}

export function stopTTS() {
  S.ttsPlaying = false; S.ttsRange = null;
  if (window.speechSynthesis) speechSynthesis.cancel();
  if ($('tts-play')) $('tts-play').textContent = '▶ Play';
  const ta = $('mirror-textarea'), bd = $('mirror-backdrop');
  if (ta && bd) paintMirror(bd, ta.value, ta.selectionStart || 0, S.state.meta.settings, true, null);
}
