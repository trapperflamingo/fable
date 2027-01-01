"""The error log and Report a Problem: errors are kept, writers' words never are, and nothing is sent."""
import json, re, urllib.parse
import asyncio
from harness import APP, CHROME, OUT, Checks, ready, serve, settle
from playwright.async_api import async_playwright
ok = Checks(); U = 'http://localhost:9231/index.html?action=open'
VERSION = re.search(r"VERSION = '([^']+)'", open(f'{APP}/js/core/version.js', encoding='utf-8').read()).group(1)
LOG = "async()=>(await import('/js/core/error-log.js')).errorLog()"
# What each browser says when it chokes on a writer's text, and Fable's own messages that name a file.
LEAKS = [
    ('SyntaxError', 'Unexpected token \'M\', "Mara said "run" and "hide""... is not valid JSON'), ('SyntaxError', 'JSON Parse error: Unexpected identifier "Mara"'),
    ('SyntaxError', "Unexpected token in 'Mara's secret boat'"), ('Error', '“Mara secret.png” is larger than 25 MB.'), ('NotFoundError', 'no file Mara.fable here'),
    ('Error', 'mara@example.com is signed out'), ('Error', 'GET https://example.com/Mara?q=secret failed'), ('TypeError', "Cannot read 'Mara said run'"),
    ('Error', 'Rain on Biscayne is damaged'), ('Error', 'cut off: “Mara said')]
async def main():
    srv = serve(9231)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for name, o in (('desktop', dict(viewport={'width': 1440, 'height': 900})), ('phone', dict(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True))):
            c = await b.new_context(**o); await c.grant_permissions(['clipboard-read', 'clipboard-write'], origin='http://localhost:9231'); g = await c.new_page()
            sent = []; g.on('request', lambda r: sent.append(r.url) if 'localhost' not in r.url and not r.url.startswith(('blob:', 'data:')) else None)
            await g.goto(U); await ready(g); await settle(g, saves=True)
            ok(f'{name}: starting logs nothing', await g.evaluate(LOG) == [], await g.evaluate(LOG))
            # unexpected errors, both kinds
            await g.evaluate("()=>{setTimeout(()=>{document.nothing.classList.add('x')},0)}"); await settle(g)
            log = await g.evaluate(LOG); ok(f'{name}: an unexpected error is kept', len(log) == 1 and log[0]['unexpected'] and "TypeError" in log[0]['text'] and "'classList'" in log[0]['text'] and log[0]['view'] == 'editor', log)
            t = g.locator('.toast', has_text='Something went wrong'); ok(f'{name}: and the writer is told', await t.count() == 1); await g.screenshot(path=f'{OUT}/report_{name}_toast.png')
            await g.evaluate("()=>{Promise.reject(new Error('left alone'));Promise.reject(new DOMException('no','AbortError'));}"); await settle(g)
            log = await g.evaluate(LOG); ok(f'{name}: so is a promise nobody handled, but not a closed picker', len(log) == 2 and log[0]['text'] == 'Error: left alone', log); ok(f'{name}: told once a visit', await t.count() == 1)
            # where in the code, from a real function of Fable's
            await g.evaluate("async()=>{(await import('/js/core/problems.js')).logged('couldn’t do a thing')(new Error('oops'));const s=await import('/js/core/storage.js');s.keepLocal('k',{toString(){throw new Error('full')}})}")
            log = await g.evaluate(LOG); ok(f'{name}: handled errors are kept too', 'couldn’t do a thing. Error: oops' == log[1]['text'] and not log[1]['unexpected'], log[:2]); ok(f'{name}: with the place in the code', any('js/core/storage.js:' in w for w in log[0]['where']) and 'localhost' not in json.dumps(log), log[0])
            # repeats
            await g.evaluate("async()=>{const l=(await import('/js/core/problems.js')).logged('repeats');const e=new Error('again');for(let i=0;i<40;i++)l(e)}"); await g.wait_for_timeout(1200)
            log = await g.evaluate(LOG); ok(f'{name}: an error that repeats is one entry', log[0]['count'] == 40 and len(log) == 5, (log[0], len(log)))
            # nothing private
            await g.evaluate("async xs=>{const l=(await import('/js/core/problems.js')).logged;for(const [n,m] of xs){const e=new Error(m);e.name=n;l('couldn’t open')(e)}}", LEAKS)
            raw = await g.evaluate("localStorage.getItem('fable_errors_v1')"); found = [w for w in ('Mara', 'mara', 'secret', 'Biscayne', 'run', 'hide') if w in raw]
            ok(f'{name}: no writer’s words, names, titles or addresses', len(json.loads(raw)) == 15 and not found, (found, [e['text'] for e in json.loads(raw)][:10]))
            await g.evaluate("async()=>{const l=(await import('/js/core/problems.js')).logged;for(let i=0;i<70;i++)l('number '+i)(new Error('e'))}"); log = await g.evaluate(LOG); ok(f'{name}: the last 50', len(log) == 50 and log[0]['text'].startswith('number 69'), len(log))
            await g.reload(); await ready(g); ok(f'{name}: still there after a reload', len(await g.evaluate(LOG)) == 50)
            slow = await g.evaluate("async()=>{const {clean}=await import('/js/core/error-log.js');const t=performance.now();const a=clean('Failed to load data:image/png;base64,'+'aB3'.repeat(5e5),'Error',[]);const b=clean('Bad text \"'+'Mara ran. '.repeat(1e4),'TypeError',[]);return [performance.now()-t,a,b]}")
            ok(f'{name}: a huge message is quick, and says nothing private', slow[0] < 200 and slow[1].startswith('Failed to load') and 'Mara' not in slow[2] and 'aB3' not in slow[1], slow)
            # the window
            await g.evaluate("document.getElementById('m-report').click()"); await g.wait_for_selector('#rp-text'); await settle(g)
            await g.fill('#rp-said', 'I pressed Compile & “nothing” happened 🎬'); text = await g.inner_text('#rp-text')
            ok(f'{name}: the report has it all', all(x in text for x in ('I pressed Compile', f'Fable {VERSION}', 'Browser: ', 'Window: ', 'PASS  1.', 'number 69', 'documents')), text[:600]); ok(f'{name}: and no titles', 'Biscayne' not in text and 'Neon Tide' not in text)
            await g.screenshot(path=f'{OUT}/report_{name}.png')
            await g.click('#rp-copy'); await settle(g); ok(f'{name}: copies exactly what’s shown', (await g.evaluate('navigator.clipboard.readText()')).strip() == (await g.evaluate("document.querySelector('#rp-text').textContent")).strip())
            async with g.expect_download() as d: await g.click('#rp-save')
            f = await d.value; await f.save_as(f'{OUT}/report_{name}.txt'); ok(f'{name}: saves it', f.suggested_filename.startswith('fable-problem-') and 'number 69' in open(f'{OUT}/report_{name}.txt', encoding='utf-8').read())
            href = await g.get_attribute('#rp-issue', 'href'); q = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
            ok(f'{name}: a GitHub issue, cut to fit', href.startswith('https://github.com/trapperflamingo/fable/issues/new?') and len(href) <= 7000 and 'number 69' in q['body'][0] and 'left out to fit' in q['body'][0] and '🎬' in q['body'][0], len(href))
            await g.fill('#rp-said', '🎬é' * 4000); href = await g.get_attribute('#rp-issue', 'href'); ok(f'{name}: even with a long story', len(href) <= 7000 and '%EF%BF%BD' not in href, len(href))
            w = await g.evaluate("(()=>{const e=document.querySelector('.modal-card');return [e.scrollWidth,e.clientWidth]})()"); ok(f'{name}: fits the width', w[0] <= w[1], w)
            await g.click('#rp-clear'); await settle(g); ok(f'{name}: can be cleared', await g.evaluate(LOG) == []); await g.locator('.toast button', has_text='Undo').click(); ok(f'{name}: and brought back', len(await g.evaluate(LOG)) == 50)
            # A full disk is often what's being logged.
            await g.evaluate("async()=>{Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')};(await import('/js/core/problems.js')).logged('couldn’t save')(new Error('full'))}")
            ok(f'{name}: kept while storage is full', (await g.evaluate(LOG))[0]['text'] == 'couldn’t save. Error: full'); ok(f'{name}: nothing was sent anywhere', not sent, sent); await c.close()
        # Fable can't start: a file is missing, or this browser can't read one
        for what, answer in (('missing', dict(status=404, body='')), ('unreadable', dict(status=200, content_type='text/javascript', body='const = 1;'))):
            c = await b.new_context(viewport={'width': 390, 'height': 844}); g = await c.new_page()
            await g.route('**/js/core/undo.js', lambda r, _=None, a=answer: r.fulfill(**a)); await g.goto(U); await g.wait_for_selector('#start-failed', timeout=9000)
            t = await g.inner_text('#start-failed'); d = await g.input_value('#start-failed textarea'); ok(f'{what} file: says it couldn’t start', 'couldn’t start' in t and 'still on this device' in t, t); ok(f'{what} file: with details', 'Mozilla' in d and '/js/' in d, d)
            await g.screenshot(path=f'{OUT}/report_{what}.png'); await g.unroute('**/js/core/undo.js'); await g.click('#start-failed button'); await ready(g); ok(f'{what} file: Try Again works', await g.locator('#start-failed').count() == 0); await c.close()
        # started, but slowly and after an early error: no false alarm
        c = await b.new_context(); g = await c.new_page(); await g.add_init_script("window.addEventListener('DOMContentLoaded',()=>{setTimeout(()=>{throw new Error('early')},0)})")
        await g.goto(U); await ready(g); await g.wait_for_timeout(4500); ok('an early error that did no harm: logged, no alarm', await g.locator('#start-failed').count() == 0 and any('early' in e['text'] for e in await g.evaluate(LOG))); await c.close()
        await b.close()
    srv.kill(); ok.done()
asyncio.run(main())
