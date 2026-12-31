"""Script figures are remembered scene by scene: they must match working everything out afresh. Also that the editor
leaves nothing behind.  python3 tools/script_speed_test.py"""
import asyncio
from harness import CHROME, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9177); ok=Checks()
SAME="""async()=>{const live=await import('/js/core/screenplay.js'),src=await (await fetch('/js/core/screenplay.js')).text();const base=location.origin+'/js/core/';let k=5;const r=()=>(k=(k*1103515245+12345)&0x7fffffff)/0x7fffffff,pick=a=>a[Math.floor(r()*a.length)];
const W='the rain (soft) came *down* on [[Elena Cruz]] and **nobody** said much. Really? Yes!'.split(' '),line=n=>Array.from({length:n},()=>pick(W)).join(' ');
const block=()=>pick([()=>'INT. '+line(2).toUpperCase()+' - DAY',()=>line(5+r()*90),()=>'ELENA\\n'+line(3+r()*80),()=>'MARCO\\n(quiet)\\n'+line(3+r()*40),()=>'CUT TO:'])();
const items=[];for(let i=0;i<14;i++)items.push({type:i%5===0?'folder':'scene',doc:{id:'d'+i,title:'T'+i,content:Array.from({length:8},block).join('\\n\\n')}});
let bad=[],n=0;for(let step=0;step<90;step++){const fmt=pick(['feature','tv60','short']);const what=r(),s=items.filter(x=>x.type==='scene');
 if(what<.6){const d=pick(s).doc,c=d.content,at=Math.floor(r()*c.length);d.content=what<.35?c.slice(0,at)+pick(['x',' ','\\n\\n','*','.'])+c.slice(at):c.slice(0,at)+c.slice(at+Math.floor(r()*40))}
 else if(what<.75)items.push(items.splice(Math.floor(r()*items.length),1)[0]);else if(what<.85&&s.length>4)items.splice(items.indexOf(pick(s)),1);else pick(s).doc.content+='\\n\\n'+block();
 const fresh=await import(URL.createObjectURL(new Blob([src.replace(/from '\\.\\//g,"from '"+base)+'\\n//'+step],{type:'text/javascript'})));
 const a=JSON.stringify(live.scriptTotals(items,false,fmt)),b=JSON.stringify(fresh.scriptTotals(items,false,fmt));n++;if(a!==b)bad.push(step)}
return [n,bad]}"""
BIG="""async()=>{const f=await import('/js/core/project-factory.js'),p=await import('/js/features/projects.js'),{newDoc}=await import('/js/core/documents.js');const P=f.createBlankProject('screenplay');P.documents=[];
for(let i=0;i<60;i++)P.documents.push(newDoc({id:'s'+i,title:'S'+i,order:i,content:Array.from({length:12},(_,j)=>'ELENA\\n'+'the rain fell on the harbor and she said nothing at all '.repeat(3+(i+j)%4)).join('\\n\\n')}));P.meta.activeDocId='s3';await p.createProject(P)}"""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); c=await b.new_context(bypass_csp=True, viewport={'width':1440,'height':900}); g=await c.new_page(); errs=[]; g.on('pageerror',lambda e:errs.append(str(e))); await g.goto('http://localhost:9177/index.html?action=open'); await ready(g)
    n,bad=await g.evaluate(SAME); ok('figures match a fresh count after every one of 90 edits',n==90 and not bad,bad)
    s=await c.new_cdp_session(g); await s.send('Performance.enable')
    async def left():
      for _ in range(3): await s.send('HeapProfiler.collectGarbage')
      m={x['name']:x['value'] for x in (await s.send('Performance.getMetrics'))['metrics']}; return int(m['Nodes']),int(m['JSEventListeners'])
    GO="async n=>{const a=await import('/js/ui/actions.js');for(let i=0;i<n;i++){a.setView('corkboard');await new Promise(r=>setTimeout(r,8));a.setView('editor');a.selectDoc(['scene-1','scene-2','scene-3'][i%3]);await new Promise(r=>setTimeout(r,8))}}"
    await g.evaluate(GO,6); await settle(g); x=await left(); await g.evaluate(GO,60); await settle(g); y=await left(); ok('60 trips to the editor leave nothing behind',y[0]-x[0]<400 and y[1]-x[1]<40,[x,y])
    await g.evaluate(BIG); await settle(g,saves=True)
    t=await g.evaluate("""async()=>{const {S,getManuscriptOutline}=await import('/js/core/state.js'),m=await import('/js/core/screenplay.js');const it=getManuscriptOutline(),d=it[3].doc;m.scriptTotals(it,false,'feature');const t=performance.now();for(let i=0;i<20;i++){d.content+='x';m.scriptTotals(it,false,'feature')}const warm=(performance.now()-t)/20;const u=performance.now();for(let i=0;i<5;i++){it.forEach(x=>{x.doc={...x.doc,content:x.doc.content+' '}});m.scriptTotals(it,false,'feature')}return [warm,(performance.now()-u)/5]}"""); print('     a keystroke',round(t[0],1),'ms; every scene changed',round(t[1],1),'ms'); ok('one changed scene costs far less than all of them',t[0]*3<t[1],t)
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
