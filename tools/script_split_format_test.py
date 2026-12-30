# Links, italics and bold in speeches and action that split across two PDF pages.
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9142', root)
R=[]
def check(n,ok,i=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+n,'' if ok else i)
F='\n\n'.join(['A line of action that is short.']*24)
REST='And a third one arrives right after that. Then a fourth sentence for good measure here. A fifth closes it.'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1280,'height':900}); pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto(f'http://localhost:9142/index.html?action=open'); await ready(pg)
    async def pdf(tail, cls):
      await pg.evaluate("""async(t)=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject('screenplay');P.documents[1].content=t;await p.createProject(P);}""", F+'\n\n'+tail)
      await settle(pg, saves=True)
      html,total=await pg.evaluate("""async()=>{const m=await import('/js/features/script-export.js');const s=await import('/js/ui/script-stats.js');return [m.scriptPrintHtml({title:'T',author:'A',titlePage:false}),Math.ceil(s.scriptTotalsNow().pages-0.001)]}""")
      q=await ctx.new_page(); await q.set_content(html)
      r=await q.evaluate("""(cls)=>({parts:[...document.querySelectorAll('.pg')].map(g=>[...g.querySelectorAll('.sc-'+cls)].filter(e=>!e.textContent.startsWith('A line of action')).map(e=>({t:e.textContent,h:e.innerHTML,lines:Math.round(e.getBoundingClientRect().height/16)}))).flat(),
        pages:document.querySelectorAll('.pg').length, low:[...document.querySelectorAll('.pg')].some(g=>[...g.querySelectorAll('.sc')].some(e=>e.getBoundingClientRect().bottom-g.getBoundingClientRect().top>10*96+1))})""", cls)
      await q.close(); r['total']=total; return r
    def whole(r,want): ps=r['parts']; return len(ps)==2 and ps[0]['t']+ps[1]['t']==want and ps[0]['t'].rstrip()[-1] in '.!?' and r['pages']==r['total'] and not r['low']
    r=await pdf('ELENA\n[[Vance]] told [[Elena Cruz]] about the marina. She did not believe a word of what he said. '+REST,'dialogue')
    check('links: speech splits at a sentence, nothing lost', whole(r,'Vance told Elena Cruz about the marina. She did not believe a word of what he said. '+REST), r)
    r=await pdf('ELENA\nThis is the first sentence of a long speech. *Here is another sentence that keeps going on. '+REST+'*','dialogue')
    check('italics across the split: no asterisks, whole text kept', whole(r,'This is the first sentence of a long speech. Here is another sentence that keeps going on. '+REST), r)
    check('italics styled on both pages', all('<em>' in x['h'] for x in r['parts']) and not r['parts'][0]['h'].startswith('<em>'), r)
    r=await pdf('ELENA\n**First [[Vance]] sentence is the one in bold & it goes on.** *Then a slanted one follows it here.* '+REST,'dialogue')
    check('bold, italics and a link together', whole(r,'First Vance sentence is the one in bold & it goes on. Then a slanted one follows it here. '+REST) and '<strong>' in r['parts'][0]['h'], r)
    A='The [[Marina]] is dark and the boats knock together in the tide. _Nobody has been out here for a long time, not since the storm came through. '+' '.join([REST]*4)+'_'
    r=await pdf(A,'action')
    check('action with a link and italics splits cleanly', whole(r,A.replace('[[','').replace(']]','').replace('_','')) and all('<em>' in x['h'] for x in r['parts']), r)
    r=await pdf('ELENA\n(*very* [[Vance]])\nFine. 2 * 3 is six.','paren')
    check('parentheticals keep brackets and styling', r['parts'] and r['parts'][0]['h']=='(<em>very</em> Vance)', r)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f"{sum(R)}/{len(R)} passed")
