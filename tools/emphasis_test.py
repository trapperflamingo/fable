from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, zipfile, re
import xml.dom.minidom as minidom
from playwright.async_api import async_playwright
srv = serve('9114', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:300]}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"
PROSE = "She was *not* coming back. The **Coral Palms** sign buzzed, and ***nobody*** answered.\n\nHe read _The Long Goodbye_ twice. Keep snake_case and 2 * 3 as typed.\n\n* * *"
VERSE = "the *tide* comes in\nand **takes** the pier\n\nsalt on the _neon_\nnobody here"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = await b.new_context(accept_downloads=True); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9114/index.html?action=open'); await ready(pg)
    async def export(fmt):
      await pg.evaluate("async()=>(await import('/js/ui/compile.js')).openCompileModal()"); await settle(pg)
      async with pg.expect_download() as di: await pg.click(f'[data-exp="{fmt}"]')
      d = await di.value; path = f'{OUT}/em.{fmt}'; await d.save_as(path); return path
    await pg.evaluate(f"async(t)=>{{const s={ST};const d=s.documents.find(x=>x.id==='scene-1');d.content=t;}}", PROSE)

    xml = zipfile.ZipFile(await export('docx')).read('word/document.xml').decode()
    try: minidom.parseString(xml); ok = True
    except Exception as e: ok = str(e)
    check('Word file is well-formed', ok is True, ok)
    runs = re.findall(r'<w:r><w:rPr>(.*?)</w:rPr><w:t xml:space="preserve">(.*?)</w:t></w:r>', xml)
    styled = {t: ('b' if '<w:b/>' in pr else '') + ('i' if '<w:i/>' in pr else '') for pr, t in runs}
    check('Word: italic, bold, bold italic', styled.get('not') == 'i' and styled.get('Coral Palms') == 'b' and styled.get('nobody') == 'bi' and styled.get('The Long Goodbye') == 'i', {k: v for k, v in styled.items() if v})
    check('Word: no markers left, ordinary text kept', '*not*' not in xml and 'snake_case and 2 * 3 as typed' in xml and '>* * *<' in xml)

    z = zipfile.ZipFile(await export('epub'))
    ch = [z.read(n).decode() for n in z.namelist() if n.startswith('OEBPS/ch')]
    allx = ''.join(ch)
    try: [minidom.parseString(c) for c in ch]; ok = True
    except Exception as e: ok = str(e)
    check('EPUB chapters are well-formed', ok is True, ok)
    check('EPUB: <em> and <strong>', '<em>not</em>' in allx and '<strong>Coral Palms</strong>' in allx and '<strong><em>nobody</em></strong>' in allx)

    html = open(await export('html'), encoding='utf8').read()
    check('web page: emphasis', '<em>not</em>' in html and '<em>The Long Goodbye</em>' in html)
    md = open(await export('md'), encoding='utf8').read()
    check('Markdown keeps the markers', '*not*' in md and '**Coral Palms**' in md)
    txt = open(await export('txt'), encoding='utf8').read()
    check('plain text keeps the markers', '*not*' in txt and '_The Long Goodbye_' in txt)
    await pg.evaluate("async()=>(await import('/js/ui/compile.js')).openCompileModal()"); await settle(pg)
    check('Compile preview shows italics', await pg.evaluate("()=>[...document.querySelectorAll('#cm-prev em')].some(e=>e.textContent==='not')"))
    await pg.keyboard.press('Escape')

    # verse keeps every line break, with emphasis inside lines
    await pg.evaluate(f"async(t)=>{{const s={ST};s.meta.projectType='poetry';s.documents.find(x=>x.id==='scene-1').content=t;}}", VERSE)
    xml = zipfile.ZipFile(await export('docx')).read('word/document.xml').decode()
    try: minidom.parseString(xml); ok = True
    except Exception as e: ok = str(e)
    check('verse Word file is well-formed', ok is True, ok)
    first = re.search(r'<w:p>(?:(?!</w:p>).)*?tide(?:(?!</w:p>).)*</w:p>', xml).group(0)
    check('verse: line breaks kept, emphasis inside the line', first.count('<w:br/>') == 1 and re.search(r'<w:i/>.*?>tide<', first) and re.search(r'<w:b/>.*?>takes<', first), first[:400])
    html = open(await export('html'), encoding='utf8').read()
    check('verse web page', 'the <em>tide</em> comes in<br/>and <strong>takes</strong> the pier' in html)

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
