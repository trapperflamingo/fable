// Saved soundscape mixes, in the Soundscapes popover: pick one to set all three layers and
// the key clicks at once, or save the current mix under a name. Kept on this device
// (js/core/prefs.js); Customize › Layout can rename or delete them.
import { $, toast } from '../core/dom.js';
import { cleanSoundMix, prefs, savePrefs } from '../core/prefs.js';
import { SoundEngine } from '../core/sound.js';
import { esc } from '../core/utils.js';

export function applyMix(mix) {
  SoundEngine.rain = mix.rain; SoundEngine.ocean = mix.ocean; SoundEngine.synth = mix.synth; SoundEngine.keyclicks = mix.keyclicks;
  SoundEngine.applyGains();
  const set = (id, v) => { const el = $(id); if (el) el.value = String(Math.round(v * 100)); };
  set('snd-rain', mix.rain); set('snd-ocean', mix.ocean); set('snd-synth', mix.synth);
  const k = $('snd-keys'); if (k) k.checked = mix.keyclicks;
}

export function renderMixes() {
  const host = $('snd-mixes'); if (!host) return;
  const mixes = prefs().layout.soundMixes;
  host.innerHTML = `<div class="flex justify-between items-center"><span class="label-xs">My mixes</span><button class="btn btn-sm btn-surface" id="snd-save-mix">Save this mix</button></div>
    ${mixes.length ? `<div class="flex wrap gap-1 mt-1">${mixes.map((m, i) => `<button class="pill snd-mix" data-mix="${i}">${esc(m.name)}</button>`).join('')}</div>` : ''}
    <div id="snd-name-row" class="hidden flex gap-1 mt-1"><input id="snd-mix-name" class="input py-1" maxlength="40"
      placeholder="Name, e.g. Rainy night" /><button class="btn btn-sm btn-pink" id="snd-mix-ok">Save</button></div>`;
  host.querySelectorAll('[data-mix]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const m = mixes[+b.dataset.mix]; if (!m) return;
    applyMix(m);
    if (!SoundEngine.playing) { void SoundEngine.setPlaying(true); const t = $('snd-toggle'); if (t) t.textContent = 'Mute'; }
  });
  $('snd-save-mix').onclick = (e) => { e.stopPropagation(); $('snd-name-row').classList.toggle('hidden'); $('snd-mix-name').focus(); };
  const save = () => {
    const mix = cleanSoundMix({ name: $('snd-mix-name').value, rain: SoundEngine.rain, ocean: SoundEngine.ocean, synth: SoundEngine.synth, keyclicks: SoundEngine.keyclicks });
    if (!mix) { $('snd-mix-name').focus(); return; }
    const list = prefs().layout.soundMixes, at = list.findIndex(x => x.name.toLowerCase() === mix.name.toLowerCase());
    if (at >= 0) list[at] = mix; else if (list.length >= 12) { toast('You can keep up to 12 mixes'); return; } else list.push(mix);
    toast(savePrefs() ? `Saved mix “${mix.name}”` : 'Couldn’t save: this device’s storage is full');
    renderMixes();
  };
  $('snd-mix-ok').onclick = (e) => { e.stopPropagation(); save(); };
  $('snd-mix-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
}
