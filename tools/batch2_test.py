from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9101', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1280,'height':900}); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:9101/index.html?action=open'); await ready(pg)
    await pg.click('.nav-rail [data-view="analytics"]'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[...document.querySelectorAll('[data-an-tab]')].map(e=>e.textContent)"); check('three panels', v==['Progress', 'Craft', 'Continuity'], v)
    v=await pg.inner_text('#an-panel'); check('says when you will finish at this pace', 'words/day you' in v and 'words remaining across' in v, v)
    await pg.screenshot(path=OUT+'/b2_progress.png')
    await pg.click('[data-an-tab="craft"]'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[...document.querySelectorAll('[data-freq]')].slice(0,6).map(e=>e.dataset.freq+'='+e.querySelector('.freq-n').textContent.trim())"); check('counts the most used words', v==['elena=5', 'vance=4', 'across=3', 'biscayne=3', 'coral=3', 'cruz=3'], v)
    await pg.screenshot(path=OUT+'/b2_craft.png')
    await pg.click('[data-an-tab="continuity"]'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>document.querySelectorAll('.cont-row').length"); check('the sample has no continuity problems', v==0, v)
    v=await pg.evaluate("()=>[...document.querySelectorAll('.presence-map tbody tr')].map(r=>[...r.cells].map(c=>c.innerText.trim()).filter((_,i)=>i!==1).join(' | '))"); check('shows who appears where', len(v)==4 and v[0]=='Elena Cruz | 3 | 3. Static on Channel 16 | —', v)
    await pg.screenshot(path=OUT+'/b2_continuity.png')
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
