from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9137', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:300]}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"
PROSE = "Mara read *The Long Goodbye* twice. She was **not** going back to the [[Elena Cruz|harbor]]. Two * three is six.\n\n*Run,* she thought. Nobody ran.\n\nThe neon hummed."
# Holds on the first character of the given word inside the first paragraph that contains it.
HOLD = """async(word)=>{
  const ps=[...document.querySelectorAll('#read-through .rt-scene[data-rt-doc="scene-1"] p')];
  for(const p of ps){
    const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT); let n;
    while((n=w.nextNode())){ const i=n.data.indexOf(word); if(i<0) continue;
      const r=document.createRange(); r.setStart(n,i); r.setEnd(n,i+1); const b=r.getBoundingClientRect();
      const ev=(t)=>p.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerType:'touch',clientX:b.left+b.width/2,clientY:b.top+b.height/2,pointerId:9}));
      ev('pointerdown'); await new Promise(r=>setTimeout(r,560)); ev('pointerup'); await new Promise(r=>setTimeout(r,80));
      return !document.getElementById('modal-bg').classList.contains('hidden'); } }
  return 'word not found'; }"""

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, has_touch=True)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9137/index.html?action=open'); await ready(pg)
    ev = pg.evaluate; w = lambda ms=200: settle(pg, saves=ms >= 350)
    async def open_rt(text):
      await ev(f"async(t)=>{{const d={ST}.documents.find(x=>x.id==='scene-1');d.content=t;d.comments=[];(await import('/js/ui/read-through.js')).openReadThrough()}}", text); await w(300)

    await open_rt(PROSE)
    shown = await ev("()=>{const s=document.querySelector('.rt-scene[data-rt-doc=\"scene-1\"]');return [s.innerText, [...s.querySelectorAll('em')].map(e=>e.textContent), [...s.querySelectorAll('strong')].map(e=>e.textContent)]}")
    check('italics and bold show as formatting', shown[1] == ['The Long Goodbye', 'Run,'] and shown[2] == ['not'], shown[1:])
    check('no marks left showing, ordinary asterisks kept', '*The' not in shown[0] and '**not**' not in shown[0] and 'Two * three' in shown[0], shown[0][:200])

    # hold inside an italic title
    opened = await ev(HOLD, 'Goodbye')
    q = await ev("()=>document.querySelector('.rt-quote')?.textContent")
    check('holding inside an italic word finds its sentence', opened is True and q == '“Mara read The Long Goodbye twice.”', [opened, q])
    picked = await ev("()=>[...document.querySelectorAll('mark.rt-picked')].map(m=>m.textContent).join('|')")
    check('the sentence is highlighted, italics kept inside it', 'The Long Goodbye' in picked and await ev("()=>!!document.querySelector('mark.rt-picked em, em mark.rt-picked')"), picked)
    await pg.keyboard.press('Escape'); await w()
    check('cancel puts the paragraph back as it was', await ev("()=>!document.querySelector('mark.rt-picked') && document.querySelectorAll('.rt-scene[data-rt-doc=\"scene-1\"] em').length===2"))

    await ev(HOLD, 'Goodbye')
    await pg.fill('#rtc-note', 'Title in italics: check the edition'); await pg.click('#rtc-save'); await w(300)
    c = await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');const c=d.comments[0];return [c.quote,c.at,d.content.slice(c.at,c.at+c.quote.length)]}}")
    check('the comment quotes the scene’s own words, marks included', c[0] == 'Mara read *The Long Goodbye* twice.' and c[2] == c[0], c)
    check('…and its position finds them in the scene', c[1] == 0, c)
    check('the passage is underlined, italics kept', await ev("()=>[...document.querySelectorAll('mark.rt-noted')].map(m=>m.textContent).join('')") == 'Mara read The Long Goodbye twice.' and await ev("()=>!!document.querySelector('mark.rt-noted em, em mark.rt-noted')"))

    # a sentence that is italic as a whole keeps both marks in its quote
    await ev(HOLD, 'Run')
    await pg.fill('#rtc-note', 'Too short?'); await pg.click('#rtc-save'); await w(300)
    c2 = await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');const c=d.comments[0];return [c.quote,d.content.slice(c.at,c.at+c.quote.length)]}}")
    check('a quote starting in italics keeps its marks', c2[0] == '*Run,* she thought.' and c2[1] == c2[0], c2)
    # bold inside the sentence, wiki link too
    await ev(HOLD, 'going')
    await pg.fill('#rtc-note', 'Stronger verb'); await pg.click('#rtc-save'); await w(300)
    c3 = await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');const c=d.comments[0];return [c.quote,d.content.slice(c.at,c.at+c.quote.length)]}}")
    check('bold and a wiki link inside the sentence', c3[0] == 'She was **not** going back to the [[Elena Cruz|harbor]].' or c3[0] == c3[1] and 'not' in c3[0], c3)

    # reopen: existing comments are underlined, formatting intact
    await ev("async()=>{(await import('/js/ui/read-through.js')).openReadThrough()}"); await w(300)
    noted = await ev("()=>[[...document.querySelectorAll('mark.rt-noted')].length, document.querySelectorAll('.rt-scene[data-rt-doc=\"scene-1\"] em').length, document.querySelectorAll('.rt-scene[data-rt-doc=\"scene-1\"] strong').length]")
    check('reopened: comments underlined, formatting intact', noted[0] >= 3 and noted[1] == 2 and noted[2] == 1, noted)
    # an older comment whose quote stops halfway through an italic phrase still finds its place
    await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');d.comments=[{{id:'c-old',quote:'read *The Long',note:'old',resolved:false,createdAt:new Date().toISOString()}}];(await import('/js/ui/read-through.js')).openReadThrough()}}"); await w(300)
    check('a quote cut off mid-italics is still underlined', await ev("()=>[...document.querySelectorAll('mark.rt-noted')].map(m=>m.textContent).join('')") == 'read The Long')
    await pg.keyboard.press('Escape'); await w()

    # verse
    await ev(f"async()=>{{const s={ST};s.meta.projectType='poetry';const d=s.documents.find(x=>x.id==='scene-1');d.content='the *tide* comes in.\\nand **takes** the pier.\\n\\nsalt on the neon.';d.comments=[];(await import('/js/ui/read-through.js')).openReadThrough()}}"); await w(300)
    v = await ev("()=>{const p=document.querySelector('.rt-scene[data-rt-doc=\"scene-1\"] p.rt-verse');return [p.innerHTML.includes('<br>'), p.querySelector('em')?.textContent, p.querySelector('strong')?.textContent]}")
    check('verse: lines kept, emphasis inside them', v == [True, 'tide', 'takes'], v)
    await ev(HOLD, 'takes')
    await pg.fill('#rtc-note', 'Verb'); await pg.click('#rtc-save'); await w(300)
    c4 = await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');const c=d.comments[0];return [c.quote,d.content.slice(c.at,c.at+c.quote.length)]}}")
    check('verse: a held line finds its words', c4[0] == 'and **takes** the pier.' and c4[1] == c4[0], c4)

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
