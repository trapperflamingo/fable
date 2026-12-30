from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9107', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:300]}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"
OLD = "The rain came in sideways off the bay.\n\nMara counted the boats. There were nine.\n\nShe went home.\n\nThe phone rang twice.\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n\nThe end came quietly."
NEW = "The rain came in sideways off the bay.\n\nMara counted the yachts. There were eleven, all dark.\n\nA new paragraph about the neon.\n\nThe phone rang twice.\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n\nThe end came loudly."
PASTE = "() => { const ta=document.getElementById('mirror-textarea'); const dt=new DataTransfer(); dt.setData('text/plain', arguments[0]); }"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e) + ' ' + (e.stack or '')[:200]))
    await pg.goto('http://localhost:9107/index.html?action=open'); await ready(pg)
    ev = pg.evaluate
    w = lambda ms=250: settle(pg, saves=ms >= 350)
    async def set_text(t):
      await ev(f"async(t)=>{{const s={ST};const d=s.documents.find(x=>x.id==='scene-1');d.content=t;(await import('/js/core/indexer.js')).ManuscriptIndexer.indexDoc(d);(await import('/js/ui/actions.js')).selectDoc('scene-1');}}", t); await w(300)
    content = lambda: ev(f"async()=>{ST}.documents.find(x=>x.id==='scene-1').content")

    await set_text(OLD)
    await ev(f"async()=>{{(await import('/js/ui/actions.js')).createSnapshot('scene-1','First draft')}}")
    await set_text(NEW)
    await ev("async()=>{const s=(await import('/js/core/state.js')).S;s.activeInspTab='snapshots';(await import('/js/ui/inspector.js')).renderInspector()}"); await w()
    card = await ev("()=>document.querySelector('[data-cmp-snap]').closest('.card').innerText")
    check('Inspector shows age and drift', 'since' in card and 'Compare' in card, card)
    await pg.click('[data-cmp-snap]'); await w(400)
    stats = await ev("()=>document.querySelector('.cmp-stats').innerText")
    check('stats: words added and removed, paragraphs changed', '+' in stats and '−' in stats and '4 paragraphs changed' in stats, stats)
    kinds = await ev("()=>[...document.querySelectorAll('#cmp-body .cmp-row:not(.same)')].map(r=>r.className.replace('cmp-row ','').split(' ')[0])")
    check('changes found in order', kinds in (['changed', 'removed', 'added', 'changed'], ['changed', 'added', 'removed', 'changed']), kinds)
    words = await ev("()=>{const r=document.querySelector('#cmp-body .cmp-row.changed');return [[...r.querySelectorAll('.cmp-old del')].map(e=>e.textContent),[...r.querySelectorAll('.cmp-new ins')].map(e=>e.textContent)]}")
    check('side by side shows the exact words', words == [['boats', 'nine'], ['yachts', 'eleven, all dark']], words)
    fold = await ev("()=>document.querySelector('.cmp-fold')?.innerText")
    check('long unchanged stretch folds', fold and 'unchanged paragraph' in fold, fold)
    await pg.click('.cmp-fold'); await w()
    check('fold opens', await ev("()=>!document.querySelector('.cmp-fold') && document.querySelectorAll('#cmp-body .cmp-row.same').length===7"))
    await pg.keyboard.press('j'); await w(400); await pg.keyboard.press('j'); await w(400)
    pos = await ev("()=>[document.getElementById('cmp-pos').textContent, document.querySelector('.cmp-current')?.dataset.change]")
    check('J moves to the next change', pos == ['2 of 4', '1'], pos)
    await pg.keyboard.press('k'); await w(300)
    check('K moves back', await ev("()=>document.getElementById('cmp-pos').textContent") == '1 of 4')
    await pg.click('[data-cmp-layout="inline"]'); await w()
    inl = await ev("()=>[document.getElementById('cmp-body').classList.contains('inline'), !!document.querySelector('.cmp-old'), document.querySelector('.cmp-row.changed .cmp-text').innerHTML]")
    check('inline layout', inl[0] and not inl[1] and '<del class="cmp-del">boats</del><ins class="cmp-ins">yachts</ins>' in inl[2], inl)
    await pg.click('[data-cmp-layout="side"]'); await w()
    # put back one paragraph
    await pg.click('.cmp-row.changed [data-put]'); await w(400)
    c = await content()
    check('put back one paragraph', 'Mara counted the boats. There were nine.' in c and 'neon' in c and 'loudly' in c, c[:120])
    check('the view redraws against the new text', await ev("()=>document.querySelectorAll('#cmp-body .cmp-row:not(.same)').length") == 3)
    await pg.keyboard.press('Control+z'); await w(400)
    check('Undo takes it out again', 'yachts' in await content())
    for _ in range(6):
      btn = await ev("()=>!!document.querySelector('[data-put]')")
      if not btn: break
      await pg.click('[data-put]'); await w(300)
    check('putting back every change gives the snapshot exactly', await content() == OLD)
    check('then: no differences', 'No differences' in await ev("()=>document.querySelector('.cmp-stats').innerText"))
    await pg.keyboard.press('Escape'); await w()

    # two snapshots against each other: no putting back
    await set_text(NEW)
    await ev(f"async()=>{{(await import('/js/ui/actions.js')).createSnapshot('scene-1','Second draft')}}")
    await ev("async()=>{const s=(await import('/js/core/state.js')).S.state;const ids=s.snapshots.filter(x=>x.docId==='scene-1').map(x=>x.id);(await import('/js/ui/compare.js')).openCompare('scene-1',ids[ids.length-1],ids[0])}"); await w(400)
    two = await ev("()=>[document.querySelectorAll('[data-put]').length, document.querySelector('.cmp-stats').innerText, document.getElementById('cmp-newer').selectedOptions[0].textContent]")
    check('two snapshots compare, with nothing to put back', two[0] == 0 and 'changed' in two[1] and two[2].startswith('Second draft'), two)
    await pg.select_option('#cmp-newer', 'current'); await w()
    check('switching the newer side to now allows putting back', await ev("()=>document.querySelectorAll('[data-put]').length") > 0)
    await pg.keyboard.press('Escape'); await w()

    # automatic snapshots before a large paste
    await set_text(NEW + '\n\nA last line typed since.')
    await ev("async()=>(await import('/js/ui/actions.js')).setView('editor')"); await w(400)
    n0 = await ev(f"async()=>{ST}.snapshots.filter(s=>s.docId==='scene-1').length")
    paste = "async(t)=>{const ta=document.getElementById('mirror-textarea');const dt=new DataTransfer();dt.setData('text/plain',t);ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);ta.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}"
    await ev(paste, 'short'); await w()
    check('a short paste takes no snapshot', await ev(f"async()=>{ST}.snapshots.filter(s=>s.docId==='scene-1').length") == n0)
    await ev(paste, 'x ' * 400); await w()
    snap = await ev(f"async()=>{{const s={ST}.snapshots.find(s=>s.docId==='scene-1');return [s.title,s.auto,s.content==={ST}.documents.find(x=>x.id==='scene-1').content]}}")
    check('a large paste takes an automatic snapshot of the text before it', snap == ['Before a large paste', True, True], snap)
    check('with a Compare button in the message', await ev("()=>[...document.querySelectorAll('.toast .toast-btn')].some(b=>b.textContent==='Compare')"))
    await ev(paste, 'y ' * 400); await w()
    check('the same text isn’t snapshotted twice', await ev(f"async()=>{ST}.snapshots.filter(s=>s.docId==='scene-1').length") == n0 + 1)
    await ev("async()=>{const ta=document.getElementById('mirror-textarea');ta.setSelectionRange(0,400)}")
    await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');d.content+=' '+'Mara watched the harbor. '.repeat(20);document.getElementById('mirror-textarea').value=d.content;document.getElementById('mirror-textarea').setSelectionRange(0,400)}}")
    await ev("async(t)=>{const ta=document.getElementById('mirror-textarea');const dt=new DataTransfer();dt.setData('text/plain',t);ta.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}", 'replacement')
    await w()
    check('pasting over a long selection snapshots too', await ev(f"async()=>{ST}.snapshots.find(s=>s.docId==='scene-1').title") == 'Before replacing a passage')
    # pruning: only the newest 10 automatic ones are kept; your own are never removed
    await ev(f"""async()=>{{const a=await import('/js/ui/actions.js');const d={ST}.documents.find(x=>x.id==='scene-1');
      for(let i=0;i<15;i++){{d.content+=' '+i;a.createSnapshot('scene-1','auto '+i,{{auto:true}});}}}}""")
    pr = await ev(f"async()=>{{const s={ST}.snapshots.filter(x=>x.docId==='scene-1');return [s.filter(x=>x.auto).length,s.filter(x=>!x.auto).map(x=>x.title)]}}")
    check('keeps the newest 10 automatic snapshots, and all of yours', pr[0] == 10 and pr[1] == ['Second draft', 'First draft', 'Initial Opening Draft'], pr)
    # Find & Replace and Restore mark theirs automatic
    await ev(f"async()=>{{const d={ST}.documents.find(x=>x.id==='scene-1');d.content+=' More rain tonight.';}}")
    await ev(f"async()=>{{const s={ST};const r=(await import('/js/ui/find-replace.js'));r.openFindModal()}}"); await w()
    await pg.fill('#fr-q', 'rain'); await pg.fill('#fr-r', 'drizzle'); await w(200)
    await ev("()=>document.getElementById('fr-go').click()"); await w(300)
    fr = await ev(f"async()=>{ST}.snapshots.find(s=>s.title.startsWith('Before replacing “rain”'))")
    check('Find & Replace snapshots are marked automatic', fr and fr['auto'] is True, fr and fr['title'])
    await pg.keyboard.press('Escape')

    # phone: inline, fits
    ph = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pp = await ph.new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
    await pp.goto('http://localhost:9107/index.html?action=open'); await ready(pp)
    await pp.evaluate(f"async(t)=>{{const s={ST};const d=s.documents.find(x=>x.id==='scene-1');const a=await import('/js/ui/actions.js');d.content=t[0];a.createSnapshot('scene-1','v1');d.content=t[1];(await import('/js/ui/compare.js')).openCompare('scene-1')}}", [OLD, NEW]); await settle(pp, saves=True)
    phone = await pp.evaluate("()=>[document.getElementById('cmp-body').classList.contains('inline'), !document.querySelector('[data-cmp-layout]'), document.querySelector('.modal-card').scrollWidth<=document.querySelector('.modal-card').clientWidth, document.documentElement.scrollWidth]")
    check('phone: inline only, fits the screen', phone == [True, True, True, 390], phone)
    await pp.screenshot(path=OUT+'/cmp_phone.png')
    await pg.evaluate(f"async(t)=>{{const s={ST};const d=s.documents.find(x=>x.id==='scene-1');d.content=t[1];const a=await import('/js/ui/actions.js');const sn=s.snapshots.filter(x=>x.docId==='scene-1');(await import('/js/ui/compare.js')).openCompare('scene-1',sn.find(x=>x.title==='First draft').id)}}", [OLD, NEW]); await w(400)
    await pg.screenshot(path=OUT+'/cmp_desktop.png')

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
