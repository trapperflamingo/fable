// Relationship web view.
import { renderWorkspace } from '../../core/calls.js';
import { $, toast } from '../../core/dom.js';
import { S, getDoc, markDoc, markMeta } from '../../core/state.js';
import { esc } from '../../core/utils.js';
import { selectDoc, setView } from '../actions.js';
import { openEdgeModal } from '../dialogs.js';
import { sectionOf } from '../../core/customize.js';

/* Relationship Web (Pointer Events + Touch Zoom) */
export function renderWeb(root) {
  const ents = S.state.documents.filter(d => !d.deleted && d.category !== 'manuscript');
  ents.forEach((e, i) => { if (!e.webPos) e.webPos = { x: 90 + (i % 4) * 210, y: 100 + Math.floor(i / 4) * 160 }; });
  root.innerHTML = `<div class="flex flex-col flex-1 min-h-0">
      <div class="editor-toolbar web-toolbar">
        <div class="flex items-center gap-1">
          <button id="web-conn" class="btn ${S.webConnectMode ? 'btn-pink' : 'btn-surface'}">${S.webConnectMode ? (S.webConnectSrc ? 'Tap Target…' : 'Tap Source…') : '+ Connect'}</button>
          <button id="web-auto" class="btn btn-surface">Auto-Layout</button>
          <button id="web-zout" class="btn btn-surface" title="Zoom Out">−</button>
          <button id="web-z100" class="btn btn-surface mono" title="Back to full size">${Math.round(S.webZoom * 100)}%</button>
          <button id="web-zin" class="btn btn-surface" title="Zoom In">+</button>
          <button id="web-fit" class="btn btn-surface" title="Fit everything on screen">Fit</button>
        </div>
        <span class="muted mobile-hide fs-sm">Drag nodes (mouse or touch) · Double-tap to open · Click edge to remove</span>
      </div>
      <div id="web-stage" class="web-stage" tabindex="0" role="region" aria-label="Web of characters, places and notes">
        <div id="web-canvas" class="relative">
          <svg id="web-svg" class="w-full h-full"></svg>
          <div id="web-nodes" class="relative">
            ${ents.map(e => `<div class="web-node ${S.webConnectSrc === e.id ? 'selected' : ''}" data-nid="${e.id}" style="left:${+e.webPos.x}px;top:${+e.webPos.y}px;">
              <div class="label-xs cyan">${esc(sectionOf(S.state.meta, e.category)?.label || e.category)}</div>
              <div class="font-bold mt-1">${esc(e.title)}</div>
              <div class="muted truncate fs-sm mt-1">${esc(e.role || e.atmosphere || e.synopsis || '')}</div>
            </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;

  const drawEdges = () => {
    $('web-svg').innerHTML = S.state.meta.edges.map(ed => {
      const a = getDoc(ed.fromId), b = getDoc(ed.toId);
      if (!a?.webPos || !b?.webPos) return '';
      const x1 = +a.webPos.x + 88, y1 = +a.webPos.y + 34, x2 = +b.webPos.x + 88, y2 = +b.webPos.y + 34, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      return `<g data-del-edge="${ed.id}" class="cursor-pointer">
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${esc(ed.color || '#00f0ff')}" stroke-width="2" stroke-opacity="0.8"/>
          <rect x="${mx - 64}" y="${my - 11}" width="128" height="22" rx="11" fill="var(--bg-1)" stroke="${esc(ed.color || '#00f0ff')}"/>
          <text x="${mx}" y="${my + 3.5}" text-anchor="middle" fill="var(--text-0)" font-size="10.5">${esc(ed.label.slice(0, 20))}</text>
        </g>`;
    }).join('');
    $('web-svg').querySelectorAll('[data-del-edge]').forEach(g => g.onclick = () => {
      S.state.meta.edges = S.state.meta.edges.filter(x => x.id !== g.dataset.delEdge);
      markMeta(); drawEdges(); toast('Connection removed');
    });
  };
  drawEdges();

  // The view is a zoom and the point of the web at the middle of the stage. S.webView keeps
  // it while the Web is redrawn (connecting, adding), and leaving the view forgets it, so
  // the Web always opens with everything in sight. `fitted` lets it stay fitted as the
  // window or panes change size, until the writer zooms or scrolls for themselves.
  const stage = $('web-stage'), canvas = $('web-canvas');
  let placed = [0, 0];
  const look = (z, cx, cy, fitted = false) => {
    const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return;
    z = Math.min(1.6, Math.max(0.25, Math.round(z * 100) / 100));
    const x = cx * z - W / 2, y = cy * z - H / 2;
    const far = ents.reduce((m, e) => [Math.max(m[0], e.webPos.x + 260), Math.max(m[1], e.webPos.y + 160)], [0, 0]);
    canvas.style.width = `${Math.max(far[0], (x + W) / z)}px`; canvas.style.height = `${Math.max(far[1], (y + H) / z)}px`;
    // To the left of and above the web's own corner there's nothing to scroll to, so the
    // difference is made up by shifting it.
    canvas.style.transform = `translate(${Math.max(0, -x)}px, ${Math.max(0, -y)}px) scale(${z})`;
    stage.scrollLeft = Math.max(0, x); stage.scrollTop = Math.max(0, y);
    placed = [stage.scrollLeft, stage.scrollTop];
    S.webZoom = z; S.webView = { cx, cy, fitted, count: ents.length };
    $('web-z100').textContent = `${Math.round(z * 100)}%`;
  };
  const fit = () => {
    const nodes = [...root.querySelectorAll('.web-node')];
    if (!nodes.length) { look(1, stage.clientWidth / 2, stage.clientHeight / 2, true); return; }
    const box = nodes.reduce((b, n) => [Math.min(b[0], n.offsetLeft), Math.min(b[1], n.offsetTop),
      Math.max(b[2], n.offsetLeft + n.offsetWidth), Math.max(b[3], n.offsetTop + n.offsetHeight)], [1e9, 1e9, -1e9, -1e9]);
    const pad = 24, z = Math.min(1, (stage.clientWidth - pad * 2) / (box[2] - box[0]), (stage.clientHeight - pad * 2) / (box[3] - box[1]));
    look(Math.floor(z * 100) / 100, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, true);
  };
  if (S.webView && !S.webView.fitted && S.webView.count === ents.length) look(S.webZoom, S.webView.cx, S.webView.cy);
  else fit();
  const zoomTo = (z) => look(z, S.webView.cx, S.webView.cy);
  stage.addEventListener('scroll', () => {
    if (!S.webView) return; // still gliding as another view opens
    if (Math.abs(stage.scrollLeft - placed[0]) < 2 && Math.abs(stage.scrollTop - placed[1]) < 2) return;
    S.webView.cx += (stage.scrollLeft - placed[0]) / S.webZoom; S.webView.cy += (stage.scrollTop - placed[1]) / S.webZoom;
    placed = [stage.scrollLeft, stage.scrollTop]; S.webView.fitted = false;
  }, { passive: true });
  S.activeResizeObs = new ResizeObserver(() => { if (S.webView?.fitted) fit(); });
  S.activeResizeObs.observe(stage);
  $('web-zin').onclick = () => zoomTo(S.webZoom + 0.15);
  $('web-zout').onclick = () => zoomTo(S.webZoom - 0.15);
  $('web-z100').onclick = () => zoomTo(1);
  $('web-fit').onclick = fit;

  $('web-conn').onclick = () => { S.webConnectMode = !S.webConnectMode; S.webConnectSrc = null; renderWorkspace(); };
  // A few cards go round one ring. More than ten start from the middle and fill wider and
  // wider rings (1, 6, 12, 18 …), which stays compact enough to read when it's fitted.
  $('web-auto').onclick = () => {
    const n = ents.length, spots = [];
    const ring = (count, rx, ry) => { for (let i = 0; i < count; i++) { const t = (i / count) * Math.PI * 2 - Math.PI / 2; spots.push([Math.cos(t) * rx, Math.sin(t) * ry]); } };
    if (n <= 10) { const r = Math.max(145, n * 36); ring(n, r, r); }
    else { spots.push([0, 0]); for (let k = 1; spots.length < n; k++) ring(Math.min(6 * k, n - spots.length), 230 * k, 130 * k); }
    // Kept clear of the top and left edges, however big it gets.
    const left = Math.max(410, 110 - Math.min(...spots.map(s => s[0]))), top = Math.max(250, 60 - Math.min(...spots.map(s => s[1])));
    ents.forEach((e, i) => {
      e.webPos = { x: Math.round(left + spots[i][0] - 88), y: Math.round(top + spots[i][1] - 34) };
      markDoc(e.id);
    });
    S.webView = null;
    renderWorkspace();
  };

  root.querySelectorAll('.web-node').forEach(node => {
    const id = node.dataset.nid;
    let lastTap = 0;
    node.ondblclick = () => { selectDoc(id); setView('editor'); };
    node.onclick = (e) => {
      if (!S.webConnectMode) {
        const now = Date.now();
        if (e.pointerType === 'touch' && now - lastTap < 320) { selectDoc(id); setView('editor'); }
        lastTap = now;
        return;
      }
      e.stopPropagation();
      if (!S.webConnectSrc) { S.webConnectSrc = id; renderWorkspace(); return; }
      if (S.webConnectSrc === id) { S.webConnectSrc = null; renderWorkspace(); return; }
      const fromId = S.webConnectSrc; S.webConnectSrc = null; S.webConnectMode = false;
      openEdgeModal(fromId, id);
    };
    node.addEventListener('pointerdown', (e) => {
      if (S.webConnectMode || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const doc = getDoc(id); if (!doc) return;
      e.preventDefault();
      try { node.setPointerCapture(e.pointerId); } catch (_) { /* the pointer has lifted */ }
      const sx = e.clientX, sy = e.clientY, ox = doc.webPos.x, oy = doc.webPos.y;
      const mv = (ev) => {
        doc.webPos.x = Math.max(10, Math.round(ox + (ev.clientX - sx) / S.webZoom));
        doc.webPos.y = Math.max(10, Math.round(oy + (ev.clientY - sy) / S.webZoom));
        node.style.left = doc.webPos.x + 'px'; node.style.top = doc.webPos.y + 'px';
        drawEdges();
      };
      const up = (ev) => {
        try { node.releasePointerCapture(ev.pointerId); } catch (_) { /* already let go */ }
        node.removeEventListener('pointermove', mv);
        node.removeEventListener('pointerup', up);
        node.removeEventListener('pointercancel', up);
        markDoc(id);
      };
      node.addEventListener('pointermove', mv);
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
    });
  });
}
