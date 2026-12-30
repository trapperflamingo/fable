from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9131', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
ST="async()=>{const st=await import('/js/core/state.js');const S=st.S;return {passes:(S.state.meta.passes||[]).map(p=>p.name), cur:S.state.meta.currentPass, done:S.state.documents.filter(d=>d.passesDone&&d.passesDone.length).map(d=>[d.id,d.passesDone.length])}}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9131/index.html?action=open'); await ready(pg)
    check('no pass line until there is a pass', await pg.evaluate("document.getElementById('pass-line').classList.contains('hidden')"))
    await pg.click('#btn-studio'); await pg.click('#m-passes'); await settle(pg)
    sug=await pg.evaluate("[...document.querySelectorAll('[data-ps-sug]')].map(b=>b.dataset.psSug)")
    check('prose projects get prose ideas', 'Dialogue' in sug and 'Line breaks' not in sug, sug)
    await pg.click('[data-ps-sug="Dialogue"]'); await settle(pg)
    await pg.fill('#ps-name','Cut 10%'); await pg.keyboard.press('Enter'); await settle(pg)
    s1=await pg.evaluate(ST)
    check('passes added; the newest is current', s1['passes']==['Dialogue','Cut 10%'] and s1['cur'], s1)
    await pg.click('[data-ps-cur]:not([data-ps-cur=""])'); await settle(pg)  # make Dialogue current
    await pg.keyboard.press('Escape'); await settle(pg)
    foot=await pg.evaluate("[document.getElementById('pass-name').textContent, document.getElementById('pass-count').textContent, document.getElementById('pass-line').classList.contains('hidden')]")
    check('Book footer shows the current pass and progress', foot[0]=='Dialogue pass' and foot[1]=='0/3' and not foot[2], foot)
    check('editor status bar offers the pass', await pg.evaluate("document.getElementById('ed-pass')?.textContent.trim()")=='○ Dialogue')
    # Type, then tick from the status bar: text and caret survive.
    await pg.evaluate("()=>{const ta=document.getElementById('mirror-textarea');ta.focus();ta.setSelectionRange(10,10);}")
    await pg.click('#ed-pass'); await settle(pg)
    after=await pg.evaluate("[document.getElementById('ed-pass').textContent.trim(), document.getElementById('pass-count').textContent, !!document.querySelector('.book-row.active .book-pass'), document.getElementById('mirror-textarea').selectionStart]")
    check('ticking from the editor updates the button, Book tick and count', after[0]=='✓ Dialogue' and after[1]=='1/3' and after[2], after)
    check('ticking keeps the editor and cursor where they were', after[3]==10, after)
    # Inspector lists both passes.
    ins=await pg.evaluate("[...document.querySelectorAll('[data-pass]')].map(c=>[c.parentElement.textContent.trim(), c.checked])")
    check('Inspector lists every pass with its tick', len(ins)==2 and ins[0][1]==True and ins[1][1]==False, ins)
    await pg.click('[data-pass]:not(:checked)'); await settle(pg)
    s2=await pg.evaluate(ST)
    check('ticking in the Inspector saves', s2['done'] and s2['done'][0][1]==2, s2)
    # Outliner column.
    await pg.evaluate("import('/js/ui/actions.js').then(a=>a.setView('outliner'))"); await settle(pg, saves=True)
    col=await pg.evaluate("[document.querySelector('th.ol-pass')?.textContent, document.querySelectorAll('[data-pass-doc]').length, document.querySelectorAll('[data-pass-doc]:checked').length]")
    check('Outliner has a column for the current pass', col==['Dialogue',3,1], col)
    await pg.click('[data-pass-doc]:not(:checked) >> nth=0'); await settle(pg, saves=True)
    cnt=await pg.evaluate("document.getElementById('pass-count').textContent")
    check('ticking in the Outliner updates the Book', cnt=='2/3', cnt)
    # Delete with undo.
    await pg.click('#btn-studio'); await pg.click('#m-passes'); await settle(pg)
    await pg.click('[data-ps-del] >> nth=0'); await settle(pg)
    s3=await pg.evaluate(ST)
    check('deleting a pass removes its ticks', s3['passes']==['Cut 10%'] and all(n==1 for _,n in s3['done']), s3)
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    s4=await pg.evaluate(ST)
    check('undo brings the pass and its ticks back, current again', s4['passes']==['Dialogue','Cut 10%'] and sum(n for _,n in s4['done'])==s2['done'][0][1]+1 and s4['cur']==s2['cur'], (s4,s2))
    await pg.keyboard.press('Escape')
    # Sanitizer.
    r=await pg.evaluate("""async()=>{const sz=await import('/js/core/sanitize.js');
      const p={version:2,meta:{title:'x',settings:{},passes:[{id:'p1',name:'Dialogue'},{name:'bad'}],currentPass:'p9'},documents:[{id:'a',title:'A',content:'c',category:'manuscript',type:'scene',parentId:null,order:0,passesDone:['p1','p1',5,'bad id!']}],snapshots:[]};
      const o=sz.sanitizeProject(p); if(!o.ok) return o.error; const P=o.project; return [P.meta.passes.length, P.meta.currentPass, P.documents[0].passesDone]}""")
    check('saved projects keep good passes, drop broken ones', r==[1,None,['p1']], r)
    check('no errors', not errs, errs)
    await pg.screenshot(path=OUT+'/passes_desk.png')
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
