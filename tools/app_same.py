"""Proves a tidy-up of the code changed nothing: opens every screen in an old copy of the app and in this one, and compares
the words and the picture.   python3 tools/app_same.py old_folder [desktop phone …]"""
import asyncio, io, re, subprocess, sys
from harness import APP, CHROME, ready, settle
from style_net import SIZES, STATES
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
READ = r"""()=>{const q=document.querySelectorAll('body *'),v=[];for(const e of q)if(e.offsetParent!==null||e.tagName==='BUTTON')v.push(e.tagName+'.'+[...e.classList].filter(c=>!/^p[xy]-\d$/.test(c)).join('.')+'|'+(e.title||'')+'|'+(e.getAttribute('aria-label')||'')+'|'+(e.value??''));
 return [v.join('\n'),document.body.innerText.replace(/\\s+/g,' ')]}"""
async def main(old, sizes):
    ports = {9243: old, 9244: str(APP)}; srv = [subprocess.Popen([sys.executable, '-m', 'http.server', str(p), '-d', d], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for p, d in ports.items()]
    await asyncio.sleep(1); bad = []; n = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); gate = asyncio.Semaphore(3)
        async def shot(port, size, js):
            c = await b.new_context(**SIZES[size]); g = await c.new_page(); errors = []; g.on('pageerror', lambda e: errors.append(str(e)))
            await g.goto(f'http://localhost:{port}/index.html?action=open'); await ready(g)
            await g.evaluate('async()=>{' + js + '}'); await settle(g); r = await g.evaluate(READ); r.append(await g.screenshot()); r.append(errors); await c.close(); return r
        async def one(size, name, js):
            nonlocal n
            async with gate:
                for go in range(3):  # a caret or a clock can differ by chance; a real change differs every time
                    x, y = await asyncio.gather(shot(9243, size, js), shot(9244, size, js))
                    d = ImageChops.difference(Image.open(io.BytesIO(x[2])).convert('RGB'), Image.open(io.BytesIO(y[2])).convert('RGB')).getbbox()
                    why = [w for w, t in (('parts', x[0] != y[0]), ('words', x[1] != y[1]), (f'picture {d}', d), (f'errors {y[3]}', y[3])) if t]
                    if not why: break
                n += 1
                if why: bad.append((size, name, why)); 
                if why and x[0] != y[0]: print(next(((a, c) for a, c in zip(x[0].split('\n'), y[0].split('\n')) if a != c), ''))
        await asyncio.gather(*[one(s, m, j) for s in sizes for m, j in STATES]); await b.close()
    [s.kill() for s in srv]; print(f'{n} screens compared, {len(bad)} differ'); [print(' ', *x) for x in bad]; return not bad
if __name__ == '__main__': sys.exit(0 if asyncio.run(main(sys.argv[1], [a for a in sys.argv[2:] if a in SIZES] or ['desktop', 'phone'])) else 1)
