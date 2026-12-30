from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9121', APP)
results=[]
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ')+n+(f'  [{d}]' if d!='' else ''))
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1440,'height':900}); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9121/index.html?action=open'); await ready(pg)
    ev=pg.evaluate
    await pg.click('[data-open-inbox]'); await settle(pg)
    check('inbox opens from the Book, ready to type', await ev("()=>!!document.getElementById('inbox-in') && document.activeElement.id==='inbox-in'"))
    await pg.keyboard.type('What if Vance kept a second ledger in the boat hull'); await pg.keyboard.press('Enter')
    await pg.keyboard.type('Neon signs that flicker'); await pg.keyboard.press('Shift+Enter'); await pg.keyboard.type('in Morse'); await pg.keyboard.press('Enter'); await settle(pg)
    items = await ev("()=>[...document.querySelectorAll('.idea-text')].map(e=>e.textContent)")
    check('ideas saved newest first', items==['Neon signs that flicker\nin Morse','What if Vance kept a second ledger in the boat hull'], items)
    check('book count', await ev("()=>document.querySelector('[data-inbox-count]').textContent")=='2')
    await pg.screenshot(path=OUT+'/inbox.png')
    n0 = await ev("async()=>{const s=await import('/js/core/state.js');return s.S.state.documents.length}")
    await pg.click('[data-idea-scene] >> nth=1'); await settle(pg)
    made = await ev("async()=>{const s=await import('/js/core/state.js');const d=s.S.state.documents.at(-1);return [d.title,d.synopsis,d.category,d.parentId,d.status]}")
    check('idea becomes scene in current chapter', made[0]=='What if Vance kept a second ledger in the boat…' and made[2]=='manuscript' and made[3]=='folder-act1' and made[4]=='Outline', made)
    check('removed from inbox', await ev("()=>document.querySelectorAll('.idea-text').length")==1)
    await pg.click('.toast button'); await settle(pg)
    check('undo puts idea back', await ev("async()=>{const s=await import('/js/core/state.js');return s.S.state.documents.length}")==n0 and await ev("()=>document.querySelectorAll('.idea-text').length")==2)
    await pg.click('[data-idea-note] >> nth=0'); await settle(pg)
    made2 = await ev("async()=>{const s=await import('/js/core/state.js');const d=s.S.state.documents.at(-1);return [d.title,d.content,d.category]}")
    check('idea becomes research note', made2==['Neon signs that flicker','Neon signs that flicker\nin Morse','research'], made2)
    await pg.click('[data-idea-del]'); await settle(pg)
    check('delete', await ev("()=>document.querySelectorAll('.idea-text').length")==0)
    await pg.keyboard.press('Escape'); await settle(pg)
    await pg.click('[data-open-inbox]'); await settle(pg)
    check('opens from book', await ev("()=>!!document.getElementById('inbox-in')"))
    san = await ev("async()=>{const z=await import('/js/core/sanitize.js');const r=z.sanitizeProject({meta:{inbox:[{id:'a',text:'ok'},{id:'b',text:'   '},{id:'c',text:5},'x']},documents:[]});return JSON.stringify(r.project.meta.inbox)}")
    check('sanitizer', san=='[{"id":"a","text":"ok","createdAt":""}]', san)
    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
