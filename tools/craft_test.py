from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import re, sys, asyncio, subprocess, time, os
from playwright.async_api import async_playwright
srv=serve('9109', APP)
os.makedirs(OUT,exist_ok=True)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(accept_downloads=True)
    pg=await ctx.new_page(); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    pg.on('console',lambda m: errs.append('console: '+m.text) if m.type=='error' else None)
    await pg.goto('http://localhost:9109/index.html?action=open'); await ready(pg)
    v=await pg.inner_text('#ed-stat-words'); check('a novel counts words', v.startswith('151 words') and 'min read' in v, v)
    v=await pg.get_attribute('#rail-new','title'); check('and adds scenes', v=='New Scene', v)

    # create a poetry project
    await pg.click('#btn-projects'); await pg.click('#m-projects'); await settle(pg, saves=True)
    await pg.click('#pj-new'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[...document.querySelectorAll('[data-craft]')].map(e=>e.dataset.craft)"); check('four kinds of project', v==['novel', 'poetry', 'songwriting', 'screenplay'], v)
    await pg.click('[data-craft="poetry"]'); await pg.click('#craft-go'); await settle(pg, saves=True)
    v=await pg.get_attribute('#rail-new','title'); check('poetry adds poems', v=='New Poem', v)
    v=await pg.inner_text('#ms-words-text'); check('and counts lines', v=='0 lines', v)

    # type a poem with hard line breaks
    await pg.click('#mirror-textarea')
    await pg.keyboard.type("The neon bleeds on Biscayne\nand the gulls have gone to ground\n\nA Cadillac idles, unhurried\nits radio half a sound")
    await settle(pg, saves=True)
    v=await pg.inner_text('#ed-stat-words'); check('lines and syllables, blank lines left out', v=='4 lines · 113 chars · 28 syllables', v)

    # lenses offered
    await pg.click('#ed-lenses'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[...document.querySelectorAll('#lenses-pop [data-pl]')].map(e=>e.dataset.pl)"); check('only the lenses that suit verse', v==['echoWords', 'watchWords', 'wikiLinks'], v)
    await pg.keyboard.press('Escape'); await settle(pg)

    # structures offered
    await pg.click('#btn-studio'); await settle(pg)
    await pg.click('#m-beats'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>[...document.querySelectorAll('[data-bt]')].map(e=>e.textContent)"); check('verse structures', v==['Sonnet Sequence', 'Villanelle', 'Haiku Sequence', 'Ghazal'], v)
    await pg.click('[data-close-modal]'); await settle(pg)

    # export md and check lineation survived
    await pg.click('#btn-studio'); await settle(pg)
    await pg.click('#btn-compile'); await settle(pg, saves=True)
    v=await pg.evaluate("()=>document.getElementById('cm-smf').classList.contains('hidden')"); check('no manuscript format for verse', v==True, v)
    async with pg.expect_download() as di:
      await pg.click('[data-exp="md"]')
    d=await di.value; await d.save_as(OUT+'/poem.md'); v=open(OUT+'/poem.md').read(); check('line breaks survive the export', re.search(r'Biscayne(  |\\)?\nand the gulls', v) and re.search(r'ground *\n\n', v), v)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
