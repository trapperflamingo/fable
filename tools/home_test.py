"""0.33: Home, loose notes, opening the last project instead.  python3 tools/home_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time,json
from playwright.async_api import async_playwright
root=APP; real=APP
srvs=[serve(p, d) for p,d in(('9117',root),('9118',real))]
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
CL="()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}"
HOME="document.body.classList.contains('at-home')"
NOTES="import('/js/core/loose-notes.js').then(m=>m.looseNotes().map(n=>n.text))"
ST="async(f)=>{const {S}=await import('/js/core/state.js');return (new Function('S','return '+f))(S)}"
MK="async([k,t])=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');const P=f.createBlankProject(k);P.meta.title=t;await p.createProject(P)}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w=1440,h=900,t=False,url='http://localhost:9117/index.html'):
      g=await (await b.new_context(bypass_csp=True, viewport={'width':w,'height':h},is_mobile=t,has_touch=t,accept_downloads=True)).new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto(url); await ready(g); await g.evaluate(CL); return g
    g=await new(); st=lambda f:g.evaluate(ST,f); toast=lambda:g.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.innerText).join('|')")
    ok('opens on Home',await g.evaluate(HOME)); ok('it offers to carry on','Neon Tide' in await g.inner_text('#home-continue')); ok('the studio behind can’t be reached',await g.evaluate("document.querySelector('.app-shell').inert")); await g.screenshot(path=OUT+'/h1.png')
    await g.keyboard.press('Control+k'); ok('studio shortcuts wait',await g.locator('#cmd-in').count()==0)
    await g.keyboard.press('Enter'); await settle(g); ok('Enter carries on',not await g.evaluate(HOME) and await g.is_visible('#mirror-textarea'))
    await g.click('#mirror-textarea'); await g.keyboard.type('zz'); await g.click('#btn-home'); await settle(g); ok('FABLE goes Home',await g.evaluate(HOME)); ok('now it says Continue','Continue' in await g.inner_text('#home-continue')); ok('typing on the page is safe',await st("S.state.documents.some(d=>d.content.includes('zz'))"))
    # new projects
    await g.click('[data-new=poetry]'); ok('a kind is chosen already',await g.evaluate("document.querySelector('.craft-card.active').dataset.craft")=='poetry'); await g.click('#craft-go'); await settle(g, saves=True); ok('it opens the new project',not await g.evaluate(HOME) and await st('S.state.meta.projectType')=='poetry')
    await g.evaluate(MK,['novel','Harbour Lights']); await g.evaluate(MK,['screenplay','Slow Burn']); await settle(g); await g.click('#btn-projects'); await g.click('#m-home'); await settle(g)
    c=await g.evaluate("[...document.querySelectorAll('.home-card-title')].map(x=>x.textContent)"); ok('other projects listed',set(c)=={'Harbour Lights','Untitled Collection','Neon Tide'},c)
    await g.click('.home-card:has-text("Harbour Lights")'); await settle(g, saves=True); ok('one click opens another',not await g.evaluate(HOME) and await st('S.state.meta.title')=='Harbour Lights'); await g.click('#btn-home'); await settle(g)
    # notes
    await g.click('#ln-in'); await g.keyboard.type('A lighthouse that only works on Sundays.'); await settle(g, saves=True); ok('kept as you type',await g.evaluate(NOTES)==['A lighthouse that only works on Sundays.']); ok('not listed twice while writing',await g.locator('.ln-row').count()==0)
    await g.keyboard.type('\nWho winds it?'); await g.click('#ln-save'); ok('Add Note lists one note',await g.locator('.ln-row').count()==1 and len(await g.evaluate(NOTES))==1 and await g.input_value('#ln-in')=='')
    await g.keyboard.type('Half a line'); await g.click('#home-continue'); await settle(g); ok('leaving mid-note keeps it',len(await g.evaluate(NOTES))==2,await g.evaluate(NOTES))
    await g.click('#btn-studio'); await g.click('#m-notes'); await settle(g); ok('reachable from the studio',await g.locator('#np-list .ln-row').count()==2); await g.click('.ln-row:has-text("lighthouse")'); await settle(g); await g.fill('#ln-edit','A lighthouse that only works on Mondays.'); await g.screenshot(path=OUT+'/h3.png'); await settle(g, saves=True); ok('edits kept, with the list beside them','Mondays' in (await g.evaluate(NOTES))[0] and 'Mondays' in await g.inner_text('#np-list'),await g.evaluate(NOTES))
    # send to open project
    n=await st('S.state.documents.length'); await g.click('.ln-row:has-text("lighthouse")'); await g.click('#ln-send-to'); await g.select_option('#ln-kind','scene'); await g.click('#ln-send'); await settle(g, saves=True); ok('sent to the open project as a scene',await st("S.state.documents.filter(d=>d.type==='scene'&&d.content==='A lighthouse that only works on Mondays.').length")==1); ok('and off the loose list',len(await g.evaluate(NOTES))==1)
    await g.locator('.toast button',has_text='Undo').last.click(); await settle(g); ok('undo puts it back',await st('S.state.documents.length')==n and len(await g.evaluate(NOTES))==2); await g.keyboard.press('Escape')
    # send to another
    async def send(kind,proj):
      await g.click('#btn-studio'); await g.click('#m-notes'); await g.click('.ln-row:has-text("lighthouse")'); await g.click('#ln-send-to'); await g.select_option('#ln-project',label=proj); await g.select_option('#ln-kind',kind); await g.click('#ln-send'); await settle(g, saves=True)
    LOAD="async([t,f])=>{const {Projects}=await import('/js/core/registry.js');const {FableDB}=await import('/js/core/db.js');const e=Projects.list().find(p=>p.title===t);const p=await FableDB.load(e.dbName);return (new Function('p','return '+f))(p)}"
    await send('idea','Neon Tide'); ok('an idea in a project that isn’t open',await g.evaluate(LOAD,['Neon Tide',"(p.meta.inbox||[]).map(x=>x.text).join()"])=='A lighthouse that only works on Mondays.'); ok('which kept its text',await g.evaluate(LOAD,['Neon Tide',"p.documents.length"])>=8); ok('and the open one untouched',await st('S.state.documents.length')==n and not (await st('(S.state.meta.inbox||[]).length')))
    await g.locator('.toast button',has_text='Undo').last.click(); await settle(g, saves=True); ok('undone there too',await g.evaluate(LOAD,['Neon Tide',"(p.meta.inbox||[]).length"])==0 and len(await g.evaluate(NOTES))==2); await g.keyboard.press('Escape')
    await send('scene','Slow Burn'); ok('scripts get it as a synopsis',await g.evaluate(LOAD,['Slow Burn',"p.documents.filter(d=>d.synopsis.includes('lighthouse')&&!d.content).length"])==1); await g.locator('.toast button',has_text='Undo').last.click(); await settle(g, saves=True); await g.keyboard.press('Escape')
    # long note as idea
    await g.evaluate("import('/js/core/loose-notes.js').then(m=>{m.saveNote(null,'long '+'x'.repeat(5000))})"); await g.click('#btn-studio'); await g.click('#m-notes'); await g.click('.ln-row:has-text("long")'); await g.click('#ln-send-to'); await g.click('#ln-send'); await settle(g); ok('a note too long for the inbox isn’t cut','too long' in await toast() and any(len(x)>5000 for x in await g.evaluate(NOTES)))
    await g.keyboard.press('Escape'); await g.click('#ln-del'); await settle(g); ok('delete',len(await g.evaluate(NOTES))==2); await settle(g)
    if await g.locator('.ln-gone').count(): await g.click('.ln-gone summary'); await g.click('[data-ln-back] >> nth=0')
    ok('Recently deleted brings it back',len(await g.evaluate(NOTES))==3,len(await g.evaluate(NOTES))); await g.keyboard.press('Escape')
    # project from note
    await g.click('#btn-home'); await settle(g); await g.click('.ln-row:has-text("lighthouse")'); await g.click('#ln-grow'); ok('says what will happen','start with your note' in await g.inner_text('.modal-body')); await g.keyboard.press('Escape'); ok('changing your mind keeps the note',any('lighthouse' in x for x in await g.evaluate(NOTES)))
    await g.click('#ln-grow'); await g.click('#craft-go'); await settle(g, saves=True); ok('a project from a note',await st("S.state.documents.find(d=>d.type==='scene').content")=='A lighthouse that only works on Mondays.' and 'lighthouse' in (await st('S.state.meta.title')) and len(await g.evaluate(NOTES))==2 and not await g.evaluate(HOME))
    # backup & restore
    j=await g.evaluate("import('/js/features/backup.js').then(async m=>JSON.stringify(await m.buildBackupFile()))"); d=json.loads(j); ok('backups hold loose notes',len(d['looseNotes']['notes'])==2)
    await g.evaluate("""async(j)=>{const n=await import('/js/core/loose-notes.js');const [a,c]=n.looseNotes();n.destroyNote(a.id);n.saveNote(c.id,c.text+' changed');const b=await import('/js/features/backup.js');b.openRestoreModal(b.readBackupFile(j),'x')}""",j); ok('restore offers them','2 loose notes' in await g.inner_text('#modal-bg')); await g.evaluate("document.querySelectorAll('[data-rcheck],#rs-settings').forEach(c=>{if(c.checked)c.click()})"); await g.click('#rs-go'); await settle(g, saves=True); t=await g.evaluate(NOTES); ok('restore adds what’s missing and keeps your newer text',len(t)==3 and any(x.endswith(' changed') for x in t),[x[:30] for x in t])
    await g.evaluate("async(j)=>{const b=await import('/js/features/backup.js');const n=await import('/js/core/loose-notes.js');n.mergeNotes(b.readBackupFile(j).notes)}",j); ok('restoring twice doubles nothing',len(await g.evaluate(NOTES))==3)
    old=dict(d); old.pop('looseNotes'); ok('older backups still read',await g.evaluate("async(j)=>{const b=await import('/js/features/backup.js');const r=b.readBackupFile(j);return r.ok&&r.notes.length===0}",json.dumps(old)))
    d['looseNotes']['notes']=[{'id':'<b>','text':'<img src=x onerror=alert(1)>'},{'id':'q','text':7},None]; r=await g.evaluate("async(j)=>{const b=await import('/js/features/backup.js');return b.readBackupFile(j).notes}",json.dumps(d)); ok('bad notes are cleaned or dropped',len(r)==1 and '<' not in r[0]['id'],r)
    await g.evaluate("import('/js/core/loose-notes.js').then(m=>m.saveNote(null,'<img src=x onerror=alert(1)>'))"); await g.click('#btn-home'); await settle(g); ok('note text is shown, never run',await g.locator('.ln-row img').count()==0)
    # delete project while home
    await g.click('[data-home=projects] >> nth=0'); await settle(g); await g.locator('.project-row.is-active [data-del]').click(); await g.locator('.project-row.is-active [data-confirm-del]').click(); await settle(g, saves=True); await g.keyboard.press('Escape'); ok('deleting the open project stays on Home',await g.evaluate(HOME) and 'lighthouse' not in await g.inner_text('#home-now'))
    # other ways in
    for a,want in(('open',False),('write',False),('idea',False),('note',True)):
      q=await new(url=f'http://localhost:9117/index.html?action={a}'); ok(f'?action={a}',await q.evaluate(HOME)==want); 
      if a=='note': ok('with the cursor in a note',await q.evaluate("document.activeElement.id")=='ln-in')
    # phones
    for w,h in[(390,844),(360,740),(820,1180),(844,390)]:
      q=await new(w,h,True); r=await q.evaluate("(()=>{const h=document.querySelector('#home');return {over:h.scrollWidth-h.clientWidth,small:[...h.querySelectorAll('button')].filter(b=>b.checkVisibility()&&b.getBoundingClientRect().height<43.5).map(b=>b.id||b.textContent)}})()"); ok(f'{w}: Home fits, targets big enough',r['over']<=0 and not r['small'],r)
      if w in(390,820): await q.evaluate("import('/js/core/loose-notes.js').then(m=>{m.saveNote(null,'The tide table is wrong on purpose.\\nAsk why.');m.saveNote(null,'Title: Slack Water')})"); await q.evaluate(MK,['poetry','Small Hours']); await q.evaluate("import('/js/ui/home.js').then(m=>m.goHome())"); await settle(q); await q.screenshot(path=f'{OUT}/h_{w}.png',full_page=False)
      await q.tap('#home-continue'); await settle(q); await q.tap('#btn-projects'); await q.tap('#m-home'); await settle(q); ok(f'{w}: there and back',await q.evaluate(HOME))
    # real storage
    U='http://localhost:9118/index.html'; q=await new(url=U); ok('deployable copy opens on Home',await q.evaluate(HOME)); await q.click('#ln-in'); await q.keyboard.type('survives'); await q.reload(); await ready(q); ok('a note survives an instant reload',await q.evaluate(NOTES)==['survives'],await q.evaluate(NOTES))
    await q.click('#home-last'); await q.reload(); await ready(q); ok('the switch opens the last project from then on',not await q.evaluate(HOME)); await q.evaluate("import('/js/ui/customize-panel.js').then(x=>x.openCustomize('layout'))"); await settle(q); ok('Customize agrees',await q.input_value('#ly-open')=='last'); await q.select_option('#ly-open','home'); await q.reload(); await ready(q); ok('and can turn Home back on',await q.evaluate(HOME))
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: [s.kill() for s in srvs]
print(f'{sum(R)}/{len(R)} passed')
