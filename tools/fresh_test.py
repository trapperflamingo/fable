"""A new writer's first visit: no sample, nothing to clear away.  python3 tools/fresh_test.py"""
import asyncio,re,os
from harness import APP, CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9160); ok=Checks(); U='http://localhost:9160/index.html'
LIST="import('/js/core/registry.js').then(({Projects})=>Projects.data.projects.map(p=>p.title))"; DBS="indexedDB.databases().then(d=>d.map(x=>x.name).filter(n=>/studio|proj_/.test(n)).length)"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w=1440,h=900,t=False,q=''):
      c=await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t,sample=False); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); await g.goto(U+q); await ready(g); return g
    # nothing of the sample in what's shipped
    bad=[]
    for d,_,fs in os.walk(APP):
      if '.git' in d: continue
      for f in fs:
        if f.endswith(('.js','.html','.css','.webmanifest')) and f!='rhymes.js' and re.search(r'neon tide|biscayne|elena|julian vance|coral palms',open(os.path.join(d,f),encoding='utf-8').read(),re.I): bad.append(f)
    ok('the sample isn’t in the app',not bad,bad)
    g=await new(); t=await g.inner_text('#home'); ok('Home asks what you’re writing','What are you writing?' in t and 'Untitled' not in t and 'Continue' not in t,t); ok('and offers the four kinds',await g.locator('[data-new]').count()==4); await g.screenshot(path=OUT+'/f1.png')
    await g.reload(); await ready(g); ok('still so after a reload','What are you writing?' in await g.inner_text('#home') and await g.evaluate(LIST)==['Untitled Manuscript'])
    # a real project replaces the blank one
    await g.click('[data-new=poetry]'); await g.click('#craft-go'); await settle(g,saves=True); ok('choosing a kind leaves only that project',await g.evaluate("import('/js/core/registry.js').then(({Projects})=>Projects.data.projects.map(p=>p.craft))")==['poetry'] and await g.evaluate(DBS)==1,[await g.evaluate(LIST),await g.evaluate(DBS)])
    await g.click('#mirror-textarea'); await g.keyboard.type('first line'); await settle(g,saves=True); await g.reload(); await ready(g); ok('then Home says Continue','Continue' in await g.inner_text('#home-continue') and 'What are you writing?' not in await g.inner_text('#home')); ok('and the poem is there',await g.evaluate("import('/js/core/state.js').then(({S})=>S.state.documents.some(d=>d.content==='first line'))"))
    # a blank page, straight in
    g=await new(); await g.keyboard.press('Enter'); await settle(g); ok('Enter opens a blank page',await g.is_visible('#mirror-textarea') and await g.input_value('#mirror-textarea')==''); await g.screenshot(path=OUT+'/f2.png')
    await g.click('#btn-home'); await settle(g,saves=True); ok('untouched, Home still welcomes','What are you writing?' in await g.inner_text('#home')); await g.click('#home-continue'); await g.click('#mirror-textarea'); await g.keyboard.type('It began'); await settle(g,saves=True)
    await g.click('#btn-home'); await settle(g,saves=True); ok('written in, it’s yours to continue','Continue' in await g.inner_text('#home-continue')); await g.click('[data-new=novel]'); await g.click('#craft-go'); await settle(g,saves=True); ok('and it’s kept when you start another',len(await g.evaluate(LIST))==2 and await g.evaluate(DBS)==2,await g.evaluate(LIST))
    # anything at all counts as using it
    for n,js in (('a title',"S.state.meta.title='Mine';m.markMeta()"),('an idea',"S.state.meta.inbox=[{id:'i1',text:'x',createdAt:''}];m.markMeta()"),('a theme',"S.state.meta.settings.theme='paper';m.markMeta()"),('a synopsis',"S.state.documents[1].synopsis='x';m.markDoc('scene-start')"),('a snapshot',"S.state.snapshots.push({id:'s1',docId:'scene-start',title:'',content:'',createdAt:''});m.markMeta()")):
      g=await new(q='?action=open'); await g.evaluate("async()=>{const m=await import('/js/core/state.js');const {S}=m;"+js+";await m.flushSaves();const f=await import('/js/core/project-factory.js');await (await import('/js/features/projects.js')).createProject(f.createBlankProject('poetry'))}"); ok(f'{n} is enough to keep it',len(await g.evaluate(LIST))==2,await g.evaluate(LIST))
    # visiting every view doesn't
    g=await new(q='?action=open')
    for v in ('corkboard','outliner','plotgrid','timeline','web','analytics','trash','editor'): await g.evaluate("v=>import('/js/ui/actions.js').then(a=>a.setView(v))",v); await settle(g)
    ok('looking around changes nothing',await g.evaluate("Promise.all([import('/js/core/project-factory.js'),import('/js/core/state.js')]).then(([f,m])=>f.isUntouched(m.S.state))")); 
    await g.click('#btn-projects'); ok('no sample in the project menu','ample' not in await g.inner_text('#project-pop')); await g.click('#m-projects'); await settle(g); ok('or in Projects','ample' not in await g.inner_text('.modal-card'))
    # deleting the only project starts over
    await g.evaluate("async()=>{const {Projects}=await import('/js/core/registry.js');await (await import('/js/features/projects.js')).deleteProject(Projects.data.activeId)}"); await g.keyboard.press('Escape'); await g.click('#btn-home'); await settle(g,saves=True); ok('after deleting the last project, Home welcomes again','What are you writing?' in await g.inner_text('#home') and len(await g.evaluate(LIST))==1)
    # someone who already has the sample keeps it
    g=await (await b.new_context()).new_page(); await g.goto(U); await ready(g); ok('an existing Neon Tide stays put','Neon Tide' in await g.inner_text('#home-continue'))
    for w,h in((390,844),(360,740),(844,390)):
      q=await new(w,h,True); r=await q.evaluate("(()=>{const e=document.querySelector('#home-continue').getBoundingClientRect(),h=document.querySelector('#home');return [e.height>=43.5,e.right<=innerWidth,h.scrollWidth<=innerWidth]})()"); ok(f'{w}: fits',all(r),r)
      if w==390: ok('390: the kinds come before the notes',await q.evaluate("document.querySelector('.home-kinds').getBoundingClientRect().bottom<document.querySelector('.home-notes').getBoundingClientRect().top")); await q.screenshot(path=OUT+'/f3.png')
    q=await new(390,844,True); await q.evaluate("import('/js/features/quick-capture.js').then(m=>m.openQuickCapture())"); ok('a loose note works before there’s a project',await q.is_visible('#qc-in'))
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
