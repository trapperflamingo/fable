// Studio, project, sound, and sprint popover markup.
import { renderMixes } from './sound-mixes.js';
import { $ } from '../core/dom.js';
import { icon } from './icons.js';

export function renderStaticPopovers() {
  $('studio-pop').innerHTML = `
      <div class="label-xs mb-2">Theme</div>
      <div class="flex gap-1 mb-3">
        <button class="btn btn-surface flex-1 justify-center" data-th="vice-night">Vice</button>
        <button class="btn btn-surface flex-1 justify-center" data-th="sunset-drive">Sunset</button>
        <button class="btn btn-surface flex-1 justify-center" data-th="miami-daylight">Miami</button>
      </div>
      <div class="label-xs mb-2">Text</div>
      <!-- Font, size, line width and spacing all live in Customize › Text, with a preview. -->
      <button id="m-text" class="btn btn-surface w-full m-text mb-3" title="Font, size, line width and spacing"><span class="m-text-aa"
        aria-hidden="true">Aa</span><span class="sr-only">Text settings: </span><span class="m-text-now"
        id="m-text-now"></span><span class="muted" aria-hidden="true">›</span></button>
      <div class="flex flex-col gap-1 border-t pt-2 mb-2">
        <div class="label-xs mb-1">Studio Tools</div>
        <button id="m-cmd" class="btn">⌘K Command Palette</button>
        <button id="m-notes" class="btn">${icon('notebook')} Loose Notes…</button>
        <button id="m-beats" class="btn gold">✦ Story Beat Templates</button>
        <button id="m-sprint" class="btn">${icon('timer')} Writing Sprint Timer</button>
        <button id="m-sound" class="btn">${icon('headphones')} Ambient Soundscapes</button>
        <button id="m-zen" class="btn">${icon('focus')} Zen Focus Mode</button>
        <button id="m-calm" class="btn" aria-pressed="false">${icon('pen')} Fade Panes While Typing</button>
        <button id="m-read" class="btn">${icon('book-open')} Read Through</button>
        <button id="m-beta" class="btn">${icon('message')} Beta Readers…</button>
        <button id="m-passes" class="btn">${icon('check-list')} Revision Passes…</button>
        <button id="m-customize" class="btn">${icon('sliders')} Customize…</button>
      </div>
      <!-- The top bar has its own Compile button on wide screens. -->
      <div class="flex flex-col gap-1 border-t pt-2">
        <button id="m-compile" class="btn cyan font-bold">Compile &amp; Publish…</button>
        <button id="m-keys" class="btn">${icon('keyboard')} Keyboard Shortcuts</button>
        <button id="m-tour" class="btn">${icon('compass')} Quick Tour</button>
        <button id="m-selfcheck" class="btn">Run Self-Check…</button>
        <button id="m-report" class="btn">Report a Problem…</button>
        <button id="m-about" class="btn">About Fable…</button>
      </div>`;

  // Everything about the project itself, from the ▾ beside its name. #project-recent is
  // filled in each time the menu opens (events.js).
  $('project-pop').innerHTML = `
      <div id="project-recent" class="flex flex-col gap-1"></div>
      <div class="flex flex-col gap-1">
        <button id="m-home" class="btn cyan font-bold">${icon('compass')} Home</button>
        <button id="m-projects" class="btn">${icon('stack')} All Projects…</button>
        <button id="m-blank" class="btn">${icon('plus')} New Project…</button>
      </div>
      <div class="flex flex-col gap-1 border-t pt-2 mt-2">
        <div class="label-xs mb-1">Files</div>
        <button id="m-file" class="btn hidden">Project File…</button>
        <button id="m-imp" class="btn">Import .fable as New Project</button>
        <button id="m-exp" class="btn">Export .fable Archive</button>
      </div>
      <div class="flex flex-col gap-1 border-t pt-2 mt-2">
        <div class="label-xs mb-1">Backups</div>
        <button id="m-backup" class="btn">Back Up All Projects</button>
        <button id="m-restore" class="btn">Restore from Backup…</button>
        <button id="m-autobackup" class="btn hidden">Automatic Backups…</button>
      </div>`;

  $('sound-pop').innerHTML = `
      <div class="flex justify-between items-center mb-3"><strong>Ambient Soundscapes</strong><button id="snd-toggle" class="btn btn-pink">Play</button></div>
      <div class="flex flex-col gap-2 fs-sm">
        <label>${icon('rain')} Miami Night Rain <input id="snd-rain" type="range" min="0" max="100" value="35" class="w-full" /></label>
        <label>${icon('waves')} Ocean Waves <input id="snd-ocean" type="range" min="0" max="100" value="25" class="w-full" /></label>
        <label>${icon('music')} Low Synth Hum <input id="snd-synth" type="range" min="0" max="100" value="18" class="w-full" /></label>
        <label class="flex justify-between items-center border-t pt-2"><span>${icon('keyboard')} Soft Keyclicks</span><input id="snd-keys" type="checkbox" /></label>
        <label class="flex justify-between items-center"><span>${icon('timer')} Sync with Sprint</span><input id="snd-sync" type="checkbox" checked /></label>
        <div id="snd-mixes" class="snd-mixes border-t pt-2"></div>
      </div>`;

  renderMixes();

  $('sprint-pop').innerHTML = `
      <div class="flex justify-between items-center mb-2"><strong>Writing Sprint</strong><input id="sp-mins" type="number"
        aria-label="Minutes" min="1" max="120" value="15" class="input mono text-right py-1 px-2" /></div>
      <div class="flex gap-2"><button id="sp-start" class="btn btn-pink flex-1 justify-center">Start</button><button id="sp-reset" class="btn btn-surface">Reset</button></div>`;
}
