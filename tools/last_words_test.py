"""Closing or refreshing before a save finishes loses nothing, and the copy that makes up for it never does harm."""
import asyncio, json
from harness import CHROME, Checks, ready, serve, settle
from playwright.async_api import async_playwright
ok = Checks(); U = 'http://localhost:9233/index.html?action=open'
BOX = 'textarea.mirror-textarea'
KEYS = "()=>Object.keys(localStorage).filter(k=>k.startsWith('fable_last_'))"
# A database that never finishes writing, as when the page is closed on it.
STUCK = "()=>{const t=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(s,m,...r){const x=t.call(this,s,m,...r);if(m==='readwrite')x.abort();return x}}"
async def text(g): return await g.locator(BOX).first.input_value()
async def write(g, s): await g.locator(BOX).first.focus(); await g.keyboard.press('Control+End'); await g.keyboard.type(s)
async def again(g): await g.reload(); await ready(g)
# Leaves with a save that can't finish: only the copy is left.
async def cut_off(g, s=''):
    if s: await write(g, s)
    await g.evaluate(STUCK); await g.evaluate("async()=>{const d=(await import('/js/core/db.js')).FableDB;d.keepEmergency=()=>false}"); await again(g)
async def main():
    srv = serve(9233)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); errs = []
        async def start():
            c = await b.new_context(viewport={'width': 1440, 'height': 900}); g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e))); await g.goto(U); await ready(g); await settle(g, saves=True); return c, g
        c, g = await start(); lost = 0
        for i in range(12):
            await write(g, f' word{i}x'); await again(g); lost += not (await text(g)).endswith(f'word{i}x')
        ok('refreshing straight after typing, 12 times', lost == 0, lost); await settle(g, saves=True); ok('the copy goes once the words are stored', await g.evaluate(KEYS) == [], await g.evaluate(KEYS))
        await cut_off(g, ' cut off here'); ok('a save that never finished: the words come back', (await text(g)).endswith('cut off here'), (await text(g))[-40:]); ok('and the copy goes', await g.evaluate(KEYS) == []); await again(g); ok('and they’re really stored', (await text(g)).endswith('cut off here'))
        # everything a save can hold
        await g.evaluate("""async()=>{const s=await import('/js/core/state.js'),{S,markDoc,markMeta,delta}=s,{newDoc}=await import('/js/core/documents.js');const ms=S.state.documents.filter(d=>d.category==='manuscript'&&d.type!=='folder');
          window.gone=ms.at(-1).id;const n=newDoc({...ms[0],id:'doc-new-one',title:'Brand new',content:'fresh page',order:99});S.state.documents=S.state.documents.filter(d=>d.id!==gone).concat(n);delta.deletedDocIds.add(gone);markDoc('doc-new-one');S.state.meta.title='New Title';markMeta();
          S.state.snapshots.push({id:'snap-last',docId:ms[0].id,title:'t',content:'snapped',createdAt:new Date().toISOString()});delta.dirtySnapshotIds.add('snap-last');S.state.writingLog['2026-01-02']=77;delta.dirtyLogDates.add('2026-01-02')}"""); gone = await g.evaluate('gone'); await cut_off(g)
        r = await g.evaluate("async id=>{const {S}=await import('/js/core/state.js'),s=S.state;return [s.meta.title,s.documents.find(d=>d.id==='doc-new-one')?.content,s.documents.some(d=>d.id===id),s.snapshots.some(x=>x.id==='snap-last'),s.writingLog['2026-01-02']]}", gone); ok('titles, new and deleted pages, snapshots and the log come back too', r == ['New Title', 'fresh page', False, True, 77], r); await c.close()
        # never old over new
        c, g = await start(); await write(g, ' ONE'); await g.evaluate("async()=>{const s=await import('/js/core/state.js');s.keepLastWords()}"); await write(g, ' TWO'); await settle(g, saves=True)
        ok('carrying on after looking away: the copy goes with the next save', await g.evaluate(KEYS) == [], await g.evaluate(KEYS)); await g.goto('about:blank'); await g.goto(U); await ready(g); ok('and newer words aren’t replaced', (await text(g)).endswith('ONE TWO'), (await text(g))[-30:])
        # typing without a pause
        g2 = g; await g2.locator(BOX).first.focus(); await g2.keyboard.press('Control+End'); first = await g2.evaluate("async()=>{const d=(await import('/js/core/db.js')).FableDB;window.n=0;const o=d.saveDelta;d.saveDelta=function(...a){n++;return o.apply(this,a)};return 0}")
        for i in range(50): await g2.keyboard.type('ab '); await g2.wait_for_timeout(70)
        n = await g2.evaluate('n'); ok('typing without a pause still saves, every couple of seconds', 1 <= n <= 5, n)
        # pictures too big for the copy
        await settle(g, saves=True); await g.evaluate("async()=>{const {S,markDoc}=await import('/js/core/state.js');const d=S.state.documents.find(x=>x.id===S.state.meta.activeDocId);d.images=[{id:'img-1',src:'data:image/png;base64,'+'A'.repeat(6e6)}];markDoc(d.id)}"); await settle(g, saves=True); await cut_off(g, ' beside a picture')
        ok('beside a huge picture, the words still come back', (await text(g)).endswith('beside a picture'), (await text(g))[-30:]); ok('and the picture stays', await g.evaluate("async()=>{const {S}=await import('/js/core/state.js');return (S.state.documents.find(x=>x.id===S.state.meta.activeDocId).images||[]).length}") == 1); await c.close()
        # damaged or hostile copies
        for bad in ('{', '7', '{"at":"2099"}', '{"at":"2099","documents":[null,{"id":5}],"meta":"x","goneDocuments":"x","snapshots":{},"words":[{"id":"nobody","content":"x"}]}', '{"at":5,"documents":{}}'):
            c, g = await start(); before = await text(g); await g.evaluate("async b=>{const d=(await import('/js/core/db.js')).FableDB;localStorage.setItem(d.lastKey(d.name),b)}", bad); await g.goto('about:blank'); await g.goto(U); await ready(g); ok(f'a damaged copy is harmless: {bad[:24]}', await text(g) == before); await c.close()
        # another tab only looks
        c, g = await start(); db = await g.evaluate("async()=>(await import('/js/core/db.js')).FableDB.name"); await g.evaluate("async()=>{const s=await import('/js/core/state.js');const d=(await import('/js/core/db.js')).FableDB;const x=structuredClone(s.S.state.documents.find(y=>y.id===s.S.state.meta.activeDocId));x.content='only in the copy';localStorage.setItem(d.lastKey(d.name),JSON.stringify({at:'2099',documents:[x]}))}")
        h = await c.new_page(); await h.goto(U); await h.wait_for_selector('html[data-ready]', state='attached'); seen = await h.evaluate("async n=>{const d=(await import('/js/core/db.js')).FableDB;const p=await d.load(n);const q=await d.read(n);const has=x=>x.documents.some(y=>y.content==='only in the copy');return [has(p),has(q),localStorage.getItem(d.lastKey(n))!==null]}", db)
        ok('another tab can read it but doesn’t write over the one that’s open', seen == [True, False, True], seen); await c.close()
        # scripts
        c, g = await start(); await g.evaluate("async()=>{const {createBlankProject}=await import('/js/core/project-factory.js');await (await import('/js/core/calls.js')).createProject(createBlankProject('screenplay'))}"); await settle(g, saves=True); await g.locator('[contenteditable=true].sp-page, .sp-page [contenteditable=true], [contenteditable=true]').first.click(); await g.keyboard.press('Control+End'); await g.keyboard.type('INT. BAR - NIGHT'); await again(g)
        s = await g.evaluate("async()=>{const {S}=await import('/js/core/state.js');return S.state.documents.map(d=>d.content||'').join('|')}"); ok('a script, straight after typing', 'INT. BAR - NIGHT' in s, s[-60:]); ok('no errors', not [e for e in errs if 'Abort' not in e], errs[:3]); await c.close(); await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
