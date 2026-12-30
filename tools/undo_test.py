from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9152', APP)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1280,'height':900})
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:9152/index.html?action=open'); await ready(pg)
    count=lambda: pg.evaluate("()=>document.querySelectorAll('#book-tree [data-doc-id]').length")
    n=await count(); check('the Book lists the sample', n>10, n)
    # delete a scene then undo via keyboard
    await pg.hover('[data-doc-id="scene-2"]')
    await pg.click('[data-del-id="scene-2"]'); await settle(pg, saves=True)
    v=await count(); check('deleting takes the scene and its links out', v<n, v); less=v
    await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    v=await count(); check('undo puts it back', v==n, v)
    await pg.keyboard.press('Control+Shift+z'); await settle(pg, saves=True)
    v=await count(); check('redo', v==less, v)
    await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    # add a scene, undo it
    await pg.click('#rail-new'); await settle(pg, saves=True)
    v=await count(); check('adding a scene', v>n, v)
    await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    v=await count(); check('undo takes the new scene away', v==n, v)
    # replace all, then undo
    await pg.keyboard.press('Control+Shift+f'); await settle(pg, saves=True)
    await pg.fill('#fr-q','rain'); await settle(pg, saves=True)
    await pg.fill('#fr-r','SLEET'); await pg.click('#fr-go'); await settle(pg, saves=True)
    await pg.click('[data-close-modal]'); await settle(pg)
    has=lambda w: pg.evaluate(f"()=>document.getElementById('mirror-textarea').value.includes('{w}')")
    check('Replace All changes the text', await has('SLEET'))
    await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    check('and undo changes it back', not await has('SLEET') and 'rain' in (await pg.input_value('#mirror-textarea')).lower())
    # typing in the editor must NOT be captured by app undo
    await pg.click('#mirror-textarea'); await pg.keyboard.type(' ZZZ')
    await settle(pg)
    await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    check('in the text, undo takes back typing', not await has('ZZZ')); v=await count(); check('and nothing else', v==n, v)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
