"""Word files from screenplays and AV scripts, read back with python-docx.  python3 tools/script_word_test.py"""
import asyncio,re,shutil,subprocess
import docx
from harness import CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9172); ok=Checks()
LONG=' '.join(['A long speech that keeps going for a while so it has to run on.']*6)
SCRIPT="""INT. CORAL PALMS - NIGHT

Rain on *glass*. [[Elena Cruz]] waits & **listens** <close>.

ELENA
(*very* quiet)
You're late.

She turns.

ELENA
I said nine.

CUT TO:

EXT. MARINA - DAY

"""+'\n\n'.join(f'ELENA\n{LONG}\n\nVANCE\nNumber {i}. {LONG}' for i in range(12))
AV="""VIDEO: Aerial of [[Miami]] at dusk
  Neon flickers
AUDIO: NARRATOR: It was the summer & the city never slept.

VIDEO: Title card, 3 sec
AUDIO: """
MAKE="""async([type,fmt,text])=>{const f=await import('/js/core/project-factory.js'),p=await import('/js/features/projects.js');const P=f.createBlankProject(type,fmt);P.meta.scriptFormat=fmt;P.meta.title='Night: Tide';P.meta.author='A. Writer';
const d=P.documents.filter(d=>d.category==='manuscript'&&d.type!=='folder');d[0].content=text;await p.createProject(P)}"""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    for name,vw in (('desktop',{'width':1440,'height':900}),('phone',{'width':390,'height':844})):
      c=await b.new_context(viewport=vw,accept_downloads=True); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto('http://localhost:9172/index.html?action=open'); await ready(g)
      async def export(tag,**opts):
        await g.evaluate("import('/js/ui/compile.js').then(m=>m.openCompileModal())"); await settle(g)
        for k,v in opts.items():
          if isinstance(v,bool): await g.set_checked('#sx-'+k,v)
          else: await g.fill('#sx-'+k,v)
        await g.screenshot(path=f'{OUT}/word_dialog_{name}_{tag}.png')
        async with g.expect_download() as d: await g.click('[data-sx=docx]')
        d=await d.value; f=f'{OUT}/word_{name}_{tag}.docx'; await d.save_as(f); await g.keyboard.press('Escape'); await settle(g); return d.suggested_filename,docx.Document(f),f
      await g.evaluate(MAKE,['screenplay','feature',SCRIPT]); await settle(g,saves=True)
      fn,D,f=await export('script',draft='Second draft',contact='Agent Smith\nagent@example.com',tp=True,sn=True)
      ok(f'{name}: saved as a .docx',fn=='Night Tide.docx',fn)
      P=[(q.style.name,q.text) for q in D.paragraphs]; tp=[t for s,t in P if s=='Title Page']; body=[(s,t) for s,t in P if s!='Title Page']
      ok(f'{name}: title page',tp==['NIGHT: TIDE','written by','A. Writer','Agent Smith','agent@example.com\tSecond draft'],tp)
      ok(f'{name}: each element has its style',body[:10]==[('Scene Heading','1\tINT. CORAL PALMS - NIGHT\t1'),('Action','Rain on glass. Elena Cruz waits & listens <close>.'),('Character','ELENA'),('Parenthetical','(very quiet)'),('Dialogue',"You're late."),('Action','She turns.'),('Character',"ELENA (CONT'D)"),('Dialogue','I said nine.'),('Transition','CUT TO:'),('Scene Heading','2\tEXT. MARINA - DAY\t2')],body[:10])
      A=next(q for q in D.paragraphs if q.text.startswith('Rain')); ok(f'{name}: italics and bold are real',[r.text for r in A.runs if r.italic]==['glass'] and [r.text for r in A.runs if r.bold]==['listens'],[(r.text,r.italic,r.bold) for r in A.runs])
      ok(f'{name}: the whole script is there',sum(s=='Dialogue' for s,_ in body)==26 and body[-1][1].startswith('Number 11.'),len(body))
      S=D.styles; ok(f'{name}: standard widths',[round(S[n].paragraph_format.left_indent.inches,2) for n in ('Action','Character','Parenthetical','Dialogue')]==[0,2.2,1.6,1.0] and abs(6-1-S['Dialogue'].paragraph_format.right_indent.inches-3.5)<.02 and S['Character'].paragraph_format.keep_with_next)
      z=D.sections; ok(f'{name}: Letter, two sections, numbered after the first page',len(z)==2 and [x.page_width.inches for x in z]==[8.5,8.5] and z[1].different_first_page_header_footer and 'PAGE' in z[1].header._element.xml)
      if name=='desktop':
        want=await g.evaluate("import('/js/ui/script-stats.js').then(s=>Math.ceil(s.scriptTotalsNow().pages-0.001))")
        if shutil.which('soffice'):
          subprocess.run(['soffice','--headless','--convert-to','pdf','--outdir',OUT,f],capture_output=True,timeout=120); n=int(re.search(r'Pages:\s+(\d+)',subprocess.run(['pdfinfo',f[:-4]+'pdf'],capture_output=True,text=True).stdout)[1])-1
          ok('its page count is within one of the editor’s',abs(n-want)<=1,(n,want)); print('     pages: Word layout',n,'editor',want)
      _,D,_=await export('plain',tp=False,sn=False); ok(f'{name}: title page and numbers can be left off',len(D.sections)==1 and D.paragraphs[0].text=='INT. CORAL PALMS - NIGHT',D.paragraphs[0].text)
      await g.evaluate(MAKE,['screenplay','tv60',SCRIPT]); await settle(g,saves=True); _,D,_=await export('tv',tp=False); ok(f'{name}: TV acts are headed',D.paragraphs[0].style.name=='Act Heading',D.paragraphs[0].text)
      await g.evaluate(MAKE,['screenplay','av',AV]); await settle(g,saves=True); fn,D,f=await export('av'); T=D.tables
      cells=[[x.text for x in r.cells] for r in T[0].rows]
      ok(f'{name}: AV: video, audio and time side by side',len(T)==1 and cells[0]==['VIDEO','AUDIO','TIME'] and cells[1][:2]==['Aerial of Miami at dusk\nNeon flickers','NARRATOR: It was the summer & the city never slept.'] and cells[2][:2]==['Title card, 3 sec',''] and all(r[2] for r in cells),cells)
      ok(f'{name}: AV: titled, timed, headings repeat',D.paragraphs[0].text=='Night: Tide' and 'A. Writer · runs about' in D.paragraphs[1].text and 'tblHeader' in T[0].rows[0]._tr.xml,D.paragraphs[1].text)
      await g.evaluate(MAKE,['screenplay','feature','']); await settle(g,saves=True); _,D,_=await export('empty',tp=False); ok(f'{name}: an empty script still makes a valid file',len(D.paragraphs)==1)
      await c.close()
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
