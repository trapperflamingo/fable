"""0.37: an idea becomes a script scene, in its synopsis or on its page.  python3 tools/inbox_place_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
srvs=[serve(p, d) for p,d in(('9119',APP),('9120',APP))]
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
T='INT. LIGHTHOUSE - NIGHT\n\nMara winds the lamp.\n\nMARA\nNot tonight.'
MK="async([c,f])=>{const p=await import('/js/core/project-factory.js');const {createProject}=await import('/js/features/projects.js');await createProject(p.createBlankProject(c,{scriptFormat:f}))}"
ST="e=>import('/js/core/state.js').then(({S})=>(new Function('S','return '+e))(S))"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w=1440,h=900,t=False,port=9119,craft=('screenplay','feature')):
      c=await b.new_context(bypass_csp=True, viewport={'width':w,'height':h},is_mobile=t,has_touch=t); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); await g.goto(f'http://localhost:{port}/index.html?action=open'); await ready(g)
      await g.evaluate("()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}")
      if craft: await g.evaluate(MK,list(craft)); await settle(g)
      return g
    inbox=lambda g:g.evaluate("import('/js/features/inbox.js').then(m=>m.openInboxModal())"); add=lambda g,t:g.evaluate("t=>import('/js/features/inbox.js').then(m=>{m.addIdea(t);m.openInboxModal()})",t)
    last="(d=>[d.synopsis,d.content,d.status])(S.state.documents.at(-1))"
    g=await new(); st=lambda e:g.evaluate(ST,e); toast=lambda:g.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.innerText).join('|')")
    await inbox(g); ok('no choice while the inbox is empty',not await g.is_visible('#inbox-where')); await g.fill('#inbox-in',T); await g.click('#inbox-save'); ok('a script offers it, synopsis first',await g.is_visible('#inbox-where') and await g.input_value('#inbox-where')=='synopsis'); await g.screenshot(path=OUT+'/i1.png')
    n=await st('S.state.documents.length'); await g.click('[data-idea-scene]'); await settle(g); ok('synopsis',await st(last)==[T,'','Outline'] and 'in the synopsis' in await toast(),await st(last)); await g.locator('.toast button',has_text='Undo').last.click(); await settle(g); ok('undone, idea back',await st('S.state.documents.length')==n and await g.locator('.idea-text').count()==1)
    await g.select_option('#inbox-where','page'); await g.click('[data-idea-scene]'); await settle(g); ok('script page',await st(last)==['',T,'Draft'] and 'on the script page' in await toast(),await st(last)); ok('the choice hides with the last idea',not await g.is_visible('#inbox-where'))
    await g.keyboard.press('Escape'); await g.evaluate("async()=>{const {S}=await import('/js/core/state.js');(await import('/js/ui/actions.js')).selectDoc(S.state.documents.at(-1).id)}"); await settle(g); e=await g.evaluate("[...document.querySelectorAll('.el')].map(x=>[...x.classList].find(c=>c.startsWith('el-')))"); ok('laid out as a script',e==['el-scene','el-action','el-character','el-dialogue'],e)
    await g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(g); ok('undo while it’s open',await st('S.state.documents.length')==n and await st('S.state.meta.inbox.length')==1); await g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.redo())"); ok('and redo',await st(last)==['',T,'Draft'])
    await add(g,'Research this'); ok('the choice is remembered',await g.input_value('#inbox-where')=='page'); await g.click('[data-idea-note]'); await settle(g); ok('research notes unchanged',(await st(last))[1]=='Research this' and 'script page' not in (await toast()).split('|')[-1])
    await g.keyboard.press('Escape'); await g.evaluate("import('/js/core/loose-notes.js').then(m=>m.saveNote(null,'loose'))"); await g.evaluate("import('/js/ui/notes-page.js').then(m=>m.openLooseNotes())"); await g.click('#ln-send-to'); ok('loose notes share it',await g.input_value('#ln-where')=='page')
    g=await new(craft=('screenplay','av')); await add(g,'Wide shot.\n\nLamp turns.'); await g.select_option('#inbox-where','page'); await g.click('[data-idea-scene]'); await settle(g); await g.keyboard.press('Escape'); await g.evaluate("async()=>{const {S}=await import('/js/core/state.js');(await import('/js/ui/actions.js')).selectDoc(S.state.documents.at(-1).id)}"); await settle(g); v=await g.evaluate("[...document.querySelectorAll('textarea')].map(x=>x.value)"); ok('AV: a row for each paragraph','Wide shot.' in v and 'Lamp turns.' in v,v)
    g=await new(craft=None); await g.evaluate("import('/js/core/prefs.js').then(m=>{m.prefs().layout.noteIn='page'})"); await add(g,'A novel idea'); ok('a novel has no choice',await g.locator('#inbox-where').count()==0); await g.click('[data-idea-scene]'); await settle(g); ok('and keeps using the synopsis',await st(last)==['A novel idea','','Outline'],await st(last))
    for w,h in((390,844),(360,740),(844,390)):
      q=await new(w,h,True); await add(q,'Idea'); r=await q.evaluate("(()=>{const s=document.querySelector('#inbox-where').getBoundingClientRect(),c=document.querySelector('.modal-card');return [s.height>=43.5,s.right<=innerWidth,c.scrollWidth<=c.clientWidth+1]})()"); ok(f'{w}: fits',all(r),r)
      if w==390: await q.screenshot(path=OUT+'/i2.png')
    q=await new(port=9120); await add(q,T); await q.select_option('#inbox-where','page'); await q.click('[data-idea-scene]'); await settle(q, saves=True); await q.reload(); await ready(q); v=await q.evaluate(ST,"[S.state.documents.filter(d=>/LIGHTHOUSE/.test(d.content+d.synopsis)).map(d=>[d.synopsis,d.content,d.status]),(S.state.meta.inbox||[]).length]"); ok('kept after a reload, once, and out of the inbox',v==[[['',T,'Draft']],0],v)
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: [s.kill() for s in srvs]
print(f'{sum(R)}/{len(R)} passed')
