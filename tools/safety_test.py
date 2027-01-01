"""0.38: work survives failed reads, failed writes and lost connections.  python3 tools/safety_test.py"""
from harness import APP, CHROME, OUT, leaves, ready, serve, settle
import asyncio,sys,subprocess,time,json,os,tempfile
from playwright.async_api import async_playwright
root=APP; CORS="import http.server,sys,functools\nclass H(http.server.SimpleHTTPRequestHandler):\n  def end_headers(s): s.send_header('Access-Control-Allow-Origin','*'); super().end_headers()\nhttp.server.ThreadingHTTPServer(('',9139),functools.partial(H,directory=sys.argv[1])).serve_forever()"
srv=subprocess.Popen([sys.executable,'-c',CORS,root],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
fr=tempfile.mkdtemp(); open(fr+'/f.html','w').write('<iframe src="http://localhost:9139/index.html?action=open" style="width:1300px;height:800px"></iframe>'); open(fr+'/s.html','w').write('<iframe sandbox="allow-scripts" src="http://localhost:9139/index.html?action=open" style="width:1300px;height:800px"></iframe>')
s2=serve('9140', fr)
U='http://localhost:9139/index.html?action=open'; R=[]
def ok(n,c,d=''): R.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else d)
B="import('/js/core/state.js').then(({S})=>S.state.documents.map(d=>d.content).join(' '))"
W="async(t)=>{const {S,markDoc,flushSaves}=await import('/js/core/state.js');const d=S.state.documents.find(d=>d.type==='scene');d.content=t;markDoc(d.id);await flushSaves()}"
MK="async(t)=>{const p=await import('/js/core/project-factory.js');const {createProject}=await import('/js/features/projects.js');const x=p.createBlankProject('novel');x.meta.title=t;await createProject(x)}"
ERR="const o=IDBObjectStore.prototype.get;let n=0;IDBObjectStore.prototype.get=function(k){if(this.name==='meta'&&k==='current'&&window.__bad(++n,this))throw new Error('read failed');return o.call(this,k)};"
FULL="()=>{const o=IDBDatabase.prototype.transaction;window.__un=()=>{IDBDatabase.prototype.transaction=o};IDBDatabase.prototype.transaction=function(s,m){if(m==='readwrite'&&this.name!=='fable_notes'&&this.name!=='fable_library')throw new Error('full');return o.apply(this,arguments)}}"
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox']); errs=[]
    async def ctx(): return await b.new_context(viewport={'width':1300,'height':850},service_workers='block')
    async def page(c,init='',w=1500):
      g=await c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
      if init: await g.add_init_script(init)
      await g.goto(U); await ready(g); return g
    # reads
    c=await ctx(); g=await page(c); await g.evaluate(W,'MY BOOK'); await g.close()
    g=await page(c,'window.__bad=n=>n===1;'+ERR,2300); ok('one failed read: tries again and opens','MY BOOK' in await g.evaluate(B)); await g.close()
    g=await page(c,'window.__bad=()=>!sessionStorage.fine;'+ERR,3200); t=await g.inner_text('#home'); ok('it can’t be read: says so, plainly','couldn’t open “Neon Tide”' in t and 'nothing in it has been changed' in t,t); await g.screenshot(path=OUT+'/sf.png')
    await g.evaluate("import('/js/core/state.js').then(async m=>{m.markMeta();m.S.state.documents.forEach(d=>m.markDoc(d.id));await m.flushSaves()})"); ok('and nothing is stored meanwhile',await g.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('fable_backup')||k==='fable_studio_data_v1').length")==0)
    await g.evaluate("sessionStorage.fine=1"); await leaves(g,'#sp-retry'); ok('Try Again: the book is untouched','MY BOOK' in await g.evaluate(B)); await g.close()
    g=await page(c,'window.__bad=(n,s)=>s.transaction.db.name==="fable_studio_v2";'+ERR,3200); await leaves(g,'#sp-new'); ok('New Project gets past it','MY BOOK' not in await g.evaluate(B) and await g.is_visible('.book-row'))
    r=await g.evaluate("import('/js/features/backup.js').then(m=>m.buildBackupFile()).then(f=>[f.projects.length,f.missed])"); ok('a backup names what it had to leave out',r==[1,['Neon Tide']],r)
    n=await g.evaluate("async()=>{const {Projects}=await import('/js/core/registry.js');const id=Projects.data.activeId;await (await import('/js/features/projects.js')).deleteProject(id);return Projects.data.projects.length}"); ok('deleting stops if nothing else will open',n==2,n); await g.close()
    g=await page(c); await g.evaluate("localStorage.removeItem('fable_projects_v1')"); await g.close(); g=await page(c,'window.__bad=(n,s)=>s.transaction.db.name==="fable_studio_v2"&&!sessionStorage.fine;'+ERR,3000); l=await g.evaluate("import('/js/core/registry.js').then(({Projects})=>Projects.data.projects.map(p=>p.dbName))"); ok('rebuilding the list keeps a project it can’t read',len(l)==2 and 'fable_studio_v2' in l,l); await g.close()
    # a lost list and an unreadable only project
    c=await ctx(); g=await page(c); await g.evaluate(W,'ONLY BOOK'); await g.evaluate("localStorage.removeItem('fable_projects_v1')"); await g.close(); g=await page(c,'window.__bad=()=>!sessionStorage.fine;'+ERR,3200); ok('never taken for a first run','couldn’t open' in await g.inner_text('#home')); await g.evaluate("sessionStorage.fine=1"); await leaves(g,'#sp-retry'); ok('still there','ONLY BOOK' in await g.evaluate(B))
    # writes
    c=await ctx(); g=await page(c); await g.evaluate(FULL); await g.evaluate(W,'EMERGENCY'); ok('a failed save is kept as an emergency copy','emergency' in await g.inner_text('#save-pill')); await g.reload(); await ready(g); ok('which is what opens next time','EMERGENCY' in await g.evaluate(B)); ok('then stored properly, copy dropped',await g.evaluate("localStorage.getItem('fable_studio_data_v1')") is None); await g.reload(); await ready(g); ok('for good','EMERGENCY' in await g.evaluate(B))
    await g.evaluate(FULL); await g.evaluate(W,'FIRST'); await g.evaluate("__un()"); await g.evaluate(W,'SECOND'); ok('saving again drops the old copy',await g.evaluate("localStorage.getItem('fable_studio_data_v1')") is None and 'Saved on this device' in await g.inner_text('#save-pill')); await g.reload(); await ready(g); ok('so the newest text wins','SECOND' in await g.evaluate(B))
    # aborted (full disk): never left hanging
    r=await g.evaluate("async()=>{const o=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v){const r=o.call(this,v);if(this.name==='documents')this.transaction.abort();return r};const {S,markDoc,flushSaves}=await import('/js/core/state.js');const d=S.state.documents.find(d=>d.type==='scene');d.content='ABORTED';markDoc(d.id);const x=await Promise.race([flushSaves().then(()=>'done'),new Promise(r=>setTimeout(()=>r('hung'),2000))]);IDBObjectStore.prototype.put=o;return x}"); ok('a full disk doesn’t leave it on “Saving…”',r=='done' and 'emergency' in await g.inner_text('#save-pill'),r)
    # dropped connection
    await g.evaluate("import('/js/core/db.js').then(async({FableDB})=>(await FableDB.open()).close())"); await g.evaluate(W,'AFTER DROP'); ok('a dropped connection is reopened','Saved on this device' in await g.inner_text('#save-pill')); await g.reload(); await ready(g); ok('and it was saved','AFTER DROP' in await g.evaluate(B))
    # restored project isn't undone by an old emergency copy
    await g.evaluate(FULL); await g.evaluate(W,'STALE'); await g.evaluate("__un()"); await g.evaluate("async()=>{const {S}=await import('/js/core/state.js');const {FableDB}=await import('/js/core/db.js');const c=JSON.parse(JSON.stringify(S.state));c.documents.find(d=>d.type==='scene').content='RESTORED';await FableDB.saveFull(c)}"); r=await g.evaluate("import('/js/core/db.js').then(({FableDB})=>FableDB.load()).then(p=>p.documents.map(d=>d.content).join(' '))"); ok('a restore isn’t undone by an older copy','RESTORED' in r)
    # loose notes stash
    r=await g.evaluate("async()=>{const m=await import('/js/core/loose-notes.js');m.stashNote('ln-x','stashed');const o=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(s,mo){if(mo==='readwrite')throw new Error('x');return o.apply(this,arguments)};await m.takeStash();IDBDatabase.prototype.transaction=o;const a=!!localStorage.getItem('fable_notes_unsaved');await m.takeStash();m.destroyNote('ln-x');return a}"); ok('a stashed note waits until it’s really stored',r)
    # notes and backups that can't be read say so, rather than looking empty
    c=await ctx(); g=await page(c); await g.evaluate("import('/js/core/loose-notes.js').then(async m=>{m.saveNote(null,'keep me');await m.notesSaved()})"); await g.close()
    g=await page(c,"const o=IDBObjectStore.prototype.getAll;IDBObjectStore.prototype.getAll=function(){if(this.name==='notes'&&!sessionStorage.fine)throw new Error('x');return o.apply(this,arguments)}"); t=await g.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.innerText).join('|')"); ok('unreadable notes: says so','Couldn’t read your loose notes' in t,t); r=await g.evaluate("import('/js/features/backup.js').then(m=>m.buildBackupFile()).then(f=>f.missed)"); ok('and a backup says they’re missing',r==['your loose notes'],r)
    await g.evaluate("sessionStorage.fine=1"); await g.reload(); await ready(g); ok('they’re back after a reload',await g.evaluate("import('/js/core/loose-notes.js').then(m=>m.looseNotes().map(n=>n.text))")==['keep me'])
    r=await g.evaluate("async()=>{const m=await import('/js/features/auto-backup.js');const l=m.AutoBackup.api.list;const d=document.createElement('div');d.id='ab-list';document.body.append(d);m.AutoBackup.api.list=async()=>{throw new Error('x')};await m.renderAutoBackupList();m.AutoBackup.api.list=l;const t=d.textContent;d.remove();return t}"); ok('unreadable backups aren’t shown as none','couldn’t be read' in r,r)
    # where there's no storage
    for f,n,w in(('f','framed, as in the preview','Preview'),('s','blocked, in a sandbox','Preview')):
      c=await b.new_context(viewport={'width':1300,'height':850},service_workers='allow'); q=await c.new_page(); q.on('pageerror',lambda e:errs.append(str(e))); await q.goto(f'http://localhost:9140/{f}.html'); fr_=q.frames[1]; await ready(fr_); note=await fr_.inner_text('.memory-notice'); await fr_.fill('#mirror-textarea','typed'); await settle(fr_, saves=True); pill=await fr_.inner_text('#save-pill'); ok(f'{n}: runs in memory and says so',w in note and 'until you reload' in pill,[note,pill])
    c=await ctx(); g=await page(c,"Object.defineProperty(window,'localStorage',{get(){throw new DOMException('no','SecurityError')}})"); t=[await g.inner_text('.memory-notice'),await g.inner_text('#save-pill')]; ok('storage blocked in the browser: a plain warning','blocking storage' in t[0] and 'until you reload' in t[1],t)
    ok('no page errors',not errs,errs); await b.close()
try: asyncio.run(main())
finally: srv.kill(); s2.kill()
print(f'{sum(R)}/{len(R)} passed')
