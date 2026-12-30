from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, json
from playwright.async_api import async_playwright
srv = serve('9150', APP)
URL = 'http://localhost:9150/index.html?action=open'
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{d}]' if d != '' else ''))
STATE = "(async()=>(await import('/js/core/state.js')).S.state)()"
# Size a finger can actually hit: the box plus any invisible ::after tap extension.
HITS = """()=>[...document.querySelectorAll('button,a[href],input,select,[role=button],[role=tab]')].filter(e=>{const r=e.getBoundingClientRect();return e.offsetParent&&r.width>0&&r.bottom>0&&r.top<innerHeight&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('.hidden')}).map(e=>{
  const r=e.getBoundingClientRect(), a=getComputedStyle(e,'::after');let w=r.width,h=r.height;
  if(a.content&&a.content!=='none'&&a.position==='absolute'){const t=parseFloat(a.top)||0,b=parseFloat(a.bottom)||0,l=parseFloat(a.left)||0,rr=parseFloat(a.right)||0;h=r.height-Math.min(0,t)-Math.min(0,b);w=r.width-Math.min(0,l)-Math.min(0,rr)}
  return [e.id||e.getAttribute('aria-label')||e.textContent.trim().slice(0,18)||e.className.split(' ')[0],Math.round(w),Math.round(h)]}).filter(x=>x[0]!=='mirror-textarea'&&(x[1]<44||x[2]<44))"""
# A sideways touch drag on an element, as a finger would.
DRAG = """async ({sel, dist}) => { const el = document.querySelector(sel); const r = el.getBoundingClientRect();
  const y = r.top + r.height / 2, x = r.left + r.width / 2;
  const ev = (t, cx) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch', clientX: cx, clientY: y, pointerId: 5 }));
  ev('pointerdown', x); let hint = '';
  for (let i = 1; i <= 8; i++) { ev('pointermove', x + dist * i / 8); await new Promise(r => setTimeout(r, 16)); hint = document.querySelector('.title-swipe-hint')?.textContent || hint; }
  ev('pointerup', x + dist); return hint; }"""
# Press and hold on a word: down, wait, up.
HOLD = """async ({word, ms}) => { let p, node, idx=-1;
  const w=document.createTreeWalker(document.querySelector('.rt-body'), NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { if ((idx=w.currentNode.data.indexOf(word))>=0 && w.currentNode.parentElement.closest('.rt-scene p')) { node=w.currentNode; p=node.parentElement.closest('p'); break; } }
  const range=document.createRange(); range.setStart(node, idx+1); range.setEnd(node, idx+2);
  p.scrollIntoView({block:'center'}); await new Promise(r=>setTimeout(r,50)); const r2=range.getBoundingClientRect();
  const ev=(t)=>p.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerType:'touch',clientX:r2.left+1,clientY:r2.top+r2.height/2,pointerId:9}));
  ev('pointerdown'); await new Promise(r=>setTimeout(r,ms)); ev('pointerup'); await new Promise(r=>setTimeout(r,60)); return !document.getElementById('modal-bg').classList.contains('hidden'); }"""

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)+' @ '+(e.stack or '')[:400]))
    await pg.goto(URL); await ready(pg)
    await pg.evaluate("()=>document.querySelectorAll('.toast-wrap').forEach(t=>t.remove())")
    ev = pg.evaluate

    # ---------- tap targets ----------
    small = await ev(HITS)
    check('editor: every control 44px to tap', small == [], small)
    await pg.screenshot(path=OUT+'/tp_editor.png')
    await ev("async()=>{const a=await import('/js/ui/actions.js');a.toggleBookPane()}"); await settle(pg)
    small = [x for x in await ev(HITS) if not x[0].startswith('Move ')]
    check('Book: every control 44px to tap', small == [], small)
    await ev("async()=>{const a=await import('/js/ui/actions.js');a.toggleBookPane()}"); await settle(pg)

    # ---------- title swipe ----------
    await pg.click('[data-doc-id="scene-1"]') if await ev("()=>!!document.querySelector('[data-doc-id=\"scene-1\"]')?.offsetParent") else None
    act = lambda: ev(f"async()=>(await {STATE}).meta.activeDocId")
    start = await act()
    hint = await ev(DRAG, {'sel': '.ed-title-row', 'dist': -120}); await settle(pg)
    check('swipe left: next scene', start == 'scene-1' and await act() == 'scene-2', [start, await act()])
    check('hint names the next scene', '2. Neon Ledger' in hint and '›' in hint, hint)
    await ev(DRAG, {'sel': '.ed-title-row', 'dist': 120}); await settle(pg)
    check('swipe right: previous scene', await act() == 'scene-1')
    hint = await ev(DRAG, {'sel': '.ed-title-row', 'dist': 120}); await settle(pg)
    check('first scene: nowhere to go, says so', await act() == 'scene-1' and 'No previous scene' in hint, hint)
    await ev(DRAG, {'sel': '.ed-title-row', 'dist': -40}); await settle(pg)
    check('short swipe stays', await act() == 'scene-1')
    await ev(DRAG, {'sel': '#mirror-textarea', 'dist': -150}); await settle(pg)
    check('swiping the text does nothing', await act() == 'scene-1')
    await pg.tap('#mirror-textarea'); await settle(pg)
    await ev("()=>{const r=document.querySelector('.ed-title-row');if(r){const b=r.getBoundingClientRect();const e=(t,x)=>r.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerType:'touch',clientX:x,clientY:b.top+10,pointerId:4}));e('pointerdown',300);for(let i=1;i<9;i++)e('pointermove',300-i*20);e('pointerup',140)}}")
    await settle(pg)
    check('no navigation while the keyboard is up', await act() == 'scene-1')
    await pg.tap('#ed-done'); await settle(pg)

    # ---------- Read Through ----------
    c0 = await ev(f"async()=>((await {STATE}).documents.find(d=>d.id==='scene-1').comments||[]).length")
    await ev("async()=>(await import('/js/ui/read-through.js')).openReadThrough()"); await settle(pg, saves=True)
    font = await ev("()=>{const p=document.querySelector('.rt-body p');const cs=getComputedStyle(p);return [cs.fontSize, document.querySelector('.rt-hold-hint').offsetParent!==null]}")
    check('larger text on phones, with the hint', font == ['19px', True], font)
    noted = await ev("()=>document.querySelectorAll('mark.rt-noted').length")
    check('existing comment marked', noted >= 1, noted)
    await pg.screenshot(path=OUT+'/tp_read.png')
    short = await ev(HOLD, {'word': 'wipers', 'ms': 150})
    check('a quick tap does nothing', short is False)
    opened = await ev(HOLD, {'word': 'wipers', 'ms': 600})
    check('press and hold opens a comment', opened)
    q = await ev("()=>[document.querySelector('.rt-quote').textContent, document.querySelector('mark.rt-picked')?.textContent]")
    check('quotes the whole sentence', q[0].startswith('“') and q[1] and q[1] in q[0] and q[1].endswith('.'), q)
    await pg.screenshot(path=OUT+'/tp_comment.png')
    await pg.fill('#rtc-note', 'Tighten this opening.')
    await pg.tap('#rtc-save'); await settle(pg)
    after = await ev(f"""async()=>{{const d=(await {STATE}).documents.find(d=>d.id==='scene-1');const c=d.comments[0];return [d.comments.length, c.note, c.quote, d.content.substr(c.at, c.quote.length)===c.quote]}}""")
    check('comment saved on the scene, pinned to its text', after[0] == c0 + 1 and after[1] == 'Tighten this opening.' and after[3], after)
    check('sentence now marked', await ev("()=>document.querySelectorAll('mark.rt-noted').length") == noted + 1)
    # a sentence with a [[wiki-link]] in it still pins to the scene's text
    linked = await ev(f"""async()=>{{const r=await import('/js/ui/rt-comment.js');const d=(await {STATE}).documents.find(x=>/\\[\\[/.test(x.content||''));
       const m=d.content.match(/[^.\\n]*\\[\\[[^\\]]+\\]\\][^.\\n]*\\./);const shown=m[0].replace(/\\[\\[|\\]\\]/g,'').trim();const f=r.locateInContent(d.content,shown);return [f&&f.quote===m[0].trim(), shown]}}""")
    check('sentences with wiki-links still pin to the text', linked[0], linked[1][:60])
    await pg.keyboard.press('Escape'); await settle(pg)
    check('Escape leaves the reading view (no box open)', await ev("()=>!document.getElementById('read-through')"))
    # Escape with the comment box open closes only the box
    await ev("async()=>(await import('/js/ui/read-through.js')).openReadThrough()"); await settle(pg)
    await ev(HOLD, {'word': 'wipers', 'ms': 600})
    await pg.keyboard.press('Escape'); await settle(pg)
    check('Escape closes the comment box first', await ev("()=>!!document.getElementById('read-through') && document.getElementById('modal-bg').classList.contains('hidden')"))
    check('cancelled comment leaves no highlight', await ev("()=>!document.querySelector('mark.rt-picked')"))
    sent = await ev("async()=>{const r=await import('/js/ui/rt-comment.js');const t='He ran. She said “Stop!” Then quiet fell. End';return [r.sentenceAt(t,10),r.sentenceAt(t,30),r.sentenceAt(t,45)].map(x=>t.slice(x.start,x.end))}")
    check('sentence boundaries', sent == ['She said “Stop!”', 'Then quiet fell.', 'End'], sent)

    # ---------- desktop unchanged ----------
    dk = await b.new_page(viewport={'width': 1440, 'height': 900}); dk.on('pageerror', lambda e: errs.append(str(e)))
    await dk.goto(URL); await ready(dk)
    d = await dk.evaluate("()=>[getComputedStyle(document.querySelector('.linked-pill')).minHeight, document.querySelector('.ed-title-row').style.getPropertyValue('--swipe'), getComputedStyle(document.querySelector('.editor-statusbar')).height]")
    check('desktop sizes unchanged', d == ['24px', '', '30px'], d)
    await dk.evaluate("async()=>(await import('/js/ui/read-through.js')).openReadThrough()"); await settle(dk)
    check('desktop Read Through: no hint, Esc shown, text size as before', await dk.evaluate("()=>[document.querySelector('.rt-hold-hint').offsetParent===null, document.querySelector('.rt-esc').offsetParent!==null, getComputedStyle(document.querySelector('.rt-body p')).fontSize]") == [True, True, '17px'])

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
