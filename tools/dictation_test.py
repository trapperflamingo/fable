from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9112', APP)
FAKE = """
class FakeSR { constructor(){ window.__rec=this; this.started=0; } start(){ this.started++; } stop(){ this.stopped=true; this.onend&&this.onend(); } }
window.SpeechRecognition = FakeSR;
window.__say = (text, final=true) => { const r=window.__rec; const res=[{transcript:text}]; res.isFinal=final; r.onresult({resultIndex:0, results:[res]}); };
"""
results=[]
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ')+n+(f'  [{d}]' if d!='' else ''))
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1440,'height':900}); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.add_init_script(FAKE)
    await pg.goto('http://localhost:9112/index.html?action=open'); await ready(pg)
    shape = await pg.evaluate("""async()=>{const d=await import('/js/ui/dictation.js');const s=d.shapeDictation;
      return [s('hello there comma how are you question mark','',  'en-US'), s('and then new paragraph she left period','It rained.','en-US'),
              s('again','word','en-US'), s('period','end','en-US'), s('open quote run close quote he said','x ','en-US'), s('bonjour virgule','','fr-FR')]}""")
    check('spoken punctuation', shape[0]=='Hello there, how are you?', shape[0])
    check('new paragraph + sentence capital', shape[1]==' And then\n\nShe left.', repr(shape[1]))
    check('space before continuing word', shape[2]==' again', repr(shape[2]))
    check('no space before punctuation', shape[3]=='.', repr(shape[3]))
    check('quotes', shape[4]=='“Run” he said', repr(shape[4]))
    check('commands only in English', shape[5]=='Bonjour virgule', repr(shape[5]))
    check('button shown', await pg.evaluate("()=>!!document.getElementById('ed-dict')"))
    await pg.click('#ed-dict'); await settle(pg)
    check('first use explains privacy', 'sent to Google' in await pg.evaluate("()=>document.getElementById('modal-bg').innerText"))
    await pg.click('#dict-ok'); await settle(pg)
    await pg.evaluate("()=>{const t=document.getElementById('mirror-textarea');t.focus();t.setSelectionRange(t.value.length,t.value.length)}")
    w0 = await pg.evaluate("()=>document.getElementById('ed-stat-words').textContent")
    await pg.evaluate("()=>window.__say('the tide came in', false)"); await settle(pg)
    check('interim shown live', await pg.evaluate("()=>document.getElementById('dict-live').textContent")=='the tide came in')
    await pg.evaluate("()=>window.__say('the tide came in period')"); await settle(pg)
    tail = await pg.evaluate("()=>document.getElementById('mirror-textarea').value.slice(-30)")
    check('inserted at cursor', tail.endswith(' The tide came in.') or tail.endswith('\nThe tide came in.'), repr(tail))
    w1 = await pg.evaluate("()=>document.getElementById('ed-stat-words').textContent")
    check('word count updated', w0!=w1, f'{w0} -> {w1}')
    await pg.evaluate("()=>window.__rec.onend()"); await settle(pg)
    check('restarts after pause', await pg.evaluate("()=>window.__rec.started")>=2)
    await pg.screenshot(path=OUT+'/dict_bar.png')
    await pg.keyboard.press('Control+z'); await settle(pg)
    tail2 = await pg.evaluate("()=>document.getElementById('mirror-textarea').value.slice(-30)")
    check('browser undo removes it', 'tide came in' not in tail2, repr(tail2))
    await pg.click('[data-doc-id="scene-2"]'); await settle(pg)
    check('stops on document switch', await pg.evaluate("async()=>{const d=await import('/js/ui/dictation.js');return !d.Dictation.active && document.getElementById('dict-bar').classList.contains('hidden')}"))
    await pg.click('#ed-dict'); await settle(pg)
    check('no notice second time', await pg.evaluate("()=>document.getElementById('modal-bg').classList.contains('hidden')"))
    await pg.evaluate("()=>window.__rec.onerror({error:'not-allowed'})"); await settle(pg)
    check('blocked mic explained', 'Microphone access is blocked' in (await pg.evaluate("()=>document.querySelector('.toast')?.innerText")))
    # unsupported browser: no button
    p2=await b.new_page(); await p2.add_init_script("delete window.webkitSpeechRecognition; delete window.SpeechRecognition;")
    await p2.goto('http://localhost:9112/index.html?action=open'); await ready(p2)
    check('hidden where unsupported', not await p2.evaluate("()=>!!document.getElementById('ed-dict')"))
    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
