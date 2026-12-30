# Italics and bold in the Final Draft export, and back in through the import.
from harness import APP, CHROME, OUT, ready, serve
import asyncio,sys,subprocess,time,xml.etree.ElementTree as ET
from playwright.async_api import async_playwright
root=APP
srv=serve('9116', root)
R=[]
def check(n,ok,i=''): ok=bool(ok); R.append(ok); print(('PASS ' if ok else 'FAIL ')+n,'' if ok else i)
SCRIPT="""INT. MOTEL - NIGHT

Rain *hammers* the **neon** & [[Vance]] is ***gone***. Room 2 * 3 stays.

ELENA
(*very* quiet)
_Never_ call me that.

VANCE
Plain line."""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await (await b.new_context()).new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9116/index.html?action=open'); await ready(pg)
    await pg.evaluate("""async(t)=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject('screenplay');P.documents[1].content=t;await p.createProject(P);}""", SCRIPT)
    x=await pg.evaluate("import('/js/features/script-export.js').then(m=>m.buildFDX({title:'T',author:'A'}))")
    ps=[(q.get('Type'),[(t.get('Style'),t.text) for t in q.findall('Text')]) for q in ET.fromstring(x.encode()).find('Content').findall('Paragraph')]
    check('action: a styled piece for each stretch, no markers', ps[1]==('Action',[(None,'Rain '),('Italic','hammers'),(None,' the '),('Bold','neon'),(None,' & Vance is '),('Bold+Italic','gone'),(None,'. Room 2 * 3 stays.')]), ps[1])
    check('parenthetical and dialogue styled too', ps[3]==('Parenthetical',[(None,'('),('Italic','very'),(None,' quiet)')]) and ps[4]==('Dialogue',[('Italic','Never'),(None,' call me that.')]), ps)
    check('unstyled lines unchanged', ps[0]==('Scene Heading',[(None,'INT. MOTEL - NIGHT')]) and ps[6]==('Dialogue',[(None,'Plain line.')]), ps)
    read=lambda t: pg.evaluate("(t)=>import('/js/features/script-export.js').then(m=>m.readFDXFile(t).acts[0].blocks.map(b=>[b.t,b.x]))", t)
    bk=await read(x)
    check('reading it back restores the styling', bk[1][1]=='Rain *hammers* the **neon** & Vance is ***gone***. Room 2 * 3 stays.' and bk[3]==['paren','*very* quiet'] and bk[4][1]=='*Never* call me that.', bk)
    doc=lambda body: '<?xml version="1.0"?><FinalDraft DocumentType="Script"><Content>'+body+'</Content></FinalDraft>'
    bk=await read(doc('<Paragraph Type="Scene Heading"><Text Style="Bold+Underline">INT. BAR - DAY</Text></Paragraph><Paragraph Type="Action"><Text>He </Text><Text Style="Italic">runs </Text><Text Style="Italic">fast</Text><Text>.</Text></Paragraph><Paragraph Type="Character"><Text Style="Bold">ANA</Text></Paragraph><Paragraph Type="Parenthetical"><Text Style="Italic">(beat)</Text></Paragraph><Paragraph Type="Dialogue"><Text>un</Text><Text Style="Italic">be</Text><Text Style="Bold">liev</Text><Text>able</Text></Paragraph>'))
    check('files styled the way other apps do it', bk[0]==['scene','INT. BAR - DAY'] and bk[1][1]=='He *runs fast*.' and bk[2][1]=='ANA' and bk[3][1]=='*beat*', bk)
    check('awkward styling never loses words', bk[4][1].replace('*','')=='unbelievable', bk)
    r=await pg.evaluate("""async()=>{const m=await import('/js/core/inline-format.js');const W=['rain','the','neon ',' tide',' ','*','_x','2 * 3','.','a'];let bad=0,kept=0;
      for(let n=0;n<20000;n++){const runs=Array.from({length:1+Math.floor(Math.random()*5)},()=>({text:W[Math.floor(Math.random()*W.length)],i:Math.random()<.4,b:Math.random()<.4}));
        const plain=runs.map(r=>r.text).join(''),t=m.runsToMarkers(runs);const s=m.stripEmphasis(t).text; if(t===plain){kept++;continue} if(s!==plain)bad++;} return [bad,kept]}""")
    check('20,000 random mixes: no words lost', r[0]==0 and r[1]<20000, r)
    check('no page errors', not errs, errs)
    await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f"{sum(R)}/{len(R)} passed")
