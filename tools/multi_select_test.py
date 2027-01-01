"""0.31: selecting several in the Book and Corkboard, and changing them together.  python3 tools/multi_select_test.py"""
from harness import APP, CHROME, OUT, ready, serve, settle
import asyncio,sys,subprocess,time
from playwright.async_api import async_playwright
root=APP
srv=serve('9125', root)
R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
SETUP="""async()=>{const {S}=await import('/js/core/state.js');const a=await import('/js/ui/actions.js');const mk=(id,t,type,p,o)=>({id,title:t,category:'manuscript',type,parentId:p,order:o,content:'Text of '+t,synopsis:'',status:'Draft',pov:'',storyDate:'',beatLabel:'',tags:[],comments:[],plotNotes:{},updatedAt:''});
 S.state.documents=S.state.documents.filter(d=>d.category!=='manuscript');S.state.documents.push(mk('f1','One','folder',null,0),mk('a','A','scene','f1',0),mk('b','B','scene','f1',1),mk('c','C','scene','f1',2),mk('f2','Two','folder',null,1),mk('d','D','scene','f2',0),mk('e','E','scene','f2',1),mk('g','G','scene',null,2));S.state.meta.activeDocId='a';a.refreshAll()}"""
TREE="""async()=>{const {S}=await import('/js/core/state.js');const w=(p)=>S.state.documents.filter(d=>!d.deleted&&d.category==='manuscript'&&d.parentId===p).sort((x,y)=>x.order-y.order).map(d=>d.type==='folder'?d.title+'('+w(d.id)+')':d.title).join(' ');return w(null)}"""
T0='One(A B C) Two(D E) G'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def new(w,h,t=False):
      g=await (await b.new_context(viewport={'width':w,'height':h},is_mobile=t,has_touch=t)).new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      await g.goto('http://localhost:9125/index.html?action=open'); await ready(g); await g.evaluate("()=>{for(const el of document.querySelectorAll('body > div'))if(/Preview —/.test(el.textContent)&&!el.id)el.remove()}"); await g.evaluate(SETUP); await settle(g); return g
    g=await new(1440,900)
    row=lambda i: g.locator(f'.book-row[data-doc-id="{i}"]'); card=lambda i: g.locator(f'[data-card-id="{i}"]')
    picked=lambda q=None: (q or g).evaluate("import('/js/core/state.js').then(({S})=>[...S.picked].sort().join(''))")
    tree=lambda q=None: (q or g).evaluate(TREE); undo=lambda: g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.undo())"); redo=lambda: g.evaluate("import('/js/core/undo.js').then(m=>m.UndoStack.redo())")
    val=lambda f: g.evaluate(f"import('/js/core/state.js').then(({{S}})=>S.state.documents.filter(d=>d.category==='manuscript'&&d.type!=='folder').map(d=>{f}).join(' '))")
    act=lambda: g.evaluate("import('/js/core/state.js').then(({S})=>S.state.meta.activeDocId)")
    bar=lambda w: g.click(f'[data-pick={w}]'); mi=lambda t: g.locator('.doc-menu button',has_text=t).first.click()
    await row('c').click(modifiers=['Control']); ok('Ctrl+click adds to the open scene',await picked()=='ac',await picked()); ok('without opening it',await act()=='a')
    ok('the bar counts them',await g.inner_text('#pick-count')=='2 scenes selected',await g.inner_text('#pick-count'))
    await row('a').click(modifiers=['Meta']); ok('⌘+click takes one out',await picked()=='c')
    await row('e').click(modifiers=['Shift']); ok('Shift+click runs from the last one, skipping folders',await picked() in('abcde','cde'),await picked())
    await g.screenshot(path=OUT+'/ms1.png'); ok('no text gets selected',await g.evaluate("String(getSelection())")=='')
    await g.keyboard.press('Escape'); ok('Escape lets go',await picked()=='' and not await g.is_visible('#pick-bar'))
    await row('b').click(); ok('a plain click still opens',await act()=='b' and await picked()=='')
    # keyboard
    await row('b').focus(); await g.keyboard.press('Shift+Space'); ok('Shift+Space picks',await picked()=='b'); await g.keyboard.press('Shift+ArrowDown'); ok('Shift+arrow extends',await picked()=='bc',await picked()); await g.keyboard.press('Shift+ArrowUp'); ok('and back lets go',await picked()=='b',await picked())
    await g.keyboard.press('Control+a'); ok('Ctrl+A takes the section’s scenes',await picked()=='abcdeg',await picked()); await g.keyboard.press('Escape')
    # status, label, tags
    await row('b').click(); await row('d').click(modifiers=['Control']); await bar('status'); await mi('Final'); await settle(g); ok('status for all',await val('d.status[0]')=='D F D F D D',await val('d.status[0]')); ok('selection kept for the next change',await picked()=='bd')
    await undo(); ok('one undo',await val('d.status[0]')=='D D D D D D'); await redo(); ok('one redo',await val('d.status[0]')=='D F D F D D'); await undo()
    await bar('tags'); await mi('New tag'); await g.fill('#pick-tag','night'); await g.keyboard.press('Enter'); await settle(g); ok('new tag for all',await val('d.tags.length')=='0 1 0 1 0 0',await val('d.tags.length')); ok('still selected after the dialog',await picked()=='bd')
    await row('a').click(modifiers=['Control']); await bar('tags'); await g.locator('.doc-menu button',has_text='night').click(); await settle(g); ok('a tag some have goes to the rest, once',await val('d.tags.join()')=='night night  night  ',[await val('d.tags.join()')])
    await bar('tags'); await g.locator('.doc-menu button',has_text='night').click(); await settle(g); ok('a tag all have comes off',await val('d.tags.length')=='0 0 0 0 0 0'); 
    labs=await g.evaluate("(async()=>{const {S}=await import('/js/core/state.js');S.state.meta.labels=[{id:'l1',name:'Subplot',tone:'cyan'}]})()"); await bar('label'); await mi('Subplot'); await settle(g); ok('label for all',await val("d.label||'-'")=='l1 l1 - l1 - -',await val("d.label||'-'"))
    # move
    await g.keyboard.press('Escape'); await row('b').click(); await row('c').click(modifiers=['Control']); await bar('move'); await g.screenshot(path=OUT+'/ms2.png'); await mi('Two'); await settle(g); ok('move into a folder, in order',await tree()=='One(A) Two(D E B C) G',await tree()); await undo(); ok('undone',await tree()==T0,await tree())
    await bar('move'); await mi('Out of folders'); await settle(g); ok('out of folders',await tree()=='One(A) Two(D E) G B C',await tree()); await undo()
    await bar('move'); await mi('New folder'); await settle(g); ok('into a new folder where the first was',await tree()=='One(A New Chapter(B C)) Two(D E) G',await tree()); await undo(); ok('which undo removes',await tree()==T0,await tree()); await redo(); ok('and redo brings back',await tree()=='One(A New Chapter(B C)) Two(D E) G',await tree()); await undo()
    await g.keyboard.press('Escape'); await row('f1').click(modifiers=['Control']); 
    for i in 'b': await row(i).click(modifiers=['Control'])
    await g.evaluate("import('/js/core/state.js').then(({S})=>S.picked.delete('a'))"); await bar('move'); m=await g.locator('.doc-menu').inner_text(); ok('a folder can’t go into itself','One' not in m.split('\n'),m); await mi('Two'); await settle(g); ok('a folder brings its scenes once',await tree()=='Two(D E One(A B C)) G',await tree()); await undo()
    # trash
    await g.keyboard.press('Escape'); await row('a').click(); await row('d').click(modifiers=['Control']); await bar('trash'); await settle(g); ok('Trash takes both and the bar goes',await tree()=='One(B C) Two(E) G' and not await g.is_visible('#pick-bar'),await tree()); await undo(); ok('one undo brings both back',await tree()==T0 and await act()=='a')
    # drag
    await row('b').click(); await row('c').click(modifiers=['Control'])
    async def drag(src,dst,fy=.5,fx=.5):
      A=await src.bounding_box(); B=await dst.bounding_box(); await g.mouse.move(A['x']+30,A['y']+A['height']-10); await g.mouse.down(); await g.mouse.move(A['x']+40,A['y']+A['height']-14,steps=3); await g.mouse.move(B['x']+B['width']*fx,B['y']+B['height']*fy,steps=8); await settle(g); n=await g.locator('.is-dragging').count(); await g.mouse.up(); await settle(g); return n
    n=await drag(row('c'),row('e'),.85); ok('dragging one drags all',await tree()=='One(A) Two(D E B C) G' and n==2,[await tree(),n]); await undo()
    n=await drag(row('a'),row('g'),.85); ok('dragging another drags only that',await tree()=='One(B C) Two(D E) G A' and await picked()=='',[await tree(),await picked()]); await undo()
    # right-click
    await row('a').click(); await row('b').click(modifiers=['Control']); await row('b').click(button='right'); m=await g.locator('.doc-menu').inner_text(); ok('right-click on one of them is about all','Tags' in m and 'Rename' not in m,m); await g.locator('.doc-menu button',has_text='Status').click(); await g.locator('.doc-menu button',has_text='‹ Status').click(); ok('and Back works','Tags' in await g.locator('.doc-menu').inner_text()); await g.keyboard.press('Escape'); ok('closing the menu keeps them',await picked()=='ab')
    await row('e').click(button='right'); ok('right-click elsewhere is about that one',await picked()=='' and 'Rename' in await g.locator('.doc-menu').inner_text()); await mi('Select'); ok('Select in the menu picks it',await picked()=='e'); await g.click('#mirror-textarea'); ok('going back to write lets go',await picked()=='')
    # corkboard
    await g.evaluate("import('/js/ui/actions.js').then(a=>a.setView('corkboard'))"); await settle(g)
    await card('a').locator('[data-open-doc]').click(modifiers=['Control']); await card('c').click(modifiers=['Shift'],position={'x':20,'y':140}); ok('cards: a run with Shift',await picked()=='abc' and await g.locator('.index-card.is-picked').count()==3,await picked()); ok('the Book shows the same',await g.locator('.book-row.is-picked').count()==3); await settle(g); await g.screenshot(path=OUT+'/ms3.png')
    n=await drag(card('b'),card('e'),.5,.9); ok('cards drag together',await tree()=='One() Two(D E A B C) G' and n==3,[await tree(),n]); await undo()
    await g.mouse.click(900,780); ok('clicking away lets go',await picked()=='',await picked())
    await card('a').locator('textarea').click(); await g.keyboard.type('syn'); ok('synopsis still types',await val("d.synopsis||'-'")=='syn - - - - -')
    await card('d').locator('[data-open-doc]').click(modifiers=['Control']); await g.evaluate("async()=>{const f=await import('/js/core/project-factory.js');const p=await import('/js/features/projects.js');await p.createProject(f.createBlankProject('novel'))}"); await settle(g, saves=True); ok('switching project clears it',await picked()=='' and not await g.is_visible('#pick-bar'))
    # touch
    for w,h in [(390,844),(360,740),(820,1180)]:
      q=await new(w,h,True); await q.tap('#btn-toggle-book'); await settle(q, saves=True); await q.tap('#btn-book-edit'); await q.tap('.book-row[data-doc-id=b] .truncate >> nth=0'); await q.tap('.book-row[data-doc-id=d] .truncate >> nth=0'); ok(f'{w}: taps in Edit mode select',await picked(q)=='bd',await picked(q))
      r=await q.evaluate("(()=>{const b=document.querySelector('#pick-bar').getBoundingClientRect();const bs=[...document.querySelectorAll('#pick-bar button')].map(x=>x.getBoundingClientRect());return {in:b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&bs.every(x=>x.left>=0&&x.right<=innerWidth),h:Math.min(...bs.map(x=>x.height)),top:bs.every(x=>document.elementFromPoint(x.left+x.width/2,x.top+x.height/2)?.closest('#pick-bar'))}})()"); ok(f'{w}: the bar fits, 48px buttons, nothing over it',r['in'] and r['h']>=47.5 and r['top'],r)
      await settle(q); await q.screenshot(path=f'{OUT}/ms_{w}.png'); await q.tap('[data-pick=status]'); await q.locator('.doc-menu button',has_text='Final').tap(); await settle(q); ok(f'{w}: and change together',await q.evaluate("import('/js/core/state.js').then(({S})=>S.state.documents.filter(d=>d.category==='manuscript'&&d.status==='Final').length)")==2)
      await q.tap('#btn-book-edit'); ok(f'{w}: Done lets go',await picked(q)=='')
      await q.evaluate("import('/js/ui/actions.js').then(a=>{a.closeDrawers();a.setView('corkboard')})"); await settle(q, saves=True); await q.tap('#cork-select'); await q.tap('[data-card-id=a]'); await q.evaluate("document.querySelector('[data-card-id=b]').scrollIntoView({block:'center'})"); await q.tap('[data-card-id=b] textarea',force=True); ok(f'{w}: Select on the Corkboard',await picked(q)=='ab',await picked(q)); await q.screenshot(path=f'{OUT}/mc_{w}.png')
      await q.tap('#cork-select'); await q.tap('[data-card-id=a] [data-open-doc]'); await settle(q); ok(f'{w}: after Done a tap opens again',await q.evaluate("import('/js/core/state.js').then(({S})=>S.state.meta.activeView)")=='editor')
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill()
print(f'{sum(R)}/{len(R)} passed')
