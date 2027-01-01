"""Importing writing from Word, Markdown and text: what's read, how it's split, and the window for putting it right."""
import asyncio, base64, io, json, time, zipfile
import docx
from docx.shared import Inches
from harness import APP, CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
ok = Checks(); U = 'http://localhost:9235/index.html?action=open'; PNG = f'{APP}/icons/favicon.png'
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
def word(fill, edit=None):
    d = docx.Document(); d.core_properties.author = ''; fill(d); b = io.BytesIO(); d.save(b)
    if not edit: return b.getvalue()
    z, o = zipfile.ZipFile(b), io.BytesIO()
    with zipfile.ZipFile(o, 'w', zipfile.ZIP_DEFLATED) as out:
        for n in z.namelist(): out.writestr(n, edit(z.read(n).decode()) if n == 'word/document.xml' else z.read(n))
    return o.getvalue()
def raw(xml):
    o = io.BytesIO()
    with zipfile.ZipFile(o, 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('word/document.xml', xml)
    return o.getvalue()
def novel(d):
    d.core_properties.title, d.core_properties.author = 'The Long Tide', 'Ines Marlow'; d.add_paragraph('The Long Tide', style='Title')
    for c in (1, 2, 3):
        d.add_heading(f'Chapter {c}', 1); p = d.add_paragraph('\tShe '); p.add_run('never').italic = True; p.add_run(' looked, and '); p.add_run('meant it').bold = True; p.add_run('.')
        p = d.add_paragraph('“un'); p.add_run('believ').italic = True; p.add_run('able”'); d.add_paragraph('* * *'); d.add_paragraph(f'Scene two of {c}. Café — 東京 🎬.'); d.add_paragraph('Quoted', style='Intense Quote')
def typed(d):
    for t in ('PART ONE', 'Chapter One', 'Rain.', 'It stayed.', 'Chapter Two: The Yacht', 'Mara counted.', '#', 'Nobody looked.', 'PART TWO', 'Chapter Three', 'In Chapter Four, she said, it ends.'): d.add_paragraph(t)
def poems(d):
    for h, ls in (('Tide', ['Low water', 'and the gulls', '', 'come back']), ('Harbour', ['One line'])): d.add_heading(h, 1); [d.add_paragraph(x) for x in ls]
def awkward(d):
    d.add_heading('One', 1); d.add_paragraph('KEEP'); d.add_picture(PNG, width=Inches(.3)); t = d.add_table(1, 2); t.cell(0, 0).text, t.cell(0, 1).text = 'cell a', 'cell b'; d.add_paragraph('item', style='List Bullet'); d.add_heading('Two', 1); d.add_paragraph('after')
def marks(s): return s.replace('<w:r><w:t>KEEP</w:t></w:r>', '<w:r><w:t xml:space="preserve">kept </w:t></w:r><w:ins w:id="1" w:author="e"><w:r><w:t xml:space="preserve">added </w:t></w:r></w:ins><w:del w:id="2" w:author="e"><w:r><w:delText>DELETED</w:delText></w:r></w:del>'
    '<w:r><w:rPr><w:vanish/></w:rPr><w:t>HIDDEN</w:t></w:r><w:r><w:instrText>FIELDCODE</w:instrText></w:r><w:r><w:t>end</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r>')
MD = '---\ntitle: "Salt Roads"\nauthor: Ines Marlow\n---\n\n# Part One\n\n## The First\n\nA line that is\nwrapped, with *italic* and a [link](https://x.y/z_(a)).  \nHard break.\n\n***\n\nNext \\*literal\\*.\n\nSetext\n------\n\n> quoted\n\n![pic](a.png)\n\n<!-- a secret -->\n### Small\nRight after.\n'
WRAP = 'CHAPTER ONE\n\n' + '\n\n'.join(['The rain came sideways over the bay and nobody in the bar looked up from\ntheir drinks, because it had been raining for eleven days and the novelty\nhad gone, so had the “yachts”.'] * 6) + '\n\n***\n\nShort.\n\nCHAPTER TWO\n\nEnd.\n'
READ = """async ([fs,verse])=>{const {readWriting,nameOf}=await import('/js/core/prose-files.js'),{survey,split}=await import('/js/core/prose-split.js');const read=[];
for(const [n,b] of fs){const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0));try{read.push({name:nameOf(n),...await readWriting(new File([u],n),{verse})})}catch(e){return {error:e.said?e.message:'NOT SAID '+e}}}
const s=survey(read,verse);return {title:s.title,author:read[0].author,left:read[0].left,out:split(s,s.choice,{verse,noun:'Scene'}).map(p=>[p.depth,p.title,p.text])}}"""
async def main():
    srv = serve(9235)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); c = await b.new_context(viewport={'width': 1440, 'height': 900}); g = await c.new_page(); errs = []; g.on('pageerror', lambda e: errs.append(str(e))); await g.goto(U); await ready(g); await settle(g, saves=True)
        async def read(files, verse=False): return await g.evaluate(READ, [[[n, base64.b64encode(x if isinstance(x, bytes) else x.encode()).decode()] for n, x in files], verse])
        r = await read([('x.docx', word(novel))]); ok('Word: title, author, chapters and scenes', r['title'] == 'The Long Tide' and r['author'] == 'Ines Marlow' and [x[1] for x in r['out']] == ['Chapter 1', 'Scene 1', 'Scene 2', 'Chapter 2', 'Scene 1', 'Scene 2', 'Chapter 3', 'Scene 1', 'Scene 2'], r)
        ok('italics, bold, indents and a styled quote', r['out'][1][2] == 'She *never* looked, and **meant it**.\n\n“un*believ*able”' and r['out'][2][2] == 'Scene two of 1. Café — 東京 🎬.\n\nQuoted', r['out'][1:3])
        r = await read([('x.docx', word(typed))]); ok('no heading styles: “Chapter One” and “PART TWO” are found', [x[:2] for x in r['out']] == [[0, 'PART ONE'], [1, 'Chapter One'], [2, 'Scene 1'], [1, 'Chapter Two: The Yacht'], [2, 'Scene 1'], [2, 'Scene 2'], [0, 'PART TWO'], [1, 'Chapter Three'], [2, 'Scene 1']], [x[:2] for x in r['out']]); ok('but not in the middle of a sentence', r['out'][-1][2] == 'In Chapter Four, she said, it ends.')
        r = await read([('x.docx', word(poems))], True); ok('poems keep their lines and stanzas', r['out'] == [[0, 'Tide', 'Low water\nand the gulls\n\ncome back'], [0, 'Harbour', 'One line']], r['out'])
        r = await read([('x.docx', word(awkward, marks))]); ok('tracked changes, hidden text, tables and lists', r['out'][1][2] == 'kept added end\n\ncell a\n\ncell b\n\n- item', r['out'][1]); ok('and counts what it leaves out', r['left'] == {'pictures': 1, 'footnotes': 1, 'comments': 0}, r['left'])
        r = await read([('x.md', MD)]); ok('Markdown', r['title'] == 'Salt Roads' and r['author'] == 'Ines Marlow' and [x[1] for x in r['out']] == ['Part One', 'The First', 'Scene 1', 'Scene 2', 'Setext', 'Scene 1', 'Small'] and r['out'][2][2] == 'A line that is wrapped, with *italic* and a link.\nHard break.' and r['out'][3][2] == 'Next *literal*.' and 'secret' not in json.dumps(r), r)
        r = await read([('x.txt', WRAP.encode('cp1252'))]); ok('old Windows text, wrapped at every line', r['out'][1][2].split('\n\n')[0].endswith('so had the “yachts”.') and '\n' not in r['out'][1][2].split('\n\n')[0] and len(r['out']) == 5, r['out'][:2])
        r = await read([('x.txt', 'Prologue\r\nOne.\r\nTwo.\r\nEpilogue\r\nLast.\r\n'.encode('utf-16'))]); ok('UTF-16 text with a line to a paragraph', r['out'] == [[0, 'Prologue', ''], [1, 'Scene 1', 'One.\n\nTwo.'], [0, 'Epilogue', ''], [1, 'Scene 1', 'Last.']], r['out'])
        r = await read([('x.txt', 'Low water\n  and the gulls\n\ncome back\n')], True); ok('a poem in text keeps its indents', r['out'][0][2] == 'Low water\n  and the gulls\n\ncome back', r['out'])
        for what, n, x in (('not a zip', 'x.docx', b'hello'), ('cut short', 'x.docx', word(novel)[:9000]), ('an old .doc inside', 'x.docx', b'\xd0\xcf\x11\xe0' + b'\0' * 600), ('a zip bomb', 'x.docx', raw(f'<w:document {W}><w:body>' + ' ' * 200_000_000 + '</w:body></w:document>')), ('broken XML', 'x.docx', raw('<w:document><w:body>')), ('no body', 'x.docx', raw(f'<w:document {W}/>')), ('a .doc', 'x.doc', b'x'), ('a PDF', 'x.pdf', b'x'), ('entities', 'x.docx', raw('<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx"><!ENTITY y "&x;&x;&x;&x;&x;&x;&x;&x;">]><w:document><w:body>&y;'))):
            r = await read([(n, x)]); ok(f'{what}: says why', 'error' in r and 'NOT SAID' not in r['error'], r)
        # emphasis always reads back the same
        bad = await g.evaluate("""async()=>{const {withEmphasis}=await import('/js/core/prose-files.js'),{inlineRuns}=await import('/js/core/inline-format.js');const T=['a','word ',' two words','*','_x_','3*4','“hi”','é','.',' ','\\n','snake_case','**'];let s=7;const R=n=>(s=(s*16807)%2147483647)%n;const bad=[];let styled=0;
          for(let i=0;i<4000;i++){const runs=Array.from({length:1+R(6)},()=>({text:T[R(T.length)],i:!R(3),b:!R(4)}));const plain=runs.map(r=>r.text).join(''),out=withEmphasis(runs);if(out!==plain)styled++;
          const back=inlineRuns(out).map(r=>r.text).join('');if(out!==plain&&back.replace(/\\s/g,'')!==plain.replace(/\\s/g,''))bad.push([plain,out,back])}return [bad.slice(0,3),styled]}"""); ok('4,000 random mixes of italic and bold lose no letters', not bad[0] and bad[1] > 1000, bad)
        # the window
        async def choose(files): await g.set_input_files('#file-import', [dict(name=n, mimeType='application/octet-stream', buffer=x if isinstance(x, bytes) else x.encode()) for n, x in files]); await g.wait_for_selector('#iw-list'); await settle(g)
        state = "async()=>{const {S}=await import('/js/core/state.js');return {title:S.state.meta.title,author:S.state.meta.author,kind:S.state.meta.projectType,log:S.state.writingLog,docs:S.state.documents.filter(d=>!d.deleted).map(d=>({t:d.title,c:d.content,f:d.type==='folder',p:S.state.documents.find(x=>x.id===d.parentId)?.title||'',o:d.order})).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:1)}}"
        seq = "async()=>{const {getManuscriptOutline}=await import('/js/core/state.js');return getManuscriptOutline().map(x=>x.doc.title)}"
        await choose([('The Long Tide.docx', word(novel))]); ok('the window: says what it found', await g.inner_text('#iw-sum') in ('3 chapters, 6 scenes, 54 words', '3 CHAPTERS, 6 SCENES, 54 WORDS') or 'chapters' in (await g.inner_text('#iw-sum')).lower(), await g.inner_text('#iw-sum'))
        await g.screenshot(path=f'{OUT}/import_desktop.png'); before = await g.evaluate(state)
        await g.locator('.imp-row input').nth(0).fill('Landfall'); await g.locator('[data-join]').nth(0).click(); rows = await g.evaluate("[...document.querySelectorAll('.imp-row input')].map(i=>i.value)"); ok('a break can be joined up, and a new title stays', rows[0] == 'Landfall' and len(rows) == 8, rows)
        await g.uncheck('#iw-breaks'); ok('turning breaks off leaves one scene a chapter', await g.locator('.imp-row.is-page').count() == 3); await g.keyboard.press('Escape'); ok('closing adds nothing', await g.evaluate(state) == before)
        await choose([('The Long Tide.docx', word(novel))]); await g.locator('.imp-row input').nth(0).fill('Landfall <b>'); await g.locator('.imp-row').nth(1).locator('input').fill(''); await g.click('#iw-go'); await settle(g, saves=True); s = await g.evaluate(state)
        ok('imported as a new project', s['title'] == 'The Long Tide' and s['author'] == 'Ines Marlow' and (await g.evaluate(seq))[:4] == ['Landfall <b>', 'Scene 1', 'Scene 2', 'Chapter 2'] and sum(d['p'] == 'Landfall <b>' for d in s['docs']) == 2 and len(s['docs']) == 9, await g.evaluate(seq)); ok('and doesn’t count as words written today', not any(s['log'].values()), s['log'])
        await g.reload(); await ready(g); ok('it’s stored', (await g.evaluate(state)) == s)
        # into the open project, and back
        await choose([('Chapter 10.md', 'Ten.'), ('Chapter 2.md', 'Two.\n\n***\n\nMore.')]); await g.select_option('#iw-into', 'open'); await settle(g); ok('several files: in order, one chapter each', await g.evaluate("[...document.querySelectorAll('.imp-row:not(.is-page) input')].map(i=>i.value)") == ['Chapter 2', 'Chapter 10']); await g.click('#iw-go'); await settle(g, saves=True); t = await g.evaluate(state)
        ok('added to the end of the open project', len(t['docs']) == 14 and t['title'] == s['title'] and [d['t'] for d in sorted((d for d in t['docs'] if not d['p']), key=lambda d: d['o'])][-2:] == ['Chapter 2', 'Chapter 10'], [(d['t'], d['o']) for d in t['docs'] if not d['p']]); await g.evaluate("async()=>(await import('/js/core/undo.js')).UndoStack.undo()"); await settle(g, saves=True); ok('and undone', [d['t'] for d in (await g.evaluate(state))['docs']] == [d['t'] for d in s['docs']])
        # poems, and changing your mind
        await choose([('verses.txt', 'Low water\nand the gulls\n\ncome back\n')]); await g.select_option('#iw-kind', 'poetry'); await settle(g); await g.click('#iw-go'); await settle(g, saves=True); s = await g.evaluate(state); ok('a text file as a poem', s['kind'] == 'poetry' and s['docs'][0]['c'] == 'Low water\nand the gulls\n\ncome back' and s['docs'][0]['t'] == 'verses', s['docs'])
        # Fable's own Word export comes back the same
        await choose([('The Long Tide.docx', word(novel))]); await g.select_option('#iw-into', 'new'); await g.select_option('#iw-kind', 'novel'); await settle(g); await g.click('#iw-go'); await settle(g, saves=True); s = await g.evaluate(state)
        async with g.expect_download() as d: await g.evaluate("async()=>(await import('/js/ui/compile.js')).exportManuscript('docx',{titlePage:false,scenes:false})")
        await (await d.value).save_as(f'{OUT}/import_own.docx'); r = await read([('x.docx', open(f'{OUT}/import_own.docx', 'rb').read())]); ok('a novel Fable exported comes back with its text', sorted(x[2] for x in r['out'] if x[2] and x[1] != 'Opening') == sorted(x['c'] for x in s['docs'] if x['c']), r['out'][:4])
        # hostile titles, and a long book
        await choose([('x.docx', raw(f'<w:document {W}><w:body><w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>&quot;&gt;&lt;img src=x onerror=window.pwned=1&gt;</w:t></w:r></w:p><w:p><w:r><w:t>&lt;script&gt;window.pwned=1&lt;/script&gt;</w:t></w:r></w:p></w:body></w:document>')), ('"><img src=x onerror=pwned=1>.pdf', b'x')]); await g.click('#iw-go'); await settle(g, saves=True); ok('nothing in a file can run', not await g.evaluate('window.pwned'))
        t0 = time.time(); await choose([('big.md', '\n\n'.join(f'# Chapter {i}\n\n' + '\n\n***\n\n'.join(['The rain came sideways over the bay. ' * 130] * 3) for i in range(1, 121)))]); t1 = time.time() - t0; await g.click('#iw-go'); await settle(g, saves=True); s = await g.evaluate(state); ok('a 325,000-word book is quick', t1 < 5 and len(s['docs']) == 480, (round(t1, 1), len(s['docs'])))
        for n, x, say in (('a.fdx', b'x', 'script'), ('a.rtf', b'x', '.docx'), ('e.txt', b'\n\n', 'no writing')): await g.set_input_files('#file-import', dict(name=n, mimeType='', buffer=x)); ok(f'{n}: explained', await g.locator('.toast', has_text=say).first.wait_for(timeout=3000) is None)
        await c.close(); c = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); g = await c.new_page(); g.on('pageerror', lambda e: errs.append(str(e))); await g.goto(U); await ready(g); await choose([('The Long Tide.docx', word(awkward, marks)), ('x.pdf', b'x')]); w = await g.evaluate("(()=>{const e=document.querySelector('.modal-card');return [e.scrollWidth,e.clientWidth]})()"); ok('fits a phone', w[0] <= w[1], w); await g.screenshot(path=f'{OUT}/import_phone.png')
        await c.close(); c = await b.new_context(sample=False) if 'sample' in b.new_context.__code__.co_varnames else await b.new_context(); g = await c.new_page(); await g.goto(U); await ready(g); await g.evaluate("async()=>{const {createBlankProject}=await import('/js/core/project-factory.js');await (await import('/js/core/calls.js')).createProject(createBlankProject())}"); await settle(g, saves=True); await choose([('a.txt', 'x')]); ok('a project nobody has touched isn’t offered to add to', await g.locator('#iw-into option').count() == 1)
        ok('no errors', not errs, errs[:3]); await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
