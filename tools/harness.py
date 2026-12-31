"""What every test needs: where the app and Chrome are, a web server, and when a page is ready.

Set FABLE_APP, CHROME or FABLE_OUT to override what's found here."""
import asyncio, atexit, os, pathlib, shutil, socket, subprocess, sys, tempfile, time

HERE = pathlib.Path(__file__).resolve().parent
def _first(paths, what):
    for p in paths:
        if p and os.path.exists(p): return str(p)
    sys.exit(f'Couldn’t find {what}.')
APP = _first([os.environ.get('FABLE_APP'), HERE.parent / 'fable', HERE.parent / 'src'], 'the app: set FABLE_APP to its folder')
CHROME = _first([os.environ.get('CHROME'), *map(shutil.which, ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser')),
                 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'], 'Chrome: set CHROME to its program file')
OUT = os.environ.get('FABLE_OUT') or os.path.join(tempfile.gettempdir(), 'fable-tests')  # screenshots and exports
os.makedirs(OUT, exist_ok=True)

_servers = []
atexit.register(lambda: [p.kill() for p in _servers])

def serve(port, root=APP):
    """Serves a folder on a port, once it's answering."""
    # A server left behind by a test that crashed would quietly serve some other copy of Fable.
    try: socket.create_connection(('localhost', int(port)), .2).close(); sys.exit(f'Port {port} is in use. Stop what is using it first: pkill -f http.server')
    except OSError: pass
    p = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '-d', str(root)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); _servers.append(p)
    for _ in range(200):
        if p.poll() is not None: sys.exit(f'Port {port} is in use.')
        try: socket.create_connection(('localhost', int(port)), .2).close(); return p
        except OSError: time.sleep(.03)
    sys.exit(f'Nothing answered on port {port}.')

# Runs in every page before the app: keeps count of what's still going on, so settle() knows
# when it's over. Long timers, such as a message's time on screen, don't count.
WATCH = """(() => {
  if (window.__busy) return;
  const timers = new Map(); let writes = 0;
  const set = window.setTimeout, clear = window.clearTimeout;
  window.setTimeout = (fn, ms = 0, ...args) => {
    const id = set(() => { timers.delete(id); typeof fn === 'function' ? fn(...args) : (0, eval)(fn); }, ms);
    if (!(ms > 950)) timers.set(id, ms);
    return id;
  };
  window.clearTimeout = (id) => { timers.delete(id); clear(id); };
  if (window.IDBDatabase) {
    const open = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...a) {
      const tx = open.apply(this, a), done = () => { if (tx) writes--; };
      writes++; tx.addEventListener('complete', done, { once: true }); tx.addEventListener('abort', done, { once: true });
      return tx;
    };
  }
  const moving = () => document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime < 5000);
  window.__busy = (longest) => [[...timers.values()].some(ms => !(ms > longest)) && 'timers', writes > 0 && 'writing', moving() && 'moving'].filter(Boolean).join(', ');
  // Quiet for two looks running, each after a frame has been drawn.
  window.__settle = async (most, longest) => {
    const end = performance.now() + most, frame = () => new Promise(r => { const t = set(r, 60); requestAnimationFrame(() => { clear(t); set(r, 0); }); });
    for (let quiet = 0; quiet < 2;) { await frame(); quiet = window.__busy(longest) ? 0 : quiet + 1; if (performance.now() > end) return window.__busy(longest); }
    return '';
  };
})()"""

# Most tests write in a sample novel (sample.js), put in the database before Fable opens it.
# For a new writer's first visit, ask for new_context(sample=False).
SEED = '(() => { if (!/(\\/|index\\.html)$/.test(location.pathname)) return;\n' + (HERE / 'sample.js').read_text(encoding='utf-8') + '''
  try {
    if (localStorage.getItem('fable_test_seeded')) return;
    const req = indexedDB.open('fable_studio_v2', 1);
    req.onupgradeneeded = () => {
      const db = req.result, p = createSampleProject(), keys = { meta: 'key', documents: 'id', snapshots: 'id', writingLog: 'date' }, s = {};
      for (const k in keys) s[k] = db.createObjectStore(k, { keyPath: keys[k] });
      s.meta.put({ key: 'current', value: p.meta });
      p.documents.forEach(d => s.documents.put(d)); p.snapshots.forEach(x => s.snapshots.put(x));
      Object.entries(p.writingLog).forEach(([date, words]) => s.writingLog.put({ date, words }));
    };
    req.onsuccess = () => req.result.close();
    localStorage.setItem('fable_test_seeded', '1');
  } catch (_) { /* no storage here: Fable starts blank */ }
})()'''

try:
    from playwright.async_api import Browser, Error, Frame, Page
    _context, _page = Browser.new_context, Browser.new_page
    # FABLE_MOTION=1 runs everything with the fades, as most people see it.
    MOTION = 'no-preference' if os.environ.get('FABLE_MOTION') else 'reduce'
    # The offline worker downloads every file again for each new context, so it's off unless a
    # test asks for service_workers='allow'. Reduced motion skips the fades, which take time and prove nothing. A test about motion
    # asks for reduced_motion='no-preference'.
    # Fable's own security rule is on in every test (a few turn text into code themselves, and ask for bypass_csp), and anything it blocks fails the test (see
    # run.py), unless the test means to be blocked: new_context(blocked_ok=True).
    def _watch_rule(c): c.on('console', lambda m: print('Error: the security rule blocked something:', m.text[:300]) if 'Content Security Policy' in m.text else None)
    async def _new_context(self, *a, sample=True, blocked_ok=False, **k):
        k = {'reduced_motion': MOTION, 'service_workers': 'block', **k}
        c = await _context(self, *a, **k); await c.add_init_script(WATCH)
        if not blocked_ok: _watch_rule(c)
        if sample: await c.add_init_script(SEED)
        return c
    async def _new_page(self, *a, sample=True, **k):
        k = {'reduced_motion': MOTION, 'service_workers': 'block', **k}
        p = await _page(self, *a, **k); await p.context.add_init_script(WATCH); _watch_rule(p.context)
        if sample: await p.context.add_init_script(SEED)
        return p
    # Playwright's own version turns text into code inside the page, which the rule forbids.
    async def _wait_for(self, expression, *, arg=None, timeout=30000, **_):
        end = time.time() + timeout / 1000
        while True:
            try:
                got = await self.evaluate(expression, arg)
                if got: return got
            except Error as e:
                if 'navigation' not in str(e) and 'destroyed' not in str(e): raise  # the page was changing
            if time.time() > end: sys.exit(f'Gave up waiting for: {expression[:200]}')
            await asyncio.sleep(.03)
    Page.wait_for_function = Frame.wait_for_function = _wait_for
    Browser.new_context, Browser.new_page = _new_context, _new_page
except ImportError:
    Error = Exception  # structure_test needs no browser

class Checks:
    """check('what should be true', whether it is, what was found): prints a line for each, and done() the total."""
    def __init__(self): self.all = []
    def __call__(self, name, good, found=''):
        self.all.append(bool(good)); print('PASS' if good else 'FAIL', name, '' if good else f'  [{str(found)[:400]}]')
    def done(self): print(f'{sum(self.all)}/{len(self.all)} passed'); sys.exit(0 if self.all and all(self.all) else 1)

async def leaves(page, target):
    """Clicks something that reloads the page, and waits for Fable to start again."""
    async with page.expect_navigation(): await page.click(target)
    await ready(page)

async def settle(page, saves=False, most=3000):
    """Waits until the app has finished what it's doing: timers, writes and movement. Fable saves
    about a third of a second after a change; saves=True waits for that too."""
    try: left = await page.evaluate('([most, longest]) => window.__settle ? window.__settle(most, longest) : new Promise(r => setTimeout(r, 200))', [most, 950 if saves else 300])
    except Error:  # the page was changing
        await page.wait_for_load_state(); await page.wait_for_timeout(100); return
    if left and os.environ.get('FABLE_SLOW'): print(f'settle gave up after {most}ms: {left}')

async def ready(page):
    """Waits until Fable has finished starting, however long that takes."""
    await page.wait_for_function("document.documentElement.dataset.ready !== undefined", timeout=20000)
    await settle(page, saves=True)
