from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9100', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
CONTENT="async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.find(d=>d.id===st.S.state.meta.activeDocId).content}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9100/index.html?action=open'); await ready(pg)
    # New Project dialog: pick Screenplay, then AV.
    await pg.evaluate("import('/js/features/projects.js').then(m=>m.openNewProjectModal())"); await settle(pg)
    check('format choices hidden until Screenplay is picked', await pg.evaluate("document.getElementById('np-formats').classList.contains('hidden')"))
    await pg.click('[data-craft="screenplay"]'); await settle(pg)
    opts=await pg.evaluate("[...document.querySelectorAll('[name=np-format]')].map(r=>r.value)")
    check('all six formats offered', opts==['feature','tv60','tv30','short','vertical','av'], opts)
    await pg.check('[name=np-format][value=av]'); await pg.click('#craft-go'); await settle(pg, saves=True)
    m=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return [st.S.state.meta.projectType, st.S.state.meta.scriptFormat, !!document.getElementById('av-page'), [...document.querySelectorAll('.book-row')].some(r=>r.textContent.includes('Section 1'))]}")
    check('creates an AV script with the two-column editor', m==['screenplay','av',True,True], m)
    check('no element buttons in AV', await pg.evaluate("!document.querySelector('[data-el]')"))
    await pg.click('.av-v'); await pg.keyboard.type('Aerial of Miami at dusk. Neon flickers on.')
    await pg.keyboard.press('Tab'); await pg.keyboard.type('NARRATOR (V.O.): It was the summer of nineteen eighty-six, and the city never slept.')
    await pg.keyboard.press('Control+Enter'); await pg.keyboard.type('Title card, 3 sec')
    c=await pg.evaluate(CONTENT)
    check('rows saved as VIDEO/AUDIO text', c.startswith('VIDEO: Aerial of Miami at dusk. Neon flickers on.\nAUDIO: NARRATOR (V.O.): It was') and 'VIDEO: Title card, 3 sec' in c, c)
    times=await pg.evaluate("[...document.querySelectorAll('.av-row .av-time')].map(t=>t.textContent)")
    check('each row is timed (narration; written length)', times==['5 sec','3 sec'], times)
    await settle(pg, saves=True)
    st=await pg.inner_text('#ed-stat-words')
    check('status shows section and script runtime', 'This section 8 sec' in st and 'AV script' in st, st)
    tw=await pg.evaluate("document.querySelector('.book-row.active .book-wc')?.textContent")
    check('Book shows the section in seconds', tw=='8 sec', tw)
    # Remove the empty row with Backspace; undo restores.
    await pg.keyboard.press('Control+Enter'); await settle(pg)
    n1=await pg.evaluate("document.querySelectorAll('.av-row').length")
    await pg.keyboard.press('Backspace'); await settle(pg)
    n2=await pg.evaluate("document.querySelectorAll('.av-row').length")
    check('Backspace in an empty row removes it', n1==3 and n2==2, (n1,n2))
    await pg.click('.av-row >> nth=0 >> [data-av-del]'); await settle(pg)
    left=await pg.evaluate("[...document.querySelectorAll('.av-v')].map(t=>t.value)")
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg)
    back=await pg.evaluate("[...document.querySelectorAll('.av-v')].map(t=>t.value)")
    check('removing a row with text undoes', left==['Title card, 3 sec'] and back[0].startswith('Aerial'), (left,back))
    # Long AV content breaks across page sheets.
    await pg.evaluate("""async()=>{const st=await import('/js/core/state.js');const d=st.S.state.documents.find(x=>x.id===st.S.state.meta.activeDocId);
      d.content=Array.from({length:40},(_, i)=>`VIDEO: Shot ${i}: the camera drifts across the marina at night.\\nAUDIO: NARRATOR (V.O.): Line ${i} of the voice-over, a sentence or two long, telling the story.`).join('\\n\\n');st.markDoc(d.id);
      const w=await import('/js/ui/workspace.js');w.renderWorkspace();}""")
    await settle(pg, saves=True)
    lay=await pg.evaluate("""()=>{const inch=parseFloat(getComputedStyle(document.querySelector('.sp-wrap')).getPropertyValue('--in'));const sheet=11.4*inch;
      const rows=[...document.querySelectorAll('.av-row')];const inside=rows.every(r=>{const p=Math.floor(r.offsetTop/sheet);return r.offsetTop>=p*sheet+inch-2 && r.offsetTop+r.offsetHeight<=p*sheet+10*inch+2});
      return {pages:document.querySelectorAll('.sp-num').length+1, inside}}""")
    check('long AV script breaks onto pages, every row inside its page margins', lay['pages']>=3 and lay['inside'], lay)
    await pg.screenshot(path=OUT+'/av_desk.png')
    # Switch format back to a feature: screenplay editor, text kept.
    await pg.select_option('#sp-format','feature'); await settle(pg, saves=True)
    check('switching to Feature opens the page editor', await pg.evaluate("!!document.getElementById('script-page')"))
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg, saves=True)
    check('format change undoes', await pg.evaluate("!!document.getElementById('av-page')"))
    # Change Type from a novel: forget this script, so the sample opens.
    await pg.evaluate("import('/js/core/storage.js').then(async m=>{const d=await m.idb.databases();localStorage.clear();for(const x of d){m.closeDb(x.name);m.idb.deleteDatabase(x.name)}})"); await settle(pg)
    await pg.goto('http://localhost:9100/index.html?action=open'); await ready(pg)
    await pg.evaluate("import('/js/features/project-type.js').then(m=>m.changeProjectType('screenplay',{scriptFormat:'tv30'}))"); await settle(pg, saves=True)
    t=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return [st.S.state.meta.scriptFormat, !!document.getElementById('script-page'), document.querySelectorAll('#script-page .el-action').length]}")
    check('a novel changed to a half-hour script opens as pages, prose kept as action', t[0]=='tv30' and t[1] and t[2]>=3, t)
    await pg.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(pg, saves=True)
    t2=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return [st.S.state.meta.projectType, st.S.state.meta.scriptFormat===undefined, !!document.getElementById('mirror-textarea')]}")
    check('undo makes it a novel again', t2==['novel',True,True], t2)
    check('no errors', not errs, errs)
    ph=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); pp=await ph.new_page()
    await pp.goto('http://localhost:9100/index.html?action=open'); await ready(pp)
    await pp.evaluate("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject('screenplay',{scriptFormat:'av'});P.documents[1].content='VIDEO: Aerial of Miami.\\nAUDIO: NARRATOR (V.O.): It was 1986.\\n\\nVIDEO: Title card\\nAUDIO:';await p.createProject(P);}""")
    await settle(pp, saves=True)
    m2=await pp.evaluate("({compact:document.querySelector('.sp-wrap').classList.contains('sp-compact'), sw:document.documentElement.scrollWidth, rows:document.querySelectorAll('.av-row').length})")
    check('phone: AV rows stack and fit', m2['compact'] and m2['sw']<=390 and m2['rows']==2, m2)
    await pp.screenshot(path=OUT+'/av_phone.png')
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
