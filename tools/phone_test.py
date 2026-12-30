from harness import APP, CHROME, OUT, ready, serve, settle
import sys, asyncio, subprocess, time
from playwright.async_api import async_playwright
srv = serve('9133', APP)
URL = 'http://localhost:9133/index.html?action=open'
results = []
def check(n, ok, d=''): results.append(bool(ok)); print(('PASS ' if ok else 'FAIL ') + n + (f'  [{d}]' if d != '' else ''))
VIS = "(s)=>{const e=document.querySelector(s);return !!e && !!e.offsetParent && getComputedStyle(e).display!=='none'}"

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    errs = []
    phone = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = await phone.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await ready(pg)
    await pg.evaluate("()=>document.querySelectorAll('.toast-wrap').forEach(t=>t.remove())")
    vis = lambda s: pg.evaluate(VIS, s)

    # ---- navigation ----
    labels = await pg.evaluate("()=>[...document.querySelectorAll('.mobile-bottom-nav > button')].filter(b=>b.offsetParent).map(b=>b.innerText.trim()||b.getAttribute('aria-label'))")
    check('nav: Write · Cards · ＋ · Plan · Stats', labels == ['Write', 'Cards', 'Quick note', 'Plan', 'Stats'], labels)
    await pg.tap('#mnav-plan'); await settle(pg)
    check('Plan opens Outline first', await pg.evaluate("async()=>(await import('/js/core/state.js')).S.state.meta.activeView") == 'outliner')
    check('Plan tab active', await pg.evaluate("()=>document.getElementById('mnav-plan').classList.contains('active')"))
    tabs = await pg.evaluate("()=>[...document.querySelectorAll('.plan-tab')].map(t=>t.innerText.trim())")
    check('plan switcher', tabs == ['Outline', 'Plot', 'Timeline', 'Web'], tabs)
    await pg.tap('[data-plan-view="timeline"]'); await settle(pg)
    await pg.screenshot(path=OUT+'/ph_plan.png')
    await pg.tap('[data-view="analytics"].mobile-nav-btn'); await settle(pg)
    check('no switcher outside Plan', await pg.evaluate("()=>!document.querySelector('.plan-switch')"))
    await pg.tap('#mnav-plan'); await settle(pg)
    check('Plan remembers last view', await pg.evaluate("async()=>(await import('/js/core/state.js')).S.state.meta.activeView") == 'timeline')
    await pg.tap('#mnav-idea'); await settle(pg)
    check('＋ opens the quick note', await pg.evaluate("()=>!!document.getElementById('qc-in')"))
    await pg.keyboard.press('Escape'); await settle(pg)

    # ---- editor chrome ----
    await pg.tap('[data-view="editor"].mobile-nav-btn'); await settle(pg, saves=True)
    check('toolbar row hidden on phone', not await vis('.editor-toolbar'))
    check('Aa shown', await vis('#ed-tools'))
    ta_top_before = await pg.evaluate("()=>document.getElementById('mirror-textarea').getBoundingClientRect().top")
    await pg.screenshot(path=OUT+'/ph_editor.png')

    # ---- Aa sheet ----
    await pg.tap('#ed-tools'); await settle(pg)
    h = await pg.evaluate("()=>{const c=document.querySelector('.modal-card');const r=c.getBoundingClientRect();return [Math.round(r.top),Math.round(r.height),innerHeight,c.classList.contains('modal-sheet')]}")
    check('sheet rises from bottom, not full screen', h[3] and h[0] > 40 and h[0] + h[1] >= h[2] - 1, h)
    await pg.screenshot(path=OUT+'/ph_sheet.png')
    await pg.tap('[data-seg="focusMode"][data-val="sentence"]'); await settle(pg)
    await pg.tap('[data-tool="typewriter"]'); await settle(pg)
    st = await pg.evaluate("async()=>{const s=(await import('/js/core/state.js')).S.state.meta.settings;return [s.focusMode,s.typewriter,document.querySelector('[data-tool=typewriter]').getAttribute('aria-checked')]}")
    check('sheet settings apply', st == ['sentence', True, 'true'], st)
    await pg.tap('[data-tool="typewriter"]'); await pg.tap('[data-seg="focusMode"][data-val="off"]'); await settle(pg)
    await pg.keyboard.press('Escape'); await settle(pg)

    # ---- writing mode ----
    await pg.tap('#mirror-textarea'); await settle(pg)
    check('writing mode on focus (phone)', await pg.evaluate("()=>document.body.classList.contains('kbd-writing')"))
    check('top bar hidden while writing', not await vis('.topbar'))
    check('bottom nav hidden while writing', not await vis('.mobile-bottom-nav'))
    check('Done shown', await vis('#ed-done'))
    ta_top = await pg.evaluate("()=>document.getElementById('mirror-textarea').getBoundingClientRect().top")
    check('text starts higher', ta_top < ta_top_before - 60, f'{ta_top_before:.0f} -> {ta_top:.0f}')
    # long text, caret at the end, then the keyboard takes 330px
    await pg.evaluate("()=>{const t=document.getElementById('mirror-textarea');t.value=t.value+'\\n\\n'+'The rain kept on. '.repeat(400);t.dispatchEvent(new Event('input',{bubbles:true}));t.focus();t.setSelectionRange(t.value.length,t.value.length);t.scrollTop=0}")
    await pg.set_viewport_size({'width': 390, 'height': 514}); await settle(pg, saves=True)
    vis_caret = await pg.evaluate("async()=>{const w=await import('/js/ui/writing-mode.js');const t=document.getElementById('mirror-textarea');w.ensureCaretVisible(t);const top=w.caretTop(t);return [Math.round(top-t.scrollTop),t.clientHeight]}")
    check('caret kept above the keyboard', 0 <= vis_caret[0] <= vis_caret[1] - 20, vis_caret)
    sb = await pg.evaluate("()=>{const r=document.querySelector('.editor-statusbar').getBoundingClientRect();return [Math.round(r.bottom),innerHeight]}")
    check('status bar sits on the keyboard', abs(sb[0] - sb[1]) <= 2, sb)
    await pg.screenshot(path=OUT+'/ph_writing.png')
    # Dictate keeps focus while writing
    await pg.evaluate("()=>localStorage.setItem('fable_dictation_notice_v1','1')")
    if await vis('#ed-dict'):
      await pg.dispatch_event('#ed-dict', 'pointerdown')
      check('Dictate tap keeps text focused', await pg.evaluate("()=>document.activeElement.id")=='mirror-textarea')
    await pg.tap('#ed-done'); await settle(pg)
    check('Done leaves writing mode', not await pg.evaluate("()=>document.body.classList.contains('kbd-writing')"))
    await pg.set_viewport_size({'width': 390, 'height': 844}); await settle(pg)
    check('chrome back after Done', await vis('.topbar') and await vis('.mobile-bottom-nav'))

    # ---- tablet: no keyboard detected -> toolbar stays ----
    tab = await b.new_context(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True)
    tp = await tab.new_page(); tp.on('pageerror', lambda e: errs.append(str(e)))
    await tp.goto(URL); await ready(tp)
    await tp.tap('#mirror-textarea'); await settle(tp)
    check('tablet + hardware keyboard keeps chrome', not await tp.evaluate("()=>document.body.classList.contains('kbd-writing')") and await tp.evaluate(VIS, '.editor-toolbar'))
    # tablet with an on-screen keyboard (visual viewport shrinks)
    await tp.evaluate("()=>document.body.classList.add('kbd-open')"); await tp.evaluate("()=>document.dispatchEvent(new FocusEvent('focusin'))"); await settle(tp)
    check('tablet + on-screen keyboard enters writing mode', await tp.evaluate("()=>document.body.classList.contains('kbd-writing')"))

    # ---- desktop unchanged ----
    dk = await b.new_page(viewport={'width': 1440, 'height': 900})
    await dk.goto(URL); await ready(dk)
    await dk.click('#mirror-textarea'); await settle(dk)
    check('desktop: toolbar, no Aa, no writing mode', await dk.evaluate(VIS, '.editor-toolbar') and not await dk.evaluate(VIS, '#ed-tools') and not await dk.evaluate("()=>document.body.classList.contains('kbd-writing')"))
    check('desktop: bottom nav hidden', not await dk.evaluate(VIS, '.mobile-bottom-nav'))
    await dk.click('.nav-rail [data-view="outliner"]'); await settle(dk)
    check('desktop: no plan switcher', await dk.evaluate("()=>!document.querySelector('.plan-switch')"))

    print('ERRORS:', errs or 'none'); print(f'{sum(results)}/{len(results)} passed')
    await b.close()
asyncio.run(main()); srv.kill()
