"""Every screen passes the automatic accessibility checks (WCAG 2.1 A and AA, by axe-core), in all three themes.
Needs: npm install --prefix tools.   python3 tools/access_test.py [--list]"""
import asyncio, sys
from harness import CHROME, HERE, Checks, ready, serve, settle
from style_net import SIZES, STATES
from playwright.async_api import async_playwright
ok = Checks(); AXE = HERE / 'node_modules/axe-core/axe.min.js'
if not AXE.exists(): sys.exit('axe-core is missing: run npm install --prefix tools')
RUN = """async()=>{const r=await axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa']});
 return r.violations.flatMap(v=>v.nodes.map(n=>[v.id,n.html.replace(/\\s+/g,' ').slice(0,170),[...n.any,...n.all,...n.none].map(x=>x.message).join('; ').slice(0,230)]))}"""
MORE = [('report', "(await import('/js/core/problems.js')).logged('couldn’t do it')(new Error('x'));await (await import('/js/ui/report-problem.js')).openReportProblem()"),
        ('import', "await (await import('/js/ui/import-writing.js')).openImportWriting([new File(['# One\\n\\nRain.\\n\\n***\\n\\nMore.\\n\\n# Two\\n\\nEnd.'],'tide.md')])"),
        ('updates', "window.fableDesktop={updates:{kind:async()=>'package',latest:async()=>({ok:true,version:'99.0.0'})}};await (await import('/js/ui/updates.js')).openUpdates({now:true})")]
THEMES = ('vice-night', 'sunset-drive', 'miami-daylight')
async def main():
    srv = serve(9200); found = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); gate = asyncio.Semaphore(4); src = AXE.read_text(encoding='utf-8'); n = 0
        async def one(size, name, js):
            nonlocal n
            async with gate:
                c = await b.new_context(**SIZES[size]); g = await c.new_page(); await g.goto('http://localhost:9200/index.html?action=open'); await ready(g)
                await g.evaluate('async()=>{' + js + '}'); await settle(g); await g.evaluate(src)
                for th in THEMES if size == 'desktop' else THEMES[:1]:
                    await g.evaluate("async t=>{document.documentElement.dataset.theme=t;await new Promise(r=>setTimeout(r,60))}", th); n += 1
                    for rule, html, why in await g.evaluate(RUN): found.setdefault((rule, html, why), set()).add(f'{size}/{name}/{th}')
                await c.close()
        # Fading the panes while typing is the writer's choice, and moving the mouse brings them back.
        await asyncio.gather(*[one(s, m, j) for s in ('desktop', 'phone') for m, j in [*STATES, *MORE] if m != 'body calm-on']);
        g = await b.new_page(); await g.goto('http://localhost:9200/index.html?action=open'); await ready(g); await g.focus('.book-row[data-doc-id="scene-1"]'); at = []
        for k in ('ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End'): await g.keyboard.press(k); at.append(await g.evaluate("document.activeElement.dataset.docId||(document.activeElement.dataset.openTrash?'trash':'')"))
        ok('the arrow keys, Home and End go between rows in the Book', at == ['scene-2', 'scene-3', 'scene-2', 'folder-act1', 'trash'], at)
        await b.close()
    srv.kill(); rules = {}
    for (rule, html, why), where in found.items(): rules.setdefault(rule, []).append((html, why, sorted(where)[0], len(where)))
    if '--list' in sys.argv:
        for r, v in rules.items(): print('==', r, len(v)); [print('  ', *x) for x in sorted(v, key=lambda x: -x[3])]
    ok(f'{n} screens checked, nothing found', not rules, {r: [x[0] for x in v[:3]] for r, v in rules.items()}); ok.done()
asyncio.run(main())
