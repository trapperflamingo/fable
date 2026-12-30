from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9103', APP)
results = []
def check(name, ok, detail=''):
    results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail != '' else ''))

STATE = "(async()=>{const s=await import('/js/core/state.js');return s})()"
# 80 scenes in 8 chapters after the sample's own 3. Elena is in most; Julian vanishes for
# chapters 3 to 6; the Marina appears only in chapter 8.
BIG = """async()=>{
  const s=await import('/js/core/state.js'); const a=await import('/js/ui/actions.js');
  const docs=s.S.state.documents;
  for(let c=0;c<8;c++){
    const fid='bigf'+c; docs.push({id:fid,title:'Chapter '+(c+2),category:'manuscript',type:'folder',parentId:null,order:100+c,content:'',synopsis:'',status:'Draft',tags:[],comments:[],plotNotes:{}});
    for(let i=0;i<10;i++){
      const who=[(i%3!==0?'Elena Cruz':''),((c<1||c>4)&&i%2===0?'Julian Vance':''),(c===7?'Biscayne Marina':'')].filter(Boolean).join(' and ');
      docs.push({id:`big${c}_${i}`,title:`Ch${c+2} scene ${i+1}`,category:'manuscript',type:'scene',parentId:fid,order:i,content:`Rain fell. ${who} waited.`,synopsis:'',status:'Draft',tags:[],comments:[],plotNotes:{}});
    }
  }
  a.refreshAll();
}"""

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    await pg.goto('http://localhost:9103/index.html?action=open'); await ready(pg)
    ev = pg.evaluate
    meta = lambda: ev(f"async()=>{{const s=await {STATE};const m=s.S.state.meta;return {{type:m.projectType,goal:m.wordGoal,daily:m.dailyGoal,changes:(m.typeChanges||[]).length,target:s.S.state.documents.find(d=>d.id==='scene-1').target||null,today:s.S.state.writingLog[new Date().toLocaleDateString('sv')]??null,dayBefore:(m.typeChanges||[]).slice(-1)[0]?.dayBefore??null}}}}")

    # ---------------- Project type ----------------
    await ev(f"async()=>{{const s=await {STATE};s.S.state.documents.find(d=>d.id==='scene-1').target=900;s.S.state.writingLog[new Date().toLocaleDateString('sv')]=500;}}")
    await pg.click('#btn-projects'); await pg.click('#m-projects'); await settle(pg)
    await pg.click('.project-row.is-active [data-ctype]'); await settle(pg)
    await pg.click('[data-pt="poetry"]'); await settle(pg)
    notes = await ev("()=>[...document.querySelectorAll('.pt-notes li')].map(l=>l.innerText)")
    joined = ' | '.join(notes)
    check('preview: unit', 'Counted in lines instead of words' in joined)
    check('preview: target cleared', 'The scene target' in joined and 'cleared' in joined, [n for n in notes if 'target' in n])
    check('preview: hidden fields', 'POV and Story Date are kept but hidden' in joined, [n for n in notes if 'hidden' in n])
    check('preview: export', 'line break exactly as written' in joined)
    check('preview: history', "today's 500 words still count" in joined)
    check('goals default to poetry', await ev("()=>[document.getElementById('pt-goal').value,document.getElementById('pt-daily').value].join('/')") == '400/12')
    await pg.screenshot(path=OUT+'/b3b_type.png')
    await pg.click('#pt-go'); await settle(pg, saves=True)
    m = await meta()
    check('switched to poetry', m['type'] == 'poetry' and m['goal'] == 400 and m['daily'] == 12 and m['target'] is None and m['today'] == 0 and m['dayBefore'] == 500, m)
    check('book daily in lines', (await ev("()=>document.getElementById('daily-goal-text').textContent")) == '0 / 12')
    check('inspector shows poetry fields', 'METER' in (await ev("()=>document.getElementById('inspector-body').innerText")).upper())
    check('button relabelled', await ev("()=>document.getElementById('rail-new').title") == 'New Poem')

    # log now counts lines
    await pg.click('#mirror-textarea'); await pg.keyboard.press('Control+End')
    await pg.keyboard.type('\nA new line of verse here\nand another'); await settle(pg, saves=True)
    m = await meta()
    check('log counts lines', m['today'] == 2, m['today'])

    # heatmap + streak
    await pg.click('.nav-rail [data-view="analytics"]'); await settle(pg, saves=True)
    hm = await ev("()=>{const c=document.querySelector('.hm-switch');return c?[c.dataset.hmDay,c.title]:null}")
    check('heatmap marks change', hm and 'changed to Poetry Collection' in hm[1], hm)
    streak = await ev("()=>document.querySelector('.grid-4 .card .mono').textContent")
    check('streak includes today', streak != '0d', streak)

    # undo whole switch
    await pg.click('.nav-rail [data-view="editor"]'); await settle(pg)
    await pg.click('.book-sec span'); await pg.keyboard.press('Control+z'); await settle(pg, saves=True)
    m = await meta()
    check('undo restores novel', m['type'] == 'novel' and m['goal'] == 60000 and m['target'] == 900 and m['changes'] == 0 and m['today'] == 500, m)
    await pg.keyboard.press('Control+Shift+z'); await settle(pg, saves=True)
    m = await meta()
    check('redo re-applies', m['type'] == 'poetry' and m['target'] is None, m)

    # switch back via palette, with targets and goals restored
    await pg.keyboard.press('Control+k'); await pg.keyboard.type('change project type'); await pg.keyboard.press('Enter'); await settle(pg)
    await pg.click('[data-pt="novel"]'); await settle(pg)
    restore = await ev("()=>{const c=document.getElementById('pt-restore');return c?[c.checked,c.parentElement.innerText]:null}")
    check('offers to restore targets', restore and restore[0] and 'Restore the scene target you had when this was a novel' in restore[1], restore)
    check('offers previous goals', await ev("()=>document.getElementById('pt-goal').value") == '60000')
    await pg.click('#pt-go'); await settle(pg, saves=True)
    m = await meta()
    check('back to novel with target', m['type'] == 'novel' and m['target'] == 900 and m['goal'] == 60000 and m['changes'] == 2, m)

    # sanitizer
    san = await ev("""async()=>{const x=await import('/js/core/sanitize.js');const r=x.sanitizeProject({meta:{typeChanges:[{date:'2026-12-01',from:'novel',to:'poetry',prevGoal:60000,cleared:{'scene-1':900,'bad/id':5,'x':-1},dayBefore:'12'},{date:'nope',from:'novel',to:'poetry'},{date:'2026-12-02',from:'novel',to:'opera'}]},documents:[]});return JSON.stringify(r.project.meta.typeChanges)}""")
    check('sanitizer keeps valid changes only', san == '[{"date":"2026-12-01","from":"novel","to":"poetry","prevGoal":60000,"prevDaily":null,"dayBefore":12,"cleared":{"scene-1":900}}]', san)

    # ---------------- Presence map ----------------
    await pg.click('.nav-rail [data-view="analytics"]'); await settle(pg, saves=True)
    await pg.click('[data-an-tab="continuity"]'); await settle(pg, saves=True)
    small = await ev("()=>({cells:document.querySelector('.presence-map tbody tr .pm-grid').children.length,wide:document.querySelectorAll('.pm-wide').length,heads:[...document.querySelectorAll('.presence-map th')].map(t=>t.innerText)})")
    check('3 scenes: one column per scene', small['cells'] == 3 and small['wide'] == 0, small)
    check('new columns', small['heads'][-2:] == ['LAST SEEN', 'LONGEST ABSENCE'], small['heads'])

    await ev(BIG); await pg.click('[data-an-tab="progress"]'); await settle(pg)
    await pg.click('[data-an-tab="continuity"]'); await settle(pg, saves=True)
    info = await ev("""()=>{const rows=[...document.querySelectorAll('.presence-map tbody tr')];const by=n=>rows.find(r=>r.cells[0].innerText.trim()===n);
      const j=by('Julian Vance'), e=by('Elena Cruz'), m=by('Biscayne Marina');
      return {heads:document.querySelectorAll('.pm-hbtn').length, eCells:e.querySelector('.pm-grid').children.length, wide:e.querySelectorAll('.pm-wide').length,
        jGap:j.cells[4].innerText, jGapCls:j.cells[4].className, jGapTitle:j.cells[4].title, jGapCells:j.querySelectorAll('.pm-gap').length,
        mLast:m.cells[3].innerText, eLast:e.cells[3].innerText}}""")
    check('83 scenes: grouped by chapter', info['heads'] == 9 and info['eCells'] == 9 and info['wide'] == 9, info)
    check('longest absence', info['jGap'] == '41' and 'pink' in info['jGapCls'] and info['jGapCells'] == 4, info)
    check('last seen', info['mLast'] == 'Ch9 scene 10' and info['eLast'] == 'Ch9 scene 9', [info['mLast'], info['eLast']])
    await pg.screenshot(path=OUT+'/b3b_pm_grouped.png')

    await pg.click('.pm-hbtn >> nth=2'); await settle(pg)
    opened = await ev("()=>{const e=[...document.querySelectorAll('.presence-map tbody tr')].find(r=>r.cells[0].innerText.trim()==='Elena Cruz');return {cells:e.querySelectorAll('.pm-cell').length, open:document.querySelectorAll('.pm-hbtn.is-open').length}}")
    check('open a chapter', opened == {'cells': 18, 'open': 1}, opened)
    await pg.screenshot(path=OUT+'/b3b_pm_open.png')

    await pg.click('.presence-map tbody tr:has-text("Julian Vance") .pm-wide >> nth=0'); await settle(pg)
    read = await ev("()=>document.getElementById('pm-read').innerText")
    check('square lists its scenes', 'Julian Vance' in read and 'in 3 of 3' in read and 'Act I' in read, read)
    await pg.click('.presence-map tbody tr:has-text("Julian Vance") .pm-wide.pm-gap >> nth=0'); await settle(pg)
    read2 = await ev("()=>document.getElementById('pm-read').innerText")
    check('gap square says absent', 'not present in any of its 10 scenes' in read2, read2)
    await pg.click('.presence-map tbody tr:has-text("Elena Cruz") .pm-wide >> nth=4'); await settle(pg)
    await pg.click('#pm-read [data-jump] >> nth=0'); await settle(pg, saves=True)
    title = await ev("()=>document.querySelector('.editor-title, #ed-title, .ed-title')?.value || document.querySelector('[data-title-for].active, .book-row.active')?.innerText")
    check('click scene jumps to it', 'scene' in (title or '').lower(), title)

    # phone: always grouped
    ph = await b.new_page(viewport={'width': 390, 'height': 844})
    await ph.goto('http://localhost:9103/index.html?action=open'); await ready(ph)
    await ph.evaluate(BIG)
    await ph.evaluate("async()=>{const a=await import('/js/ui/actions.js');a.setView('analytics')}"); await settle(ph, saves=True)
    await ph.click('[data-an-tab="continuity"]'); await settle(ph, saves=True)
    pw = await ph.evaluate("()=>({wide:document.querySelectorAll('.presence-map tbody tr:first-child .pm-wide').length, sw:document.documentElement.scrollWidth})")
    check('phone grouped, page not widened', pw['wide'] == 9 and pw['sw'] <= 390, pw)
    await ph.screenshot(path=OUT+'/b3b_pm_phone.png', full_page=False)

    print('ERRORS:', errs or 'none')
    print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
