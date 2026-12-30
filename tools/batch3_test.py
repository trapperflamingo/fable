from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9102', APP)
results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    await pg.goto('http://localhost:9102/index.html?action=open'); await ready(pg)
    ev = pg.evaluate
    shot = lambda n: pg.screenshot(path=f'{OUT}/b3_{n}.png')

    # ---- Inspector fields (novel) ----
    await pg.click('.insp-tab[data-insp="details"]'); await settle(pg)
    labels = await ev("()=>[...document.querySelectorAll('#inspector-body .label-xs')].map(e=>e.textContent.trim())")
    check('novel fields', all(x in labels for x in ['POV', 'Story Date', 'Story Beat', 'Tags', 'Target (words)']), labels)
    tags = await ev("()=>[...document.querySelectorAll('#in-tags .tag-pill')].map(e=>e.firstChild.textContent)")
    check('existing tags shown', tags == ['noir', 'marina', 'opening'], tags)

    # add tags: Enter, comma, case reuse of existing tag
    await pg.click('#in-tag-in'); await pg.keyboard.type('Harbor'); await pg.keyboard.press('Enter')
    await pg.keyboard.type('FLASHBACK,'); await settle(pg)
    tags = await ev("()=>[...document.querySelectorAll('#in-tags .tag-pill')].map(e=>e.firstChild.textContent)")
    # 'harbor' already exists on a location note, so typed 'Harbor' takes that spelling.
    check('add tags + reuse spelling', tags == ['noir', 'marina', 'opening', 'harbor', 'flashback'], tags)
    await pg.keyboard.press('Backspace'); await settle(pg)
    await pg.click('#in-tags [data-untag="noir"]'); await settle(pg)
    tags = await ev("()=>[...document.querySelectorAll('#in-tags .tag-pill')].map(e=>e.firstChild.textContent)")
    check('remove tags (backspace + x)', tags == ['marina', 'opening', 'harbor'], tags)

    # target
    await pg.fill('#in-target', '500'); await settle(pg)
    stat = await ev("()=>document.getElementById('ed-stat-words').textContent")
    prog = await ev("()=>document.getElementById('in-target-prog').innerText")
    check('target in status bar', '/ 500 words (' in stat, stat)
    check('target progress', 'of 500 words' in prog, prog.replace('\n', ' '))
    await shot('details')
    await pg.fill('#in-target', ''); await settle(pg)
    check('target cleared', await ev("()=>!document.getElementById('ed-stat-words').textContent.includes('/') && document.getElementById('in-target-prog').classList.contains('hidden')"))

    # ---- Smart collections ----
    cnt = await ev("()=>document.querySelector('[data-col-count=\"sc-flashback\"]').textContent")
    check('tag collection count', cnt == '1', cnt)
    await pg.hover('[data-col-id="sc-flashback"]'); await pg.click('[data-edit-col="sc-flashback"]'); await settle(pg)
    active = await ev("()=>document.querySelector('[data-col-id=\"sc-flashback\"]').classList.contains('active')")
    check('edit button does not open collection', not active)
    check('edit dialog title', 'Edit Smart Collection' in await ev("()=>document.getElementById('modal-bg').innerText"))
    await pg.click('[data-sc-tag="flashback"]'); await settle(pg)
    c0 = await ev("()=>document.getElementById('sc-count').textContent")
    await pg.click('[data-sc-tag="clue"]'); await settle(pg)
    c1 = await ev("()=>document.getElementById('sc-count').textContent")
    check('live match count', '3' in c0 and '1' in c1, f'{c0} | {c1}')
    await shot('collection')
    await pg.fill('#sc-name', 'Clues'); await pg.click('#sc-save'); await settle(pg)
    row = await ev("()=>document.querySelector('[data-col-id=\"sc-flashback\"]').innerText.replace(/\\s+/g,' ')")
    check('collection saved', 'Clues' in row and '1' in row, row)
    await pg.click('[data-edit-col="sc-flashback"]'); await settle(pg)
    await pg.click('#sc-del'); await settle(pg)
    gone = await ev("()=>!document.querySelector('[data-col-id=\"sc-flashback\"]')")
    await pg.click('.toast button'); await settle(pg)
    back = await ev("()=>!!document.querySelector('[data-col-id=\"sc-flashback\"]')")
    check('delete collection + undo', gone and back)

    # ---- Plotlines ----
    await pg.click('.nav-rail [data-view="plotgrid"]'); await settle(pg, saves=True)
    pls = await ev("()=>[...document.querySelectorAll('[data-edit-pl]')].map(b=>b.dataset.editPl)")
    first = pls[0]
    notes_before = await ev(f"()=>[...document.querySelectorAll('[data-pg-pl=\"{first}\"]')].filter(t=>t.value.trim()).length")
    await pg.click(f'[data-edit-pl="{first}"]'); await settle(pg)
    await shot('plotline')
    await pg.fill('#pl-in', 'Renamed Line'); await pg.click('#pl-save'); await settle(pg)
    name = await ev(f"()=>document.querySelector('[data-edit-pl=\"{first}\"]').innerText")
    check('rename plotline', 'Renamed Line' in name, name)
    await pg.click(f'[data-edit-pl="{first}"]'); await settle(pg)
    await pg.click('#pl-del'); await settle(pg)
    gone = await ev(f"()=>!document.querySelector('[data-edit-pl=\"{first}\"]')")
    await pg.keyboard.press('Control+z'); await settle(pg)
    notes_after = await ev(f"()=>[...document.querySelectorAll('[data-pg-pl=\"{first}\"]')].filter(t=>t.value.trim()).length")
    check('delete plotline + undo restores beats', gone and notes_after == notes_before and notes_before > 0, f'{notes_before}->{notes_after}')

    # ---- Comments ----
    await pg.click('.nav-rail [data-view="editor"]'); await settle(pg, saves=True)
    await pg.click('.insp-tab[data-insp="notes"]'); await settle(pg)
    await pg.click('[data-cmt-jump]'); await settle(pg)
    selected = await ev("()=>{const t=document.getElementById('mirror-textarea');return t.value.slice(t.selectionStart,t.selectionEnd)}")
    check('jump to comment passage', selected.startswith('cassette case labeled'), selected[:40])
    await pg.click('[data-resolve-cmt]'); await settle(pg)
    txt = await ev("()=>document.getElementById('inspector-body').innerText")
    check('resolve comment', 'All comments on this scene are resolved' in txt and 'RESOLVED (1)' in txt.upper())
    await pg.click('.resolved-group summary'); await settle(pg)
    await shot('comments')
    await pg.click('[data-reopen-cmt]'); await settle(pg)
    check('reopen comment', await ev("()=>!!document.querySelector('[data-resolve-cmt]') && !document.querySelector('.resolved-group')"))
    await pg.click('[data-del-cmt]'); await settle(pg)
    none = await ev("()=>!document.querySelector('[data-del-cmt]')")
    await pg.click('.toast button'); await settle(pg)
    check('delete comment + undo', none and await ev("()=>!!document.querySelector('[data-del-cmt]')"))

    # ---- Palette text search ----
    await pg.click('body', position={'x': 640, 'y': 20}); await pg.keyboard.press('Control+k'); await settle(pg)
    await pg.keyboard.type('vhf'); await settle(pg)
    hits = await ev("()=>document.querySelectorAll('.cmd-snippet').length")
    check('palette finds text', hits >= 1, hits)
    await shot('palette')
    n = await ev("()=>document.querySelectorAll('#cmd-list [data-ci]').length")
    for _ in range(n - 1): await pg.keyboard.press('ArrowDown')
    sel_last = await ev("()=>document.querySelector('#cmd-list .active')?.dataset.ci")
    await pg.keyboard.press('Enter'); await settle(pg, saves=True)
    selected = await ev("()=>{const t=document.getElementById('mirror-textarea');return t.value.slice(t.selectionStart,t.selectionEnd)}")
    check('arrow + enter jumps to match', sel_last == str(n - 1) and selected.lower() == 'vhf', f'{sel_last} {selected!r}')
    await pg.keyboard.press('Control+k'); await settle(pg)
    await pg.keyboard.type('zzqx'); await settle(pg)
    check('palette empty state', 'Nothing matches' in await ev("()=>document.getElementById('cmd-list').innerText"))
    await pg.keyboard.press('Escape'); await settle(pg)

    # ---- Shortcuts ----
    await pg.keyboard.press('Control+/'); await settle(pg)
    rows = await ev("()=>(document.getElementById('modal-bg').classList.contains('hidden')?0:document.querySelectorAll('.shortcut-row').length)")
    check('shortcuts via Ctrl+/', rows >= 12, rows)
    await shot('shortcuts')
    await pg.keyboard.press('Escape'); await settle(pg)
    await pg.click('.book-sec span'); await pg.keyboard.press('Shift+Slash'); await settle(pg)
    check('shortcuts via ?', await ev("()=>(document.getElementById('modal-bg').classList.contains('hidden')?0:document.querySelectorAll('.shortcut-row').length)") >= 12)
    await pg.keyboard.press('Escape'); await settle(pg)
    await pg.click('.insp-tab[data-insp="details"]'); await pg.click('#in-syn'); await pg.keyboard.press('Control+End'); await pg.keyboard.type('?'); await settle(pg)
    _q = await ev("()=>[(document.getElementById('modal-bg').classList.contains('hidden')?0:document.querySelectorAll('.shortcut-row').length), document.activeElement.id, document.getElementById('in-syn').value.slice(-15)]")
    check('? types normally in a field', _q[0] == 0 and _q[2].endswith('?'), _q)

    # ---- Sanitizer ----
    san = await ev("""async()=>{const m=await import('/js/core/sanitize.js');
      const r=m.sanitizeProject({meta:{title:'x',smartCollections:[{id:'a',name:'n',tags:['A','a',' b ']}]},documents:[{id:'d1',title:'t',content:'',tags:['X','x','',null,'Y'],target:-4,comments:[{id:'c',quote:'q',note:'n',resolved:'yes',at:'7'}]}]});
      const d=r.project.documents[0];return JSON.stringify([d.tags,'target' in d,d.comments[0].resolved,'at' in d.comments[0],r.project.meta.smartCollections[0].tags])}""")
    check('sanitizer cleans new fields', san == '[["X","Y"],false,false,false,["A","b"]]', san)

    # ---- Poetry project ----
    await ev("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('poetry'));}""")
    await settle(pg, saves=True)
    await pg.click('.insp-tab[data-insp="details"]'); await settle(pg)
    labels = await ev("()=>[...document.querySelectorAll('#inspector-body .label-xs')].map(e=>e.textContent.trim())")
    check('poetry fields', all(x in labels for x in ['Form', 'Meter', 'Rhyme Scheme', 'Form Part', 'Target (lines)']) and 'POV' not in labels, labels)
    await shot('poetry')
    await pg.click('.nav-rail [data-view="outliner"]'); await settle(pg, saves=True)
    heads = await ev("()=>[...document.querySelectorAll('.studio-table th')].map(e=>e.textContent)")
    check('poetry outliner columns', heads[2:6] == ['Form', 'Meter', 'Rhyme Scheme', 'Form Part'] and 'Lines' in heads, heads)
    await ev("""async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('songwriting'));}""")
    await settle(pg, saves=True)
    await pg.click('.nav-rail [data-view="editor"]'); await settle(pg)
    await pg.click('.insp-tab[data-insp="details"]'); await settle(pg)
    await pg.fill('#in-f-tempo', '9a6'); await settle(pg)
    labels = await ev("()=>[...document.querySelectorAll('#inspector-body .label-xs')].map(e=>e.textContent.trim())")
    check('song fields + digits-only tempo', all(x in labels for x in ['Key', 'Tempo (BPM)', 'Time Signature', 'Song Section']) and await ev("()=>document.getElementById('in-f-tempo').value") == '96', labels)

    print('ERRORS:', errs or 'none')
    print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
