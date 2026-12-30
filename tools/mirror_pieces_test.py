from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9124', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:400]}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9124/index.html?action=open'); await ready(pg)
    await pg.evaluate("async()=>{(await import('/js/ui/actions.js')).selectDoc('scene-1')}"); await settle(pg)
    # Random edits through the real input path, checking after every frame.
    r = await pg.evaluate("""async()=>{
      const ta=document.getElementById('mirror-textarea'), bd=document.getElementById('mirror-backdrop');
      let seed=11; const rnd=(n)=>{seed=(seed*1103515245+12345)%2147483648; return Math.floor(seed/2147483648*n);};
      const pieces=['x','word ','\\n','\\n\\n','\\n\\n   ','\\t','  \\n','“Run,” she said. ','[TK date] ','Elena ',' '];
      let bad=null, partial=0;
      for(let i=0;i<400 && !bad;i++){
        const len=ta.value.length, at=rnd(len+1), kind=rnd(10);
        // mostly typing; some deleting, some pasting a few paragraphs
        if(kind<6){ ta.setSelectionRange(at,at); ta.setRangeText(pieces[rnd(pieces.length)],at,at,'end'); }
        else if(kind<8 && len>0){ const e=Math.min(len,at+1+rnd(30)); ta.setRangeText('',at,e,'end'); }
        else if(kind<9){ ta.setRangeText('\\n\\nA new paragraph.\\n\\nAnd another one.',at,at,'end'); }
        else { ta.setRangeText('',0,Math.min(len,rnd(5)),'end'); }
        const kidsBefore=bd.children.length;
        ta.dispatchEvent(new Event('input'));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const texts=bd._mirrorTexts;
        if(bd.textContent!==ta.value+'\\n') bad={i,why:'layer text differs',ta:ta.value.length,bd:bd.textContent.length};
        else if(texts.join('')!==ta.value) bad={i,why:'pieces do not join to the text'};
        else if([...bd.children].some((k,j)=>k.textContent!==texts[j]+(j===texts.length-1?'\\n':''))) bad={i,why:'a piece holds the wrong text'};
        else if(ta.scrollHeight!==bd.scrollHeight) bad={i,why:'heights differ',a:ta.scrollHeight,b:bd.scrollHeight};
        else if(i%10===0){
          // The same text as one flowing block, with a marker where each piece starts.
          const ref=bd.cloneNode(false); ref.id=''; ref.style.cssText='position:absolute;visibility:hidden;left:0;top:0;width:'+bd.clientWidth+'px;height:auto;overflow:visible';
          let pos=0; const marks=[];
          texts.forEach((t,j)=>{const m=document.createElement('span');ref.appendChild(m);marks.push(m);ref.appendChild(document.createTextNode(t+(j===texts.length-1?'\\n':'')));});
          bd.parentNode.appendChild(ref);
          const base=ref.getBoundingClientRect().top, bbase=bd.getBoundingClientRect().top-bd.scrollTop;
          // Positions relative to the first paragraph, so the marker's own offset within its
          // line cancels out.
          const k0=bd.children[0].getBoundingClientRect().top, m0=marks[0].getBoundingClientRect().top;
          const off=[...bd.children].map((k,j)=>[j,Math.round(k.getBoundingClientRect().top-k0), Math.round(marks[j].getBoundingClientRect().top-m0)]).find(([j,x,y])=>Math.abs(x-y)>1);
          ref.remove();
          if(off) bad={i,why:'a paragraph starts on a different line',off};
        }
      }
      await new Promise(r=>setTimeout(r,400));
      return {bad, pieces:bd.children.length, len:ta.value.length};
    }""")
    check('400 random edits: the layer matches the text after every one', r['bad'] is None, r)
    # after the pause, the full lens pass still repaints everything
    r2 = await pg.evaluate("""async()=>{const ta=document.getElementById('mirror-textarea'),bd=document.getElementById('mirror-backdrop');
      const first=bd.children[0];ta.setRangeText('y',ta.value.length,ta.value.length,'end');ta.dispatchEvent(new Event('input'));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const kept=bd.children[0]===first;
      await new Promise(r=>setTimeout(r,450));return [kept, bd.children[0]!==first, bd.textContent===ta.value+'\\n']}""")
    check('typing keeps untouched paragraphs, the pause repaints all', r2 == [True, True, True], r2)
    # lenses stay visible elsewhere while typing
    await pg.evaluate("async()=>{const s=(await import('/js/core/state.js')).S.state;s.meta.settings.lenses.adverbs=true;(await import('/js/ui/workspace.js')).renderWorkspace()}"); await settle(pg, saves=True)
    r3 = await pg.evaluate("""async()=>{const ta=document.getElementById('mirror-textarea'),bd=document.getElementById('mirror-backdrop');
      ta.value='She ran quickly. He spoke softly and slowly.\\n\\n'+ta.value;ta.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,450));
      const n0=bd.querySelectorAll('.hl-adverb').length; ta.setRangeText('z',ta.value.length,ta.value.length,'end');ta.dispatchEvent(new Event('input'));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); return [n0, bd.querySelectorAll('.hl-adverb').length]}""")
    check('lens highlights in other paragraphs stay while typing', r3[0] > 0 and r3[1] >= r3[0] - 2, r3)
    # focus mode and read-aloud still repaint fully
    r4 = await pg.evaluate("""async()=>{const s=(await import('/js/core/state.js')).S.state;s.meta.settings.focusMode='paragraph';(await import('/js/ui/workspace.js')).renderWorkspace();
      await new Promise(r=>setTimeout(r,300));const ta=document.getElementById('mirror-textarea'),bd=document.getElementById('mirror-backdrop');ta.focus();ta.setSelectionRange(10,10);
      ta.setRangeText('q',10,10,'end');ta.dispatchEvent(new Event('input'));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const dim=bd.querySelectorAll('.hl-dim').length; s.meta.settings.focusMode='off'; return [dim>0, bd.textContent===ta.value+'\\n']}""")
    check('focus mode still dims correctly', r4 == [True, True], r4)
    # a [TK] note with a blank line inside keeps its paragraphs in one piece
    r5 = await pg.evaluate("""async()=>{const p=await import('/js/core/prose.js');const c=p.buildMirrorChunks('One.\\n\\n[TK fix\\n\\nthis] two.\\n\\nThree.',0,{focusMode:'off',dialogueMode:'off',lenses:{}},false,null);return c.map(x=>x.text)}""")
    check('a highlight across a paragraph break keeps one piece', r5 == ['One.\n\n', '[TK fix\n\nthis] two.\n\n', 'Three.'], r5)
    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
