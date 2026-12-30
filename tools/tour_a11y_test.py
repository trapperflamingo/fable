from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9151', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
ORDER="async()=>{const st=await import('/js/core/state.js');return st.getManuscriptOutline().map(i=>[i.doc.title.slice(0,14),i.depth])}"
async def tour_checks(pg, tag, vw, vh):
    for i in range(5):
        g=await pg.evaluate("""()=>{const s=document.querySelector('.tour-spot'),c=document.querySelector('.tour-card');const a=s.getBoundingClientRect(),b=c.getBoundingClientRect();
          const overlap=s.style.display!=='none' && !(b.right<=a.left||b.left>=a.right||b.bottom<=a.top||b.top>=a.bottom);
          return {n:document.getElementById('tour-n').textContent,h:document.getElementById('tour-h').textContent,spot:s.style.display!=='none',card:[b.left,b.top,b.right,b.bottom],overlap, area:a.width*a.height, focus:document.activeElement.id}}""")
        inside=g['card'][0]>=0 and g['card'][1]>=0 and g['card'][2]<=vw and g['card'][3]<=vh
        big=g['area']>vw*vh*0.5
        check(f"{tag}: step {i+1} '{g['h']}' points at its control, card on screen", g['spot'] and inside and (not g['overlap'] or big) and g['focus']=='tour-next', g)
        await pg.keyboard.press('ArrowRight' if i<4 else 'Enter'); await settle(pg, saves=True)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9151/index.html?action=open'); await ready(pg)
    auto=await pg.evaluate("[...document.querySelectorAll('.toast')].some(x=>x.textContent.includes('tour'))")
    check('automated browsers get no tour offer', not auto)
    await pg.evaluate("import('/js/ui/tour.js').then(m=>m.offerTourOnce(true))"); await settle(pg)
    t=await pg.evaluate("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')")
    check('first visit offers the tour, without opening it', 'tour' in t and not await pg.query_selector('.tour'), t)
    await pg.click('#btn-studio'); await pg.click('#m-tour'); await settle(pg, saves=True)
    check('tour opens from the Studio menu as a dialog', await pg.evaluate("document.querySelector('.tour-card')?.getAttribute('role')")=='dialog')
    await tour_checks(pg,'desk',1280,900)
    check('Done ends the tour', not await pg.query_selector('.tour'))
    # Esc and Tab.
    await pg.evaluate("import('/js/ui/tour.js').then(m=>m.startTour())"); await settle(pg)
    for _ in range(4): await pg.keyboard.press('Tab')
    inside=await pg.evaluate("!!document.activeElement.closest('.tour-card')")
    check('Tab stays inside the tour card', inside)
    await pg.keyboard.press('Escape'); await settle(pg)
    check('Esc ends the tour', not await pg.query_selector('.tour'))
    # Keyboard moves in the Book.
    o0=await pg.evaluate(ORDER)
    await pg.focus('.book-row[data-doc-id="scene-1"]'); await pg.keyboard.press('Alt+ArrowDown'); await settle(pg)
    o1=await pg.evaluate(ORDER); live=await pg.evaluate("document.getElementById('sr-live').textContent"); foc=await pg.evaluate("document.activeElement.dataset?.docId")
    check('Alt+Down moves a scene down', [x[0] for x in o1][1:3]==[o0[2][0],o0[1][0]], (o0,o1))
    check('the move is spoken', 'Moved' in live and 'position 2 of 3' in live, live)
    check('focus stays on the moved scene', foc=='scene-1', foc)
    await pg.keyboard.press('Alt+ArrowLeft'); await settle(pg)
    o2=await pg.evaluate(ORDER)
    check('Alt+Left moves it out of its folder', any(x[0].startswith('1. Rain') and x[1]==0 for x in o2), o2)
    await pg.keyboard.press('Alt+ArrowRight'); await settle(pg)
    o3=await pg.evaluate(ORDER); live3=await pg.evaluate("document.getElementById('sr-live').textContent")
    check('Alt+Right puts it back into the folder above', any(x[0].startswith('1. Rain') and x[1]==1 for x in o3), (o3, live3))
    await pg.keyboard.press('Alt+ArrowLeft'); await settle(pg)
    await pg.keyboard.press('Alt+ArrowLeft'); await settle(pg)
    live4=await pg.evaluate("document.getElementById('sr-live').textContent")
    check('a move that can’t happen says so', 'can’t move' in live4, live4)
    for _ in range(6): await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    check('every keyboard move undoes', await pg.evaluate(ORDER)==o0, await pg.evaluate(ORDER))
    check('Book rows describe the keys', await pg.evaluate("document.querySelector('.book-row[data-doc-id]').getAttribute('aria-describedby')==='book-move-help' && !!document.getElementById('book-move-help').textContent"))
    # Corkboard.
    await pg.evaluate("import('/js/ui/actions.js').then(a=>a.setView('corkboard'))"); await settle(pg, saves=True)
    await pg.focus('[data-open-doc="scene-1"]'); await pg.keyboard.press('Alt+ArrowRight'); await settle(pg, saves=True)
    c1=await pg.evaluate("[...document.querySelectorAll('.index-card')].map(c=>c.dataset.cardId)"); f=await pg.evaluate("document.activeElement.dataset?.openDoc")
    check('Corkboard: Alt+Right moves a card later, focus kept', c1.index('scene-1')==1 and f=='scene-1', (c1,f))
    await pg.focus('[data-card-syn="scene-1"]'); await pg.keyboard.press('Alt+ArrowLeft'); await settle(pg)
    c2=await pg.evaluate("[...document.querySelectorAll('.index-card')].map(c=>c.dataset.cardId)")
    check('Corkboard: Alt+arrows inside a synopsis stay with the text', c2==c1, c2)
    # Resizer.
    vt=await pg.evaluate("document.querySelector('.pane-resizer-book').getAttribute('aria-valuetext')")
    await pg.focus('.pane-resizer-book'); await pg.keyboard.press('ArrowRight'); await settle(pg)
    vt2=await pg.evaluate("document.querySelector('.pane-resizer-book').getAttribute('aria-valuetext')")
    check('pane resizers say their width, and change it from the keyboard', vt.endswith('pixels wide') and vt2!=vt, (vt,vt2))
    check('no errors', not errs, errs)
    # Phone tour.
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pp=await ph.new_page()
    perr=[]; pp.on('pageerror',lambda e: perr.append(str(e)))
    await pp.goto('http://localhost:9151/index.html?action=open'); await ready(pp)
    await pp.evaluate("import('/js/ui/tour.js').then(m=>m.startTour())"); await settle(pp, saves=True)
    await pp.screenshot(path=OUT+'/tour_phone.png')
    await tour_checks(pp,'phone',390,844)
    check('phone: no errors', not perr, perr)
    await pg.evaluate("import('/js/ui/tour.js').then(m=>m.startTour())"); await pg.evaluate("import('/js/ui/actions.js').then(a=>a.setView('editor'))")
    await settle(pg); await pg.keyboard.press('ArrowRight'); await settle(pg, saves=True)
    await pg.screenshot(path=OUT+'/tour_desk.png')
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
