"""0.28: touch sizes, readable type, control states, shared breakpoints.  python3 tools/m3_touch_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time,re
from playwright.async_api import async_playwright
root=APP
srv=serve('9123', root)
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
SV="(v)=>import('/js/ui/actions.js').then(a=>a.setView(v))"
SMALL="""()=>{const o=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const n=w.currentNode,e=n.parentElement;if(!n.textContent.trim()||!e.checkVisibility||!e.checkVisibility()||e.closest('#mirror-backdrop,script,style'))continue;const f=parseFloat(getComputedStyle(e).fontSize);if(f<10.95)o.push(f+':'+n.textContent.trim().slice(0,20))}return o.slice(0,5)}"""
OVER="()=>[...document.querySelectorAll('.index-card,.topbar button,.stat-done,.view-scroll>*')].filter(e=>e.checkVisibility()&&!e.closest('[style*=overflow]')).filter(e=>e.getBoundingClientRect().right>innerWidth+.5).map(e=>e.className||e.id).slice(0,4)"
BOX="s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    async def page(w,h,t=True):
      pg=await (await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t)).new_page()
      pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e)))
      await pg.goto('http://localhost:9123/index.html?action=open'); await ready(pg)
      await pg.evaluate("()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}")
      return pg
    for w,h in [(360,740),(390,844),(820,1180)]:
      pg=await page(w,h)
      for v in ['editor','corkboard','outliner','timeline','analytics']:
        await pg.evaluate(SV,v); await settle(pg)
        s=await pg.evaluate(SMALL); ok(f'{w} {v}: no text under 11px',not s,s)
        o=await pg.evaluate(OVER); ok(f'{w} {v}: nothing past the right edge',not o,o)
      await pg.evaluate(SV,'editor'); await settle(pg)
      m=await pg.evaluate("[...document.querySelectorAll('.topbar button')].filter(e=>e.checkVisibility()).map(e=>e.getBoundingClientRect().height)"); ok(f'{w}: top bar buttons at least 44px tall',min(m)>=43.5,m)
      if w<700:
        await pg.tap('#btn-toggle-insp'); await settle(pg, saves=True)
        x=await pg.evaluate(BOX,'#btn-close-insp-sheet'); t=await pg.evaluate(BOX,'.insp-tab'); ok(f'{w}: Inspector close button clear of the tabs',x[3]<=t[1]+1,(x,t))
        await pg.tap('#btn-close-insp-sheet'); await settle(pg, saves=True)
        await pg.tap('#btn-toggle-book'); await settle(pg, saves=True)
        ok(f'{w}: Book rows 48px',(await pg.evaluate("document.querySelector('.book-row').getBoundingClientRect().height"))>=47.5)
        await pg.evaluate("import('/js/ui/actions.js').then(a=>a.closeDrawers())"); await settle(pg)
        await pg.evaluate("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('screenplay'))}"""); await settle(pg, saves=True)
        await pg.tap('#script-page .el'); await settle(pg); await pg.keyboard.type('Rain.')
        n=await pg.evaluate("[...document.querySelectorAll('[data-el]')].filter(e=>e.checkVisibility()).length"); ok(f'{w}: script line types reachable while typing',n>=6,n)
        d=await pg.evaluate(BOX,'.stat-done'); ok(f'{w}: Done fully on screen',d[2]<=w-6 and d[2]>0,d)
        await pg.tap('[data-el=character]'); await settle(pg)
        ok(f'{w}: a tap changes the line type',(await pg.evaluate("document.querySelector('#script-page .el').dataset.t"))=='character')
      ok(f'{w}: no page errors',not pg.errs,pg.errs)
    pg=await page(1440,900,False)
    h=await pg.evaluate("document.querySelector('.book-row').getBoundingClientRect().height"); ok('desktop rows stay compact',h<=36,h)
    bg="()=>getComputedStyle(document.querySelector('#btn-studio')).backgroundImage"
    a=await pg.evaluate(bg); await pg.hover('#btn-studio'); await settle(pg); hv=await pg.evaluate(bg); await pg.mouse.down(); await settle(pg); pr=await pg.evaluate(bg); await pg.mouse.up()
    ok('hover and press each add their own tint',len({a,hv,pr})==3,(a,hv,pr))
    css=open(root+'/css/styles.css').read(); bp=set(re.findall(r'@media[^{]*?(?:max|min)-width: (\d+)px',css)); ok('only shared breakpoints',bp<={'640','641','840','841','1024','1025','1280','1281'},bp)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(R)}/{len(R)} passed')
