from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9147', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(permissions=['storage-access'])
    pg=await ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:9147/index.html?action=open'); await ready(pg)

    kept=await pg.evaluate('()=>navigator.storage.persisted()')
    v=await pg.evaluate('()=>!!navigator.storage.getDirectory'); check('this browser has a place for backups', v==True, v)

    # Projects dialog storage line + auto-backup entry
    await pg.click('#btn-projects'); await pg.click('#m-projects'); await settle(pg, saves=True)
    v=await pg.inner_text('#pj-storage'); check('says whether storage is lasting', ('persistent' if kept else 'best-effort') in v, v)
    check('Projects offers automatic backups', await pg.is_visible('#pj-auto'))
    await pg.click('[data-close-modal]'); await settle(pg)

    # open auto-backup settings
    await pg.click('#btn-projects'); await settle(pg)
    check('and so does the menu', await pg.is_visible('#m-autobackup'))
    await pg.click('#m-autobackup'); await settle(pg, saves=True)
    check('no folder to pick on the web', await pg.locator('#ab-choose').count()==0)
    check('warns that they stay in this browser', 'stay in this browser' in await pg.inner_text('.modal-body'))
    # back up now
    await pg.click('#ab-now'); await pg.wait_for_selector('#ab-list [data-ab-restore]')
    v=await pg.inner_text('#ab-status'); check('says when it last ran', 'Last automatic backup just now' in v, v)
    v=await pg.locator('#ab-list [data-ab-restore]').count(); check('lists the backup', v==1, v)
    files = await pg.evaluate("""async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle('backups');const o=[];for await (const h of d.values()){const f=await h.getFile();o.push([h.name,f.size]);}return o}""")
    check('one real file on disk', len(files)==1 and files[0][0].endswith('.fablebackup') and files[0][1]>5000, files)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
