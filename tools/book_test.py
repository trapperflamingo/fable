"""The left pane is named after the kind of project, and settings saved under its old names still work.
python3 tools/book_test.py             old-style data made here
python3 tools/book_test.py /path/0.49  also moves up from a real older copy of the app"""
import asyncio,json,sys
from harness import CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
U='http://localhost:9174/index.html?action=open'; ok=Checks(); srv=serve(9174)
NAMES={'novel':('Book','the Book'),'poetry':('Poems','Poems'),'songwriting':('Songs','Songs'),'screenplay':('Script','the Script')}
WORK={'novel':('Manuscript','Manuscript'),'poetry':('Collection','Collection'),'songwriting':('Lyrics','Lyrics'),'screenplay':('Scenes','Script')}
# Every piece of text on the page that says manuscript, apart from the name of the publishing format.
SAYS="[...document.querySelectorAll('body *')].filter(e=>!e.closest('#home,script,style')).flatMap(e=>[e.title,e.getAttribute('aria-label'),e.getAttribute('placeholder'),e.matches('input:not([type=radio],[type=checkbox],[type=hidden])')?e.value:'',...[...e.childNodes].filter(t=>t.nodeType===3).map(t=>t.data)]).filter(t=>/manuscript/i.test((t||'').replace(/manuscript format/gi,'')))"
SECS="[...document.querySelectorAll('.book-sec > span')].map(s=>s.textContent)"
NEW="async t=>{const f=await import('/js/core/project-factory.js'),p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject(t))}"
# What each way of leaving Fable holds, as text.
OUTS="""async()=>{const {S,flushSaves}=await import('/js/core/state.js');await flushSaves();const P=await import('/js/core/prefs.js'),B=await import('/js/features/backup.js');const b=await B.buildBackupFile();
return {project:JSON.stringify(S.state),prefs:JSON.stringify(P.prefsForExport()),backup:b instanceof Blob?await b.text():typeof b==='string'?b:JSON.stringify(b.data??b.file??b)}}"""
STATE="""async()=>{const {S}=await import('/js/core/state.js'),P=await import('/js/core/prefs.js');const e=document.querySelector('#book-pane,#tome-pane');
return {hidden:e.classList.contains('hidden'),css:['--book-w','--tome-w'].map(v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim()).find(Boolean),w:P.prefs().layout.paneWidths,s:S.state.meta.settings,docs:S.state.documents.length,theme:S.state.meta.settings.theme}}"""
STORED="""async()=>{const {flushSaves,markMeta}=await import('/js/core/state.js');markMeta();await flushSaves();const P=await import('/js/core/prefs.js');P.savePrefs();const {FableDB}=await import('/js/core/db.js');const p=await FableDB.load();return JSON.stringify([p.meta.settings,JSON.parse(localStorage.getItem('fable_prefs_v1')).layout.paneWidths])}"""
old=lambda t:t.replace('showBook','showTome').replace('"paneWidths":{"book"','"paneWidths":{"tome"')
async def moved_up(g,tag,files,docs):
    s=await g.evaluate(STATE); ok(f'{tag}: the pane is still closed and 340px wide',s['hidden'] and s['css']=='340px' and s['w']=={'book':340,'inspector':300} and s['s']['showBook'] is False and 'showTome' not in s['s'],s)
    ok(f'{tag}: nothing else changed',s['docs']==docs and s['theme']=='sunset-drive',[s['docs'],s['theme']])
    t=await g.evaluate(STORED); ok(f'{tag}: it’s saved under the new names only','showBook' in t and '"book":340' in t and 'ome' not in t.replace('home',''),t)
    await g.click('#btn-toggle-book'); await settle(g,saves=True); await g.reload(); await ready(g); s=await g.evaluate(STATE); ok(f'{tag}: opening it is remembered',not s['hidden'] and s['s']['showBook'] is True); 
    w=await g.evaluate("document.querySelector('#book-pane').getBoundingClientRect().width"); ok(f'{tag}: 340px on screen',abs(w-340)<2,w)
    h=g.locator('.pane-resizer-book'); await h.focus(); await g.keyboard.press('ArrowRight'); await settle(g); await g.reload(); await ready(g); s=await g.evaluate(STATE); ok(f'{tag}: resizing it is remembered',s['w']['book']==356,s['w'])
    r=await g.evaluate("""async f=>{const Z=await import('/js/core/sanitize.js'),P=await import('/js/core/prefs.js'),B=await import('/js/features/backup.js');
      const a=Z.sanitizeProject(JSON.parse(f.project)),b=B.readBackupFile(f.backup),before=P.mergeImportedPrefs(JSON.parse(f.prefs),['layout']);
      const list=b.projects||b.items||[],bp=list.map(x=>(x.project||x.data||x).meta.settings.showBook);return {a:a.ok&&a.project.meta.settings.showBook,bp,bw:(b.prefs||b.settings)?.layout?.paneWidths,w:P.prefs().layout.paneWidths}}""",files)
    ok(f'{tag}: an older project file, backup and settings file come in right',r['a'] is False and False in r['bp'] and None not in r['bp'] and r['bw']=={'book':340,'inspector':300} and r['w']=={'book':340,'inspector':300},r)
SETUP="""async v=>{const {S,markMeta,flushSaves}=await import('/js/core/state.js'),P=await import('/js/core/prefs.js'),a=await import('/js/ui/actions.js');P.prefs().layout.paneWidths[v]=340;P.savePrefs();a.setTheme('sunset-drive');
  if(v==='tome')delete S.state.meta.settings.showBook; // the sample is written in the new form
  (a.toggleBookPane||a.toggleTomePane)();markMeta();await flushSaves()}"""
async def main():
  global srv
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def page(**k):
      c=await b.new_context(**k); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e))); await g.goto(U); await ready(g); return g
    for size,vw in (('desktop',{'width':1440,'height':900}),('phone',{'width':390,'height':844})):
      g=await page(sample=False,viewport=vw)
      for t,(pane,the) in NAMES.items():
        await g.evaluate(NEW,t); await settle(g,saves=True)
        if size=='phone': await g.click('#btn-toggle-book'); await settle(g)
        got=await g.evaluate("[document.querySelector('#pane-name').textContent,document.querySelector('#btn-toggle-book').title,document.querySelector('#btn-toggle-book').getAttribute('aria-label'),document.querySelector('.pane-resizer-book').getAttribute('aria-label')]")
        ok(f'{size}, {t}: the pane is “{pane}”',got==[pane,f'Toggle {pane}',f'Toggle {pane}',f'Resize {the}'],got); await g.screenshot(path=f'{OUT}/pane_{size}_{t}.png')
        sec,work=WORK[t]; ok(f'{size}, {t}: its first section is “{sec}”',(await g.evaluate(SECS))[0]==sec); title=await g.input_value('#proj-title-input'); ok(f'{size}, {t}: a new one is “Untitled {work}”',title==f'Untitled {work}',title)
        if size=='phone': await g.evaluate("import('/js/ui/actions.js').then(a=>a.closeDrawers())"); await settle(g)
        await g.evaluate("import('/js/ui/tour.js').then(m=>m.startTour())"); await settle(g)
        if size=='phone': await g.get_by_role('button',name='Next').click(); await settle(g)
        x=await g.inner_text('body'); ok(f'{size}, {t}: so is the tour',f'Your {pane}' in x and (t=='novel' or 'the Book' not in x)); await g.keyboard.press('Escape'); await settle(g)
        for tab,want in (('layout',pane),('sections',f'Where notes live in {the}.')):
          await g.evaluate("t=>import('/js/ui/customize-panel.js').then(m=>m.openCustomize(t))",tab); await settle(g); ok(f'{size}, {t}: Customize, {tab}',want in await g.inner_text('body')); await g.keyboard.press('Escape'); await settle(g)
        if t!='novel':
          said=set()
          for v in ('editor','corkboard','outliner','plotgrid','timeline','web','analytics'): await g.evaluate("v=>import('/js/ui/actions.js').then(a=>a.setView(v))",v); await settle(g); said|=set(await g.evaluate(SAYS))
          for tab in ('statuses','fields','sections','text','lenses','goals','templates','export','layout','backup'): await g.evaluate("t=>import('/js/ui/customize-panel.js').then(m=>m.openCustomize(t))",tab); await settle(g); said|=set(await g.evaluate(SAYS)); await g.keyboard.press('Escape'); await settle(g)
          for call in ("compile.js').then(m=>m.openCompileModal","read-through.js').then(m=>m.openReadThrough","passes.js').then(m=>m.openPasses","command-palette.js').then(m=>m.openCommandPalette"):
            try: await g.evaluate(f"import('/js/ui/{call}())")
            except Exception as e: ok(f'{call} opens',False,str(e)[:200])
            await settle(g); said|=set(await g.evaluate(SAYS)); await g.keyboard.press('Escape'); await settle(g)
          ok(f'{size}, {t}: nothing on screen says manuscript',not said,said)
      if size=='desktop':
        TYPE="async t=>{(await import('/js/features/project-type.js')).changeProjectType(t,{})}"; T=lambda:g.input_value('#proj-title-input')
        await g.evaluate(NEW,'novel'); await settle(g,saves=True); await g.evaluate(TYPE,'songwriting'); await settle(g,saves=True); ok('changing type renames an unnamed project and its section',await T()=='Untitled Lyrics' and (await g.evaluate(SECS))[0]=='Lyrics',await T())
        await g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); await settle(g,saves=True); ok('and Undo puts both back',await T()=='Untitled Manuscript' and (await g.evaluate(SECS))[0]=='Manuscript',await T())
        await g.fill('#proj-title-input','Harbour Lights'); await g.evaluate(TYPE,'poetry'); await settle(g,saves=True); ok('a name the writer gave is kept',await T()=='Harbour Lights')
        # Projects with their own sections have the old heading saved in them.
        await g.evaluate("async()=>{const {S,markMeta,flushSaves}=await import('/js/core/state.js');S.state.meta.sections=[{key:'manuscript',label:'Manuscript',item:'Scene',icon:'file',presence:false},{key:'characters',label:'Voices',item:'Voice',icon:'person',presence:true}];markMeta();await flushSaves()}"); await g.reload(); await ready(g); s=await g.evaluate(SECS); ok('a project with sections of its own follows too',s[:2]==['Collection','Voices'],s)
        await g.evaluate("""async()=>{const {S}=await import('/js/core/state.js');const {relabelForCraft}=await import('/js/ui/actions.js');S.state.meta.projectType='poetry';relabelForCraft()}"""); ok('changing a project’s type renames it',await g.inner_text('#pane-name')=='POEMS' or await g.text_content('#pane-name')=='Poems')
        await g.evaluate("import('/js/ui/command-palette.js').then(m=>(m.openCommandPalette||m.openPalette||Object.values(m).find(f=>typeof f==='function'))())"); await settle(g); await g.keyboard.type('Toggle Poems'); await settle(g); ok('and the command palette','Toggle Poems' in await g.inner_text('body'))
      await g.context.close()
    # Data in the old form
    g=await page(); await g.evaluate(SETUP,'book'); f=await g.evaluate(OUTS); docs=(await g.evaluate(STATE))['docs']; files={k:old(v) for k,v in f.items()}; assert all('ome"' in v for v in files.values())
    await g.evaluate("""async()=>{const {FableDB}=await import('/js/core/db.js'),{S,flushSaves,markMeta}=await import('/js/core/state.js');const s=S.state.meta.settings;s.showTome=s.showBook;delete s.showBook;markMeta();await flushSaves();localStorage.setItem('fable_prefs_v1',localStorage.getItem('fable_prefs_v1').replace('"book":','"tome":'))}""")
    await g.goto('about:blank'); await g.goto(U); await ready(g); await moved_up(g,'old data',files,docs); await g.context.close()
    # A real older copy, then this one at the same address
    if len(sys.argv)>1:
      srv.kill(); srv.wait(); srv=serve(9174,sys.argv[1]); g=await page(); await g.evaluate(SETUP,'tome'); files=await g.evaluate(OUTS); docs=(await g.evaluate(STATE))['docs']; assert 'showTome' in files['project'] and '"tome":340' in files['prefs']
      await g.goto('about:blank'); srv.kill(); srv.wait(); srv=serve(9174); s=await g.context.new_cdp_session(g); await s.send('Network.clearBrowserCache'); await g.goto(U); await ready(g); await moved_up(g,'moved up from the older app',files,docs); await g.context.close()
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
