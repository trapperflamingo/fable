"""Finds styles that can never apply, because a later rule with the same selector always overrides them, and rules
written in two places that could be one.   python3 tools/css_overlap.py [--fix] [styles.css]"""
import re,sys
from harness import APP
SHORT={'padding':['padding-top','padding-right','padding-bottom','padding-left','padding-inline','padding-block','padding-inline-start','padding-inline-end'],'margin':['margin-top','margin-right','margin-bottom','margin-left','margin-inline','margin-block'],
 'background':['background-color','background-image','background-position','background-size','background-repeat'],'border':['border-width','border-style','border-color','border-top','border-right','border-bottom','border-left','border-top-color','border-bottom-color','border-left-color','border-right-color'],
 'font':['font-size','font-family','font-weight','line-height','font-style'],'flex':['flex-grow','flex-shrink','flex-basis'],'overflow':['overflow-x','overflow-y'],'inset':['top','right','bottom','left'],'gap':['row-gap','column-gap'],'outline':['outline-color','outline-width','outline-style'],'transition':['transition-duration','transition-property']}
NEW=re.compile(r'color-mix|dvh|svh|light-dark|field-sizing|linear\(')  # a browser without it falls back to the earlier one
def blank(s): return re.sub(r'/\*.*?\*/',lambda m:re.sub(r'[^\n]',' ',m[0]),s,flags=re.S)
def split(s,sep):
    out,d,cur,start,q=[],0,'',0,None
    for i,c in enumerate(s):
        if q: q=None if c==q else q
        elif c in '"\'': q=c
        elif c in '([': d+=1
        elif c in ')]': d-=1
        if c==sep and not d and not q: out.append((start,s[start:i])); start=i+1
    out.append((start,s[start:])); return out
def parse(css):
    """Every rule: its conditions, selectors, and where each declaration is in the file."""
    t=blank(css); rules=[]
    def block(a,b,ctx):
        i=a
        while i<b:
            j=i
            while j<b and t[j] not in '{;}': j+= 1
            if j>=b: return
            if t[j]!='{': i=j+1; continue
            head=t[i:j].strip(); d,k,q=1,j+1,None
            while d:
                c=t[k]
                if q: q=None if c==q else q
                elif c in '"\'': q=c
                elif c=='{': d+=1
                elif c=='}': d-=1
                k+=1
            hs=i+len(t[i:j])-len(t[i:j].lstrip())
            if head.startswith('@'):
                if re.match(r'@(media|supports|layer)',head): block(j+1,k-1,ctx+(re.sub(r'\s+',' ',head),))
            else:
                decls=[]
                for s,x in split(t[j+1:k-1],';'):
                    m=re.match(r'\s*([\w-]+)\s*:(.*)$',x,re.S)
                    if m: lead=len(x)-len(x.lstrip()); decls.append(dict(p=m[1] if m[1].startswith('--') else m[1].lower(),v=m[2].replace('!important','').strip(),imp='!important' in m[2],a=j+1+s+lead,b=j+1+s+len(x)))
                rules.append(dict(ctx=ctx,sels=[re.sub(r'\s+',' ',x.strip()) for _,x in split(head,',')],decls=decls,a=hs,open=j,b=k,line=t.count('\n',0,hs)+1,n=len(rules)))
            i=k
    block(0,len(t),()); return rules
covers=lambda later,early: early[:len(later)]==later or later==()
def dead(rules):
    by={}
    for r in rules:
        for s in r['sels']: by.setdefault(s,[]).append(r)
    out=[]
    for r in rules:
        for d in r['decls']:
            def beaten(s):
                for q in by[s]:
                    if q['n']<=r['n'] or not covers(q['ctx'],r['ctx']): continue
                    for e in q['decls']:
                        if (e['p']==d['p'] or d['p'] in SHORT.get(e['p'],[])) and e['imp']>=d['imp'] and not NEW.search(e['v']) and 'layer' not in str(q['ctx']): return q
            w=[beaten(s) for s in r['sels']]
            if all(w): out.append((r,d,w[0]))
    return out
def twins(rules):
    seen,out={},[]
    for r in rules:
        k=(r['ctx'],tuple(r['sels']))
        if k in seen: out.append((seen[k],r))
        seen[k]=r
    return out
def tidy(css):
    """Takes out what can never apply, and any rule left empty."""
    while True:
        cut=[(d['a'],d['b']) for r,d,_ in dead(parse(css))]
        if not cut: return css
        for a,b in sorted(cut,reverse=True):
            while css[b:b+1] in (';',' '): b+=1
            css=css[:a]+css[b:]
        for r in reversed(parse(css)):
            if not css[r['open']+1:r['b']-1].strip():
                a,b=r['a'],r['b']; whole=not css[css.rfind('\n',0,a)+1:a].strip() and css[b:b+1]=='\n'
                css=css[:css.rfind('\n',0,a)+1]+css[b+1:] if whole else css[:a]+css[b:].lstrip(' ')
if __name__=='__main__':
    args=[a for a in sys.argv[1:] if not a.startswith('--')]; f=args[0] if args else str(APP)+'/css/styles.css'; css=open(f,encoding='utf-8').read(); rules=parse(css); D=dead(rules); T=twins(rules)
    if '--fix' in sys.argv: open(f,'w',encoding='utf-8').write(tidy(css)); print('tidied'); sys.exit()
    print(f'{len(rules)} rules, {sum(len(r["decls"]) for r in rules)} declarations; {len(D)} can never apply; {len(T)} rules repeat an earlier one')
    for r,d,q in D: print(f"  {r['line']:5} {', '.join(r['sels'])[:60]}  {d['p']}: {d['v'][:40]}   beaten by line {q['line']}")
    for a,b in T: print(f"  twins {a['line']} and {b['line']}: {', '.join(a['sels'])[:70]} {a['ctx']}")
