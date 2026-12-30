"""Find & Replace searches in a worker, and gets the same answers as searching on the page."""
import asyncio
from harness import CHROME, Checks, ready, serve
from playwright.async_api import async_playwright
ok = Checks()
async def main():
    srv = serve(9196)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); g = await b.new_page()
        await g.goto('http://localhost:9196/index.html?action=open'); await ready(g)
        r = await g.evaluate("""async()=>{const {SearchWorker:W}=await import('/js/core/search-worker.js');const {S}=await import('/js/core/state.js');const d=S.state.documents;d.find(x=>x.id==='scene-1').content+='\\n(a.b) [x] $5 * Sea sea';
          const out=[];for(const [q,cs,rx] of [['the',false,false],['The',true,false],['(a.b) [x] $5 *',false,false],['s\\\\w+a',false,true],['x*',false,true],['zzzz',false,false]]){
            const a=await W.search(d,q,cs,rx,'p'),b=W.syncSearch({query:q,cs,rx,docs:W.collect(d)});out.push([q,a.length,JSON.stringify(a)===JSON.stringify(b)])}
          let bad='';try{await W.search(d,'(',false,true,'p')}catch(e){bad=e.name}
          return {out,running:!!W.worker,disabled:W.disabled,bad}}""")
        ok('the worker is running, not the fallback', r['running'] and not r['disabled'], r)
        for q, n, same in r['out']: ok(f'"{q}": same as on the page', same, n)
        ok('they find what they should', [n > 0 for _, n, _ in r['out']] == [True, True, True, True, False, False], r['out'])
        ok('a broken pattern is reported', r['bad'] == 'SyntaxError', r['bad']); await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
