"""About Fable shows its licence, and every licence file is there, complete and readable offline."""
import asyncio, hashlib, pathlib
from harness import APP, CHROME, HERE, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
ok = Checks(); A = pathlib.Path(APP); FILES = ['LICENSE-EXCEPTIONS.txt', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt']
async def main():
    ok('the licence is the official text, unchanged', hashlib.sha256((A / 'LICENSE.txt').read_bytes()).hexdigest() == '8486a10c4393cee1c25392769ddd3b2d6c242d6ec7928e1414efff7dfb2f07ef')
    ok('and the same as the repository’s', (HERE.parent / 'LICENSE').read_bytes() == (A / 'LICENSE.txt').read_bytes())
    sw = (A / 'sw.js').read_text(encoding='utf-8'); ok('all three are kept offline', all(f"'./{f}'" in sw for f in FILES))
    srv = serve(9197)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        g = await b.new_page(); asked = []; g.on('request', lambda r: 'localhost' in r.url or asked.append(r.url)); await g.goto('http://localhost:9197/index.html'); await ready(g); await settle(g)
        r = await g.evaluate("async()=>{const u=await import('/js/ui/updates.js');u.setLooksForUpdates(true);await u.openUpdates({now:true});return [u.canUpdate(),document.querySelectorAll('#home-look,#up-now').length]}"); ok('the website shows nothing about desktop updates, and asks nobody', r == [False, 0] and not asked, (r, asked))
        r = await g.evaluate("async()=>{const {isNewer:n}=await import('/js/ui/updates.js');return [n('0.72.0','0.71.9'),n('0.71.10','0.71.9'),n('1.0.0','0.99.9'),n('0.71.0','0.71.0'),n('0.9.9','0.71.0')]}"); ok('newer versions are told from older ones', r == [True, True, True, False, False], r)
        r = await g.evaluate("async()=>{window.fableDesktop={updates:{}};const u=await import('/js/ui/updates.js'),out=[];for(const s of ['{bad','null','[]','{\"version\":\"<img>\"}','{\"version\":\"99.0.0\"}']){localStorage.setItem('fable_update_v1',s);out.push(u.newVersion())}return out}"); ok('a damaged note of the last look is ignored', r == ['', '', '', '', '99.0.0'], r); await g.close()
        for name, o in (('desktop', dict(viewport={'width': 1440, 'height': 900})), ('phone', dict(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True))):
            c = await b.new_context(**o); g = await c.new_page(); errors = []; g.on('pageerror', lambda e: errors.append(str(e)))
            await g.goto('http://localhost:9197/index.html?action=open'); await ready(g)
            await g.evaluate("document.getElementById('m-about').click()"); await settle(g)
            t = await g.inner_text('#modal-bg'); ok(f'{name}: says what it is', 'GNU Affero General Public License' in t and 'What you write is yours' in t and 'no warranty' in t and '© 2026 Trapper Flamingo' in t, t[:200])
            ok(f'{name}: links to the source code', await g.get_attribute('#modal-bg a', 'href') == 'https://github.com/trapperflamingo/fable')
            for f in FILES:
                await g.click(f'[data-legal="{f}"] summary'); await g.wait_for_selector(f'[data-legal="{f}"][data-loaded]')
                got = await g.inner_text(f'[data-legal="{f}"] .legal-text'); want = (A / f).read_text(encoding='utf-8')
                ok(f'{name}: {f} is all there', ''.join(got.split()) == ''.join(want.split()), (len(got), len(want)))
                w = await g.evaluate("f=>{const e=document.querySelector(`[data-legal=\"${f}\"] .legal-text`);return [e.scrollWidth,e.clientWidth]}", f); ok(f'{name}: {f} fits the width', w[0] <= w[1], w)
                await g.screenshot(path=f'{OUT}/about_{name}_{f}.png'); await g.click(f'[data-legal="{f}"] summary')
            await g.screenshot(path=f'{OUT}/about_{name}.png'); await g.keyboard.press('Escape'); ok(f'{name}: no errors', not errors, errors)
            await g.route('**/LICENSE.txt', lambda r: r.abort()); await g.evaluate("document.getElementById('m-about').click()"); await g.click('[data-legal="LICENSE.txt"] summary'); await settle(g)
            ok(f'{name}: says so if a licence won’t open', 'couldn’t be opened' in await g.inner_text('[data-legal="LICENSE.txt"] .legal-text')); await g.unroute('**/LICENSE.txt')
            copy = await g.evaluate("async()=>(await import('/js/features/beta-copy.js')).buildReaderCopy()"); ok(f'{name}: a reader copy says its code can be shared', 'may be shared freely' in copy[:400])
            await c.close()
        await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
