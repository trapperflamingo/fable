from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv=serve('9145', APP)
results=[]
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ')+n+(f'  [{d}]' if d!='' else ''))
SES="async()=>{const s=await import('/js/core/state.js');return JSON.parse(JSON.stringify(s.S.state.meta.sessions||[]))}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':1440,'height':900}); errs=[]
    pg.on('pageerror',lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9145/index.html?action=open'); await ready(pg)
    ev=pg.evaluate
    await pg.click('#mirror-textarea'); await pg.keyboard.press('Control+End')
    await pg.keyboard.type(' One two three four five.'); await settle(pg)
    await pg.keyboard.press('Backspace'); await pg.keyboard.press('Backspace'); await pg.keyboard.press('Backspace'); await pg.keyboard.press('Backspace'); await pg.keyboard.press('Backspace'); await settle(pg)
    s1 = await ev(SES)
    check('typing starts a session', len(s1)==1 and s1[0]['net']==4 and s1[0]['added']==5 and s1[0]['docs']==['scene-1'] and s1[0]['unit']=='words', s1)
    # pretend the last edit was 11 minutes ago, then write in another scene
    await ev("async()=>{const s=await import('/js/core/state.js');const x=s.S.state.meta.sessions.at(-1);x.end=new Date(Date.now()-11*60000).toISOString();x.start=new Date(Date.now()-40*60000).toISOString();}")
    await pg.click('[data-doc-id="scene-2"]'); await settle(pg)
    await pg.click('#mirror-textarea'); await pg.keyboard.press('Control+End'); await pg.keyboard.type(' More words here.'); await settle(pg)
    s2 = await ev(SES)
    check('pause starts a new session', len(s2)==2 and s2[1]['docs']==['scene-2'] and s2[1]['net']==3, [(x['net'],x['docs']) for x in s2])
    # saved with the project (flush on hide)
    await ev("async()=>{const s=await import('/js/core/state.js');await s.flushSaves()}")
    # summary on known data
    summ = await ev("""async()=>{const a=await import('/js/ui/views/analytics.js');const now=Date.parse('2026-12-18T12:00:00');
      const mk=(d,h,m,net,unit='words')=>{const st=new Date(`2026-12-${d}T${String(h).padStart(2,'0')}:00:00`);return {id:'s'+d+h,start:st.toISOString(),end:new Date(st.getTime()+m*60000).toISOString(),net,added:Math.max(net,0),docs:[],unit}};
      const list=[mk('01',9,30,400),mk('05',20,60,900),mk('10',21,45,700),mk('12',8,20,100),mk('15',22,90,1200),mk('16',23,10,0),mk('17',10,30,12,'lines')];
      list.find(x=>x.id==='s1623').added=0;
      return a.sessionsSummary(list,'words',now)}""")
    check('summary counts real sessions', summ['all']==6 and summ['month']==6, summ)
    check('averages only same unit', summ['avgNet']==660, summ['avgNet'])
    check('typical length', summ['avgMins']==46, summ['avgMins'])
    check('best time of day', summ['best']=='Evening', summ['best'])
    await pg.click('.nav-rail [data-view="analytics"]'); await settle(pg, saves=True)
    card = await ev("()=>[...document.querySelectorAll('.card')].find(c=>c.innerText.includes('Writing Sessions'))?.innerText||''")
    check('card shows sessions', 'Last 30 days' in card.replace('LAST','Last') or 'LAST 30 DAYS' in card, card[:160].replace('\n',' | '))
    check('running session marked now', 'now' in card)
    rows = await ev("()=>document.querySelectorAll('.ses-row').length")
    check('rows', rows==2, rows)
    await pg.locator('.card:has-text("Writing Sessions")').scroll_into_view_if_needed()
    await pg.locator('.card:has-text("Writing Sessions")').screenshot(path=OUT+'/sessions.png')
    await pg.click('[data-ses-doc="scene-1"]'); await settle(pg)
    check('jump to document', await ev("async()=>{const s=await import('/js/core/state.js');return s.S.state.meta.activeDocId}")=='scene-1')
    san = await ev("async()=>{const z=await import('/js/core/sanitize.js');const r=z.sanitizeProject({meta:{sessions:[{id:'a',start:'2026-12-01T10:00:00Z',end:'2026-12-01T11:00:00Z',net:'12',added:-5,docs:['scene-1','bad/id'],unit:'feet'},{id:'b',start:'x',end:'y'}]},documents:[]});return JSON.stringify(r.project.meta.sessions)}")
    check('sanitizer', san=='[{"id":"a","start":"2026-12-01T10:00:00Z","end":"2026-12-01T11:00:00Z","net":12,"added":0,"docs":["scene-1"],"unit":"words"}]', san)
    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
