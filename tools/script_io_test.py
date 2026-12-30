from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time,json,re
from playwright.async_api import async_playwright
root=APP
srv=serve('9141', root)
R=[]
def check(name, ok, info=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
FOUNTAIN="""Title: Neon Tide
Credit: written by
Author: A. Writer
Draft date: 1 May 2026
Contact:
    agent@example.com

# ACT ONE

INT. CORAL PALMS MOTEL - NIGHT

Rain hammers the neon. *Something* moves.

ELENA
(breathless)
Vance! Open up.

VANCE (O.S.)
It's open.

/* a note to self */

EXT. BISCAYNE MARINA - CONTINUOUS

Boats knock together.

CUT TO:

# ACT TWO

INT. POLICE STATION - DAY

ELENA
We have him.
"""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900},accept_downloads=True); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9141/index.html?action=open'); await ready(pg)
    await pg.evaluate("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('screenplay',{scriptFormat:'tv60'}));}""")
    await settle(pg, saves=True)
    open(OUT+'/imp.fountain','w').write(FOUNTAIN)
    # Import from the export dialog.
    await pg.click('#btn-studio'); await pg.click('#btn-compile'); await settle(pg)
    check('Compile opens the script export dialog for scripts', await pg.is_visible('[data-sx=fdx]'))
    async with pg.expect_file_chooser() as fc: await pg.click('#sx-import')
    f=await fc.value; await f.set_files(OUT+'/imp.fountain'); await settle(pg, saves=True)
    tree=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return st.getManuscriptOutline().map(i=>[i.type[0],i.doc.title,i.depth])}")
    names=[t[1] for t in tree]
    check('Fountain import makes acts from # sections and scenes from headings', 'ACT ONE' in names and 'ACT TWO' in names and '1. Coral Palms Motel' in names and '2. Biscayne Marina' in names and '3. Police Station' in names, tree)
    meta=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return [st.S.state.meta.title, st.S.state.meta.author]}")
    check('title page fills in the project title and author', meta==['Neon Tide','A. Writer'], meta)
    c=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.find(d=>d.title==='1. Coral Palms Motel').content}")
    check('imported scene keeps its elements; notes dropped', 'ELENA\n(breathless)\nVance! Open up.' in c and 'note to self' not in c, c)
    # Export Fountain and FDX, then read both back.
    await pg.click('#btn-studio'); await pg.click('#btn-compile'); await settle(pg)
    await pg.fill('#sx-contact','agent@example.com')
    async with pg.expect_download() as d1: await pg.click('[data-sx=fountain]')
    fp=OUT+'/out.fountain'; await (await d1.value).save_as(fp); ftxt=open(fp).read()
    check('Fountain export has the title page and acts', ftxt.startswith('Title: Neon Tide') and '# ACT ONE' in ftxt and 'INT. CORAL PALMS MOTEL - NIGHT' in ftxt, ftxt[:200])
    async with pg.expect_download() as d2: await pg.click('[data-sx=fdx]')
    xp=OUT+'/out.fdx'; await (await d2.value).save_as(xp); x=open(xp).read()
    check('Final Draft export is well-formed with the right paragraph types', '<FinalDraft DocumentType="Script"' in x and '<Paragraph Type="Scene Heading"><Text>INT. CORAL PALMS MOTEL - NIGHT</Text>' in x and '<Paragraph Type="Parenthetical"><Text>(breathless)</Text>' in x and 'Type="New Act"' in x, x[:400])
    import xml.dom.minidom; ok=True
    try: xml.dom.minidom.parseString(x)
    except Exception as e: ok=str(e)
    check('the .fdx parses as XML', ok is True, ok)
    rt=await pg.evaluate("""async(x)=>{const m=await import('/js/features/script-export.js');const r=m.readFDXFile(x);return r.acts.map(a=>[a.title,a.blocks.length,a.blocks.slice(0,4).map(b=>b.t).join(',')])}""", x)
    check('and reads back into the same acts and elements', len(rt)==2 and rt[0][0]=='ACT ONE' and rt[0][2]=='scene,action,character,paren', rt)
    # PDF print view: same pages as the status bar.
    popup=None
    async with ctx.expect_page() as np: await pg.click('[data-sx=pdf]')
    popup=await np.value; await popup.wait_for_load_state(); await settle(popup)
    pinfo=await popup.evaluate("""()=>({pages:document.querySelectorAll('.pg').length, tp:!!document.querySelector('.tp'), title:document.querySelector('.tp-title')?.textContent, over:[...document.querySelectorAll('.pg')].filter(p=>p.scrollHeight>p.clientHeight+1).length, acts:[...document.querySelectorAll('.sc-act')].map(a=>a.textContent), nums:[...document.querySelectorAll('.num')].map(n=>n.textContent)})""")
    total=await pg.evaluate("async()=>{const s=await import('/js/ui/script-stats.js');const t=s.scriptTotalsNow();return Math.ceil(t.pages-0.001)}")
    check('PDF: title page plus the same page count as the status bar', pinfo['tp'] and pinfo['pages']==total+1 and pinfo['title']=='Neon Tide', (pinfo,total))
    check('PDF: TV acts start pages under their headings; nothing overflows', pinfo['acts']==['ACT ONE','ACT TWO'] and pinfo['over']==0 and pinfo['nums']==['2.'], pinfo)
    await popup.screenshot(path=OUT+'/pdf_view.png', full_page=False)
    await popup.close()
    await pg.keyboard.press('Escape')
    # Undo the import.
    await pg.evaluate("import('/js/core/undo.js').then(m=>{m.UndoStack.undo()})"); await settle(pg)
    # (the last undoable step is the import; scriptPage meta isn't undoable)
    n=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.filter(d=>/Coral Palms|Police/.test(d.title)).length}")
    check('one Undo removes the whole import', n==0, n)
    await pg.evaluate("import('/js/core/undo.js').then(m=>{m.UndoStack.redo()})"); await settle(pg)
    # Read Through.
    await pg.evaluate("import('/js/ui/read-through.js').then(m=>m.openReadThrough())"); await settle(pg, saves=True)
    rti=await pg.evaluate("({script:document.querySelectorAll('.rt-script').length, chars:[...document.querySelectorAll('.rt-script .sc-character')].map(e=>getComputedStyle(e).marginLeft), em:document.querySelectorAll('.rt-script em').length})")
    check('Read Through shows scripts in script form, italics included', rti['script']>=3 and rti['em']>=1 and rti['chars'][0]!='0px', rti)
    await pg.screenshot(path=OUT+'/rt_script.png')
    await pg.keyboard.press('Escape'); await settle(pg)
    # Beta copy.
    html=await pg.evaluate("import('/js/features/beta-copy.js').then(m=>m.buildReaderCopy('Hi'))")
    check('beta reader copy formats the script', 'class="script"' in html and 'sc-character' in html and 'class="t sc sc-dialogue' in html)
    check('no errors', not errs, errs)
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
