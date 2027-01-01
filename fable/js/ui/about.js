// About Fable: who may use the code and how, with every licence readable here, offline too.
//
// SOURCE_URL is where the source code is. The AGPL asks anyone who runs a changed Fable for
// other people to offer them its source, so a changed copy should point to its own.
import { esc } from '../core/utils.js';
import { logged } from '../core/problems.js';
import { VERSION } from '../core/version.js';
import { openModal } from './modal.js';

export const SOURCE_URL = 'https://github.com/trapperflamingo/fable';

const TEXTS = [
  ['LICENSE-EXCEPTIONS.txt', 'Summary and extra permissions'],
  ['LICENSE.txt', 'GNU Affero General Public License, version 3'],
  ['THIRD-PARTY-NOTICES.txt', 'Other people’s work in Fable']
];

// The files are wrapped at about 90 characters. Joining those lines lets them fit any screen.
export function unwrapText(text) {
  const out = [];
  let last = '';
  for (const line of text.split('\n')) {
    const starts = !line.trim() || /^\s*(\d+\.|[-*=#•]|\(?[a-z]\))/.test(line);
    if (out.length && last.trim().length > 55 && !starts) out[out.length - 1] += ` ${line.trim()}`;
    else out.push(line.replace(/^ {10,}/, ''));
    last = line;
  }
  return out.join('\n');
}

export function openAboutModal() {
  openModal(`<div class="modal-head"><strong>About Fable</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body">
        <div>Fable is free software: you can use it, share it and change it under the GNU Affero General Public License, version 3.
          It comes with no warranty.</div>
        <div><strong>What you write is yours.</strong> The licence covers Fable’s code, not your work or the files you export.</div>
        <div class="muted fs-sm">Version ${VERSION}</div>
        <div class="muted fs-sm">Copyright © 2026 Trapper Flamingo</div>
        ${SOURCE_URL ? `<a class="btn btn-surface" href="${esc(SOURCE_URL)}" target="_blank" rel="noopener">Get the source code</a>` : ''}
        ${TEXTS.map(([file, name]) => `<details class="legal" data-legal="${file}"><summary>${name}</summary>
          <div class="legal-text" tabindex="0" role="region" aria-label="${name}">Loading…</div></details>`).join('')}
      </div>`);
  document.querySelectorAll('#modal-bg [data-legal]').forEach(d => {
    d.ontoggle = async () => {
      if (!d.open || d.dataset.loaded) return;
      const box = d.querySelector('.legal-text');
      try {
        const res = await fetch(d.dataset.legal);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        box.textContent = unwrapText(await res.text());
        d.dataset.loaded = '1';
      } catch (err) {
        logged('couldn’t open a licence')(err);
        box.textContent = `This couldn’t be opened. It’s in the file ${d.dataset.legal} that comes with Fable.`;
      }
    };
  });
}
