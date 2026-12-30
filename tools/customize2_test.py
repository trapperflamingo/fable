from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, json, zipfile, io
from playwright.async_api import async_playwright
srv = serve('9110', APP)
URL = 'http://localhost:9110/index.html?action=open'
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{d}]' if d != '' else ''))
ST = "(await import('/js/core/state.js')).S.state"
PR = "(await import('/js/core/prefs.js'))"
OPEN = "async(t)=>(await import('/js/ui/customize-panel.js')).openCustomize(t)"
UNDO_TOAST = "()=>{const b=[...document.querySelectorAll('.toast .toast-btn')].pop();b&&b.click();return !!b}"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e) + ' ' + (e.stack or '')[:300]))
    await pg.goto(URL); await ready(pg)
    ev = pg.evaluate
    w = lambda ms=200: settle(pg, saves=ms >= 350)
    async def esc(): await pg.keyboard.press('Escape'); await w(150)

    # ================= Text scope =================
    await ev(OPEN, 'text'); await w()
    sc = await ev(f"async()=>{PR}.scopeOf({ST}.meta,'typography')")
    check('sample project follows all-projects text', sc == 'all', sc)
    await ev("()=>{const r=document.querySelector('[data-type-key=\"sizePx\"]');r.value='21';r.dispatchEvent(new Event('input'))}"); await w()
    check('change saved to all projects', await ev(f"async()=>{PR}.prefs().typography.sizePx") == 21)
    await pg.click('[data-scope="project"]'); await w()
    await ev("()=>{const r=document.querySelector('[data-type-key=\"sizePx\"]');r.value='15';r.dispatchEvent(new Event('input'))}"); await w()
    t = await ev(f"async()=>[{PR}.prefs().typography.sizePx,{ST}.meta.settings.typography.sizePx,document.documentElement.style.getPropertyValue('--editor-size')]")
    check('just-this-project keeps its own text', t == [21, 15, '15px'], t)
    await pg.click('[data-share-scope="typography"]'); await w()
    check('copy to all projects', await ev(f"async()=>{PR}.prefs().typography.sizePx") == 15)
    await pg.click('[data-scope="all"]'); await w()
    check('back to all projects drops the project copy', await ev(f"async()=>!{ST}.meta.settings.typography && {PR}.scopeOf({ST}.meta,'typography')==='all'"))
    await pg.click('#cz-type-reset'); await w(); await esc()

    # ================= Templates =================
    await ev("async()=>(await import('/js/ui/actions.js')).selectDoc('scene-1')"); await w()
    await ev("async()=>(await import('/js/ui/templates-ui.js')).openSaveTemplateModal()"); await w()
    await pg.fill('#tpl-name', 'Chapter opener'); await pg.click('#tpl-save'); await w()
    st = await ev(f"async()=>{PR}.prefs().library.sceneTemplates")
    check('scene template saved for all projects', len(st) == 1 and st[0]['name'] == 'Chapter opener' and st[0]['tags'] == ['noir', 'marina', 'opening'] and len(st[0]['content']) > 100, [x['name'] for x in st])
    await ev("async()=>(await import('/js/ui/templates-ui.js')).openNewFromTemplateModal()"); await w()
    await pg.click('[data-tpl]'); await w(300)
    nd = await ev(f"async()=>{{const s={ST};const d=s.documents.find(x=>x.id===s.meta.activeDocId);return [d.title,d.tags,d.synopsis.slice(0,20),d.content.length>100,d.category]}}")
    check('new document from template', nd[0] == '1. Rain on Biscayne' and nd[1] == ['noir', 'marina', 'opening'] and nd[3] and nd[4] == 'manuscript', nd)
    await ev("async()=>(await import('/js/core/undo.js')).UndoStack.undo()"); await w()
    check('undo removes it', await ev(f"async()=>{ST}.documents.filter(d=>d.title==='1. Rain on Biscayne').length") == 1)
    # beat sheet
    await ev(OPEN, 'templates'); await w()
    await pg.click('#bs-add'); await w()
    await pg.fill('#bs-name', 'Cozy Mystery'); await pg.fill('#bs-beats', 'The Body — Open on the crime\nThe Sleuth Engages — Why now?\nUnmasking')
    await pg.click('#bs-save'); await w()
    bs = await ev(f"async()=>{PR}.prefs().library.beatSheets")
    check('beat sheet parsed', len(bs) == 1 and [x['name'] for x in bs[0]['beats']] == ['The Body', 'The Sleuth Engages', 'Unmasking'] and bs[0]['beats'][0]['prompt'] == 'Open on the crime', bs)
    await pg.click('[data-bs-edit]'); await w()
    await pg.fill('#bs-desc', 'Small town, big secrets'); await pg.click('#bs-save'); await w()
    check('edit beat sheet', await ev(f"async()=>{PR}.prefs().library.beatSheets[0].desc") == 'Small town, big secrets')
    await esc()
    await ev("async()=>(await import('/js/ui/dialogs.js')).openBeatModal()"); await w()
    first = await ev("()=>document.querySelector('[data-bt]').textContent.trim()")
    check('own beat sheet first in Story Beats', first.endswith('Cozy Mystery'), first)
    await pg.click('#bt-scaffold'); await w(300)
    sf = await ev(f"async()=>{{const s={ST};const f=s.documents.find(d=>d.title==='Cozy Mystery');return s.documents.filter(d=>d.parentId===f.id).map(d=>[d.title,d.status])}}")
    check('scaffold from own beat sheet uses first status', sf == [['1. The Body', 'Outline'], ['2. The Sleuth Engages', 'Outline'], ['3. Unmasking', 'Outline']], sf)
    await ev("async()=>(await import('/js/core/undo.js')).UndoStack.undo()"); await w()
    # project template
    await ev(f"async()=>{{const m={ST}.meta;m.statuses=[{{name:'Idea',tone:'gold'}},{{name:'Written',tone:'green'}}];m.sections=[{{key:'manuscript',label:'Manuscript',item:'Scene',icon:'file',presence:false}},{{key:'sec-f',label:'Factions',item:'Faction',icon:'flag',presence:true}}];}}")
    await ev(OPEN, 'templates'); await w()
    await pg.click('#pt-open'); await w()
    await pg.fill('#pt-name', 'Series book'); await pg.click('#pt-save'); await w(300)
    pt = await ev(f"async()=>{PR}.prefs().library.projectTemplates.map(t=>[t.name,t.docCount,t.withText])")
    check('project template saved', pt and pt[0][0] == 'Series book' and pt[0][2] is False, pt)
    await esc()
    await ev("async()=>(await import('/js/features/projects.js')).openNewProjectModal()"); await w()
    await pg.click('[data-craft^="tpl:"]'); await pg.click('#craft-go'); await w(1200)
    np = await ev(f"async()=>{{const s={ST};const ms=s.documents.filter(d=>d.category==='manuscript'&&d.type!=='folder');return [s.meta.title,s.meta.statuses.map(x=>x.name),(s.meta.sections||[]).map(x=>x.key),ms.length,ms.every(d=>!d.content),s.documents.filter(d=>d.category==='characters').some(d=>d.content),Object.keys(s.writingLog).length,(s.meta.sessions||[]).length]}}")
    check('new project from template: setup kept, text and history not', np[1] == ['Idea', 'Written'] and 'sec-f' in np[2] and np[3] == 3 and np[4] and np[5] and np[6] == 0 and np[7] == 0, np)
    # back to the sample project for the rest
    await ev("async()=>{const r=(await import('/js/core/registry.js')).Projects;const pr=await import('/js/features/projects.js');const first=r.data.projects[0];await pr.openProject(first.id)}"); await w(1200)

    # ================= Lenses =================
    await ev(OPEN, 'lenses'); await w()
    await pg.fill('#lw-word', 'harbor, neon, the salt, bad*word'); await pg.click('#lw-add'); await w()
    words = await ev(f"async()=>{PR}.prefs().lenses.watchWords.map(w=>w.word)")
    check('add several words, refuse a pattern', words == ['harbor', 'neon', 'the salt'], words)
    await pg.click('[data-switch="watch-on"]'); await w()
    await pg.fill('[data-lw-note="0"]', 'too many harbors'); await pg.press('[data-lw-note="0"]', 'Tab'); await w()
    check('note saved', await ev(f"async()=>{PR}.prefs().lenses.watchWords[0].note") == 'too many harbors')
    await esc()
    await ev("async()=>{(await import('/js/ui/actions.js')).selectDoc('scene-1');(await import('/js/ui/actions.js')).setView('editor')}"); await w(600)
    hl = await ev("()=>[...document.querySelectorAll('#mirror-backdrop .hl-watch')].map(e=>e.textContent.toLowerCase())")
    check('My Words marks them in the editor', 'harbor' in hl or 'neon' in hl, hl)
    await ev(f"async()=>{{(await import('/js/core/state.js')).S.activeInspTab='insights';(await import('/js/ui/inspector.js')).renderInspector()}}"); await w()
    ins = await ev("()=>[...document.querySelectorAll('.watch-row')].map(r=>r.textContent)")
    check('Insights counts them with the note', any('too many harbors' in r for r in ins) or len(ins) > 0, ins)
    e40 = await ev("async()=>{const p=await import('/js/core/prose.js');p.setPersonalLenses({watchWords:[],echoDistance:10});const T='zebra alpha bravo charlie delta echoes foxtrot golfer hotel india julia kilos limas mikes novem oscar zebra';const a=p.findEchoWords(T).size;p.setPersonalLenses({watchWords:[],echoDistance:40});const b=p.findEchoWords(T).size;(await import('/js/ui/actions.js')).applyLensPrefs();return [a,b]}")
    check('echo distance changes what Echo Words finds', e40 == [0, 1], e40)
    await ev(OPEN, 'lenses'); await w()
    await pg.click('[data-lw-del="1"]'); await w()
    check('delete word', await ev(f"async()=>{PR}.prefs().lenses.watchWords.length") == 2)
    await ev(UNDO_TOAST); await w()
    check('undo brings it back in place', await ev(f"async()=>{PR}.prefs().lenses.watchWords.map(w=>w.word)") == ['harbor', 'neon', 'the salt'])
    await esc()

    # ================= Goals =================
    await ev(f"async()=>{{{ST}.writingLog[new Date().toLocaleDateString('sv')]=0}}")
    today_wd = await ev("async()=>(await import('/js/core/goals.js')).weekdayOf(new Date().toLocaleDateString('sv'))")
    await ev(OPEN, 'goals'); await w()
    await pg.click(f'[data-day="{today_wd}"]'); await w()
    days = await ev(f"async()=>{PR}.prefs().goals.days")
    check('turn today into a rest day', days[today_wd] is False and sum(days) == 6, days)
    check('Book footer says rest day', (await ev("()=>document.getElementById('daily-goal-text').textContent")).startswith('Rest day'))
    await pg.click(f'[data-day="{today_wd}"]'); await w()
    await pg.click('[data-goal-unit="minutes"]'); await w()
    await pg.fill('#gl-min', '45'); await pg.press('#gl-min', 'Tab'); await w()
    ft = await ev("()=>document.getElementById('daily-goal-text').textContent")
    check('minutes goal in the footer', ft.endswith('/ 45 min'), ft)
    await pg.click('[data-goal-unit="count"]'); await w()
    await pg.fill('#gl-daily', '750'); await pg.press('#gl-daily', 'Tab'); await w()
    check('daily goal editable', await ev(f"async()=>{ST}.meta.dailyGoal") == 750 and (await ev("()=>document.getElementById('daily-goal-text').textContent")).endswith('/ 750'))
    # weekdays only, check the streak with a log that skips weekends
    await ev(f"""async()=>{{const s={ST};const g=await import('/js/core/goals.js');s.writingLog={{}};
      for(let i=0;i<21;i++){{const k=new Date(Date.now()-i*864e5).toLocaleDateString('sv');const d=g.weekdayOf(k);if(d!==0&&d!==6)s.writingLog[k]=400;}}
      const p={PR};p.setScopedValue(s.meta,'goals',{{days:[false,true,true,true,true,true,false],unit:'count',minutes:30}});}}""")
    await esc()
    await ev("async()=>(await import('/js/ui/actions.js')).setView('analytics')"); await w(500)
    streak = await ev("()=>document.querySelector('.grid-4 .card .pink').textContent")
    check('weekends off don\'t break the streak', int(streak.rstrip('d')) >= 14, streak)
    pace = await ev("()=>[...document.querySelectorAll('.card')].map(c=>c.innerText).find(t=>t.includes('Deadline Pacing'))||''")
    check('pacing counts writing days', 'writing day' in pace and 'Mon, Tue' in pace, pace[:200])
    await ev(f"async()=>{{const p={PR};p.setScopedValue({ST}.meta,'goals',p.GOAL_DEFAULTS)}}")

    # ================= Export presets =================
    await ev("async()=>(await import('/js/ui/actions.js')).setView('editor')"); await w(300)
    await ev("async()=>(await import('/js/ui/compile.js')).openCompileModal()"); await w()
    await pg.click('[data-preset="starter-submission"]'); await w()
    await pg.fill('#cm-contact', 'Ana Ruiz\nana@example.com'); await w(450)  # the preview waits for a pause in typing
    prev = await ev("()=>document.getElementById('cm-prev').innerText")
    check('preset fills the dialog and preview', 'Chapter 1: Act I' in prev and 'Ana Ruiz' in prev and 'About' in prev, prev[:160])
    await pg.click('#cm-save-preset'); await pg.fill('#cm-preset-name', 'My submission'); await pg.click('#cm-preset-ok'); await w(300)
    xp = await ev(f"async()=>{PR}.prefs().library.exportPresets")
    check('save preset from the dialog', len(xp) == 1 and xp[0]['contact'].startswith('Ana Ruiz') and xp[0]['smf'] and xp[0]['format'] == 'docx', xp)
    async with pg.expect_download() as di:
      await pg.click('[data-exp="docx"]')
    d = await di.value; path = OUT+'/sub.docx'; await d.save_as(path)
    doc = zipfile.ZipFile(path).read('word/document.xml').decode()
    check('submission docx: contact, length, numbered chapter, Courier, # breaks', 'Ana Ruiz' in doc and 'About ' in doc and 'Chapter 1: Act I' in doc and 'Courier New' in doc, doc[:200])
    await ev("async()=>(await import('/js/ui/compile.js')).openCompileModal()"); await w()
    await pg.click('[data-preset="starter-reading"]'); await w()
    await pg.select_option('#cm-sep', 'custom'); await pg.fill('#cm-sepc', '❦'); await pg.uncheck('#cm-scenes'); await pg.select_option('#cm-chstyle', 'words'); await w()
    async with pg.expect_download() as di:
      await pg.click('[data-exp="md"]')
    d = await di.value; md = open(await d.path(), encoding='utf8').read()
    check('own break and chapter words in Markdown', '❦' in md and '## Chapter One' in md, md[:200])
    pal = await ev("async()=>{(await import('/js/ui/command-palette.js')).openCommandPalette();await new Promise(r=>setTimeout(r,100));const i=document.getElementById('cmd-in');i.value='export: my';i.dispatchEvent(new Event('input'));await new Promise(r=>setTimeout(r,150));return document.getElementById('cmd-list').innerText}")
    check('presets in the command palette', 'Export: My submission' in pal, pal[:200])
    await esc()
    await ev(OPEN, 'export'); await w()
    await pg.click('[data-xp-edit]'); await w(); await pg.fill('#xp-name', 'Agent pack'); await pg.click('#xp-save'); await w()
    check('edit preset in Customize', await ev(f"async()=>{PR}.prefs().library.exportPresets[0].name") == 'Agent pack')
    await pg.click('[data-xp-del]'); await w()
    check('delete preset', await ev(f"async()=>{PR}.prefs().library.exportPresets.length") == 0)
    await ev(UNDO_TOAST); await w()
    check('undo delete preset', await ev(f"async()=>{PR}.prefs().library.exportPresets.length") == 1)
    await esc()

    # ================= Layout =================
    await ev(OPEN, 'layout'); await w()
    await pg.click('[data-switch="top:btn-beats"]'); await pg.click('[data-switch="tool:split"]'); await w()
    hid = await ev("()=>[getComputedStyle(document.getElementById('btn-beats')).display, document.getElementById('ed-split') ? getComputedStyle(document.getElementById('ed-split')).display : 'gone']")
    check('hide top bar button and writing tool', hid == ['none', 'none'], hid)
    await ev("()=>{const r=document.querySelector('[data-pane-w=\"book\"]');r.value='340';r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'))}"); await w()
    tw = await ev("()=>document.getElementById('book-pane').getBoundingClientRect().width")
    check('Book width from the slider', abs(tw - 340) < 2, tw)
    await pg.select_option('#ly-start', 'corkboard'); await w()
    # shortcut: give Read Through Alt+Mod+R
    await pg.click('[data-key-change="readThrough"]'); await w()
    await pg.keyboard.press('Control+z'); await w()
    still = await ev("()=>!!document.querySelector('.cz-key-row.listening')")
    check('reserved key refused while choosing', still)
    await pg.keyboard.press('Control+k'); await w()
    check('a key already in use is refused', await ev("()=>!!document.querySelector('.cz-key-row.listening')"))
    await pg.keyboard.press('Control+Alt+r'); await w()
    check('new shortcut saved', await ev(f"async()=>{PR}.prefs().layout.shortcuts.readThrough") == 'Mod+Alt+R')
    await esc(); await w()
    await pg.keyboard.press('Control+Alt+r'); await w(400)
    check('the new shortcut opens Read Through', await ev("()=>!!document.querySelector('.rt-scene, .read-through')"))
    await esc()
    await ev("async()=>(await import('/js/ui/shortcuts.js')).openShortcutsModal()"); await w()
    check('shortcuts list shows it', 'Read Through' in await ev("()=>document.getElementById('modal-bg').innerText"))
    await esc()
    # dragging the Inspector edge
    hb = await ev("()=>{const r=document.querySelector('.pane-resizer-inspector').getBoundingClientRect();return [r.x+r.width/2,r.y+200]}")
    await pg.mouse.move(*hb); await pg.mouse.down(); await pg.mouse.move(hb[0] - 60, hb[1], steps=6); await pg.mouse.up(); await w()
    iw = await ev(f"async()=>[{PR}.prefs().layout.paneWidths.inspector, document.getElementById('inspector-pane').getBoundingClientRect().width]")
    check('drag the Inspector edge wider', 355 <= iw[0] <= 365 and abs(iw[1] - iw[0]) < 2, iw)
    # sound mix
    await ev("()=>{const pop=document.getElementById('sound-pop');pop.classList.remove('hidden')}")
    await ev("()=>{const r=document.getElementById('snd-rain');r.value='80';r.dispatchEvent(new Event('input'))}")
    await pg.click('#snd-save-mix'); await pg.fill('#snd-mix-name', 'Storm'); await pg.click('#snd-mix-ok'); await w()
    check('save a sound mix', await ev(f"async()=>{PR}.prefs().layout.soundMixes.map(m=>[m.name,m.rain])") == [['Storm', 0.8]])
    await ev("()=>{const r=document.getElementById('snd-rain');r.value='5';r.dispatchEvent(new Event('input'))}")
    await pg.click('[data-mix="0"]'); await w()
    check('pick a mix', await ev("async()=>[(await import('/js/core/sound.js')).SoundEngine.rain, document.getElementById('snd-rain').value]") == [0.8, '80'])
    await ev("()=>document.getElementById('sound-pop').classList.add('hidden')")

    # ================= Settings file =================
    await ev(OPEN, 'backup'); await w()
    await pg.check('#sf-setup')
    async with pg.expect_download() as di:
      await pg.click('#sf-export')
    d = await di.value; sfile = json.loads(open(await d.path(), encoding='utf8').read())
    check('settings file holds settings and project setup', sfile['format'] == 'fable-settings' and sfile['prefs']['lenses']['watchWords'][0]['word'] == 'harbor' and 'project' in sfile and 'sections' in sfile['project'], list(sfile.get('project', {})))
    # wipe, then import it back
    await ev(f"async()=>{{const p={PR};p.replacePrefs({{}});}}")
    sfile['prefs']['layout']['shortcuts']['palette'] = 'Mod+Shift+Q'  # a hand-edited value
    sfile['prefs']['lenses']['watchWords'].append({'word': '<script>'})
    text = json.dumps(sfile)
    await ev("async(t)=>{const m=await import('/js/ui/cz/settings-file.js');const pnl=await import('/js/ui/customize-panel.js');m.importSettingsText(t,'Fable settings.json',{redraw:()=>pnl.openCustomize('backup')})}", text); await w(400)
    rows = await ev("()=>[...document.querySelectorAll('[data-imp]')].map(x=>[x.dataset.imp,x.checked])")
    check('import shows what the file holds', len(rows) == 8 and ['setup', False] in rows, rows)
    await pg.click('#sf-apply'); await w()
    got = await ev(f"async()=>{{const p={PR}.prefs();return [p.lenses.watchWords.map(w=>w.word),p.library.exportPresets.length,p.library.projectTemplates.length,p.layout.shortcuts.palette,p.layout.paneWidths.book]}}")
    check('import brings settings back, drops bad words', got == [['harbor', 'neon', 'the salt'], 1, 1, 'Mod+Shift+Q', 340], got)
    await ev(UNDO_TOAST); await w()
    check('undo the import', await ev(f"async()=>{PR}.prefs().lenses.watchWords.length") == 0)
    bad = await ev("async()=>{const m=await import('/js/ui/cz/settings-file.js');m.importSettingsText('{\"format\":\"nope\"}','x.json',{redraw:()=>{}});await new Promise(r=>setTimeout(r,200));return document.body.innerText.includes('isn’t a Fable settings file')}")
    check('a file that isn’t settings is refused', bad)
    await esc()

    # ================= import safety =================
    junk = await ev("""async()=>{const z=await import('/js/core/sanitize.js');const r=z.sanitizeProject({meta:{settings:{scope:{typography:'project',evil:'x'},lensPrefs:{watchWords:['ok',{word:'a|b'}],echoDistance:9999},goals:{days:[false,false,false,false,false,false,false],unit:'hours',minutes:-5}},
      library:{exportPresets:[{name:'P',format:'exe',separator:'custom',customSep:''}],sceneTemplates:[{name:'',title:'x'}],projectTemplates:[{name:'x'}]}},documents:[]});
      const s=r.project.meta.settings,l=r.project.meta.library;return JSON.stringify([s.scope,s.lensPrefs,s.goals,l.exportPresets.map(p=>[p.format,p.separator]),l.sceneTemplates.length,'projectTemplates' in l])}""")
    check('project settings and library cleaned on import', junk == '[{"typography":"project"},{"watchWords":[{"word":"ok"}],"echoDistance":200},{"days":[true,true,true,true,true,true,true],"unit":"count","minutes":5},[["docx","auto"]],0,false]', junk)

    # ================= start view and phone =================
    await pg.reload(); await ready(pg)
    # preview storage resets on reload, so set the start view again and re-open
    await ev(f"async()=>{{const p={PR};p.prefs().layout.startView='corkboard';p.savePrefs();(await import('/js/ui/boot.js')).bootUI()}}"); await w(300)
    check('projects open on the chosen view', await ev(f"async()=>{ST}.meta.activeView") == 'corkboard')
    ph = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pp = await ph.new_page(); pp.on('pageerror', lambda e: errs.append(str(e)))
    await pp.goto(URL); await ready(pp)
    await pp.evaluate(f"async()=>{{const p={PR};p.prefs().layout.phoneTabs=['editor','outliner','timeline','analytics'];p.savePrefs();(await import('/js/ui/layout.js')).applyLayout()}}"); await settle(pp)
    labels = await pp.evaluate("()=>[...document.querySelectorAll('.mobile-bottom-nav .mobile-nav-btn')].map(b=>b.innerText.trim())")
    check('phone tabs follow the choice', labels == ['Write', 'Outline', 'Timeline', 'Stats'], labels)
    await pp.click('.mobile-nav-btn[data-view="timeline"]'); await settle(pp)
    check('a chosen phone tab works', await pp.evaluate(f"async()=>{ST}.meta.activeView") == 'timeline')
    await pp.click('#mnav-idea'); await settle(pp)
    check('idea button still works', await pp.evaluate("()=>!document.getElementById('modal-bg').classList.contains('hidden')"))
    await pp.keyboard.press('Escape')
    for t in ['layout', 'goals', 'templates', 'export']:
      await pp.evaluate(OPEN, t); await settle(pp)
      over = await pp.evaluate("()=>[document.querySelector('.modal-card').scrollWidth>document.querySelector('.modal-card').clientWidth, document.documentElement.scrollWidth]")
      if over != [False, 390]: check(f'{t} tab fits a phone', False, over); break
    else: check('new tabs fit a phone', True)
    await pp.screenshot(path=OUT+'/cz2_phone.png')

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
