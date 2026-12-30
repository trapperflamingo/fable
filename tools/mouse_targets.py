"""Lists controls under 24px in either direction with a mouse at 1440px.  python3 tools/mouse_targets.py"""
from harness import CHROME, ready, serve
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
s=serve(8979)
JS="""()=>{const m={};for(const e of document.querySelectorAll('button,[role=button],summary,input,select,a[href]')){if(!e.checkVisibility()||e.closest('[inert]'))continue;const r=e.getBoundingClientRect();if(!r.width||(e.type==='checkbox'||e.type==='radio')&&e.closest('label'))continue;if(r.width<23.5||r.height<23.5){const k=(e.id?'#'+e.id:e.tagName+'.'+String(e.className.baseVal??e.className).split(' ').slice(0,3).join('.'))+Object.keys(e.dataset).slice(0,1).map(x=>'['+x+']');m[k]=Math.round(r.width)+'x'+Math.round(r.height)}}return m}"""
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    g=await b.new_page(viewport={'width':1440,'height':900}); await g.goto('http://localhost:8979/index.html?action=open'); await ready(g)
    seen={}
    async def look(n):
      r=await g.evaluate(JS); new={k:v for k,v in r.items() if k not in seen}; seen.update(new)
      if new: print(n,new)
    for v in ['editor','corkboard','outliner','plotgrid','timeline','web','analytics','trash']:
      await g.evaluate("(v)=>import('/js/ui/actions.js').then(a=>a.setView(v))",v); await g.wait_for_timeout(300); await look(v)
    await g.evaluate("import('/js/ui/actions.js').then(a=>a.setView('editor'))")
    for i in range(4):
      await g.locator('.insp-tab').nth(i).click(); await g.wait_for_timeout(200); await look(f'inspector {i}')
    for t in ['statuses','fields','sections','text','lenses','goals','templates','export','layout']:
      await g.evaluate("(t)=>import('/js/ui/customize-panel.js').then(x=>x.openCustomize(t))",t); await g.wait_for_timeout(200); await look('customize '+t)
    print(len(seen),'under 24px'); await b.close()
try: asyncio.run(m())
finally: s.kill()
