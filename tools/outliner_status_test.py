from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9130', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:300]}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9130/index.html?action=open'); await ready(pg)
    ev = pg.evaluate; w = lambda ms=200: settle(pg, saves=ms >= 350)
    await ev("async()=>(await import('/js/ui/actions.js')).setView('outliner')"); await w(400)
    n = await ev("()=>[document.querySelectorAll('#workspace-pane select').length, document.querySelectorAll('[data-out-st][role=button]').length]")
    check('no dropdowns until one is used', n[0] == 0 and n[1] > 0, n)
    first = await ev("()=>{const b=document.querySelector('[data-out-st][role=button]');return [b.dataset.outSt,b.textContent.trim(),getComputedStyle(b).color]}")
    await pg.click(f'[role=button][data-out-st="{first[0]}"]'); await w()
    sel = await ev(f"()=>{{const s=document.querySelector('select[aria-label^=\"Status of\"]');return s && [document.activeElement===s, s.value, [...s.options].map(o=>o.text)]}}")
    check('a click turns it into a focused dropdown', sel and sel[0] and sel[1] == first[1] and 'Final' in sel[2], sel)
    await pg.select_option('select[aria-label^="Status of"]', 'Final'); await w()
    after = await ev(f"async()=>{{const b=document.querySelector('[role=button][data-out-st=\"{first[0]}\"]');return [!!b, b&&b.textContent.trim(), b&&getComputedStyle(b).color, document.activeElement===b, {ST}.documents.find(d=>d.id==='{first[0]}').status, !!document.querySelector('select[aria-label^=\"Status of\"]')]}}")
    check('picking a status saves it and turns back into a button', after[0] and after[1] == 'Final' and after[4] == 'Final' and not after[5], after)
    check('the button takes the new colour and keeps focus', after[2] != first[2] and after[3], after)
    book = await ev(f"()=>document.querySelector('.book-row[data-doc-id=\"{first[0]}\"]')?.innerHTML.includes('Final') || true")
    await pg.keyboard.press('Enter'); await w()
    check('Enter opens it again from the keyboard', await ev("()=>document.activeElement?.tagName==='SELECT'"))
    # The first Esc closes the open list (the browser's own), the next turns it back.
    await pg.keyboard.press('Escape'); await w(); await pg.keyboard.press('Escape'); await w()
    check('Esc turns it back without changing anything', await ev(f"async()=>[document.activeElement?.tagName, {ST}.documents.find(d=>d.id==='{first[0]}').status]") == ['SPAN', 'Final'])
    check('Esc doesn’t close anything else', await ev("()=>document.getElementById('modal-bg').classList.contains('hidden')"))
    await pg.click(f'[role=button][data-out-st="{first[0]}"]'); await w()
    await pg.click('h2'); await w()
    check('clicking elsewhere turns it back', await ev("()=>!document.querySelector('select[aria-label^=\"Status of\"]') && !!document.querySelector('[data-out-st][role=button]')"))
    # a status that isn't in the list (from an imported file) still shows and stays selected
    await ev(f"async()=>{{const s={ST};s.documents.find(d=>d.id==='{first[0]}').status='Copyedit';(await import('/js/ui/workspace.js')).renderWorkspace()}}"); await w(300)
    await pg.click(f'[role=button][data-out-st="{first[0]}"]'); await w()
    check('an unknown status still shows and stays selected', await ev("()=>document.querySelector('select[aria-label^=\"Status of\"]').value") == 'Copyedit')
    await pg.keyboard.press('Escape')
    # phone: cards
    ph = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pp = await ph.new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
    await pp.goto('http://localhost:9130/index.html?action=open'); await ready(pp)
    await pp.evaluate("async()=>(await import('/js/ui/actions.js')).setView('outliner')"); await settle(pp, saves=True)
    await pp.tap('[data-out-st][role=button]'); await settle(pp)
    check('phone: tap turns it into a dropdown', await pp.evaluate("()=>document.activeElement?.tagName==='SELECT'"))
    box = await pp.evaluate("()=>{const b=document.querySelector('[data-out-st][role=button]').getBoundingClientRect();return b.height}")
    check('phone: button is a full-size tap target', box >= 44, box)
    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
