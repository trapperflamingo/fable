from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9138', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1280,'height':900}); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:9138/index.html?action=open'); await ready(pg)
    await pg.click('#btn-studio'); await settle(pg)
    await pg.click('#m-read'); await settle(pg, saves=True)
    check('opens', await pg.is_visible('#read-through'))
    v=await pg.inner_text('.rt-bar-in'); check('says how long it is', 'Neon Tide' in v and '3 scenes · 295 words' in v, v)
    v=await pg.evaluate("()=>[...document.querySelectorAll('.rt-chapter')].map(e=>e.innerText)"); check('chapters', v==['Act I — High Water'], v)
    v=await pg.evaluate("()=>[...document.querySelectorAll('.rt-title')].map(e=>e.innerText)"); check('scenes in order', v==['1. Rain on Biscayne', '2. Neon Ledger (Flashback)', '3. Static on Channel 16'], v)
    v=await pg.evaluate("()=>document.querySelectorAll('.rt-body p').length"); check('every paragraph', v==9, v)
    await pg.screenshot(path=OUT+'/b2_read.png')
    # scroll updates progress
    await pg.evaluate("()=>{const s=document.getElementById('rt-scroll');s.scrollTop=s.scrollHeight;s.dispatchEvent(new Event('scroll'))}")
    await settle(pg)
    v=await pg.evaluate("()=>document.getElementById('rt-progress-fill').style.width"); check('progress reaches the end', v=='100%', v)
    # click a title jumps to editor
    await pg.click('.rt-title button'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[!document.getElementById('read-through'), !!document.getElementById('mirror-textarea')]"); check('a title goes to its scene in the editor', v==[True, True], v)
    # escape closes
    await pg.click('#btn-studio'); await pg.click('#m-read'); await settle(pg, saves=True)
    await pg.keyboard.press('Escape'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>!document.getElementById('read-through') && !document.body.classList.contains('reading')"); check('Escape closes it', v==True, v)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
