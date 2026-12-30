"""One project, one tab: nothing is lost when Fable is open more than once.  python3 tools/tabs_test.py"""
import asyncio
from harness import CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9175); ok=Checks(); U='http://localhost:9175/index.html?action=open'
W="async([id,t])=>{const m=await import('/js/core/state.js');const d=m.S.state.documents.find(d=>d.id===id);d.content=t;m.markDoc(id);m.markMeta();return m.flushSaves()}"
IDEA="async t=>{const m=await import('/js/core/state.js');(m.S.state.meta.inbox=m.S.state.meta.inbox||[]).push({id:'i'+t,text:t,createdAt:new Date().toISOString()});m.markMeta();await m.flushSaves()}"
DISK="async()=>{const {FableDB}=await import('/js/core/db.js'),{Projects}=await import('/js/core/registry.js');const p=await FableDB.load(Projects.data.projects.find(p=>/Neon Tide/.test(p.title)).dbName);return {one:p.documents.find(d=>d.id==='scene-1').content,two:p.documents.find(d=>d.id==='scene-2').content.slice(0,20),ideas:(p.meta.inbox||[]).map(i=>i.text)}}"
NEW="async t=>{const f=await import('/js/core/project-factory.js'),p=await import('/js/features/projects.js');const P=f.createBlankProject('novel');P.meta.title=t;const e=await p.createProject(P);return e.id}"
TITLE="import('/js/core/state.js').then(({S})=>S.state.meta.title)"
LIST="JSON.parse(localStorage.getItem('fable_projects_v1')).projects.map(p=>p.title).sort()"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def tab(c,wait=True):
      g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); await g.goto(U)
      if wait: await ready(g)
      return g
    for size,vw in (('desktop',{'width':1280,'height':800}),('phone',{'width':390,'height':844})):
      c=await b.new_context(viewport=vw); a=await tab(c); await a.evaluate(IDEA,'first')
      z=await tab(c); ok(f'{size}: a second tab says the project is open elsewhere','Neon Tide” is open in another tab' in await z.inner_text('#in-use')); ok(f'{size}: the first carries on',not await a.query_selector('#in-use'))
      await z.screenshot(path=f'{OUT}/tabs_{size}.png'); ok(f'{size}: the button has focus',await z.evaluate("document.activeElement.id")=='iu-take')
      await z.keyboard.press('Control+k'); ok(f'{size}: shortcuts do nothing underneath',await z.evaluate("document.querySelector('#modal-bg').classList.contains('hidden')"))
      # typed a moment before the other tab takes it, and not saved yet
      if size=='desktop':
        await a.click('#mirror-textarea'); await a.keyboard.press('Control+End'); await a.keyboard.type(' LAST WORDS')
      await z.click('#iu-take'); await a.wait_for_selector('#in-use'); await z.wait_for_selector('#in-use',state='detached'); await ready(z)
      t=await a.inner_text('#in-use'); ok(f'{size}: the first tab is paused and says its work was saved','This tab is paused' in t and 'was saved' in t,t); await a.screenshot(path=f'{OUT}/tabs_paused_{size}.png')
      await z.evaluate(IDEA,'second'); d=await z.evaluate(DISK); ok(f'{size}: both tabs’ ideas are kept',d['ideas']==['first','second'],d['ideas'])
      if size=='desktop': ok('so are the last words typed',d['one'].endswith('LAST WORDS'),d['one'][-30:])
      # the paused tab can't write, whatever happens in it
      await a.evaluate(W,['scene-2','STALE']); await a.evaluate("window.dispatchEvent(new Event('pagehide'));document.dispatchEvent(new Event('visibilitychange'))"); await settle(a); d=await z.evaluate(DISK); ok(f'{size}: the paused tab can’t save over it',d['two']!='STALE' and d['ideas']==['first','second'],d)
      await a.click('#iu-take'); await z.wait_for_selector('#in-use'); await a.wait_for_selector('#in-use',state='detached'); await ready(a); d=await a.evaluate("import('/js/core/state.js').then(({S})=>S.state.meta.inbox.map(i=>i.text))"); ok(f'{size}: and back again, with everything',d==['first','second'],d)
      await c.close()
    c=await b.new_context(); a=await tab(c)
    await a.reload(); await ready(a); ok('reloading a single tab just reloads',not await a.query_selector('#in-use'))
    # a different project in each
    z=await tab(c); await z.click('#iu-new'); await z.wait_for_selector('#in-use',state='detached'); await ready(z); ok('New Project from there works',await z.evaluate(TITLE)=='Untitled Manuscript')
    await a.evaluate(IDEA,'x'); await z.evaluate("async()=>{const m=await import('/js/core/state.js');m.S.state.meta.title='Second';m.markMeta();await m.flushSaves()}"); await a.evaluate(IDEA,'y'); await settle(a); ok('both stay on the list of projects',await a.evaluate(LIST)==['Neon Tide','Second'],await a.evaluate(LIST))
    await a.reload(); await ready(a); await z.reload(); await ready(z); ok('each tab reloads to its own project',[await a.evaluate(TITLE),await z.evaluate(TITLE)]==['Neon Tide','Second'])
    third=await a.evaluate("async t=>{const f=await import('/js/core/project-factory.js'),{FableDB}=await import('/js/core/db.js'),{Projects}=await import('/js/core/registry.js');const P=f.createBlankProject('novel');P.meta.title=t;const n=Projects.newDbName();await FableDB.saveFull(P,n);return Projects.add(n,P).id}",'Third'); await settle(z); ok('a project made in one tab shows in the other',await z.evaluate("import('/js/core/registry.js').then(({Projects})=>Projects.list().map(p=>p.title).sort())")==['Neon Tide','Second','Third'])
    ids=await a.evaluate("Object.fromEntries(JSON.parse(localStorage.getItem('fable_projects_v1')).projects.map(p=>[p.title,p.id]))"); P="import('/js/features/projects.js')"
    await a.evaluate(f"id=>{P}.then(m=>m.deleteProject(id))",ids['Second']); await settle(a); ok('one in use elsewhere can’t be deleted','Second' in await a.evaluate(LIST) and 'open in another tab' in await a.inner_text('body'))
    r=await a.evaluate("async id=>(await import('/js/features/loose-notes-ui.js')).sendNotes([{id:'n',text:'hello',createdAt:''}],id,'idea')",ids['Second']); ok('nor sent a note behind its back',not r['ok'] and 'another tab' in r['error'],r)
    r=await a.evaluate("async id=>{const r=await (await import('/js/features/loose-notes-ui.js')).sendNotes([{id:'n',text:'hello',createdAt:''}],id,'idea');return r.ok}",ids['Third']); ok('one that’s closed can',r is True)
    # opening it from Projects
    await a.evaluate(f"id=>{{window.__o={P}.then(m=>m.openProject(id))}}",ids['Second']); await a.wait_for_selector('#iu-go'); await a.keyboard.press('Escape'); await a.click('[data-close-modal]') if await a.is_visible('#iu-go') else None; await a.evaluate("window.__o"); ok('Cancel leaves both as they were',await a.evaluate(TITLE)=='Neon Tide' and not await z.query_selector('#in-use'))
    await a.evaluate(f"id=>{{window.__o={P}.then(m=>m.openProject(id))}}",ids['Second']); await a.click('#iu-go'); await a.evaluate("window.__o"); await z.wait_for_selector('#in-use'); ok('Use It Here moves it',await a.evaluate(TITLE)=='Second')
    await z.click(f"[data-iu='{ids['Neon Tide']}']"); await z.wait_for_selector('#in-use',state='detached'); await ready(z); ok('and the paused tab can open the one that was let go',await z.evaluate(TITLE)=='Neon Tide')
    F="async id=>{const {Projects}=await import('/js/core/registry.js'),T=await import('/js/core/tabs.js');return T.inUse(Projects.get(id).dbName)}"
    x=await z.evaluate(F,ids['Second']); await a.close(); y=True
    for _ in range(50):  # the browser lets go a moment after the tab closes, later on a busy machine
      y=await z.evaluate(F,ids['Second'])
      if not y: break
      await asyncio.sleep(.1)
    ok('closing a tab lets its project go',x and not y); await z.close()
    # a tab that doesn't answer
    a=await tab(c); await a.evaluate("(()=>{BroadcastChannel.prototype.postMessage=()=>{}})()"); z=await tab(c); await z.evaluate("BroadcastChannel.prototype.postMessage=()=>{}"); await z.add_init_script("BroadcastChannel.prototype.postMessage=()=>{}"); await z.click('#iu-take'); await z.wait_for_selector('#in-use',state='detached',timeout=15000); await ready(z); await a.wait_for_selector('#in-use'); ok('a tab that doesn’t answer is paused all the same',True); await a.close(); await z.close()
    # settings
    a=await tab(c); z=await tab(c); await z.click('#iu-new'); await z.wait_for_selector('#in-use',state='detached'); await ready(z); PR="import('/js/core/prefs.js')"
    await a.evaluate(PR+".then(async P=>{P.prefs().library.sceneTemplates.push({id:'t1',name:'Mine',category:'manuscript',title:'',synopsis:'',content:'x',beatLabel:'',tags:[]});P.savePrefs();await P.saveLibrary()})"); await settle(z)
    await z.evaluate(PR+".then(async P=>{P.prefs().layout.paneWidths.book=333;P.savePrefs();await P.saveLibrary()})"); await settle(a)
    r=[await g.evaluate(PR+".then(P=>[P.prefs().library.sceneTemplates.map(t=>t.name),P.prefs().layout.paneWidths.book])") for g in (a,z)]; ok('settings and templates agree in both tabs',r==[[['Mine'],333]]*2,r)
    await a.reload(); await ready(a); ok('and are what’s stored',await a.evaluate(PR+".then(P=>P.prefs().library.sceneTemplates.length)")==1); await c.close()
    c=await b.new_context(); await c.add_init_script("Object.defineProperty(navigator,'locks',{value:undefined})"); a=await tab(c); await a.evaluate(IDEA,'q'); ok('without locks Fable works as before',(await a.evaluate(DISK))['ideas']==['q']); await c.close()
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
