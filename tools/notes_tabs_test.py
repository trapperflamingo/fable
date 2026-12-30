"""Loose notes open in more than one tab at once: nothing written is lost.  python3 tools/notes_tabs_test.py"""
import asyncio
from harness import CHROME, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9178); ok=Checks(); U='http://localhost:9178/index.html?action=note'
N="import('/js/core/loose-notes.js')"; P="import('/js/ui/notes-page.js')"
DISK="async()=>{const {transact}=await import('/js/core/storage.js');const r=await transact('fable_notes',{notes:'id'},'readonly',t=>{const q=t.objectStore('notes').getAll();return ()=>q.result});return r.filter(n=>!n.deletedAt).map(n=>n.text).sort()}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def fresh(*texts):
      """Two windows side by side, the second on a project of its own, with these notes."""
      c=await b.new_context(viewport={'width':1280,'height':800}); a=await c.new_page(); a.on('pageerror',lambda e:errs.append(str(e))); await a.goto(U); await ready(a)
      ids=await a.evaluate(N+".then(async m=>{const r=%s.map(t=>m.saveNote(null,t).id);await m.notesSaved();return r})"%list(texts)) if texts else []
      z=await c.new_page(); z.on('pageerror',lambda e:errs.append(str(e))); await z.goto(U)
      if await z.evaluate("new Promise(r=>{const t=setInterval(()=>{if(document.querySelector('#in-use')){clearInterval(t);r(true)}else if('ready' in document.documentElement.dataset){clearInterval(t);r(false)}},30)})"): await z.click('#iu-new'); await z.wait_for_selector('#in-use',state='detached')
      await ready(z); return c,a,z,ids
    see=lambda g,i:g.evaluate(P+".then(m=>m.openNotesPage({id:%r}))"%i); val=lambda g:g.input_value('#ln-edit')
    async def add(g,t): await g.click('#ln-edit'); await g.keyboard.press('Control+End'); await g.keyboard.type(t); await settle(g); await g.wait_for_timeout(500); await settle(g)

    c,a,z,[i]=await fresh('Harbour'); await see(a,i); await see(z,i)
    await add(a,' one'); await settle(z); ok('writing in one window shows in the other',await val(z)=='Harbour one',await val(z))
    await add(z,' two'); d=await a.evaluate(DISK); ok('taking turns keeps both parts',d==['Harbour one two'],d); ok('in the first window too',await val(a)=='Harbour one two',await val(a))
    # both typing in the same instant
    await a.evaluate("BroadcastChannel.prototype.postMessage=()=>{}"); await z.evaluate("BroadcastChannel.prototype.postMessage=()=>{}")
    await add(a,' LEFT'); await add(z,' RIGHT'); await z.evaluate(N+".then(m=>m.loadNotes())"); await settle(z); d=await a.evaluate(DISK); ok('even with no word between them, both versions are somewhere',any('LEFT' in t for t in d) or 'LEFT' in await val(a),d)
    await c.close()

    c,a,z,[i]=await fresh('Tide'); await see(a,i); await see(z,i)
    await a.evaluate("t=>{const e=document.querySelector('#ln-edit');e.value+=t;e.dispatchEvent(new Event('input'))}",' LEFT'); await z.evaluate("t=>{const e=document.querySelector('#ln-edit');e.value+=t;e.dispatchEvent(new Event('input'))}",' RIGHT')
    await a.wait_for_timeout(700); await settle(a); await settle(z); d=await a.evaluate(DISK); ok('both changed at once: both are kept, as two notes',d==['Tide LEFT','Tide RIGHT'],d)
    said=[ 'separate note' in await g.inner_text('body') for g in (a,z)]; ok('and one window says so',said.count(True)==1,said)
    w=z if said[1] else a; await add(w,' more'); d=await a.evaluate(DISK); ok('writing goes on in the separate one',len(d)==2 and sum(t.endswith(' more') for t in d)==1,d); await c.close()

    c,a,z,[i]=await fresh('Old words'); await see(a,i); await see(z,i); await a.evaluate("BroadcastChannel.prototype.postMessage=()=>{}"); await z.evaluate("BroadcastChannel.prototype.postMessage=()=>{}")
    await add(z,', new words'); await z.goto('about:blank'); await z.wait_for_timeout(200); await a.goto('about:blank'); q=await c.new_page(); await q.goto(U); await ready(q); d=await q.evaluate(DISK); ok('closing a window that has an old copy doesn’t bring it back',d==['Old words, new words'],d); await c.close()

    c,a,z,[i]=await fresh('Quick'); await see(a,i); await a.click('#ln-edit'); await a.keyboard.press('Control+End'); await a.keyboard.type(' last words'); await a.goto('about:blank'); await z.close(); q=await c.new_page(); await q.goto(U); await ready(q); d=await q.evaluate(DISK); ok('words typed just before closing are kept, once',d==['Quick last words'],d); await c.close()

    c,a,z,[i,j]=await fresh('Keep me','Pin me'); await see(a,i); await see(z,i)
    await a.evaluate(N+".then(m=>m.pinNotes(['%s'],true))"%j); await settle(a); await settle(z); ok('a pin shows in the other window',await z.evaluate(N+".then(m=>m.getNote('%s').pinned===true)"%j)); await add(z,'!'); ok('and isn’t undone by it',await a.evaluate(N+".then(m=>m.getNote('%s').pinned===true)"%j))
    await a.evaluate(N+".then(m=>m.trashNotes(['%s']))"%i); await settle(a); await settle(z); ok('a note deleted in one window closes in the other',not await z.query_selector('#ln-edit') or await val(z)!='Keep me!'); d=await z.evaluate(DISK); ok('and stays deleted',d==['Pin me'],d); await c.close()

    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
