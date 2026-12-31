"""Tampered and damaged project files: nothing in one can run as code, break a screen or lock the writer out."""
import asyncio
from harness import APP, CHROME, OUT, Checks, ready, serve, settle
from style_net import SIZES, STATES
from playwright.async_api import async_playwright
ok = Checks(); URL = 'http://localhost:9199/index.html?action=open'
# The open project with every value it can hold, numbers and yes/no settings included, replaced by a script.
EVIL = r"""async()=>{
 const X=`"'><img src=x onerror="window.__pwn=(window.__pwn||0)+1"><xx-probe>`;
 const {S}=await import('/js/core/state.js'),{sanitizeProject}=await import('/js/core/sanitize.js');
 const p=JSON.parse(JSON.stringify(S.state)); const m=p.meta;
 // fields the sample may lack
 m.statuses=[{name:'A',tone:'slate'}];m.labels=[{id:'lb1',name:'L',tone:'slate'}];m.customFields=[{id:'cf1',name:'F',type:'choice',scope:'manuscript',options:['a','b']}];
 m.inbox=[{id:'i1',text:'idea',createdAt:'2026-01-01'}];m.passes=[{id:'p1',name:'pass',createdAt:'2026-01-01'}];m.currentPass='p1';m.sessions=[{id:'s1',start:'2026-12-01T10:00:00Z',end:'2026-12-01T11:00:00Z',net:5,added:5,docs:['scene-1']}];
 m.wordGoal=m.wordGoal||1;m.scriptPage={title:'t',credit:'c',author:'a',source:'s',contact:'c',draft:'d',date:'x'};m.canvas={x:1,y:2,zoom:1};m.webView={x:1,y:1,z:1};m.library={sceneTemplates:[{id:'t1',name:'T',content:'c',synopsis:'s',craft:'novel',category:'manuscript',tags:['x']}],beatSheets:[{id:'b1',name:'B',desc:'d',craft:'novel',beats:[{name:'n',prompt:'p'}]}]};
 for(const d of p.documents){Object.assign(d,{label:'lb1',cf:{cf1:'v'},x:10,y:10,webX:5,webY:5,pos:{x:1,y:1},target:50,takeName:'Now',takes:[{id:'tk1',name:'Alt',content:'words',updatedAt:'2026-01-01'}],icon:'file',color:'#fff000',wordCount:5,collapsed:true,beatLabel:'b',form:'f',meter:'m',rhymeScheme:'r',songKey:'k',tempo:'t',timeSig:'4',storyDay:'d'});d.comments=(d.comments||[]).concat([{id:'cx'+d.id,quote:'q',note:'n',by:'b',createdAt:'2026-01-01',betaId:'z'}])}
 let kept=0,refused=0,cleaned=0;const paths=[];
 const walk=(o,k,path)=>{const v=o[k];if(v&&typeof v==='object'){for(const kk of Object.keys(v))walk(v,kk,path+'.'+kk);return}
  if(/^(id|.*Id|type|category|projectType|activeView|deleted|scriptFormat|key)$/.test(k)){ /* structure: test refusal only */
   const old=v;o[k]=X;const r=sanitizeProject(p);o[k]=old;r.ok?cleaned++:refused++;return}
  const old=v;o[k]=(k==='content')?String(v)+'\n\n'+X+' [['+X+']] *'+X+'*':X;paths.push(path)};
 walk({p},'p','p');
 const r=sanitizeProject(p); if(!r.ok) return {err:r.error};
 const count=o=>{if(typeof o==='string')return o.includes('xx-probe')?1:0;if(o&&typeof o==='object')return Object.values(o).reduce((a,b)=>a+count(b),0);return 0};
 const nums=[];const scan=(o,path)=>{for(const[k,v]of Object.entries(o||{})){if(v&&typeof v==='object')scan(v,path+'.'+k);else if(typeof v==='string'&&v.includes('xx-probe'))nums.push((path+'.'+k).replace(/\.\d+/g,'.#'))}};scan(r.project,'p');
 window.__evil=r.project;return {changed:paths.length,refused,cleaned,survive:count(r.project),fields:[...new Set(nums)]}}"""
# The browser rule would stop a script anyway, so what's counted is whether the text became part of the page.
SEEN = "()=>({ran:window.__pwn||0,made:[...document.querySelectorAll('xx-probe,img[src=x]')].map(e=>e.parentElement.tagName+'#'+e.parentElement.id+'.'+e.parentElement.className).slice(0,4)})"
IMPORT = "t=>{const d=new DataTransfer();d.items.add(new File([t],'x.fable'));const i=document.getElementById('file-import');i.files=d.files;i.dispatchEvent(new Event('change'))}"
TITLE = "import('/js/core/state.js').then(m=>m.S.state.meta.title)"
DAMAGE = r"""async()=>{
 const {S,haltSaving}=await import('/js/core/state.js'),{sanitizeProject}=await import('/js/core/sanitize.js'),{migrateProjectData}=await import('/js/core/project-factory.js'),{ManuscriptIndexer:I}=await import('/js/core/indexer.js'),{bootUI}=await import('/js/ui/boot.js'),W=await import('/js/ui/workspace.js');
 haltSaving();const base=JSON.stringify(S.state),odd=[null,0,-1,1e308,'',[],{},true,'2026-99-99',[null],{a:null}],bad=new Map();let tried=0,opened=0;
 const paths=[];const walk=(o,p)=>{if(o&&typeof o==='object')for(const k of Object.keys(o)){if(Array.isArray(o)&&+k>1)continue;paths.push([...p,k]);walk(o[k],[...p,k])}};walk(JSON.parse(base),[]);
 const note=(p,v,e)=>bad.set(e.message.slice(0,80),p.join('.')+' = '+JSON.stringify(v));
 for(const p of paths)for(const v of odd){tried++;const make=()=>{const o=JSON.parse(base);let t=o;p.slice(0,-1).forEach(k=>t=t[k]);t[p.at(-1)]=v;return o};
  let r;try{r=sanitizeProject(make())}catch(e){note(p,v,e);continue}
  const forms=[r.ok&&r.project];if(p[0]==='meta'&&p.length>1)forms.push(migrateProjectData(make())); // from a file, and already stored
  for(const f of forms){if(!f)continue;S.state=f;try{I.sig='';I.indexAll(f.documents);bootUI();for(const w of ['corkboard','outliner','plotgrid','timeline','web','analytics','editor']){f.meta.activeView=w;W.renderWorkspace()}opened++}catch(e){note(p,v,e)}}}
 return {tried,opened,bad:[...bad]}}"""
async def main():
    srv = serve(9199)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); gate = asyncio.Semaphore(4); hits = {}; kept = []
        async def one(size, name, js):
            async with gate:
                c = await b.new_context(**SIZES[size], blocked_ok=True); g = await c.new_page(); await g.goto(URL); await ready(g)
                r = await g.evaluate(EVIL); kept.append(r.get('survive', 0))
                await g.evaluate("async()=>{const P=await import('/js/features/projects.js');await P.createProject(window.__evil)}"); await settle(g)
                w = await g.evaluate(SEEN)
                try: await g.evaluate('async()=>{' + js + '}')
                except Exception as e: hits[f'{size}/{name}'] = str(e)[:120]
                await settle(g); w2 = await g.evaluate(SEEN)
                if w['ran'] or w['made'] or w2['ran'] or w2['made']: hits[f'{size}/{name}'] = (w, w2)
                await c.close()
        await asyncio.gather(*[one('desktop', n, j) for n, j in STATES], *[one('phone', n, j) for n, j in STATES if n in ('editor', 'web', 'corkboard', 'analytics', 'home')])
        ok('the tampered project really is full of scripts', min(kept) > 200, min(kept)); ok('none became part of any screen', not hits, dict(list(hits.items())[:5]))
        # The browser rule, in case a check is ever missed
        c = await b.new_context(blocked_ok=True); g = await c.new_page(); errors = []; blocked = []
        g.on('pageerror', lambda e: errors.append(str(e))); g.on('console', lambda m: blocked.append(m.text) if 'Content Security Policy' in m.text else None)
        await g.goto(URL); await ready(g); await settle(g); ok('the browser rule gets in the way of nothing at startup', not blocked and not errors, (blocked[:2], errors[:2]))
        await g.evaluate("()=>{const d=document.createElement('div');d.innerHTML='<img src=x onerror=\"window.__pwn=1\"><svg onload=\"window.__pwn=1\"></svg>';document.body.append(d);const s=document.createElement('script');s.textContent='window.__pwn=1';document.body.append(s)}")
        await g.wait_for_timeout(300); ok('injected code can’t run', not await g.evaluate('window.__pwn') and blocked, blocked[:1])
        # Damage, everywhere a project can have it
        r = await g.evaluate(DAMAGE); ok(f'{r["tried"]} damaged versions: every one is refused or opens and shows', not r['bad'] and r['opened'] > 1500, (r['opened'], r['bad'][:6])); await c.close()
        # Nothing can lock the writer out: a project that can't be shown at all
        c = await b.new_context(); g = await c.new_page(); await g.goto(URL); await ready(g); before = await g.evaluate(TITLE)
        for mut in ('p.meta.smartCollections=[null]', 'p.meta.edges=[null]', 'p.meta.plotlines=[5]', "p.meta.wordGoal='x'"):
            await g.evaluate(IMPORT, await g.evaluate("async()=>{const p=JSON.parse(JSON.stringify((await import('/js/core/state.js')).S.state));" + mut + ";p.meta.title='Mended';return JSON.stringify(p)}"))
            await g.wait_for_function("import('/js/core/state.js').then(m=>m.S.state.meta.title==='Mended')"); await settle(g, saves=True); await g.reload(); await ready(g); ok(f'{mut}: mended, and opens again', await g.evaluate(TITLE) == 'Mended')
            await g.evaluate("t=>import('/js/core/registry.js').then(async R=>{const P=await import('/js/features/projects.js');await P.openProject(R.Projects.list().find(p=>p.title===t).id)})", before); await settle(g, saves=True)
        n = await g.evaluate("import('/js/core/registry.js').then(m=>m.Projects.list().length)")
        BREAK = "import('/js/core/indexer.js').then(m=>{const I=m.ManuscriptIndexer,was=I.indexAll;I.indexAll=function(d){if(d.some(x=>x.title==='BROKEN'))throw new Error('can’t show');return was.call(this,d)}})"
        await g.evaluate(BREAK); await g.evaluate(IMPORT, await g.evaluate("async()=>{const p=JSON.parse(JSON.stringify((await import('/js/core/state.js')).S.state));p.documents[0].title='BROKEN';p.meta.title='Bad';return JSON.stringify(p)}"))
        await g.wait_for_function("[...document.querySelectorAll('.toast')].some(t=>/nothing was added/.test(t.innerText))"); await settle(g, saves=True)
        ok('one that can’t be shown isn’t added', await g.evaluate("import('/js/core/registry.js').then(m=>m.Projects.list().length)") == n); ok('and the open project is still open', await g.evaluate(TITLE) == before)
        await g.reload(); await ready(g); ok('also after a reload', await g.evaluate(TITLE) == before)
        # One already stored that can't be shown: Fable says so and offers the rest
        await g.route('**/js/core/indexer.js', lambda rt: rt.fulfill(content_type='text/javascript', body=open(APP + '/js/core/indexer.js', encoding='utf-8').read() + "\n;{const was=ManuscriptIndexer.indexAll;ManuscriptIndexer.indexAll=function(d){if(!window.__fine)throw new Error('can’t show');return was.call(this,d)}}"))
        await g.goto('http://localhost:9199/index.html'); await g.wait_for_selector('.startup-problem'); t = await g.inner_text('#home'); ok('a stored one that can’t be shown says so and offers others', 'damaged' in t and 'open something else' in t.lower() and 'Mended' in t, t[:300]); await g.screenshot(path=f'{OUT}/security_startup.png')
        async with g.expect_download() as d: await g.click('#sp-save')
        ok('and lets the writer save a copy', (await d.value).suggested_filename.endswith('.fable'), (await d.value).suggested_filename)
        await g.unroute('**/js/core/indexer.js'); await g.click('[data-sp]'); await g.wait_for_url('**/index.html*'); await ready(g); ok('another project opens from there', await g.evaluate(TITLE) == 'Mended')
        await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
