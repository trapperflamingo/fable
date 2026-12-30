"""Days follow the writer's own clock, east and west of London and over clock changes.  python3 tools/day_test.py"""
import asyncio,datetime,re
from harness import CHROME, Checks, ready, serve, settle
from playwright.async_api import async_playwright
srv=serve(9173); ok=Checks(); U='http://localhost:9173/index.html?action=open'
CASES=[('New York, 7:30 in the evening','America/New_York','2026-12-30T00:30:00+00:00','2026-12-29'),('New York in summer, 11 at night','America/New_York','2026-07-02T03:00:00+00:00','2026-07-01'),
 ('Tokyo, 5 in the morning','Asia/Tokyo','2026-12-29T20:00:00+00:00','2026-12-30'),('London','Europe/London','2026-12-29T12:00:00+00:00','2026-12-29'),
 ('the night the clocks go back','America/New_York','2026-11-02T04:30:00+00:00','2026-11-01'),('the day they go forward','America/New_York','2026-03-08T16:00:00+00:00','2026-03-08')]
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    for name,tz,when,day in CASES:
      c=await b.new_context(sample=False,timezone_id=tz); g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      now=datetime.datetime.fromisoformat(when); await g.clock.install(time=now); await g.goto(U); await ready(g)
      r=await g.evaluate("""async()=>{const {S,recordWordDelta}=await import('/js/core/state.js'),u=await import('/js/core/utils.js'),G=await import('/js/core/goals.js');
        const m=S.state.meta,d=S.state.documents.find(d=>d.category==='manuscript'&&d.type!=='folder');const due=m.deadlineDate;S.state.writingLog={};recordWordDelta(d,0,500);
        const t=u.todayKey(),all=Array(7).fill(true),log={};for(let i=0;i<40;i++)log[u.addDays(t,-i)]=100;
        const A=await import('/js/ui/views/analytics.js');const f=A.projectFinish(log,1000,u.addDays(t,10)),h=G.finishFor(log,1000,u.addDays(t,9),all);
        return {log:Object.keys(S.state.writingLog),t,due60:u.daysBetween(t,due),streak:G.streaksFor(log).cur,mins:G.minutesOn(m),weekday:G.weekdayOf(t)===new Date().getDay(),left:G.writingDaysLeft(t,all),gone:G.writingDaysLeft(u.addDays(t,-1),all),
          fin:u.dayKey(f.finish)===u.addDays(t,10)&&f.driftDays===0,fin2:u.dayKey(h.finish)===u.addDays(t,9)&&h.driftDays===0}}""")
      ok(f'{name}: words count for {day}',r['log']==[day] and r['t']==day,r); ok(f'{name}: streak, minutes, weekday, deadline and finish date agree',r['streak']==40 and r['mins']>=1 and r['weekday'] and r['left']==1 and r['gone']==0 and r['due60']==60 and r['fin'] and r['fin2'],r)
      await g.evaluate("import('/js/ui/actions.js').then(a=>a.setView('analytics'))"); await g.clock.run_for(1500)
      cells=await g.evaluate("[...document.querySelectorAll('[data-hm-day]')].map(e=>[e.dataset.hmDay,e.dataset.hmWords])")
      ok(f'{name}: the heatmap ends today, with no day missing or repeated',cells[-1]==[day,'500'] and len({k for k,_ in cells})==112,cells[-3:])
      await c.close()
    c=await b.new_context(sample=False,timezone_id='America/New_York'); g=await c.new_page(); await g.goto(U); await ready(g)
    await g.evaluate("""async()=>{const {S}=await import('/js/core/state.js'),{newDoc}=await import('/js/core/documents.js');S.state.documents.push(...['2026-03-14','2026-03-13 23:15','2026-03-14 08:00'].map((s,i)=>newDoc({id:'t'+i,title:'T'+i,storyDate:s,order:50+i})));S.timelineOrder='chronological';(await import('/js/ui/actions.js')).setView('timeline')}"""); await settle(g)
    o=re.findall(r'2026-03-1\d(?: \d\d:\d\d)?',await g.inner_text('#workspace-pane'))
    ok('Timeline: a date with no time comes after the night before',o==['2026-03-13 23:15','2026-03-14','2026-03-14 08:00'],o); await c.close()
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
ok.done()
