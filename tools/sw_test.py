from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import re
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9148', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(service_workers='allow')
    pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9148/index.html?action=open'); await ready(pg); await pg.evaluate('navigator.serviceWorker.ready.then(()=>1)')
    reg=await pg.evaluate("async()=>{const r=await navigator.serviceWorker.getRegistration();return r?{scope:r.scope,active:!!r.active}:null}")
    check('the offline worker is running', reg and reg['active'], reg)
    cached=await pg.evaluate("async()=>{const ks=await caches.keys();const c=await caches.open(ks[0]);const r=await c.keys();return {caches:ks,count:r.length,sample:r.slice(0,4).map(x=>new URL(x.url).pathname)}}")
    want=len(set(re.findall(r"'\./([^']*)'", open(APP+'/sw.js').read()))); check('one cache, holding every file', len(cached['caches'])==1 and cached['count']>=want-1, [want,cached])
    # now go offline and reload
    await ctx.set_offline(True)
    await pg.reload(); await ready(pg)
    offline=await pg.evaluate("()=>({title:document.title,book:document.querySelectorAll('#book-tree [data-doc-id]').length,hasEditor:!!document.getElementById('mirror-textarea')})")
    check('opens offline, with the project', offline=={'title':'Fable','book':17,'hasEditor':True}, offline)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
