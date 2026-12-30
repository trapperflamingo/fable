from harness import APP, CHROME, OUT, Checks, leaves, ready, serve, settle
import zipfile, xml.etree.ElementTree as ET
import sys, asyncio, subprocess, time, os
from playwright.async_api import async_playwright
srv=serve('9115', APP)
os.makedirs(OUT,exist_ok=True)
check=Checks()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(accept_downloads=True)
    pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    for fmt in ['epub','docx','md']:
      await pg.goto('http://localhost:9115/index.html?action=open'); await ready(pg)
      await pg.click('#btn-studio'); await settle(pg)
      await pg.click('#btn-compile'); await settle(pg, saves=True)
      async with pg.expect_download() as di:
        await pg.click(f'[data-exp="{fmt}"]')
      d=await di.value
      await d.save_as(f'{OUT}/out.{fmt}')
      f=f'{OUT}/out.{fmt}'
      if fmt=='md': t=open(f).read(); good='# ' in t
      else:
        z=zipfile.ZipFile(f); names=z.namelist(); t=' '.join(z.read(n).decode('utf-8','ignore') for n in names if n.endswith(('.xhtml','.html','document.xml')))
        for n in names:
          if n.endswith(('.xml','.xhtml','.opf','.rels')): ET.fromstring(z.read(n))
        good=z.testzip() is None and (names[0]=='mimetype' if fmt=='epub' else 'word/document.xml' in names)
      check(f'{fmt}: a sound file with the whole book in it', good and all(x in t for x in ('Neon Tide','Rain on Biscayne','Warm Atlantic rain','Static on Channel 16')), t[:200])
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
check.done()
