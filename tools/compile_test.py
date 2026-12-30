from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9108', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1280,'height':900})
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9108/index.html?action=open'); await ready(pg)
    await pg.click('#btn-studio'); await settle(pg)
    await pg.click('#btn-compile'); await settle(pg, saves=True)
    full=v=await pg.inner_text('#cm-prev'); check('starts with the title page, then chapter and scene titles', v.startswith('Neon Tide\nby Trapper Flamingo') and 'Copyright' in v and 'Act I — High Water\n1. Rain on Biscayne' in v, v[:300])
    await pg.uncheck('#cm-scenes'); await settle(pg, saves=True)
    v=await pg.inner_text('#cm-prev'); check('scene titles can be left out', 'Act I — High Water' in v and '1. Rain on Biscayne' not in v and 'Warm Atlantic rain' in v, v[:300])
    await pg.check('#cm-smf'); await settle(pg, saves=True)
    v=await pg.inner_text('#cm-prev'); check('standard manuscript format keeps the text', 'by Trapper Flamingo' in v and 'Warm Atlantic rain' in v, v[:300])
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
