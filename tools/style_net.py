"""Proves a change to the stylesheet doesn't change the look: on each screen, puts the old styles and the new on the same
live page and compares every element, at rest and hovered, pressed, focused and disabled, in all three themes.
python3 tools/style_net.py old.css [new.css] [desktop phone …]"""
import asyncio,re,sys,time
from harness import APP, CHROME, ready, serve, settle
from playwright.async_api import async_playwright
SIZES={'desktop':dict(viewport={'width':1440,'height':900}),'narrow':dict(viewport={'width':1180,'height':800}),'tablet':dict(viewport={'width':820,'height':1180},has_touch=True,is_mobile=True),'window':dict(viewport={'width':780,'height':900}),
 'phone':dict(viewport={'width':390,'height':844},has_touch=True,is_mobile=True),'landscape':dict(viewport={'width':844,'height':390},has_touch=True,is_mobile=True),'small':dict(viewport={'width':600,'height':800})}
V="const a=await import('/js/ui/actions.js');"
def view(v): return V+f"a.setView('{v}')"
def cz(t): return f"(await import('/js/ui/customize-panel.js')).openCustomize('{t}')"
def mod(m,f,*a): return f"(await import('/js/{m}')).{f}({','.join(a)})"
def body(c): return f"document.body.classList.add('{c}')"
STATES=[('editor',view('editor')),*[(v,view(v)) for v in ('corkboard','outliner','plotgrid','timeline','web','analytics')],
 *[('analytics '+t,view('analytics')+f";document.querySelector('[data-an-tab={t}]').click()") for t in ('craft','continuity')],('trash',"document.querySelector('[data-open-trash]').click()"),
 *[('inspector '+t,view('editor')+f";document.querySelector('.insp-tab[data-insp={t}]').click();document.querySelector('#inspector-pane').classList.remove('hidden')") for t in ('details', 'notes', 'snapshots', 'insights')],
 ('drawer',"document.querySelector('#book-pane').classList.remove('hidden');document.querySelector('#drawer-scrim').classList.remove('hidden')"),('drawer editing',"document.querySelector('#book-pane').classList.remove('hidden');document.querySelector('#btn-book-edit').click()"),
 *[('body '+c,view('editor')+";"+body(c)) for c in ('zen-mode','kbd-writing','calm-on','has-picks')],
 *[(p,f"document.querySelector('{p}').classList.remove('hidden')") for p in ('#studio-pop','#project-pop','#sound-pop','#sprint-pop','#lenses-pop')],
 ('compile',mod('ui/compile.js','openCompileModal')),('projects',mod('features/projects.js','openProjectsModal')),('new project',mod('features/projects.js','openNewProjectModal')),('project type',mod('features/project-type.js','openProjectTypeModal')),('palette',mod('ui/command-palette.js','openCommandPalette')),
 ('inbox',mod('features/inbox.js','openInboxModal')),('quick note',mod('features/quick-capture.js','openQuickCapture')),('passes',mod('ui/passes.js','openPasses')),('read through',mod('ui/read-through.js','openReadThrough')),('tour',mod('ui/tour.js','startTour')),
 *[('customize '+t,cz(t)) for t in ('statuses','fields','sections','text','lenses','goals','templates','export','layout','backup')],
 ('home',mod('ui/home.js','goHome')),('notes',"const m=await import('/js/core/loose-notes.js');const n=m.saveNote(null,'One thing\\nand more');m.saveNote(null,'Another');(await import('/js/ui/notes-page.js')).openNotesPage({id:n.id})"),
 ('takes',V+"a.selectDoc('scene-1');a.setView('editor');document.querySelector('#ed-takes').click()"),('split',V+"const {S}=await import('/js/core/state.js');S.state.meta.settings.splitScreen=true;a.setView('editor')"),('preview',"const {S}=await import('/js/core/state.js');S.state.meta.settings.markdownPreview=true;"+view('editor')),
 ('picked',"const {S}=await import('/js/core/state.js');S.picked.add('scene-1');S.picked.add('scene-2');"+V+"a.refreshAll()"),('toast',mod('core/dom.js','toast',"'Hello'","'Undo'","()=>{}")),('shortcuts',mod('ui/shortcuts.js','openShortcutsModal')),('find',mod('ui/find-replace.js','openFindModal')),
 *[(t+(' '+f if f else ''),f"const F=await import('/js/core/project-factory.js'),P=await import('/js/features/projects.js');const p=F.createBlankProject('{t}',{{scriptFormat:'{f or 'feature'}'}});p.documents.find(d=>d.type==='scene').content={c!r};await P.createProject(p)") for t,f,c in (('poetry','','The sea\nis me\n\nand so on\nto the dawn'),('songwriting','','Hold the line\nall the time'),('screenplay','feature','INT. DOCK - NIGHT\n\nRain.\n\nELENA\n(quiet)\nYou came.\n\nCUT TO:'),('screenplay','av','VIDEO: Sea\nAUDIO: Waves'),('screenplay','tv60',''),('novel','',''))]]
COMPARE="""async([a,b])=>{
 const st=(id,t)=>{let e=document.getElementById(id);if(!e){e=document.createElement('style');e.id=id;document.head.appendChild(e)}e.textContent=t;return e};
 const link=[...document.querySelectorAll('link[rel=stylesheet]')].find(l=>/styles\\.css/.test(l.href));
 const names=new Set();const walk=rs=>{for(const r of rs){if(r.style)for(let i=0;i<r.style.length;i++)names.add(r.style[i]);if(r.cssRules)walk(r.cssRules)}};
 for(const t of [a,b])walk(st('net',t).sheet.cssRules);link.disabled=true;
 const props=[...names].filter(n=>!/^(transition|animation)/.test(n)),motion=[...names].filter(n=>/^(transition|animation)/.test(n));
 const els=[document.documentElement,...document.querySelectorAll('body,body *')].filter(e=>!/^(SCRIPT|STYLE|SYMBOL|PATH|OPTION|DEFS)$/i.test(e.tagName)&&!e.closest('svg svg,symbol'));
 const name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+[...e.classList].map(c=>'.'+c).join('');
 const read=ps=>{const o=[];for(const e of els)for(const q of [null,'::before','::after']){const c=getComputedStyle(e,q);if(q&&c.content==='none'){o.push('');continue}o.push(ps.map(p=>c.getPropertyValue(p)).join('\\u0001'))}return o};
 const out={};let checks=0;const theme=document.documentElement.dataset.theme;
 const cmp=(label,f)=>{st('net',f(a));let x=read(props);st('net',f(b));let y=read(props);checks+=els.length;
  x.forEach((v,i)=>{if(v===y[i])return;const e=els[Math.floor(i/3)],q=['','::before','::after'][i%3],p=v.split('\\u0001'),r=y[i].split('\\u0001');props.forEach((n,k)=>{if(p[k]!==r[k]){const key=label+' | '+name(e)+q+' | '+n+': '+p[k]+' -> '+r[k];out[key]=(out[key]||0)+1}})})};
 st('net',a);const m1=read(motion);st('net',b);const m2=read(motion);m1.forEach((v,i)=>{if(v!==m2[i])out['motion | '+name(els[Math.floor(i/3)])]=1});
 st('still','*,*::before,*::after{transition:none!important;animation:none!important}');
 const on=(t,...ps)=>ps.reduce((s,p)=>s.replace(new RegExp(':'+p+'(?![\\\\w-])','g'),':nth-child(n)'),t);
 cmp('rest',t=>t);cmp('hover',t=>on(t,'hover'));cmp('press',t=>on(t,'hover','active'));cmp('focus',t=>on(t,'focus','focus-visible','focus-within'));cmp('disabled',t=>on(t,'disabled'));
 for(const th of ['vice-night','sunset-drive','miami-daylight'])if(th!==theme){document.documentElement.dataset.theme=th;cmp(th,t=>t)}
 return [checks,out]}"""
async def main(old,new,sizes):
    bad={}; total=0; skipped=[]; port=9240; srv=serve(port); t0=time.time()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); gate=asyncio.Semaphore(4)
        async def one(size,name,js):
            nonlocal total
            async with gate:
                c=await b.new_context(**SIZES[size]); g=await c.new_page()
                try:
                    await g.goto(f'http://localhost:{port}/index.html?action=open'); await ready(g)
                    try: await g.evaluate('async()=>{'+js+'}')
                    except Exception as e: skipped.append((size,name,str(e).split('\n')[0][:110])); return
                    await settle(g); n,out=await g.evaluate(COMPARE,[old,new]); total+=n
                    for k,v in out.items(): bad.setdefault(k,[]).append(f'{size}/{name}')
                finally: await c.close()
        await asyncio.gather(*[one(s,n,j) for s in sizes for n,j in STATES]); await b.close()
    srv.kill()
    print(f'{len(sizes)*len(STATES)} screens, {total:,} looks compared in {time.time()-t0:.0f}s; {len(bad)} differences; {len(skipped)} screens couldn’t be opened')
    for s in skipped[:12]: print('  not opened',*s)
    for k,v in sorted(bad.items(),key=lambda x:-len(x[1]))[:int(60)]: print(f'  {len(v):4} {k[:230]}   e.g. {v[0]}')
    return not bad and not skipped
if __name__=='__main__':
    files=[a for a in sys.argv[1:] if a.endswith('.css')]; sizes=[a for a in sys.argv[1:] if a in SIZES] or list(SIZES)
    old=open(files[0],encoding='utf-8').read(); new=open(files[1] if len(files)>1 else str(APP)+'/css/styles.css',encoding='utf-8').read()
    sys.exit(0 if asyncio.run(main(old,new,sizes)) else 1)
