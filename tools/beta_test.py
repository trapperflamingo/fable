from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time,json,os
from playwright.async_api import async_playwright
root=APP
srv=serve('9104', root)
R=[]
def check(name, ok, info=''): R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox','--allow-file-access-from-files'])
    ctx=await b.new_context(viewport={'width':1280,'height':900},accept_downloads=True); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9104/index.html?action=open'); await ready(pg)
    # Put italics and a tricky title in, so both travel through the copy.
    await pg.evaluate("""async()=>{const st=await import('/js/core/state.js');const S=st.S;
      const d=S.state.documents.find(x=>x.category==='manuscript'&&x.type!=='folder'&&x.content.includes('Elena stepped out'));
      d.content=d.content.replace('Elena stepped out without an umbrella.','*Elena stepped out* without an umbrella.'); st.markDoc(d.id);
      S.state.meta.title='Neon </script><b>Tide'; window.__d=d.id;}""")
    await pg.click('#btn-studio'); await pg.click('#m-beta'); await settle(pg)
    await pg.fill('#bt-msg','Thanks <for> reading!')
    async with pg.expect_download() as dl: await pg.click('#bt-make')
    d=await dl.value; path=OUT+'/copy.html'; await d.save_as(path)
    check('reader copy downloads with a safe name', d.suggested_filename.endswith('reader copy.html') and '<' not in d.suggested_filename, d.suggested_filename)
    docid=await pg.evaluate("window.__d")
    await pg.keyboard.press('Escape')
    # --- the reader's side
    rp=await ctx.new_page(); rerr=[]; rp.on('pageerror',lambda e: rerr.append(str(e)))
    await rp.goto('file://'+path); await settle(rp, saves=True)
    info=await rp.evaluate("""()=>({title:document.title, h1:document.querySelector('h1').textContent, msg:document.querySelector('.msg').textContent, b:!!document.querySelector('h1 b'), ems:document.querySelectorAll('#book em').length, scenes:document.querySelectorAll('.scene').length})""")
    check('copy shows title and message as text, not markup', info['h1']=='Neon </script><b>Tide' and not info['b'] and info['msg']=='Thanks <for> reading!', info)
    check('italics show as italics in the copy', info['ems']>=1, info)
    check('reader script runs', not rerr, rerr)
    # Select the italic sentence (starts inside <em>) and add a note.
    await rp.evaluate("""()=>{const p=[...document.querySelectorAll('#book p.t')].find(p=>p.textContent.includes('Elena stepped out without'));
      const t=p.textContent, s=t.indexOf('Elena stepped out'), e=t.indexOf('umbrella.')+9;
      const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);let pos=0,n,r=document.createRange(),ss=false;
      while((n=w.nextNode())){const a=pos,b=pos+n.data.length; if(!ss&&s>=a&&s<=b){r.setStart(n,s-a);ss=true} if(e>=a&&e<=b){r.setEnd(n,e-a);break} pos=b}
      const sel=getSelection();sel.removeAllRanges();sel.addRange(r);}""")
    await settle(rp, saves=True)
    check('Add note button appears beside a selection', await rp.is_visible('#add'))
    await rp.click('#add'); await rp.fill('#rn','Ana'); await rp.fill('#nt','Love this <b>line</b>'); await rp.click('#ns'); await settle(rp)
    # A whole-scene note.
    await rp.click('.scene:nth-of-type(1) [data-whole]'); await rp.fill('#nt','The opening drags a little.'); await rp.click('#ns')
    m=await rp.evaluate("()=>({marks:document.querySelectorAll('mark.n').length, count:document.getElementById('count').textContent, text:document.querySelector('mark.n')?.textContent})")
    check('the passage is highlighted and counted', m['marks']>=1 and m['count']=='2', m)
    await rp.reload(); await settle(rp, saves=True)
    m2=await rp.evaluate("()=>({marks:document.querySelectorAll('mark.n').length, count:document.getElementById('count').textContent})")
    check('notes and highlights survive closing and reopening', m2['count']=='2' and m2['marks']>=1, m2)
    await rp.click('#open-notes'); await settle(rp)
    check('notes list shows both notes, note text escaped', await rp.evaluate("document.querySelectorAll('.item').length===2 && !document.querySelector('.item b')"))
    async with rp.expect_download() as dl2: await rp.click('#ls')
    d2=await dl2.value; npath=OUT+'/notes.json'; await d2.save_as(npath)
    notes=json.load(open(npath))
    check('notes file is well formed', notes['format']=='fable-beta-notes' and notes['reader']=='Ana' and len(notes['notes'])==2, notes)
    check('notes file name names the reader', 'notes from Ana' in d2.suggested_filename, d2.suggested_filename)
    # --- back in the app
    async def imp():
      async with pg.expect_file_chooser() as fc: await pg.evaluate("import('/js/features/beta-copy.js').then(m=>m.pickNotesFile())")
      f=await fc.value; await f.set_files(npath); await settle(pg, saves=True)
    await imp()
    summary=await pg.evaluate("document.querySelector('.modal-body')?.innerText||''")
    check('import shows what it will add', '2 new notes' in summary, summary)
    await pg.click('#bt-apply'); await settle(pg)
    cs=await pg.evaluate(f"""async()=>{{const st=await import('/js/core/state.js');return st.S.state.documents.flatMap(d=>(d.comments||[]).filter(c=>c.by).map(c=>({{doc:d.id,title:d.title,quote:c.quote,at:c.at,by:c.by,note:c.note, slice: c.at!=null? d.content.slice(c.at, c.at+c.quote.length):null}})))}}""")
    pinned=[c for c in cs if c['doc']==docid and c['quote']!=c['title']]
    check('passage note pinned to the exact spot, italics marks included', len(pinned)==1 and pinned[0]['quote'].startswith('*Elena stepped out*') and pinned[0]['slice']==pinned[0]['quote'], pinned)
    whole=[c for c in cs if c['quote']==c['title']]
    check('scene note becomes a whole-scene comment', len(whole)==1 and whole[0]['note']=='The opening drags a little.', cs)
    check('reader name kept on comments', all(c['by']=='Ana' for c in cs) and len(cs)==2, cs)
    await imp()
    summary2=await pg.evaluate("document.querySelector('.modal-body')?.innerText||''")
    check('importing the same file again adds nothing', 'imported before' in summary2 and not await pg.query_selector('#bt-apply'), summary2)
    await pg.keyboard.press('Escape'); await settle(pg)
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    n=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.reduce((a,d)=>a+(d.comments||[]).filter(c=>c.by).length,0)}")
    check('undo takes the whole import back', n==0, n)
    # Bad files are refused politely.
    r=await pg.evaluate("import('/js/features/beta-copy.js').then(m=>[m.parseNotes('nope').error, m.parseNotes('{\"format\":\"x\"}').error, m.parseNotes(JSON.stringify({format:'fable-beta-notes',version:1,notes:[{id:1}]})).notes.length])")
    check('broken or foreign files are refused', bool(r[0]) and bool(r[1]) and r[2]==0, r)
    # Phone view of the copy.
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pp=await ph.new_page()
    await pp.goto('file://'+path); await settle(pp, saves=True)
    sw=await pp.evaluate("document.documentElement.scrollWidth")
    check('copy fits a phone screen', sw<=390, sw)
    await pp.screenshot(path=OUT+'/phone.png')
    await rp.screenshot(path=OUT+'/desk.png')
    check('no app errors', not errs, errs)
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
