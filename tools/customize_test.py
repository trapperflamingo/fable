from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, json
from playwright.async_api import async_playwright
srv = serve('9111', APP)
URL = 'http://localhost:9111/index.html?action=open'
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{d}]' if d != '' else ''))
ST = "(async()=>(await import('/js/core/state.js')).S.state)()"
OPEN = "async(t)=>(await import('/js/ui/customize-panel.js')).openCustomize(t)"
UNDO = "async()=>(await import('/js/core/undo.js')).UndoStack.undo()"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    errs = []
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); pg.on('pageerror', lambda e: errs.append(str(e) + ' ' + (e.stack or '')[:300]))
    await pg.goto(URL); await ready(pg)
    ev = pg.evaluate
    doc = lambda i: ev(f"async()=>{{const d=(await {ST}).documents.find(x=>x.id==='{i}');return JSON.parse(JSON.stringify(d))}}")
    meta = lambda: ev(f"async()=>JSON.parse(JSON.stringify((await {ST}).meta))")
    async def rename(sel, value):
      await pg.fill(sel, value); await pg.press(sel, 'Tab'); await settle(pg)

    # ================= statuses =================
    await ev(OPEN, 'statuses'); await settle(pg)
    await rename('[data-st-name="1"]', 'First Pass')
    d2 = await doc('scene-2')
    check('rename status renames it on documents', d2['status'] == 'First Pass', d2['status'])
    await pg.keyboard.press('Escape'); await pg.click('.nav-rail [data-view="corkboard"]'); await settle(pg)
    pill = await ev("()=>[...document.querySelectorAll('.status-pill')].map(p=>[p.textContent,getComputedStyle(p).color])")
    check('cards show the new name in its colour', ['First Pass', 'rgb(255, 77, 157)'] in pill, pill)
    await ev(UNDO); await settle(pg)
    check('undo restores the old name', (await doc('scene-2'))['status'] == 'Draft' and await ev("async()=>(await import('/js/core/customize.js')).statusNames((await import('/js/core/state.js')).S.state.meta)[1]") == 'Draft')
    await ev(OPEN, 'statuses'); await settle(pg)
    await pg.click('[data-st-del="3"]'); await settle(pg)
    await pg.select_option('#cz-move-to', 'Final'); await pg.click('[data-confirm-del]'); await settle(pg)
    m = await meta(); d3 = await doc('scene-3')
    check('delete status moves its documents', [s['name'] for s in m['statuses']] == ['Outline', 'Draft', 'Needs Revision', 'Final'] and d3['status'] == 'Final', (d3['status'], [s['name'] for s in m['statuses']]))
    await ev(UNDO); await settle(pg)
    check('undo brings the status and its documents back', (await doc('scene-3'))['status'] == 'Revised' and await ev("async()=>(await import('/js/core/customize.js')).statusNames((await import('/js/core/state.js')).S.state.meta).length") == 5)
    await ev(OPEN, 'statuses'); await settle(pg)
    await pg.click('#cz-add-status'); await settle(pg)
    await pg.keyboard.type('With Beta Readers'); await pg.keyboard.press('Tab'); await settle(pg)
    await pg.select_option('[data-st-tone="5"]', 'violet'); await settle(pg)
    await pg.click('[data-st-move="5"][data-dir="-1"]'); await settle(pg)
    names = [s['name'] for s in (await meta())['statuses']]
    check('add, colour and reorder a status', names == ['Outline', 'Draft', 'Needs Revision', 'Revised', 'With Beta Readers', 'Final'], names)
    await pg.screenshot(path=OUT+'/cz_statuses.png')
    dup = await ev("()=>{const i=document.querySelector('[data-st-name=\"4\"]');i.value='draft';i.dispatchEvent(new Event('change'));return i.value}")
    check('duplicate names refused', dup == 'With Beta Readers', dup)

    # ================= labels =================
    await pg.click('#cz-add-label'); await settle(pg)
    await pg.keyboard.type('Cut candidate'); await pg.keyboard.press('Tab'); await settle(pg)
    labs = (await meta())['labels']
    check('add a label', len(labs) == 1 and labs[0]['name'] == 'Cut candidate', labs)
    await pg.keyboard.press('Escape'); await pg.click('[data-doc-id="scene-1"]'); await settle(pg)
    await pg.click('.insp-tab[data-insp="details"]'); await settle(pg)
    await pg.select_option('#in-label', labs[0]['id']); await settle(pg)
    check('label set from the Inspector', (await doc('scene-1')).get('label') == labs[0]['id'])
    check('Book shows a label dot', await ev("()=>!!document.querySelector('.book-row[data-doc-id=\"scene-1\"] .label-dot')"))
    await pg.click('.nav-rail [data-view="corkboard"]'); await settle(pg)
    check('card shows the label', await ev("()=>[...document.querySelectorAll('.label-chip')].some(c=>c.textContent==='Cut candidate')"))
    # collection by label
    await ev("async()=>(await import('/js/ui/dialogs.js')).openCollectionModal()"); await settle(pg)
    await pg.fill('#sc-name', 'Cuts'); await pg.select_option('#sc-label', labs[0]['id']); await settle(pg)
    check('collection filters by label', '1' in await ev("()=>document.getElementById('sc-count').textContent"))
    await pg.click('#sc-save'); await settle(pg)
    await ev(OPEN, 'statuses'); await settle(pg)
    await pg.click('[data-lb-del="0"]'); await settle(pg); await pg.click('[data-confirm-del]'); await settle(pg)
    cut = await meta()
    check('delete label clears documents and collections', 'label' not in await doc('scene-1') and not cut['labels'] and not any(c.get('label') for c in cut['smartCollections']))
    await ev(UNDO); await settle(pg)
    check('undo restores the label everywhere', (await doc('scene-1')).get('label') == labs[0]['id'] and any(c.get('label') == labs[0]['id'] for c in (await meta())['smartCollections']))

    # ================= fields =================
    await ev(OPEN, 'fields'); await settle(pg)
    await pg.click('#cz-add-field'); await settle(pg)
    await pg.keyboard.type('Season'); await pg.keyboard.press('Tab'); await settle(pg)
    await pg.select_option('[data-f-type="0"]', 'choice'); await settle(pg)
    await pg.fill('[data-f-opts="0"]', 'Spring, Summer, Hurricane, Summer'); await pg.press('[data-f-opts="0"]', 'Tab'); await settle(pg)
    await pg.click('#cz-add-field'); await settle(pg)
    await pg.keyboard.type('Tension'); await pg.keyboard.press('Tab'); await settle(pg)
    await pg.select_option('[data-f-type="1"]', 'number'); await settle(pg)
    f = (await meta())['customFields']
    check('add a pick-list and a number field', [(x['name'], x['type']) for x in f] == [('Season', 'choice'), ('Tension', 'number')] and f[0]['options'] == ['Spring', 'Summer', 'Hurricane'], f)
    await pg.screenshot(path=OUT+'/cz_fields.png')
    await pg.keyboard.press('Escape'); await pg.click('[data-doc-id="scene-1"]'); await settle(pg)
    await pg.select_option(f'[data-cf="{f[0]["id"]}"]', 'Hurricane'); await settle(pg)
    await pg.fill(f'[data-cf="{f[1]["id"]}"]', '4a.5.2'); await settle(pg)
    cf = (await doc('scene-1')).get('cf', {})
    check('fields filled in the Inspector (numbers cleaned)', cf.get(f[0]['id']) == 'Hurricane' and cf.get(f[1]['id']) == '4.52', cf)
    await pg.click('.nav-rail [data-view="outliner"]'); await settle(pg)
    heads = await ev("()=>[...document.querySelectorAll('.studio-table th')].map(t=>t.textContent)")
    check('fields become Outliner columns', 'Season' in heads and 'Tension' in heads, heads)
    cell = await ev("()=>[...document.querySelectorAll('.studio-table td')].some(t=>t.textContent==='Hurricane')")
    check('Outliner shows the value', cell)
    await ev("async()=>(await import('/js/ui/dialogs.js')).openCollectionModal()"); await settle(pg)
    await pg.select_option('#sc-field', f[0]['id']); await settle(pg); await pg.select_option('#sc-fv', 'Hurricane'); await settle(pg)
    check('collection filters by field', 'Matches 1 ' in await ev("()=>document.getElementById('sc-count').textContent"))
    await pg.keyboard.press('Escape')
    await ev(OPEN, 'fields'); await settle(pg)
    await pg.click('[data-f-del="0"]'); await settle(pg); await pg.click('[data-confirm-del]'); await settle(pg)
    check('delete field removes its values', f[0]['id'] not in (await doc('scene-1')).get('cf', {}))
    await ev(UNDO); await settle(pg)
    check('undo restores field and values', (await doc('scene-1')).get('cf', {}).get(f[0]['id']) == 'Hurricane' and len((await meta())['customFields']) == 2)

    # ================= sections =================
    await ev(OPEN, 'sections'); await settle(pg)
    await pg.click('#cz-add-sec'); await settle(pg)
    await pg.keyboard.type('Factions'); await pg.keyboard.press('Tab'); await settle(pg)
    await pg.fill('[data-s-item="3"]', 'Faction'); await pg.press('[data-s-item="3"]', 'Tab'); await settle(pg)
    await pg.select_option('[data-s-icon="3"]', 'flag'); await settle(pg)
    await pg.fill('[data-s-label="0"]', 'Cast'); await pg.press('[data-s-label="0"]', 'Tab'); await settle(pg)
    await pg.screenshot(path=OUT+'/cz_sections.png')
    await pg.keyboard.press('Escape'); await settle(pg)
    secs = await ev("()=>[...document.querySelectorAll('.book-sec > span')].map(s=>s.textContent)")
    check('Book shows renamed and new sections', secs[:5] == ['Manuscript', 'Cast', 'Locations', 'Research', 'Factions'], secs)
    key = (await meta())['sections'][-1]['key']
    await pg.click(f'[data-add-cat="{key}"]'); await settle(pg)
    nd = await ev(f"async()=>{{const s=await {ST};const d=s.documents.at(-1);return [d.title,d.category]}}")
    check('new note in the section', nd == ['New Faction', key], nd)
    await ev(f"""async()=>{{const s=await {ST};const a=await import('/js/ui/actions.js');const d=s.documents.at(-1);d.title='The Harbor Syndicate';
      const sc=s.documents.find(x=>x.id==='scene-2');sc.content+=' The [[The Harbor Syndicate]] watched.';(await import('/js/core/indexer.js')).ManuscriptIndexer.indexAll(s.documents);a.refreshAll()}}""")
    await pg.click('.nav-rail [data-view="analytics"]'); await settle(pg)
    await pg.click('[data-an-tab="continuity"]'); await settle(pg)
    check('tracked section appears in Who Appears Where', await ev("()=>[...document.querySelectorAll('.presence-map td:first-child')].some(t=>t.textContent.includes('Harbor Syndicate'))"))
    ac = await ev("async()=>{const w=await import('/js/core/customize.js');return w.itemNameOf((await import('/js/core/state.js')).S.state.meta, (await import('/js/core/state.js')).S.state.documents.at(-1).category)}")
    check('links and labels use the item name', ac == 'Faction', ac)
    await ev(OPEN, 'sections'); await settle(pg)
    await pg.click('[data-s-del="3"]'); await settle(pg); await pg.click('[data-confirm-del]'); await settle(pg)
    check('delete section files its notes in Research', await ev(f"async()=>(await {ST}).documents.at(-1).category") == 'research')
    await ev(UNDO); await settle(pg)
    check('undo restores the section and its notes', await ev(f"async()=>(await {ST}).documents.at(-1).category") == key and any(s['key'] == key for s in (await meta())['sections']))
    check('built-in sections cannot be deleted', await ev("()=>!document.querySelector('[data-s-del=\"0\"]')") if await ev("()=>!document.getElementById('modal-bg').classList.contains('hidden')") else True)
    await pg.keyboard.press('Escape')

    # ================= text =================
    await ev(OPEN, 'text'); await settle(pg)
    await pg.click('[data-font="book"]'); await settle(pg)
    for k, v in [('sizePx', '22'), ('measure', '44'), ('lineHeight', '2')]:
      await ev(f"()=>{{const r=document.querySelector('[data-type-key=\"{k}\"]');r.value='{v}';r.dispatchEvent(new Event('input'))}}")
    await pg.click('[data-para="indented"]'); await settle(pg)
    await pg.screenshot(path=OUT+'/cz_text.png')
    vars_ = await ev("()=>{const s=document.documentElement.style;return [s.getPropertyValue('--editor-font').slice(0,8),s.getPropertyValue('--editor-size'),s.getPropertyValue('--measure-k'),s.getPropertyValue('--editor-line'),document.documentElement.dataset.para]}")
    check('text settings applied', vars_ == ['Charter,', '22px', '44', '2', 'indented'], vars_)
    await pg.keyboard.press('Escape'); await pg.click('.nav-rail [data-view="editor"]'); await settle(pg)
    drift = await ev("()=>{const t=document.getElementById('mirror-textarea'),b=document.getElementById('mirror-backdrop');const a=getComputedStyle(t),c=getComputedStyle(b);return [a.fontFamily===c.fontFamily,a.fontSize===c.fontSize,a.lineHeight===c.lineHeight,a.paddingLeft===c.paddingLeft,t.scrollHeight===b.scrollHeight, a.fontSize]}")
    check('editor text and highlights stay aligned', drift[:5] == [True] * 5 and drift[5] == '22px', drift)
    await ev("async()=>(await import('/js/ui/read-through.js')).openReadThrough()"); await settle(pg)
    ind = await ev("()=>[...document.querySelectorAll('.rt-scene p')].slice(0,3).map(p=>getComputedStyle(p).textIndent)")
    check('Read Through paragraphs indented', ind[0] == '0px' and ind[1] != '0px', ind)
    await pg.keyboard.press('Escape')
    await ev(OPEN, 'text'); await settle(pg)
    nt = await ev("async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/core/prefs.js');const np=f.createBlankProject('poetry');return [p.scopeOf(np.meta,'typography'),p.scopedValue(np.meta,'typography')]}")
    check('new projects follow the all-projects text', nt[0] == 'all' and nt[1]['font'] == 'book' and nt[1]['sizePx'] == 22, nt)
    await pg.click('#cz-type-reset'); await settle(pg)
    check('reset text', await ev("()=>document.documentElement.style.getPropertyValue('--editor-size')") == '17px')
    await ev("async()=>(await import('/js/ui/actions.js')).setSize('lg')")
    check('Studio menu size buttons still work', await ev("()=>document.documentElement.style.getPropertyValue('--editor-size')") == '20px')
    await pg.keyboard.press('Escape')

    # ================= import safety =================
    rt = await ev(f"async()=>{{const z=await import('/js/core/sanitize.js');const r=z.sanitizeProject(JSON.parse(JSON.stringify(await {ST})));return r.ok && [r.project.meta.statuses.length, r.project.meta.labels.length, r.project.meta.customFields.length, r.project.meta.sections.length, r.project.documents.find(d=>d.id==='scene-1').cf ? 1 : 0]}}")
    check('everything survives export and re-import', rt == [6, 1, 2, 5, 1], rt)
    bad = await ev("""async()=>{const z=await import('/js/core/sanitize.js');const r=z.sanitizeProject({meta:{
        statuses:[{name:'A',tone:'red'},{name:'a',tone:'pink'},{name:' '}],labels:[{id:'l1',name:'X',tone:'gold'}],
        sections:[{key:'Bad Key',label:'x'},{key:'sec-1',label:'Ok',icon:'skull'}],customFields:[{id:'f1',name:'N',type:'script',scope:'nowhere'}],
        settings:{typography:{font:'comic',sizePx:400,lineHeight:'x'}}},
        documents:[{id:'d1',category:'gone',title:'',content:'',label:'nope',cf:{f1:'7',f9:'x'}}]});
      const m=r.project.meta,d=r.project.documents[0];return JSON.stringify([m.statuses,m.sections.map(s=>[s.key,s.icon]),m.customFields.map(f=>[f.type,f.scope]),m.settings.typography,d.category,d.label||null,d.cf])}""")
    check('malformed definitions cleaned on import', bad == '[[{"name":"A","tone":"slate"}],[["sec-1","notebook"]],[["text","manuscript"]],{"sizePx":28,"paraStyle":"spaced"},"research",null,{"f1":"7"}]', bad)

    # ================= phone =================
    ph = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pp = await ph.new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
    await pp.goto(URL); await ready(pp)
    await pp.evaluate(OPEN, 'statuses'); await settle(pp)
    over = await pp.evaluate("()=>{const c=document.querySelector('.modal-card');return [c.scrollWidth>c.clientWidth, document.documentElement.scrollWidth]}")
    check('panel fits a phone', over == [False, 390], over)
    await pp.screenshot(path=OUT+'/cz_phone.png')
    await pp.evaluate(OPEN, 'text'); await settle(pp)
    check('phone text size never below 16px (no iOS zoom)', await pp.evaluate("async()=>{(await import('/js/ui/actions.js')).setTypography({sizePx:13});return document.documentElement.style.getPropertyValue('--editor-size')}") == '16px')

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
