// Opening a project that another tab may be using.
import { untitled } from '../core/craft.js';
import { $ } from '../core/dom.js';
import { claim, takeOver } from '../core/tabs.js';
import { esc } from '../core/utils.js';
import { closeModal, openModal } from './modal.js';

function ask(entry) {
  return new Promise((res) => {
    let answer = false;
    openModal(`<div class="modal-head"><strong>Open in Another Tab</strong><button data-close-modal class="btn" aria-label="Close">✕</button></div>
      <div class="modal-body"><div>“${esc(entry.title || untitled(entry.craft))}” is open in another tab. If you use it here, the other tab will save its work first, then pause.</div></div>
      <div class="modal-foot"><button data-close-modal class="btn btn-surface">Cancel</button><button id="iu-go" class="btn btn-pink">Use It Here</button></div>`, { onClose: () => res(answer) });
    $('iu-go').onclick = () => { answer = true; closeModal(); };
    $('iu-go').focus();
  });
}
// Makes sure this tab has the project before it's read. False if the writer changed their mind.
export async function openHere(entry) {
  if (await claim(entry.dbName)) return true;
  if (!await ask(entry)) return false;
  await takeOver(entry.dbName);
  return true;
}
