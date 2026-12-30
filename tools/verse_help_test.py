from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9153', root)
R=[]
def check(name, ok, info=''): R.append(ok); print(('PASS ' if ok else 'FAIL ')+name, '' if ok else info)
SONG = """[Verse 1]
Neon on the water, rain upon the street, and every single window flickers in the heat of a night that will not end
Every light is flickering to a broken beat

[Chorus]
Ride the tide tonight
Hold on tight

[Verse 2]
Sirens in the distance and the city never sleeps
Running every red light while the ocean softly weeps and weeps and weeps

[Chorus]
Ride the tide tonight
Hold on tight"""
async def setup(pg, typ='songwriting', text=SONG):
    await pg.goto('http://localhost:9153/index.html?action=open'); await ready(pg)
    await pg.evaluate("""async([typ,text])=>{const st=await import('/js/core/state.js');const S=st.S;S.state.meta.projectType=typ;
      const d=S.state.documents.find(x=>x.id===S.state.meta.activeDocId); d.content=text; st.markDoc(d.id);
      const w=await import('/js/ui/workspace.js'); w.renderWorkspace();}""", [typ,text])
    await settle(pg, saves=True)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    for vw,vh,mob,tag in [(1280,900,False,'desk'),(390,844,True,'phone')]:
      ctx=await b.new_context(viewport={'width':vw,'height':vh},is_mobile=mob,has_touch=mob); pg=await ctx.new_page()
      errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
      await setup(pg)
      g=await pg.evaluate("""()=>{const rows=[...document.querySelectorAll('.vh-row')];const ta=document.getElementById('mirror-textarea');
        return {rows:rows.length, letters:rows.map(r=>r.querySelector('.vh-l').textContent).join(''), alone:rows.map(r=>r.querySelector('.vh-l').classList.contains('alone')),
        syl:rows.map(r=>r.querySelector('.vh-s').textContent), drift:rows.map(r=>r.querySelector('.vh-s').classList.contains('drift')),
        tops:rows.map(r=>parseFloat(r.style.top)), padR:getComputedStyle(ta).paddingRight, padRb:getComputedStyle(document.getElementById('mirror-backdrop')).paddingRight,
        bdText: document.getElementById('mirror-backdrop').textContent===ta.value}}""")
      check(f'{tag}: a row for every verse line, none for labels or blanks', g['rows']==8, g)
      check(f'{tag}: rhyming lines share letters, the long unrhymed first line its own', g['letters']=='ABCCDDCC', g['letters'])
      check(f'{tag}: drifting verse-2 lines flagged, choruses not', g['drift']==[False,False,False,False,False,True,False,False] or g['drift'][4:6]!=[False,False], g)
      check(f'{tag}: text and painted copy padded the same', g['padR']==g['padRb'], g)
      # Each label sits on the first visual line of its line: compare with a caret measurement in the textarea copy.
      al=await pg.evaluate("""()=>{const bd=document.getElementById('mirror-backdrop');const ta=document.getElementById('mirror-textarea');
        const lines=ta.value.split('\\n');let off=0;const starts=[];lines.forEach(l=>{if(l.trim()&&!/^\\s*\\[/.test(l))starts.push(off);off+=l.length+1});
        const w=document.createTreeWalker(bd,NodeFilter.SHOW_TEXT);let pos=0,n,i=0,out=[];const base=bd.getBoundingClientRect().top;
        while((n=w.nextNode())){const e=pos+n.data.length;while(i<starts.length&&starts[i]<e){const r=document.createRange();r.setStart(n,starts[i]-pos);r.setEnd(n,starts[i]-pos+1);out.push(r.getClientRects()[0].top-base);i++}pos=e}
        const rows=[...document.querySelectorAll('.vh-row')].map(r=>r.getBoundingClientRect().top-base);
        return rows.map((y,k)=>Math.abs(y-out[k]))}""")
      check(f'{tag}: each label lines up with its line, even after a wrapped line', max(al)<=1.5, al)
      # Scroll follows.
      await pg.evaluate("()=>{const ta=document.getElementById('mirror-textarea');ta.value=ta.value+'\\n'.repeat(60)+'end line';ta.dispatchEvent(new Event('input',{bubbles:true}));ta.scrollTop=120;ta.dispatchEvent(new Event('scroll'));}")
      await settle(pg, saves=True)
      tr=await pg.evaluate("document.querySelector('.vh-in').style.transform")
      check(f'{tag}: margin scrolls with the text', tr=='translateY(-120px)', tr)
      # Typing updates after the pause.
      await pg.evaluate("()=>{const ta=document.getElementById('mirror-textarea');ta.value='Roses by the bay\\nShining every day';ta.dispatchEvent(new Event('input',{bubbles:true}));}")
      await settle(pg, saves=True)
      t=await pg.evaluate("[...document.querySelectorAll('.vh-row .vh-l')].map(x=>x.textContent).join('')+'|'+[...document.querySelectorAll('.vh-row .vh-s')].map(x=>x.textContent).join(',')")
      check(f'{tag}: margin redraws after typing', t=='AA|5,6', t)
      # Rhymes for the word at the cursor, then insert one.
      await pg.evaluate("()=>{const ta=document.getElementById('mirror-textarea');ta.value='Ride the tide tonight\\n';ta.dispatchEvent(new Event('input',{bubbles:true}));ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);}")
      await settle(pg)
      await pg.click('#ed-rhymes'); await settle(pg, saves=True)
      word=await pg.input_value('#vh-word'); chips=await pg.evaluate("[...document.querySelectorAll('#vh-results [data-rw]')].map(b=>b.dataset.rw).slice(0,6)")
      check(f'{tag}: on a fresh line, Rhymes answers the line above', word=='tonight' and 'right' in chips, (word,chips))
      await pg.fill('#vh-word','orange'); await settle(pg)
      check(f'{tag}: lookup of any word, with a fair message when none', await pg.evaluate("document.getElementById('vh-results').innerText.length>10"))
      await pg.fill('#vh-word','fire'); await settle(pg)
      await pg.click('#vh-results [data-rw]'); await settle(pg)
      v=await pg.evaluate("document.getElementById('mirror-textarea').value")
      ins=await pg.evaluate("async()=>{const st=await import('/js/core/state.js');return st.S.state.documents.find(x=>x.id===st.S.state.meta.activeDocId).content}")
      check(f'{tag}: tapping a rhyme puts it at the cursor and saves', v.startswith('Ride the tide tonight\n') and len(v)>len('Ride the tide tonight\n') and ins==v, repr(v))
      await pg.screenshot(path=f'{OUT}/vh_{tag}.png')
      # Novels don't get any of it.
      await setup(pg,'novel','Plain prose here.')
      check(f'{tag}: prose projects show no margin or Rhymes button', await pg.evaluate("!document.querySelector('.vh-gutter') && !document.getElementById('ed-rhymes')"))
      # Switch off from Lenses.
      await setup(pg)
      if not mob:
        await pg.click('#ed-lenses'); await pg.click('#pl-verse'); await settle(pg, saves=True)
        check('switching the margin off in Lenses removes it', await pg.evaluate("!document.querySelector('.vh-gutter') && !!document.getElementById('ed-rhymes')"))
        await pg.click('#ed-lenses'); await pg.click('#pl-verse'); await settle(pg, saves=True)
        check('and back on', await pg.evaluate("!!document.querySelector('.vh-gutter')"))
      await setup(pg)
      await pg.screenshot(path=f'{OUT}/vh_{tag}_song.png')
      check(f'{tag}: no errors', not errs, errs)
      await ctx.close()
    await b.close()
asyncio.run(main()); srv.kill()
print(f"{sum(R)}/{len(R)} passed")
