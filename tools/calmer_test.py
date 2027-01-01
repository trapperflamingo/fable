"""0.32: Web fitted to the screen, fading panes, fewer add buttons.  python3 tools/calmer_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9105', root)
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
V="(v)=>import('/js/ui/actions.js').then(a=>a.setView(v))"
OFF="()=>{const s=document.querySelector('#web-stage').getBoundingClientRect();return [...document.querySelectorAll('.web-node')].filter(n=>{const r=n.getBoundingClientRect();return r.left<s.left-1||r.right>s.right+1||r.top<s.top-1||r.bottom>s.bottom+1}).length}"
Z="()=>document.querySelector('#web-z100').textContent"
MID="()=>{const s=document.querySelector('#web-stage').getBoundingClientRect(),r=[...document.querySelectorAll('.web-node')].map(n=>n.getBoundingClientRect());const l=Math.min(...r.map(x=>x.left))-s.left,q=s.right-Math.max(...r.map(x=>x.right));return Math.abs(l-q)}"
VIS="s=>{const e=document.querySelector(s);return !!e&&e.checkVisibility()}"
ADD="async(n)=>{const {S}=await import('/js/core/state.js');for(let i=0;i<n;i++)S.state.documents.push({id:'x'+i,title:'Person '+i,category:'characters',type:'note',parentId:null,order:50+i,content:'',synopsis:'',status:'Draft',tags:[],comments:[],plotNotes:{},updatedAt:''});(await import('/js/ui/actions.js')).refreshAll()}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w,h,t=False):
      g=await (await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t)).new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto('http://localhost:9105/index.html?action=open'); await ready(g); await g.evaluate("()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}"); return g
    # Web
    for w,h,t in [(1440,900,False),(1100,700,False),(820,1180,True),(390,844,True),(844,390,True)]:
      g=await new(w,h,t); await g.evaluate(V,'web'); await settle(g, saves=True); o=await g.evaluate(OFF); m=await g.evaluate(MID); ok(f'{w}: Web opens with every card in view, centred',o==0 and m<6,(o,m,await g.evaluate(Z)))
      if w in(1440,390): await g.screenshot(path=f'{OUT}/w_{w}.png')
      if w==1440: ok('a small web stays at full size',await g.evaluate(Z)=='100%')
      r=await g.evaluate("[...document.querySelectorAll('#web-conn,#web-auto,#web-fit,#web-zin,#web-zout')].map(e=>{const r=e.getBoundingClientRect();return [e.id,e.checkVisibility()&&r.right<=innerWidth+.5&&r.left>=0,Math.round(r.height)]})"); ok(f'{w}: Web tools all on screen',len(r)==5 and all(x[1] and (not t or x[2]>=47) for x in r),r)
      await g.evaluate(ADD,24); await settle(g); 
      if w==1440:
        ok('a big one is shrunk to fit',await g.evaluate(OFF)==0,(await g.evaluate(OFF),await g.evaluate(Z))); await g.click('#web-auto'); await settle(g); ok('Auto-Layout fits too',await g.evaluate(OFF)==0,(await g.evaluate(OFF),await g.evaluate(Z))); await g.screenshot(path=OUT+'/w_big.png'); ok('and stays readable',int((await g.evaluate(Z))[:-1])>=55,await g.evaluate(Z)); ov=await g.evaluate("(()=>{const r=[...document.querySelectorAll('.web-node')].map(n=>n.getBoundingClientRect());return r.filter((a,i)=>r.some((b,j)=>j>i&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)).length})()"); ok('no cards overlap',ov==0,ov)
        ok('no card off the top or left',await g.evaluate("[...document.querySelectorAll('.web-node')].every(n=>n.offsetLeft>=0&&n.offsetTop>=0)"))
        await g.click('#btn-toggle-insp'); await settle(g); ok('it refits when a pane opens',await g.evaluate(OFF)==0,await g.evaluate(OFF)); await g.click('#btn-toggle-insp'); await settle(g)
        await g.click('#web-zin'); await g.click('#web-zin'); await g.click('#web-zin'); z=await g.evaluate(Z); await g.evaluate("document.querySelector('#web-stage').scrollLeft+=120"); await settle(g); s0=await g.evaluate("(()=>{const s=document.querySelector('#web-stage');return [s.scrollLeft,s.scrollTop]})()"); await g.click('#web-conn'); await settle(g); s1=await g.evaluate("(()=>{const s=document.querySelector('#web-stage');return [s.scrollLeft,s.scrollTop]})()"); ok('Connect keeps the zoom and place',await g.evaluate(Z)==z and max(abs(s0[i]-s1[i]) for i in(0,1))<3,(z,s0,s1)); await g.click('#web-conn')
        await g.click('#web-fit'); await settle(g); ok('Fit brings it all back',await g.evaluate(OFF)==0); await g.click('#web-z100'); ok('100% is full size',await g.evaluate(Z)=='100%')
        await g.click('#web-fit'); n=g.locator('.web-node').first; a=await n.bounding_box(); await g.mouse.move(a['x']+10,a['y']+8); await g.mouse.down(); await g.mouse.move(a['x']+70,a['y']+48,steps=5); c=await n.bounding_box(); await g.mouse.up(); ok('a dragged card follows the pointer at any zoom',abs(c['x']-a['x']-60)<3 and abs(c['y']-a['y']-40)<3,(a,c))
        await g.click('#web-zin'); await g.evaluate(V,'editor'); await g.evaluate(V,'web'); await settle(g); ok('coming back fits again',await g.evaluate(OFF)==0)
        await g.evaluate("async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject('novel');P.documents=P.documents.filter(d=>d.category==='manuscript');P.meta.activeView='web';await p.createProject(P)}"); await settle(g, saves=True); await g.evaluate(V,'web'); await settle(g); ok('an empty Web is fine',await g.evaluate(Z)=='100%')
    # add buttons
    g=await new(1440,900)
    n={}
    for v in ['editor','corkboard','outliner']:
      await g.evaluate(V,v); await settle(g); n[v]=await g.evaluate("[...document.querySelectorAll('button')].filter(b=>b.checkVisibility()&&(b.id==='rail-new'||b.dataset.addCat==='manuscript'||/^\\+ (New )?Scene/.test(b.textContent.trim()))).length")
    ok('two ways to add a scene, in every view',set(n.values())=={2},n); ok('the folder button is still there',await g.evaluate(VIS,'#btn-add-folder'))
    q=await new(390,844,True); await q.evaluate(V,'corkboard'); await settle(q); ok('phones keep the button on Cards',await q.evaluate(VIS,'#cork-add')); await q.tap('#cork-add'); await settle(q); ok('and it works',await q.evaluate("import('/js/core/state.js').then(({S})=>S.state.documents.filter(d=>d.type==='scene').length)")==4)
    # calm
    await g.evaluate(V,'editor'); await settle(g); calm=lambda: g.evaluate("document.body.classList.contains('calm-on')"); op=lambda s: g.evaluate("s=>+getComputedStyle(document.querySelector(s)).opacity",s)
    await g.click('#mirror-textarea'); await g.keyboard.type('a'); ok('off to begin with',not await calm())
    await g.click('#btn-studio'); await g.click('#m-calm'); await g.click('#mirror-textarea'); await g.keyboard.type('b'); await settle(g, saves=True); o=[await op(s) for s in('.topbar','.nav-rail','.book-pane','.inspector-pane','.editor-toolbar')]; ok('panes fade while typing',max(o)<.2,o); ok('the page and word count don’t',await op('.editor-statusbar')==1 and await op('#mirror-textarea')==1); await g.screenshot(path=OUT+'/calm.png')
    x=await g.evaluate("document.querySelector('#mirror-textarea').getBoundingClientRect().x+200"); await g.mouse.move(700,400); await g.mouse.move(703,401); ok('a nudge doesn’t bring them back',await calm()); await g.mouse.move(760,430,steps=4); await settle(g); ok('moving the mouse does',not await calm() and await op('.book-pane')==1)
    await g.keyboard.type('c'); ok('typing fades again',await calm()); await g.keyboard.press('Escape'); ok('Escape brings them back',not await calm()); await g.keyboard.type('d'); await g.focus('.book-row'); ok('so does leaving the page',not await calm())
    await g.fill('#proj-title-input','x'); ok('typing elsewhere doesn’t fade',not await calm())
    await g.click('#mirror-textarea'); await g.keyboard.type('e'); await settle(g, saves=True); await g.evaluate("document.querySelector('#save-pill').className='danger'"); await settle(g); ok('a failed save stays in sight',await op('.book-pane')==1); await g.evaluate("document.querySelector('#save-pill').className='green'")
    await g.evaluate("import('/js/ui/customize-panel.js').then(x=>x.openCustomize('layout'))"); await settle(g); ok('Customize shows it on',await g.get_attribute('[data-switch=calm]','aria-checked')=='true'); await g.click('[data-switch=calm]'); await g.keyboard.press('Escape'); await g.click('#mirror-textarea'); await g.keyboard.type('f'); ok('and turns it off',not await calm()); ok('Studio agrees',await g.get_attribute('#m-calm','aria-pressed')=='false')
    c=await g.evaluate("import('/js/core/prefs.js').then(m=>[m.cleanLayout({calm:'yes'}).calm,m.cleanLayout({calm:true}).calm,m.cleanLayout({}).calm])"); ok('the setting is cleaned',c==[False,True,False],c)
    await g.evaluate("import('/js/ui/calm-writing.js').then(m=>m.toggleCalm())"); await g.evaluate("async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('screenplay'))}"); await settle(g, saves=True); await g.click('#script-page .el'); await g.keyboard.type('INT. X'); ok('works in scripts',await calm())
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(R)}/{len(R)} passed')
