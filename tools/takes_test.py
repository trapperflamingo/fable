from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9149', root)
R=[]
def check(name, ok, info=''): R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
DOC="async()=>{const st=await import('/js/core/state.js');const d=st.S.state.documents.find(x=>x.id===st.S.state.meta.activeDocId);return {content:d.content,name:d.takeName||null,takes:(d.takes||[]).map(t=>[t.name,t.content.slice(0,20)]), log: JSON.stringify(st.S.state.writingLog||st.S.state.meta.writingLog||{})}}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9149/index.html?action=open'); await ready(pg)
    d0=await pg.evaluate(DOC); orig=d0['content']
    check('scene shows a Takes button', await pg.is_visible('#ed-takes'))
    await pg.click('#ed-takes'); await settle(pg)
    check('takes sheet explains itself with one take', 'Start another take' in await pg.inner_text('#tk-list'))
    await pg.click('#tk-new'); await settle(pg)
    d1=await pg.evaluate(DOC)
    check('new take copies the text and keeps Take 1', d1['content']==orig and d1['name']=='Take 2' and d1['takes']==[['Take 1',orig[:20]]], d1)
    await pg.keyboard.press('Escape'); await settle(pg)
    lab=await pg.inner_text('#ed-takes')
    check('button shows the current take and count', 'Take 2' in lab and '2' in lab, lab)
    check('Book marks the scene', await pg.evaluate("!!document.querySelector('.book-row.active .book-takes')"))
    # Rewrite take 2 by typing.
    await pg.evaluate("()=>{const ta=document.getElementById('mirror-textarea');ta.value='A completely different opening, told from Vance.';ta.dispatchEvent(new Event('input',{bubbles:true}));}")
    await settle(pg)
    log_before=(await pg.evaluate(DOC))['log']
    # Switch back to take 1.
    await pg.click('#ed-takes'); await settle(pg)
    await pg.click('[data-tk-switch]'); await settle(pg)
    d2=await pg.evaluate(DOC); ta=await pg.evaluate("document.getElementById('mirror-textarea').value")
    check('switching puts Take 1 back in the editor, Take 2 kept', d2['content']==orig and ta==orig and d2['name']=='Take 1' and d2['takes'][0][0]=='Take 2' and d2['takes'][0][1].startswith('A completely'), d2)
    check('switching is not counted as words written', d2['log']==log_before, (log_before,d2['log']))
    # Compile/word count see only current take.
    wc=await pg.evaluate("async()=>{const ix=await import('/js/core/indexer.js');const st=await import('/js/core/state.js');return ix.ManuscriptIndexer.get(st.S.state.meta.activeDocId).wordCount}")
    check('word count follows the current take', wc==len(orig.split()), (wc,len(orig.split())))
    # Undo the switch.
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    d3=await pg.evaluate(DOC)
    check('undo reverses a switch', d3['name']=='Take 2' and d3['content'].startswith('A completely'), d3)
    # Compare a take with the current one.
    await pg.click('#ed-takes'); await settle(pg)
    await pg.click('[data-tk-cmp]'); await settle(pg, saves=True)
    opts=await pg.evaluate("[...document.querySelectorAll('#cmp-older option')].map(o=>o.textContent)")
    check('Compare lists takes beside snapshots', any(o=='Take: Take 1' for o in opts) and any(o.startswith('Now: Take 2') for o in opts), opts)
    sel=await pg.evaluate("document.getElementById('cmp-older').value")
    check('Compare opens on the chosen take', sel.startswith('take:'), sel)
    # Put back a paragraph from take 1 into take 2.
    n=await pg.evaluate("document.querySelectorAll('.cmp-put').length")
    if n:
      await pg.click('.cmp-put >> nth=0'); await settle(pg)
    d4=await pg.evaluate(DOC)
    check('Put back brings a paragraph from another take', n>0 and d4['content']!=d3['content'] and d4['name']=='Take 2', (n,d4['content'][:80]))
    await pg.keyboard.press('Escape'); await settle(pg)
    # Rename, blank take, keep only current.
    await pg.click('#ed-takes'); await settle(pg)
    await pg.click('[data-tk-rename="current"]'); await pg.fill('.tk-name','Vance opening'); await pg.keyboard.press('Enter'); await settle(pg)
    await pg.click('#tk-blank'); await settle(pg)
    d5=await pg.evaluate(DOC)
    check('rename and a blank take', d5['content']=='' and [t[0] for t in d5['takes']]==['Take 1','Vance opening'] and d5['name']=='Take 3', d5)
    await pg.click('#tk-keep'); await settle(pg)
    d6=await pg.evaluate(DOC)
    check('Keep this one deletes the others', d6['takes']==[] and d6['content']=='', d6)
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    d7=await pg.evaluate(DOC)
    check('and undo brings them all back', len(d7['takes'])==2, d7)
    # Sanitizer keeps good takes and drops junk.
    r=await pg.evaluate("""async()=>{const sz=await import('/js/core/sanitize.js');const fn=sz.sanitizeProject||sz.default||Object.values(sz).find(f=>typeof f==='function');
      const p={version:2,meta:{title:'x',settings:{}},documents:[{id:'a',title:'A',content:'c',category:'manuscript',type:'scene',parentId:null,order:0,takes:[{id:'t1',name:'T',content:'old'},{id:'t2'},{name:'x'}],takeName:'Now'},{id:'b',title:'B',content:'',category:'manuscript',type:'scene',parentId:null,order:1,takes:'junk',takeName:7}],snapshots:[]};
      const out=fn(p); if(!out.ok) return out.error; const P=out.project; return [P.documents[0].takes.length, P.documents[0].takeName, P.documents[1].takes===undefined, P.documents[1].takeName===undefined]}""")
    check('saved projects keep good takes and drop broken ones', r==[1,'Now',True,True], r)
    # Notes don't get takes.
    await pg.evaluate("async()=>{const st=await import('/js/core/state.js');const a=await import('/js/ui/actions.js');a.selectDoc(st.S.state.documents.find(d=>d.category==='characters').id)}"); await settle(pg, saves=True)
    check('character notes have no Takes button', not await pg.query_selector('#ed-takes'))
    check('no errors', not errs, errs)
    await pg.screenshot(path=OUT+'/takes.png')
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pp=await ph.new_page()
    await pp.goto('http://localhost:9149/index.html?action=open'); await ready(pp)
    box=await pp.evaluate("(()=>{const r=document.getElementById('ed-takes').getBoundingClientRect();return [r.width,r.height]})()")
    check('phone: takes button is a 44px icon', box[0]>=44 and box[1]>=44, box)
    await pp.tap('#ed-takes'); await settle(pp); await pp.tap('#tk-new'); await settle(pp)
    await pp.screenshot(path=OUT+'/takes_phone.png')
    sw=await pp.evaluate("document.documentElement.scrollWidth")
    check('phone: takes sheet fits', sw<=390, sw)
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
