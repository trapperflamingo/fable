"""0.34: the + button's quick note, for this project or for none.  python3 tools/quick_note_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP; real=APP
srvs=[serve(p, d) for p,d in(('9134',root),('9135',real))]
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
IDEAS="import('/js/core/state.js').then(({S})=>(S.state.meta.inbox||[]).map(x=>x.text))"
NOTES="import('/js/core/loose-notes.js').then(m=>m.looseNotes().map(n=>n.text))"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w=390,h=844,t=True,port=9134,ctx=None):
      c=ctx or await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto(f'http://localhost:{port}/index.html?action=open'); await ready(g); await g.evaluate("()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}"); return g
    g=await new(); I=lambda:g.evaluate(IDEAS); N=lambda:g.evaluate(NOTES); T=lambda:g.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.innerText).join('|')")
    plus=lambda: g.tap('#mnav-idea')
    await plus(); await settle(g); ok('+ opens with the cursor ready',await g.evaluate("document.activeElement.id")=='qc-in'); ok('and starts on this project, by name',await g.get_attribute('[data-qc=project]','aria-checked')=='true' and 'Neon Tide' in await g.inner_text('[data-qc=project]'))
    r=await g.evaluate("(()=>{const c=document.querySelector('.modal-card').getBoundingClientRect();return [[...document.querySelectorAll('.modal-card button')].filter(b=>b.getBoundingClientRect().height<43.5).map(b=>b.id||b.textContent),c.left>=0&&c.right<=innerWidth&&c.bottom<=innerHeight+1]})()"); ok('it fits, with full-size buttons',not r[0] and r[1],r)
    await g.keyboard.type('Boat hull'); await settle(g, saves=True); ok('saved as it’s typed',await I()==['Boat hull'],await I()); await g.keyboard.press('Enter'); await g.keyboard.type('ledger'); await g.screenshot(path=OUT+'/q1.png')
    await g.tap('[data-qc=loose]'); await settle(g); ok('switching moves it, once, text intact',await I()==[] and await N()==['Boat hull\nledger'],[await I(),await N()]); ok('and keeps the cursor in the box',await g.evaluate("document.activeElement.id")=='qc-in')
    await g.tap('[data-qc=project]'); ok('and back',await I()==['Boat hull\nledger'] and await N()==[]); await g.tap('#qc-save'); await settle(g); ok('Save closes and says where','Idea Inbox' in await T() and not await g.evaluate("!document.querySelector('#modal-bg').classList.contains('hidden')"),await T()); ok('the Book counts it',await g.evaluate("document.querySelector('[data-inbox-count]').textContent")=='1')
    await g.locator('.toast button',has_text='Undo').last.tap(); ok('Undo takes it out',await I()==[]); await g.locator('.toast button',has_text='Put back').last.tap(); ok('and it can be put back',await I()==['Boat hull\nledger'])
    await plus(); ok('it starts on this project every time',await g.get_attribute('[data-qc=project]','aria-checked')=='true'); await g.tap('[data-qc=loose]'); await g.keyboard.type('No book yet'); await g.keyboard.press('Escape'); await settle(g); ok('closing without Save keeps it',await N()==['No book yet'] and 'Loose Notes' in await T())
    await plus(); await g.tap('[data-qc=project]'); await g.keyboard.type('x'); await settle(g, saves=True); await g.keyboard.press('Backspace'); await g.keyboard.press('Escape'); await settle(g); ok('emptied, it leaves nothing',len(await I())==1 and len(await N())==1,[await I(),await N()])
    await plus(); await g.keyboard.type('Seen in the list'); await g.tap('#qc-all'); await settle(g); ok('See the Idea Inbox shows it there','Seen in the list' in await g.inner_text('#inbox-list')); await g.fill('#inbox-in','typed in the inbox'); await g.keyboard.press('Escape'); await settle(g); ok('the inbox window keeps its box too','typed in the inbox' in await I()); n=len(await I()); 
    await plus(); await g.tap('[data-qc=loose]'); await g.fill('#qc-in','y'*4500); await g.tap('[data-qc=project]'); ok('too long for the inbox: stays whole in Loose Notes',await g.get_attribute('[data-qc=loose]','aria-checked')=='true' and 'too long' in await T() and len(await I())==n); await g.tap('#qc-all'); await settle(g); ok('See all Loose Notes',await g.locator('#np-list .ln-row').count()==2); await g.keyboard.press('Escape')
    await g.evaluate("import('/js/core/state.js').then(({S})=>{S.state.meta.inbox=Array.from({length:500},(_,i)=>({id:'i'+i,text:'t',createdAt:''}))})"); await plus(); await g.tap('[data-qc=loose]'); await g.fill('#qc-in','inbox is full'); await g.tap('[data-qc=project]'); await settle(g); ok('a full inbox doesn’t lose it','inbox is full' in await N() and await g.get_attribute('[data-qc=loose]','aria-checked')=='true'); await g.keyboard.press('Escape'); await plus(); await g.keyboard.type('straight in'); await g.keyboard.press('Escape'); await settle(g); v=await N(); ok('nor when it was full to begin with',v.count('straight in')==1 and v.count('inbox is full')==1,[x[:20] for x in v])
    # keyboard covering the page, iPhone style
    await g.evaluate("import('/js/core/state.js').then(({S})=>{S.state.meta.inbox=[]})"); await plus(); await g.evaluate("()=>{Object.defineProperty(visualViewport,'height',{get:()=>420,configurable:true});visualViewport.dispatchEvent(new Event('resize'))}"); await settle(g); y=await g.evaluate("document.querySelector('#qc-save').getBoundingClientRect().bottom"); ok('Save stays above the keyboard',y<=420,y); await g.screenshot(path=OUT+'/q2.png'); await g.evaluate("delete visualViewport.height"); await g.keyboard.press('Escape'); ok('the window goes back to full height',await g.evaluate("document.querySelector('#modal-bg').style.height")=='')
    # desktop
    g=await new(1440,900,False); await g.click('#mirror-textarea'); await g.keyboard.press('Control+Alt+n'); await settle(g); ok('the shortcut opens the same thing',await g.evaluate("document.activeElement.id")=='qc-in'); await g.screenshot(path=OUT+'/q3.png'); await g.keyboard.type('one'); await g.keyboard.press('Shift+Enter'); await g.keyboard.type('two'); await g.keyboard.press('Enter'); await settle(g); ok('Enter saves with a keyboard',await I()==['one\ntwo'],await I())
    await g.keyboard.press('Control+Alt+n'); await g.focus('[data-qc=project]'); await g.keyboard.press('ArrowRight'); ok('arrows change where it goes',await g.get_attribute('[data-qc=loose]','aria-checked')=='true'); await g.keyboard.press('Escape'); ok('an empty box says nothing','Loose' not in await T(),await T())
    # real storage
    c=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True); g=await new(port=9135,ctx=c); await g.tap('#mnav-idea'); await g.keyboard.type('kept idea'); await settle(g, saves=True); await g.reload(); await ready(g); ok('an unfinished idea survives a reload',await I()==['kept idea'],await I())
    await g.tap('#mnav-idea'); await g.tap('[data-qc=loose]'); await g.keyboard.type('kept note'); await g.reload(); await ready(g); ok('an unfinished loose note too',await N()==['kept note'],await N())
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: [s.kill() for s in srvs]
print(f'{sum(R)}/{len(R)} passed')
