"""An installed copy moves to a new version whole, even where the host tells browsers to keep files.  python3 tools/update_test.py"""
import asyncio,functools,http.server,pathlib,re,shutil,tempfile,threading
from harness import APP, CHROME, Checks, ready
from playwright.async_api import async_playwright
ok=Checks(); live=pathlib.Path(tempfile.mkdtemp())/'app'; shutil.copytree(APP,live,ignore=shutil.ignore_patterns('.git')); block=set()
class H(http.server.SimpleHTTPRequestHandler):
  def end_headers(s): s.send_header('Cache-Control','max-age=600'); super().end_headers()
  def log_message(s,*a): pass
  def do_GET(s):
    if any(s.path.endswith(x) for x in block): s.send_error(503); return
    super().do_GET()
class Quiet(http.server.ThreadingHTTPServer):
  def handle_error(s,*a): pass # a page that moves on mid-download
web=Quiet(('',9176),functools.partial(H,directory=str(live))); threading.Thread(target=web.serve_forever,daemon=True).start()
U='http://localhost:9176/index.html?action=open'
def stamp(v):
  """Marks the page, a script and the styles, so a mix would show."""
  for f,mark in (('index.html','<!--build:%s-->'),('js/core/craft.js','//build:%s'),('js/ui/book.js','//build:%s'),('css/styles.css','/*build:%s*/')):
    q=live/f; t=re.sub(r'\n(<!--|//|/\*)build:.*','',q.read_text(encoding='utf-8')).rstrip(); q.write_text(t+'\n'+mark%v+'\n',encoding='utf-8')
  q=live/'sw.js'; q.write_text(re.sub(r"const VERSION = '[^']*'",f"const VERSION = '{v}'",q.read_text(encoding='utf-8')),encoding='utf-8')
SEEN="""async()=>{const t=async u=>((await (await fetch(u)).text()).match(/build:([a-z0-9]+)/)||[])[1];const nav=performance.getEntriesByType('navigation')[0].name;
const it=document.createNodeIterator(document,NodeFilter.SHOW_COMMENT);let n,h;while(n=it.nextNode()){const m=n.data.match(/build:([a-z0-9]+)/);if(m)h=m[1]}
return [h,await t('js/core/craft.js'),await t('js/ui/book.js'),await t('css/styles.css')]}"""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); c=await b.new_context(service_workers='allow'); g=await c.new_page(); errs=[]; g.on('pageerror',lambda e:errs.append(str(e)))
    async def visit():
      await g.goto(U); await ready(g); seen=await g.evaluate(SEEN)
      # wait for the new version, if there is one, to be downloaded
      await g.evaluate("async()=>{const r=await navigator.serviceWorker.ready;try{await r.update()}catch{}for(let i=0;i<100&&(r.installing||r.waiting);i++)await new Promise(q=>setTimeout(q,50))}"); return seen
    stamp('one'); await visit(); s=await visit(); ok('installed',s==['one']*4,s)
    stamp('two'); s=await visit(); ok('the visit after an update runs the old version, whole',s==['one']*4,s)
    s=await visit(); ok('and the next runs the new one, whole',s==['two']*4,s); k=await g.evaluate("caches.keys()"); ok('the old one is cleared away',k==['fable-two'],k)
    stamp('three'); block.add('/js/ui/book.js'); await visit(); s=await visit(); ok('a download that fails part-way changes nothing',s==['two']*4,s)
    await c.set_offline(True); s=await visit(); ok('which still opens offline',s==['two']*4,s); await c.set_offline(False)
    block.clear(); await visit(); s=await visit(); ok('and it’s tried again later',s==['three']*4,s)
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: web.shutdown(); shutil.rmtree(live.parent,ignore_errors=True)
ok.done()
