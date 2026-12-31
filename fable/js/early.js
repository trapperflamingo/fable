// Runs before everything else, on its own and in the oldest style of JavaScript, so it works
// even when the rest of Fable can't be loaded or read by this browser. It notices errors for
// core/error-log.js, and if Fable never gets as far as showing something, it says so.
(function () {
  var early = window.fableEarly = { seen: [], tell: null };
  var root = document.documentElement, waiting = false;

  function notice(err, message, place) {
    var item = { err: err, message: message, place: place };
    if (early.tell) early.tell(item); else early.seen.push(item);
    if (waiting || 'shown' in root.dataset) return;
    waiting = true;
    setTimeout(function () { if (!('shown' in root.dataset)) sayStuck(); }, 4000);
  }

  // What's in quotes can be a writer's own words, so it's left out.
  function describe(item) {
    var text = item.err && item.err.message ? (item.err.name || 'Error') + ': ' + item.err.message : String(item.message || 'Unknown error');
    text = text.replace(/["“‘`][^]*["”’`]/g, '[…]').split(location.origin).join('').slice(0, 300);
    return item.place ? text + ' (' + item.place + ')' : text;
  }

  function part(tag, text, name) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    if (name) el.className = name;
    return el;
  }

  function sayStuck() {
    var box = part('div'), inner = part('div', '', 'startup-problem'), again = part('button', 'Try Again', 'btn btn-pink');
    var details = part('textarea', '', 'textarea');
    box.id = 'start-failed'; box.setAttribute('role', 'alert');
    details.readOnly = true; details.rows = 7; details.setAttribute('aria-label', 'Details of the problem');
    details.value = early.seen.slice(0, 5).map(describe).concat(navigator.userAgent).join('\n');
    details.onfocus = function () { details.select(); };
    again.onclick = function () { location.reload(); };
    inner.appendChild(part('h1', 'Fable couldn’t start'));
    inner.appendChild(part('p', 'Your work is still on this device, and nothing in it has been changed.'));
    inner.appendChild(again);
    inner.appendChild(part('p', 'If it keeps happening, check that this browser is up to date. To report it, copy these details:', 'muted'));
    inner.appendChild(details);
    box.appendChild(inner);
    document.body.appendChild(box);
  }

  function placeOf(file, line, column) {
    return file ? String(file).split('?')[0].replace(location.origin, '') + (line ? ':' + line + ':' + (column || 0) : '') : '';
  }

  // The third argument hears about files that wouldn't load too.
  window.addEventListener('error', function (e) {
    if (e.target && e.target !== window) {
      if (e.target.tagName === 'SCRIPT') notice(null, 'A file couldn’t be loaded', placeOf(e.target.src));
      return;
    }
    if (/ResizeObserver loop/.test(e.message)) return; // harmless: a browser putting off some drawing
    notice(e.error, e.message, placeOf(e.filename, e.lineno, e.colno));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    if (e.reason && e.reason.name === 'AbortError') return; // the writer closed a picker or a share
    notice(e.reason instanceof Error || (e.reason && e.reason.message) ? e.reason : null, 'Something was refused without a reason', '');
  });
})();
