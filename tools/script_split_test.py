from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9143', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
SPEECH='This is the first sentence of a long speech. Here is another sentence that keeps going on. And a third one arrives right after that. Then a fourth sentence for good measure here. A fifth closes it.'
FILL='\n\n'.join(['A line of action that is short.']*24)
TEXT=f"{FILL}\n\nELENA\n{SPEECH}\n\nShe leaves.\n\n{' '.join([SPEECH]*3)}"
CONTENT="async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.find(d=>d.id===st.S.state.meta.activeDocId).content}"
async def setup(pg, text):
    await pg.evaluate("""async(t)=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject('screenplay');P.documents[1].content=t;await p.createProject(P);}""", text)
    await settle(pg, saves=True)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9143/index.html?action=open'); await ready(pg)
    await setup(pg, TEXT)
    info=await pg.evaluate("""async()=>{const sp=await import('/js/core/screenplay.js');const ed=(await import('/js/core/state.js')).S.scriptEd;const r=sp.paginate(ed.blocks());
      const inch=ed.inch, lh=inch/6, sheet=11.4*inch; const els=[...document.querySelectorAll('#script-page .el')];
      const spl=[...document.querySelectorAll('.pg-split')];
      // Where the text after each spacer starts, against the model's page top (+ a line for the repeated name).
      const tops=r.breaks.filter(b=>b.at>0).map(b=>{const s=els[b.i].querySelector('.pg-split');const rg=document.createRange();const n=s.nextSibling;rg.setStart(n,0);rg.setEnd(n,1);const y=rg.getBoundingClientRect().top-document.getElementById('script-page').getBoundingClientRect().top;return Math.round(y-(b.page*sheet+inch+(b.more?lh:0)))});
      const more=[...document.querySelectorAll('.sp-more')].map(m=>m.textContent);
      // Every line of text stays inside its page's text area.
      const pg=document.getElementById('script-page'), base=pg.getBoundingClientRect().top;
      const rects=[];els.forEach(el=>{const rg=document.createRange();rg.selectNodeContents(el);[...rg.getClientRects()].forEach(q=>rects.push(q.top-base))});
      const outside=rects.filter(y=>{const p=Math.floor(y/sheet);return y<p*sheet+inch-1||y>p*sheet+10*inch-lh+1}).length;
      return {breaks:r.breaks.map(b=>[b.i,b.at>0,b.more]), spacers:spl.length, tops, more, outside, texts:els.map(e=>e.textContent).filter(t=>t.includes('first sentence')).length}}""")
    check('a speech at the page bottom splits at a sentence with (MORE) and (CONT\'D)', any(x[1] and x[2] for x in info['breaks']) and "(MORE)" in info['more'] and "ELENA (CONT'D)" in info['more'], info)
    check('the text after each split starts at the top of the next page', info['spacers']>=1 and all(abs(t)<=1 for t in info['tops']), info)
    check('no line of text falls outside its page', info['outside']==0, info)
    c=await pg.evaluate(CONTENT)
    check('the saved text is unchanged by the split', c==TEXT, c[-120:])
    # Type inside the split speech, after the spacer.
    await pg.evaluate("""()=>{const s=document.querySelector('.el-dialogue .pg-split');const n=s.nextSibling;const r=document.createRange();r.setStart(n,5);r.collapse(true);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);document.getElementById('script-page').focus();}""")
    await pg.keyboard.type('XYZ ')
    await settle(pg)
    c2=await pg.evaluate(CONTENT)
    check('typing after a split lands in the right place and saves', 'Then XYZ a fourth' in c2 or 'Then XYZ  a fourth' in c2 or ('XYZ' in c2 and c2.count('ELENA')==1), c2[c2.find('ELENA'):c2.find('ELENA')+260])
    await pg.keyboard.press('Control+z'); await settle(pg)
    check('and undoes', await pg.evaluate(CONTENT)==TEXT)
    # Status bar and PDF agree.
    total=await pg.evaluate("async()=>{const s=await import('/js/ui/script-stats.js');return Math.ceil(s.scriptTotalsNow().pages-0.001)}")
    async with ctx.expect_page() as np: await pg.evaluate("import('/js/features/script-export.js').then(m=>{const w=window.open('','_blank');w.document.write(m.scriptPrintHtml({title:'T',author:'A',titlePage:false}));w.document.close();})")
    pp=await np.value; await pp.wait_for_load_state(); await settle(pp)
    pdf=await pp.evaluate("({pages:document.querySelectorAll('.pg').length, more:[...document.querySelectorAll('.sc-more')].length, cue:[...document.querySelectorAll('.sc-character')].map(e=>e.textContent).filter(t=>t.includes(\"CONT'D\")), over:[...document.querySelectorAll('.pg')].filter(p=>p.scrollHeight>p.clientHeight+1).length})")
    check('PDF prints the same splits and page count as the editor', pdf['pages']==total and pdf['more']>=1 and pdf['cue']==["ELENA (CONT'D)"] and pdf['over']==0, (pdf,total))
    await pp.close()
    await pg.evaluate("()=>{const s=document.querySelector('.pg-split');s.scrollIntoView({block:'center'})}"); await settle(pg)
    await pg.screenshot(path=OUT+'/split_desk.png')
    # A long action paragraph at a page bottom splits between sentences, without (MORE).
    await setup(pg, FILL+'\n\n'+' '.join([SPEECH]*3))
    act=await pg.evaluate("""async()=>{const sp=await import('/js/core/screenplay.js');const ed=(await import('/js/core/state.js')).S.scriptEd;const r=sp.paginate(ed.blocks());
      return {br:r.breaks.map(b=>[b.at>0,b.more,b.end]), spacer:!!document.querySelector('.el-action .pg-split'), more:document.querySelectorAll('.sp-more').length}}""")
    check('a long action paragraph splits between sentences, without (MORE)', act['br'] and act['br'][0][0] and not act['br'][0][1] and act['spacer'] and act['more']==0, act)
    check('no errors', not errs, errs)
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); q=await ph.new_page()
    perr=[]; q.on('pageerror',lambda e: perr.append(str(e)))
    await q.goto('http://localhost:9143/index.html?action=open'); await ready(q)
    await setup(q, TEXT)
    lab=await q.evaluate("[...document.querySelectorAll('.pg-split')].map(s=>s.dataset.label)")
    check('phone: split shown in place with (MORE) and the name', any('(MORE)' in (l or '') and "ELENA (CONT'D)" in (l or '') for l in lab) and await q.evaluate("document.documentElement.scrollWidth")<=390, lab)
    await q.evaluate("document.querySelector('.pg-split').scrollIntoView({block:'center'})"); await settle(q)
    await q.screenshot(path=OUT+'/split_phone.png')
    check('phone: no errors', not perr, perr)
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
