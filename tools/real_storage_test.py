# Runs Fable WITHOUT the preview shim, against real IndexedDB/localStorage, across reloads.
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9136', root)
R=[]
def check(n,ok,i=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+n,'' if ok else i)
U='http://localhost:9136/index.html?action=open'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(service_workers='allow', viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto(U); await ready(pg)
    check('kept in the browser, not in memory', await pg.evaluate("import('./js/core/storage.js').then(m=>m.inMemory===false)"))
    await pg.evaluate("()=>{const t=document.getElementById('mirror-textarea');t.value='REALSAVE '+t.value;t.dispatchEvent(new Event('input',{bubbles:true}))}")
    await pg.evaluate("""async()=>{const st=await import('/js/core/state.js');const S=st.S;const d=S.state.documents.find(x=>x.id===S.state.meta.activeDocId);
      const tk=await import('/js/ui/takes.js');tk.newTake(d);
      S.state.meta.passes=[{id:'pass-x',name:'Dialogue'}];S.state.meta.currentPass='pass-x';st.markMeta();
      const ps=await import('/js/ui/passes.js');ps.setDone(d,'pass-x',true);
      d.comments=[{id:'c-x',quote:'REALSAVE',note:'hi',by:'Ana',betaId:'n1',createdAt:new Date().toISOString(),resolved:false}];st.markDoc(d.id);
      const pr=await import('/js/core/prefs.js');pr.addLibraryItem(S.state.meta,'beatSheets',{id:'bs-x',name:'Mine',desc:'',beats:[{name:'One',prompt:''}]},'all');}""")
    await settle(pg, saves=True)
    await pg.reload(); await ready(pg)
    r=await pg.evaluate("""async()=>{const {S}=await import('/js/core/state.js');const d=S.state.documents.find(x=>x.id===S.state.meta.activeDocId);
      return {c:d.content.slice(0,8),takes:(d.takes||[]).length,done:d.passesDone,by:(d.comments[0]||{}).by,cur:S.state.meta.currentPass}}""")
    check('text, takes, passes and reader comments survive a reload', r=={'c':'REALSAVE','takes':1,'done':['pass-x'],'by':'Ana','cur':'pass-x'}, r)
    lib=await pg.evaluate("async()=>{const db=await new Promise((s,f)=>{const q=indexedDB.open('fable_library');q.onsuccess=()=>s(q.result);q.onerror=()=>f(q.error)});const v=await new Promise(s=>{const q=db.transaction('kv').objectStore('kv').get('library');q.onsuccess=()=>s(q.result)});db.close();return JSON.stringify(v||null)}")
    check('library survives a reload in IndexedDB','Mine' in lib, lib[:200])
    await pg.evaluate("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('screenplay',{scriptFormat:'tv30'}));}""")
    await settle(pg, saves=True); await pg.click('#script-page .el'); await pg.keyboard.type('int. diner - day'); await pg.keyboard.press('Escape'); await settle(pg, saves=True)
    await pg.reload(); await ready(pg)
    r=await pg.evaluate("async()=>{const {S}=await import('/js/core/state.js');return [S.state.meta.projectType,S.state.meta.scriptFormat,S.state.documents.find(x=>x.id===S.state.meta.activeDocId)?.content,!!document.getElementById('script-page')]}")
    check('a script project survives a reload', r==['screenplay','tv30','INT. DINER - DAY',True], r)
    t=await pg.evaluate("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')")
    check('two projects registered', await pg.evaluate("JSON.parse(localStorage.getItem('fable_projects_v1')).projects.length")==2)
    await pg.evaluate("navigator.serviceWorker.ready.then(()=>1)")
    await pg.reload(); await ready(pg)
    await ctx.set_offline(True); srv.kill(); await pg.reload(); await ready(pg)
    check('opens offline with the script intact', await pg.evaluate("document.getElementById('script-page')?.textContent||''")=='INT. DINER - DAY')
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f"{sum(R)}/{len(R)} passed")
