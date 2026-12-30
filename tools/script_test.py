from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time,json
from playwright.async_api import async_playwright
root=APP
srv=serve('9144', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
EL="[...document.querySelectorAll('#script-page .el')].map(e=>e.dataset.t[0]+':'+e.textContent)"
CONTENT="async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.find(d=>d.id===st.S.state.meta.activeDocId).content}"
async def newScript(pg, fmt='feature'):
    await pg.evaluate("""async(fmt)=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('screenplay',{scriptFormat:fmt}));}""", fmt)
    await settle(pg, saves=True)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9144/index.html?action=open'); await ready(pg)
    await newScript(pg)
    check('a new feature script opens on a page with an empty scene heading', await pg.evaluate("!!document.getElementById('script-page') && document.querySelector('#script-page .el').dataset.t==='scene'"))
    check('Book starts with Act 1', await pg.evaluate("[...document.querySelectorAll('.book-row')].some(r=>r.textContent.includes('Act 1'))"))
    await pg.click('#script-page .el')
    await pg.keyboard.type('int. coral palms motel - night'); await pg.keyboard.press('Escape')
    await pg.keyboard.press('Enter'); await pg.keyboard.type('Rain hammers the neon.')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Tab'); await pg.keyboard.type('elena')
    await pg.keyboard.press('Escape'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Vance! Open up.')
    await pg.keyboard.press('Enter'); await pg.keyboard.type('vance (')
    ac=await pg.evaluate("[...document.querySelectorAll('.sp-ac-item')].map(x=>x.textContent)")
    check('character extensions are offered', '(O.S.)' in ac, ac)
    await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter')
    await pg.keyboard.press('Enter'); await pg.keyboard.type("It's open.")
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.keyboard.type('She steps in.')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Tab'); await pg.keyboard.type('el')
    ac2=await pg.evaluate("[...document.querySelectorAll('.sp-ac-item')].map(x=>x.textContent)")
    check('names already used are offered', 'ELENA' in ac2, ac2)
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.keyboard.type('You knew.')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')   # empty character -> action
    await pg.keyboard.type('She smiles.')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Tab'); await pg.keyboard.type('elena'); await pg.keyboard.press('Escape')
    await pg.keyboard.press('Enter'); await pg.keyboard.type('Go.')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Tab'); await pg.keyboard.type('cut')
    await pg.keyboard.press('Enter')   # picks CUT TO:
    els=await pg.evaluate(EL)
    check('Enter and Tab give the right elements', [e[0] for e in els]==list('sacdcdacdacdt'), els)
    contd=await pg.evaluate("[...document.querySelectorAll('#script-page .el-character')].map(e=>e.classList.contains('contd'))")
    check("Elena speaking again after action gets (CONT'D)", contd==[False,False,False,True], contd)
    c=await pg.evaluate(CONTENT)
    check('saved as Fountain', c.startswith('INT. CORAL PALMS MOTEL - NIGHT\n\nRain hammers the neon.\n\nELENA\nVance! Open up.\n\nVANCE (V.O.)') or c.startswith('INT. CORAL PALMS MOTEL - NIGHT\n\nRain hammers the neon.\n\nELENA\nVance! Open up.\n\nVANCE (O.S.)'), c)
    check('transition saved', c.rstrip().endswith('CUT TO:'), c[-40:])
    # Layout matches the page model: each element sits at its standard indent.
    lay=await pg.evaluate("""()=>{const pg=document.getElementById('script-page');const inch=parseFloat(getComputedStyle(pg.parentElement.parentElement).getPropertyValue('--in'));const left=pg.getBoundingClientRect().left;
      const x=t=>(document.querySelector('#script-page .el-'+t).getBoundingClientRect().left-left)/inch;
      const fit=(t,n)=>{const d=document.createElement('div');d.className='el el-'+t;d.textContent=('word ').repeat(Math.ceil(n/5)).slice(0,n).replace(/ $/,'x');pg.appendChild(d);const h=Math.round(d.offsetHeight/(inch/6));d.remove();return h};
      const cw=[fit('action',60),fit('action',62),fit('dialogue',35),fit('dialogue',37)].join(',');
      return {inch, scene:x('scene'), character:x('character'), dialogue:x('dialogue'), paren:null, transition:x('transition'), sixty:cw}}""")
    check('elements at their standard positions (1.5", 3.7", 2.5"), lines wrap at 60 and 35 characters', abs(lay['scene']-1.5)<0.02 and abs(lay['character']-3.7)<0.02 and abs(lay['dialogue']-2.5)<0.02 and lay['sixty']=='1,2,1,2', lay)
    # Undo / redo.
    await pg.keyboard.press('Control+z'); await settle(pg)
    u=await pg.evaluate(EL)
    check('undo steps back', u!=els, u)
    await pg.keyboard.press('Control+Shift+z'); await settle(pg)
    check('redo steps forward', await pg.evaluate(EL)==els, await pg.evaluate(EL))
    # Status line with screen time.
    st=await pg.inner_text('#ed-stat-words')
    check('status shows the scene and script in pages and minutes', 'This scene' in st and 'pp' in st and 'Feature' in st, st)
    tw=await pg.evaluate("document.querySelector('.book-row.active .book-wc')?.textContent")
    check('Book shows the scene in eighths', tw and '/8' in tw, tw)
    # Long paste: page breaks, sheets, page numbers.
    long='\n\n'.join(f"EXT. STREET {i} - DAY\n\nCars rush past the neon signs as the rain keeps falling on the boulevard and nobody looks up.\n\nVANCE\nWe have to move. Now. Before they find the tape." for i in range(40))
    await pg.evaluate("(t)=>{const d=new DataTransfer();d.setData('text/plain',t);document.getElementById('script-page').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}", long)
    await settle(pg, saves=True)
    pgs=await pg.evaluate("""async()=>{const sp=await import('/js/core/screenplay.js');const ed=(await import('/js/core/state.js')).S.scriptEd;const r=sp.paginate(ed.blocks());
      const nums=[...document.querySelectorAll('.sp-num')].map(n=>n.textContent);const starts=[...document.querySelectorAll('.el.pg-start')];
      const inch=ed.inch, sheet=11.4*inch; const byI=new Map(r.breaks.map(b=>[b.i,b])); const okTop=starts.every(el=>{const i=[...document.querySelectorAll('#script-page .el')].indexOf(el);const br=byI.get(i);return Math.abs(el.offsetTop-(br.page*sheet+inch+(br.more?inch/6:0)))<2});
      // Every element ends above its page's bottom margin.
      const els=[...document.querySelectorAll('#script-page .el')];const inside=els.every(el=>{const pgi=Math.floor(el.offsetTop/sheet);return el.offsetTop+el.offsetHeight <= pgi*sheet+10*inch+2});
      return {pages:r.endPage+1, starts:starts.length, nums:nums.slice(0,3), okTop, inside, minH:document.getElementById('script-page').style.minHeight}}""")
    check('long script breaks onto page sheets with numbers', pgs['pages']>=8 and pgs['starts']<=pgs['pages']-1 and pgs['nums'][:2]==['2.','3.'], pgs)
    check('each new page starts one inch down its sheet', pgs['okTop'], pgs)
    check('no element runs past a page’s bottom margin', pgs['inside'], pgs)
    await pg.screenshot(path=OUT+'/sp_dark.png')
    # Paper toggle.
    await pg.click('#sp-paper'); await settle(pg)
    check('paper switch makes white sheets', await pg.evaluate("document.querySelector('.sp-wrap').classList.contains('paper') && getComputedStyle(document.querySelector('#script-page .el-action')).color==='rgb(17, 17, 17)'"))
    await pg.evaluate("document.querySelector('.script-host').scrollTop=0")
    await pg.screenshot(path=OUT+'/sp_paper.png')
    # Reload from storage keeps the elements.
    await pg.evaluate("async()=>{const w=await import('/js/ui/workspace.js');w.renderWorkspace()}"); await settle(pg, saves=True)
    again=await pg.evaluate(EL)
    check('reopening rebuilds the same elements from Fountain', [x.upper() for x in again[:len(els)]]==[x.upper() for x in els], (again, els))
    check('no errors', not errs, errs)
    # Phone
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pp=await ph.new_page()
    perr=[]; pp.on('pageerror',lambda e: perr.append(str(e)))
    await pp.goto('http://localhost:9144/index.html?action=open'); await ready(pp)
    await newScript(pp,'tv60')
    await pp.evaluate("""async(t)=>{const st=await import('/js/core/state.js');const d=st.S.state.documents.find(x=>x.id===st.S.state.meta.activeDocId);d.content=t;st.markDoc(d.id);const w=await import('/js/ui/workspace.js');w.renderWorkspace();}""", long)
    await settle(pp, saves=True)
    m=await pp.evaluate("({compact:document.querySelector('.sp-wrap').classList.contains('sp-compact'), sw:document.documentElement.scrollWidth, divs:document.querySelectorAll('.sp-div').length, fs:getComputedStyle(document.querySelector('#script-page .el')).fontSize, teaser:[...document.querySelectorAll('.book-row')].some(r=>r.textContent.includes('Teaser'))})")
    check('phone: reflowed, readable, page dividers, nothing off screen', m['compact'] and m['sw']<=390 and m['divs']>=5 and m['fs']=='15px', m)
    check('one-hour TV starts with a Teaser', m['teaser'], m)
    await pp.tap('#script-page .el >> nth=2'); await settle(pp)
    wm=await pp.evaluate("document.body.classList.contains('kbd-writing')")
    check('phone: typing in the script hides the chrome like the text editor', wm)
    await pp.screenshot(path=OUT+'/sp_phone.png')
    check('phone: no errors', not perr, perr)
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
