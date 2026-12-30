from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time, json
from playwright.async_api import async_playwright
srv = serve('9122', APP)
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{str(d)[:300]}]' if d != '' else ''))
PR = "(await import('/js/core/prefs.js'))"
ST = "(await import('/js/core/state.js')).S.state"
IDB_GET = """()=>new Promise(res=>{const r=indexedDB.open('fable_library',1);r.onsuccess=()=>{const g=r.result.transaction('kv','readonly').objectStore('kv').get('library');g.onsuccess=()=>res(g.result?g.result.value:null)}})"""

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('http://localhost:9122/index.html?action=open'); await ready(pg)
    ev = pg.evaluate
    w = lambda ms=250: settle(pg, saves=ms >= 350)

    check('library loaded from its database at start', await ev(f"async()=>{PR}.libraryInDatabase()"))
    # a scene template and a preset
    await ev(f"async()=>{{const p={PR};const m={ST}.meta;p.addLibraryItem(m,'sceneTemplates',{{name:'Opener',title:'Opener',content:'x'}},'all');p.addLibraryItem(m,'exportPresets',{{name:'Contest',format:'md'}},'all');}}")
    await w(300)
    idb = await ev(IDB_GET)
    ls = await ev("()=>JSON.parse(localStorage.getItem('fable_prefs_v1'))")
    check('library saved in the database', idb and [t['name'] for t in idb['sceneTemplates']] == ['Opener'] and idb['exportPresets'][0]['name'] == 'Contest', idb and list(idb))
    check('local storage keeps only the small settings', 'library' not in ls and 'typography' in ls, list(ls))

    # a large project template, with text, well past what local storage allows
    big = await ev(f"""async()=>{{const s={ST};const d=s.documents.find(x=>x.id==='scene-1');d.content=('The rain came in sideways off the bay. ').repeat(80000);
      const t=await import('/js/ui/templates-ui.js');const r=await t.saveProjectTemplate({{name:'Big book',withText:true}});return [r.ok, r.error||'', JSON.stringify({PR}.prefs().library.projectTemplates).length]}}""")
    check('a 3 MB project template with text saves', big[0] and big[2] > 3_000_000, big)
    await w(500)
    idb = await ev(IDB_GET)
    check('and is in the database', idb and len(idb['projectTemplates']) == 1)

    # carrying over a library that was in local storage before this version
    mig = await ev(f"""async()=>{{const p={PR};
      localStorage.setItem('fable_prefs_v1', JSON.stringify({{library:{{beatSheets:[{{name:'Old sheet',beats:[{{name:'Beat'}}]}}]}}}}));
      await new Promise(res=>{{const r=indexedDB.open('fable_library',1);r.onsuccess=()=>{{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').delete('library');tx.oncomplete=res}}}});
      p.resetPrefsCache();const ok=await p.loadLibrary();await new Promise(r=>setTimeout(r,200));
      return [ok,p.prefs().library.beatSheets.map(x=>x.name),JSON.parse(localStorage.getItem('fable_prefs_v1')).library===undefined]}}""")
    idb = await ev(IDB_GET)
    check('an older library carries over to the database', mig[0] and mig[1] == ['Old sheet'] and mig[2] and idb['beatSheets'][0]['name'] == 'Old sheet', [mig, idb and idb['beatSheets']])

    # ---------- backups ----------
    await ev(f"async()=>{{const p={PR};const m={ST}.meta;p.addLibraryItem(m,'exportPresets',{{name:'Agent pack',format:'docx'}},'all');p.prefs().lenses.watchWords=[{{word:'suddenly'}}];p.savePrefs();}}")
    backup = await ev("async()=>JSON.stringify(await (await import('/js/features/backup.js')).buildBackupFile())")
    bk = json.loads(backup)
    check('backup holds the settings', bk['settings']['format'] == 'fable-settings' and bk['settings']['prefs']['library']['exportPresets'][0]['name'] == 'Agent pack' and bk['settings']['prefs']['lenses']['watchWords'] == [{'word': 'suddenly'}])
    check('backup format version unchanged, so older Fable still reads it', bk['formatVersion'] == 1)
    # a different device: empty settings, then restore
    await ev(f"async()=>{{const p={PR};p.replacePrefs({{}});}}"); await w(300)
    await ev("async(t)=>{const b=await import('/js/features/backup.js');b.openRestoreModal(b.readBackupFile(t),'Fable Backup.fablebackup')}", backup); await w()
    row = await ev("()=>[!!document.getElementById('rs-settings'), document.getElementById('rs-settings')?.closest('label').innerText]")
    check('Restore offers the settings', row[0] and 'export preset' in row[1], row)
    await ev("()=>{document.querySelectorAll('[data-rcheck]').forEach(c=>{c.checked=false;c.dispatchEvent(new Event('change'))})}")
    btn = await ev("()=>[document.getElementById('rs-go').disabled, document.getElementById('rs-go').textContent]")
    check('settings alone can be restored', btn == [False, 'Restore settings'], btn)
    await pg.click('#rs-go'); await w(600)
    got = await ev(f"async()=>{{const p={PR}.prefs();return [p.library.exportPresets.map(x=>x.name),p.library.projectTemplates.length,p.lenses.watchWords.length]}}")
    check('“Add” brings templates and presets, keeps other settings', got == [['Agent pack'], 0, 0], got)
    # again with "Use all its settings"
    await ev("async(t)=>{const b=await import('/js/features/backup.js');b.openRestoreModal(b.readBackupFile(t),'x')}", backup); await w()
    await ev("()=>{document.querySelectorAll('[data-rcheck]').forEach(c=>{c.checked=false;c.dispatchEvent(new Event('change'))})}")
    await pg.select_option('#rs-settings-mode', 'all'); await w()
    check('a note says what “all” replaces', await ev("()=>!document.getElementById('restore-settings-note').classList.contains('hidden')"))
    await pg.click('#rs-go'); await w(600)
    got = await ev(f"async()=>{{const p={PR}.prefs();return [p.library.exportPresets.length,p.lenses.watchWords.map(w=>w.word)]}}")
    check('“Use all” replaces lens words too, without doubling presets', got == [1, ['suddenly']], got)
    await ev("()=>{const b=[...document.querySelectorAll('.toast .toast-btn')].pop();b&&b.click()}"); await w()
    check('Undo settings', await ev(f"async()=>{PR}.prefs().lenses.watchWords.length") == 0)

    # projects and settings together
    await ev("async(t)=>{const b=await import('/js/features/backup.js');b.openRestoreModal(b.readBackupFile(t),'x')}", backup); await w()
    check('button names both', await ev("()=>document.getElementById('rs-go').textContent") == 'Restore 1 project and settings')
    await pg.click('#rs-go'); await w(1500)
    check('restores the project as a copy too', await ev("async()=>(await import('/js/core/registry.js')).Projects.list().length") == 2)

    # an older backup, and a damaged settings section
    old = dict(bk); old.pop('settings')
    await ev("async(t)=>{const b=await import('/js/features/backup.js');b.openRestoreModal(b.readBackupFile(t),'x')}", json.dumps(old)); await w()
    check('an older backup restores as before (no settings row)', await ev("()=>!document.getElementById('rs-settings') && document.getElementById('rs-go').textContent.startsWith('Restore 1 project')"))
    await pg.keyboard.press('Escape')
    bad = dict(bk); bad['settings'] = {'format': 'fable-settings', 'prefs': 'nonsense'}
    r = await ev("async(t)=>{const b=await import('/js/features/backup.js');const r=b.readBackupFile(t);return [r.ok,r.items.length,r.settings]}", json.dumps(bad))
    check('a damaged settings section is left out, projects still restore', r == [True, 1, None], r)

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
