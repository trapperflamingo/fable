from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9132', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    # Chrome grants persistence to origins with engagement signals; notifications is one.
    ctx=await b.new_context()
    await ctx.grant_permissions(['notifications'], origin='http://localhost:9132')
    pg=await ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9132/index.html?action=open'); await ready(pg)
    kept=await pg.evaluate('()=>navigator.storage.persisted()')  # up to the browser: test ones usually say no
    await pg.click('#btn-projects'); await pg.click('#m-projects'); await settle(pg, saves=True)
    v=await pg.inner_text('#pj-storage'); check('Projects says whether the browser will keep your work', ('persistent' if kept else 'best-effort') in v and 'used of' in v, v)
    await pg.click('[data-close-modal]'); await settle(pg)

    # write a backup, then restore from it
    await pg.click('#btn-projects'); await settle(pg)
    await pg.click('#m-autobackup'); await settle(pg, saves=True)
    await pg.click('#ab-now'); await pg.wait_for_selector('[data-ab-restore]')
    await pg.click('[data-ab-restore]'); await pg.wait_for_selector('#rs-go')
    body = await pg.evaluate("()=>document.querySelector('.modal-body')?.innerText || ''")
    check('a backup opens to restore', 'Restore' in await pg.inner_text('.modal-head'))
    check('and lists the project', 'Neon Tide' in body, body)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
