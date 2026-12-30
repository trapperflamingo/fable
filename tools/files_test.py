"""Saving a project to a real .fable file in Chrome and Edge.  python3 tools/files_test.py
Files here are real ones in the browser's private folder; only the "choose a file" window is stood in for."""
import asyncio,json
from harness import CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9161); ok=Checks(); U='http://localhost:9161/index.html?action=open'
INIT="""(()=>{const dir=()=>navigator.storage.getDirectory();
window.__pick='Tide.fable';const h=async(create)=>(await dir()).getFileHandle(window.__pick,{create});
window.showSaveFilePicker=()=>h(true);window.showOpenFilePicker=async()=>[await h(false)];
window.__read=async(n)=>(await (await (await dir()).getFileHandle(n)).getFile()).text();
window.__write=async(n,t)=>{const w=await (await (await dir()).getFileHandle(n,{create:true})).createWritable();await w.write(t);await w.close()};
FileSystemHandle.prototype.queryPermission=async()=>window.__perm||'granted';FileSystemHandle.prototype.requestPermission=async()=>{window.__perm='granted';return 'granted'};})()"""
F="import('/js/features/file-link.js')"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]; c=await b.new_context(); await c.add_init_script(INIT); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); await g.goto(U); await ready(g)
    toast=lambda:g.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.innerText).join('|')"); read=lambda n='Tide.fable':g.evaluate("n=>__read(n)",n); flush=lambda:g.evaluate(F+".then(async m=>{await (await import('/js/core/state.js')).flushSaves();await m.FileLink.flush()})")
    type_=lambda t:g.evaluate("async t=>{const {S,markDoc}=await import('/js/core/state.js');const d=S.state.documents.find(d=>d.id==='scene-1');d.content=t;markDoc(d.id)}",t); text=lambda:g.evaluate("import('/js/core/state.js').then(({S})=>S.state.documents.find(d=>d.id==='scene-1')?.content||S.state.documents.map(d=>d.content).join('|'))")
    await g.click('#btn-projects'); ok('the menu offers Project File…',await g.is_visible('#m-file')); await g.keyboard.press('Escape')
    await g.evaluate(F+".then(m=>m.saveProjectAs())"); await settle(g,saves=True); d=json.loads(await read()); ok('Save As writes the whole project',d['meta']['title']=='Neon Tide' and len(d['documents'])==9,[d['meta'].get('title'),len(d['documents'])])
    await type_('CHANGED ONCE'); await flush(); ok('changes go to the file',"CHANGED ONCE" in await read())
    await g.reload(); await ready(g); await type_('AFTER RELOAD'); await flush(); ok('and still do after reopening Fable','AFTER RELOAD' in await read())
    # changed elsewhere
    d=json.loads(await read()); next(x for x in d['documents'] if x['id']=='scene-1')['content']='FROM ELSEWHERE'; await g.evaluate("t=>__write('Tide.fable',t)",json.dumps(d)); await g.evaluate(F+".then(m=>m.FileLink.sync())"); await settle(g,saves=True); ok('a change made elsewhere is picked up',await text()=='FROM ELSEWHERE',await text())
    # both changed
    next(x for x in d['documents'] if x['id']=='scene-1')['content']='THEIRS'; await g.evaluate("t=>__write('Tide.fable',t)",json.dumps(d)); await type_('MINE'); await flush(); await settle(g,saves=True); ok('both changed: the file isn’t overwritten','THEIRS' in await read()); await g.evaluate(F+".then(m=>m.openConflictModal())"); await g.evaluate("window.__pick='Copy.fable'"); await g.click('#cf-mine')
    # File writes aren't among the things settle() can see, so wait for the result itself.
    both=['','']
    for _ in range(50):
      await settle(g,saves=True)
      try: both=[await read(),await read('Copy.fable')]
      except Exception: pass
      if 'MINE' in both[0] and 'THEIRS' in both[1]: break
      await asyncio.sleep(.1)
    ok('Keep My Version saves mine and keeps theirs beside it','MINE' in both[0] and 'THEIRS' in both[1],[x[:80] for x in both])
    # permission
    await g.evaluate("window.__perm='prompt'"); await type_('NEEDS LEAVE'); await flush(); ok('without permission it waits','NEEDS LEAVE' not in await read()); await g.evaluate(F+".then(m=>m.saveNow())"); await settle(g,saves=True); ok('and saves once allowed','NEEDS LEAVE' in await read(),await toast())
    # opening a file, twice
    d['meta']['title']='Opened Book'; d['meta']['id']='x'; await g.evaluate("t=>__write('Other.fable',t)",json.dumps(d)); await g.evaluate("window.__pick='Other.fable'"); await g.evaluate(F+".then(m=>m.openFileDialog())"); await settle(g,saves=True); n="import('/js/core/registry.js').then(({Projects})=>[Projects.active().title,Projects.data.projects.length])"; ok('Open File opens it as a project',await g.evaluate(n)==['Opened Book',2],await g.evaluate(n)); await g.evaluate(F+".then(m=>m.openFileDialog())"); await settle(g,saves=True); ok('opening it again doesn’t make a second',(await g.evaluate(n))[1]==2)
    await g.evaluate(F+".then(m=>m.unlinkFile())"); await type_('NOT IN FILE'); await flush(); ok('stopping leaves the file as it is','NOT IN FILE' not in await read('Other.fable'))
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
