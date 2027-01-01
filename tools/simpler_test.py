"""0.30: project menu, Compile button, Inspector per view, blank page, wording, polish.  python3 tools/simpler_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9146', root)
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
V="(v)=>import('/js/ui/actions.js').then(a=>a.setView(v))"
NEW="async(k)=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject(k))}"
CL="()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}"
VIS="s=>{const e=document.querySelector(s);return !!e&&e.checkVisibility()}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w,h,t=False):
      g=await (await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t)).new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto('http://localhost:9146/index.html?action=open'); await ready(g); await g.evaluate(CL); return g
    g=await new(1440,900); vis=lambda s,q=None: (q or g).evaluate(VIS,s); insp=lambda: vis('#inspector-pane')
    # Inspector
    st={}
    for v in ['editor','corkboard','outliner','plotgrid','timeline','web','analytics']: await g.evaluate(V,v); await settle(g); st[v]=await insp()
    ok('Inspector starts closed on Plot, Web and Stats only',[k for k in st if not st[k]]==['plotgrid','web','analytics'],st)
    await g.click('#btn-toggle-insp'); ok('it opens by hand on Stats',await insp()); await g.evaluate(V,'editor'); await g.click('#btn-toggle-insp'); ok('and closes on Write',not await insp())
    await g.evaluate(V,'analytics'); a=await insp(); await g.evaluate(V,'editor'); ok('each view keeps its own',a and not await insp())
    await g.set_viewport_size({'width':1300,'height':900}); await settle(g); ok('resizing the window keeps it closed',not await insp()); await g.set_viewport_size({'width':1440,'height':900}); await g.click('#btn-toggle-insp')
    c=await g.evaluate("import('/js/core/prefs.js').then(m=>[m.cleanLayout({inspector:{web:true,evil:true,editor:'x'}}).inspector,m.cleanLayout({}).inspector])"); ok('the setting is cleaned on the way in',c==[{'web':True},{}],c)
    # menus
    await g.click('#btn-projects'); ids=await g.evaluate("[...document.querySelectorAll('#project-pop button')].filter(b=>b.checkVisibility()).map(b=>b.id)"); ok('project menu holds projects, files and backups',{'m-projects','m-blank','m-imp','m-exp','m-backup','m-restore'}<=set(ids),ids)
    await g.click('#btn-studio'); ok('only one menu at a time',not await vis('#project-pop')); h=await g.evaluate("(()=>{const e=document.querySelector('#studio-pop');return [e.scrollHeight,e.clientHeight,[...e.querySelectorAll('button')].filter(b=>b.checkVisibility()).length]})()"); ok('Studio fits the screen without scrolling',h[0]<=h[1]+1,h); print('   studio buttons incl. 3 themes:',h[2])
    await g.click('#btn-compile'); await settle(g); ok('Compile opens from the top bar',await g.evaluate("/Compile/.test(document.querySelector('#modal-bg').textContent)")); await g.keyboard.press('Escape')
    # blank page
    await g.evaluate(NEW,'novel'); await settle(g, saves=True)
    ok('a new scene offers a way to begin',await vis('.ed-starter'))
    col=await g.evaluate("getComputedStyle(document.querySelector('#mirror-textarea'),'::placeholder').webkitTextFillColor"); ok('the placeholder can be seen',col not in('rgba(0, 0, 0, 0)','transparent'),col)
    await g.screenshot(path=OUT+'/s1.png')
    ok('an empty scene has no reading time','min read' not in await g.inner_text('#ed-stat-words'),await g.inner_text('#ed-stat-words'))
    await g.click('[data-start=beats]'); await settle(g); ok('beats open from the page',await g.locator('#bt-scaffold').count()==1); await g.keyboard.press('Escape')
    await g.click('#mirror-textarea',position={'x':200,'y':25}); await g.keyboard.type('Hello'); ok('it goes once you type',not await vis('.ed-starter')); ok('and reading time returns','min read' in await g.inner_text('#ed-stat-words'))
    for _ in 'Hello': await g.keyboard.press('Backspace')
    ok('and comes back when emptied',await vis('.ed-starter')); ok('no template button without templates',await g.locator('[data-start=template]').count()==0)
    await g.evaluate("""async()=>{const {S}=await import('/js/core/state.js');const l=await import('/js/core/prefs.js');l.addLibraryItem(S.state.meta,'sceneTemplates',{name:'Opener',category:'manuscript',title:'X',synopsis:'Syn',content:'It began with rain.',beatLabel:'',tags:['t']},'project');(await import('/js/ui/actions.js')).refreshAll()}""")
    n="import('/js/core/state.js').then(({S})=>S.state.documents.length)"; k=await g.evaluate(n)
    await g.click('[data-start=template]'); await g.click('#modal-bg [data-i]'); await settle(g)
    ok('a template fills this page, not a new one',await g.input_value('#mirror-textarea')=='It began with rain.' and await g.evaluate(n)==k and await g.input_value('#ed-title')=='Scene 1',[await g.input_value('#mirror-textarea'),await g.input_value('#ed-title')])
    await g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(g); ok('undo empties it again',await g.input_value('#mirror-textarea')=='' and await vis('.ed-starter'))
    await settle(g, saves=True); s=await g.inner_text('#save-pill'); ok('save status in plain words','Saved' in s and 'DB' not in s,s)
    await g.evaluate(NEW,'screenplay'); await settle(g, saves=True); ok('scripts have it too',await vis('.ed-starter')); await g.screenshot(path=OUT+'/s2.png')
    await g.click('#script-page .el'); await g.keyboard.type('INT. X'); await settle(g); ok('gone once a script starts',not await vis('.ed-starter')); t=await g.evaluate("import('/js/core/state.js').then(({S})=>S.state.documents.find(d=>d.id===S.state.meta.activeDocId).content)"); ok('its words never reach the script','INT. X' in t.upper() and 'MOTEL' not in t,t)
    await g.evaluate(NEW,'poetry'); await settle(g, saves=True); ok('poems offer structures','structures' in await g.inner_text('.ed-starter'))
    await g.click('#btn-projects'); await settle(g); await g.screenshot(path=OUT+'/s3.png'); r=await g.locator('[data-switch]').count(); ok('recent projects listed',r==3,r)
    await g.locator('[data-switch]').last.click(); await settle(g, saves=True); ok('and switch in one click',await g.input_value('#proj-title-input')=='Neon Tide',await g.input_value('#proj-title-input'))
    # polish
    gap=await g.evaluate("(()=>{const t=document.querySelector('#proj-title-input'),x=document.createElement('canvas').getContext('2d');x.font=getComputedStyle(t).font;return document.querySelector('#btn-projects').getBoundingClientRect().left-t.getBoundingClientRect().left-x.measureText(t.value).width})()"); ok('the ▾ sits by the project name',gap<24,gap)
    sq=await g.evaluate("[...document.querySelectorAll('button')].filter(e=>e.checkVisibility()&&e.scrollWidth>e.clientWidth+1&&!e.querySelector('.truncate')&&!e.matches('.truncate,.file-chip,.tag-pill button')).map(e=>e.id||e.className)"); ok('no button squashes its label',not sq,sq)
    await g.evaluate("import('/js/core/dom.js').then(d=>{for(let i=0;i<6;i++)d.toast('t'+i)})"); ok('two messages at most',await g.evaluate("[...document.querySelectorAll('.toast span')].map(x=>x.textContent)")==['t4','t5'])
    f=await g.evaluate("(()=>{const e=document.querySelector('#in-st'),c=getComputedStyle(e),x=document.createElement('canvas').getContext('2d');x.font=c.font;return [x.measureText('Needs Revision').width,e.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)-20]})()"); ok('“Needs Revision” fits its box',f[0]<=f[1],f)
    ok('tag box matches the text around it',await g.evaluate("getComputedStyle(document.querySelector('#in-tag-in')).fontSize===getComputedStyle(document.querySelector('#in-st')).fontSize"))
    for w,h,t in [(1100,800,False),(1025,800,False),(820,1180,True),(390,844,True),(360,740,True),(844,390,True)]:
      q=await new(w,h,t); o=await q.evaluate("[...document.querySelectorAll('.topbar button,.topbar input')].filter(e=>e.checkVisibility()).map(e=>[e.id,e.getBoundingClientRect()]).filter(([i,r],n,a)=>r.right>innerWidth+.5||a.some(([j,s])=>i<j&&r.left<s.right-7&&s.left<r.right-7)).map(x=>x[0])"); ok(f'{w}: top bar fits, nothing overlapping',not o,o)
      (await q.tap('#btn-projects')) if t else (await q.click('#btn-projects')); await settle(q); r=await q.evaluate("(()=>{const r=document.querySelector('#project-pop').getBoundingClientRect();return [r.left,r.right-innerWidth,r.bottom-innerHeight]})()"); ok(f'{w}: project menu on screen',r[0]>=0 and r[1]<=0 and r[2]<=0,r)
      sq=await q.evaluate("(()=>{const e=document.querySelector('#ed-dict');if(!e||!e.checkVisibility())return true;const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect().right<=e.getBoundingClientRect().right})()"); ok(f'{w}: Dictate keeps its label',sq)
      if w in(390,1100): await q.screenshot(path=f'{OUT}/s_{w}.png')
      (await q.tap('#btn-studio')) if t else (await q.click('#btn-studio')); await settle(q); a=[await vis('#btn-compile',q),await vis('#m-compile',q)]; ok(f'{w}: Compile in exactly one place',a.count(True)==1,a)
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(R)}/{len(R)} passed')
