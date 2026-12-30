from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, json
from playwright.async_api import async_playwright
srv = serve('9106', APP)
BASE = 'http://localhost:9106/'
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{d}]' if d != '' else ''))
STATE = "(async()=>(await import('/js/core/state.js')).S.state)()"
# A sideways drag made of touch pointer events, as a finger would.
SWIPE = """async ({id, dist}) => {
  const row = document.querySelector(`.book-row[data-doc-id="${id}"]`); const r = row.getBoundingClientRect();
  const y = r.top + r.height / 2, x = r.left + r.width * 0.7;
  const ev = (type, cx) => row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: cx, clientY: y, pointerId: 7 }));
  ev('pointerdown', x);
  for (let i = 1; i <= 8; i++) { ev('pointermove', x - dist * i / 8); await new Promise(r => setTimeout(r, 16)); }
  const t = row.style.transform, armed = row.classList.contains('swipe-armed');
  ev('pointerup', x - dist); row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return [t, armed];
}"""

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    errs = []

    # ---------- home-screen shortcuts ----------
    pg = await b.new_page(viewport={'width': 1280, 'height': 860}); pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(BASE + 'index.html?action=idea'); await ready(pg)
    check('shortcut: New idea opens the quick note', await pg.evaluate("()=>!!document.getElementById('qc-in')"))
    check('address cleaned', await pg.evaluate("()=>location.search") == '')
    await pg.goto(BASE + 'index.html?action=write'); await ready(pg)
    w = await pg.evaluate("()=>{const t=document.getElementById('mirror-textarea');return [document.activeElement===t, t.selectionStart===t.value.length]}")
    check('shortcut: Continue writing focuses the end', w == [True, True], w)
    man = json.load(open(APP+'/manifest.webmanifest'))
    check('manifest shortcuts + share target', [s['url'] for s in man['shortcuts']] == ['./index.html?action=idea', './index.html?action=write', './index.html?action=note'] and man['share_target']['method'] == 'POST', man.get('share_target'))
    one = await pg.evaluate("""async()=>{const m=await import('/js/features/launch-actions.js');return [
      m.ideaFromShare({title:'Article',text:'Read this https://x.test/a',url:'https://x.test/a'}),
      m.ideaFromShare({title:'',text:'',url:'https://x.test/b'}), m.ideaFromShare({title:'Same',text:'Same thing',url:''})]}""")
    check('share text shaping', one == ['Article\nRead this https://x.test/a', 'https://x.test/b', 'Same thing'], one)

    # ---------- share target through the real service worker ----------
    ctx = await b.new_context(service_workers='allow', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    sp = await ctx.new_page(); sp.on('pageerror', lambda e: errs.append(str(e)))
    await sp.goto(BASE + 'index.html?action=open'); await ready(sp)
    await sp.evaluate("async()=>{await navigator.serviceWorker.ready}")
    await sp.reload(); await ready(sp)
    check('service worker controls the page', await sp.evaluate("()=>!!navigator.serviceWorker.controller"))
    ideas0 = await sp.evaluate(f"async()=>((await {STATE}).meta.inbox||[]).length")
    docs0 = await sp.evaluate(f"async()=>(await {STATE}).documents.length")
    final = await sp.evaluate("""async()=>{
      const c=document.createElement('canvas');c.width=900;c.height=600;const x=c.getContext('2d');x.fillStyle='#f06';x.fillRect(0,0,900,600);
      const png=await new Promise(r=>c.toBlob(r,'image/png'));
      const fd=new FormData();fd.append('title','Harbor photo');fd.append('text','Light on the water at Slip 14');fd.append('url','https://example.test/slip14');
      fd.append('images',new File([png],'slip14.png',{type:'image/png'}));
      fd.append('images',new File(['<svg onload=alert(1)>'],'x.svg',{type:'image/svg+xml'}));
      const r=await fetch('./share-target',{method:'POST',body:fd});return r.url}""")
    check('service worker hands off to Fable', 'index.html?action=shared&id=' in final, final)
    await sp.goto(final); await ready(sp)
    after = await sp.evaluate(f"""async()=>{{const s=await {STATE};const d=s.documents.at(-1);return {{ideas:(s.meta.inbox||[]).length, idea:(s.meta.inbox||[])[0]?.text, docs:s.documents.length, title:d.title, cat:d.category, imgs:(d.images||[]).map(i=>[i.w,i.h,i.src.slice(0,15)]), active:s.meta.activeDocId===d.id}}}}""")
    check('shared text becomes an idea', after['ideas'] == ideas0 + 1 and after['idea'] == 'Harbor photo\nLight on the water at Slip 14\nhttps://example.test/slip14', after['idea'])
    check('shared photo becomes a research note', after['docs'] == docs0 + 1 and after['cat'] == 'research' and after['title'] == 'Harbor photo' and after['active'], after)
    check('photo re-encoded, SVG dropped', after['imgs'] == [[900, 600, 'data:image/jpeg']], after['imgs'])
    left = await sp.evaluate("async()=>(await (await caches.open('fable-share')).keys()).length")
    check('share cleared after filing', left == 0, left)
    await sp.goto(final); await ready(sp)
    # The idea from the first visit is still there, and there's only one.
    again = await sp.evaluate(f"async()=>[((await {STATE}).meta.inbox||[]).length, [...document.querySelectorAll('.toast')].map(t=>t.innerText).join(' | ')]")
    check('opening the same share again adds nothing', again[0] == ideas0 + 1 and 'already been added' in again[1], again)

    # ---------- Book on touch ----------
    await sp.evaluate("async()=>{const a=await import('/js/ui/actions.js');a.toggleBookPane()}"); await settle(sp)
    hidden = await sp.evaluate("()=>{const v=s=>[...document.querySelectorAll(s)].some(e=>e.offsetParent&&getComputedStyle(e).display!=='none');return [v('#book-pane .touch-move-btn'),v('#book-pane [data-del-id]'),v('#btn-book-edit')]}")
    check('touch: arrows and ✕ hidden, Edit shown', hidden == [False, False, True], hidden)
    tw = await sp.evaluate("()=>document.querySelector('[data-title-for=\"scene-1\"]').getBoundingClientRect().width")
    await sp.tap('#btn-book-edit'); await settle(sp)
    shown = await sp.evaluate("()=>{const v=s=>[...document.querySelectorAll(s)].some(e=>e.offsetParent&&getComputedStyle(e).display!=='none');return [v('#book-pane .touch-move-btn'),v('#book-pane [data-del-id]'),document.getElementById('btn-book-edit').textContent]}")
    check('Edit shows them', shown == [True, True, 'Done'], shown)
    tw2 = await sp.evaluate("()=>document.querySelector('[data-title-for=\"scene-1\"]').getBoundingClientRect().width")
    check('titles wider outside Edit', tw > tw2 + 30, f'{tw:.0f} vs {tw2:.0f}')
    await sp.tap('#btn-book-edit'); await settle(sp)
    await sp.screenshot(path=OUT+'/book_touch.png')
    active0 = await sp.evaluate(f"async()=>(await {STATE}).meta.activeDocId")
    short = await sp.evaluate(SWIPE, {'id': 'scene-3', 'dist': 50})
    await settle(sp)
    s3 = await sp.evaluate(f"async()=>{{const s=await {STATE};return [s.documents.find(d=>d.id==='scene-3').deleted||false, s.meta.activeDocId]}}")
    check('short swipe springs back, nothing deleted or opened', s3 == [False, active0] and short[1] is False, (short, s3))
    long = await sp.evaluate(SWIPE, {'id': 'scene-3', 'dist': 140})
    await settle(sp)
    s3 = await sp.evaluate(f"async()=>(await {STATE}).documents.find(d=>d.id==='scene-3').deleted||false")
    check('long swipe moves it to Trash', s3 is True and long[1] is True, long)
    check('Undo offered', await sp.evaluate("()=>[...document.querySelectorAll('.toast')].some(t=>t.innerText.includes('to Trash')&&t.querySelector('button'))"))
    await sp.evaluate("()=>[...document.querySelectorAll('.toast')].find(t=>t.innerText.includes('to Trash')).querySelector('button').click()"); await settle(sp)
    check('Undo restores it', await sp.evaluate(f"async()=>!(await {STATE}).documents.find(d=>d.id==='scene-3').deleted"))
    vert = await sp.evaluate("""()=>{const row=document.querySelector('.book-row[data-doc-id="scene-2"]');const r=row.getBoundingClientRect();const y=r.top+10,x=r.left+100;
      const ev=(t,cx,cy)=>row.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerType:'touch',clientX:cx,clientY:cy,pointerId:8}));
      ev('pointerdown',x,y);ev('pointermove',x-8,y+40);ev('pointermove',x-30,y+80);const t=row.style.transform;ev('pointerup',x-30,y+80);return t}""")
    check('vertical drag is a scroll, not a swipe', vert == '', vert)

    # ---------- desktop unchanged ----------
    check('desktop: no Edit button', not await pg.evaluate("()=>{const e=document.getElementById('btn-book-edit');return !!e.offsetParent&&getComputedStyle(e).display!=='none'}"))
    await pg.keyboard.press('Escape')
    await pg.hover('.book-row[data-doc-id="scene-2"]'); await settle(pg)
    check('desktop: ✕ on hover as before', await pg.evaluate("()=>getComputedStyle(document.querySelector('.book-row[data-doc-id=\"scene-2\"] [data-del-id]')).opacity") == '1')

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
