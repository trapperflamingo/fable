"""Checks the code itself, without a browser: imports run one way, nothing is missing offline,
and no error is silently dropped.  python3 tools/structure_test.py [--map]"""
import os, re, sys
from harness import APP
JS = os.path.join(APP, 'js'); R = []
def ok(n, c, d=''): R.append(bool(c)); print('PASS' if c else 'FAIL', n, '' if c else d)
src = {os.path.relpath(os.path.join(d, f), JS).replace(os.sep, '/'): open(os.path.join(d, f), encoding='utf-8').read() for d, _, fs in os.walk(JS) for f in fs if f.endswith('.js')}
uses = {f: {} for f in src}
for f, s in src.items():
    # import(...) counts too: it only hides a loop. Big data files are the exception.
    for names, m in re.findall(r"^(?:import|export)\s+([^'\";]*?)\s*(?:from\s+)?'(\.[^']+)'", s, re.M) + [('', m) for m in re.findall(r"\bimport\('(\.[^']+)'\)", s)]:
        t = os.path.normpath(os.path.join(os.path.dirname(f), m)).replace(os.sep, '/')
        if t in src and not t.startswith('data/'): uses[f].setdefault(t, set()).update(x.strip() for x in names.strip('{} ').split(',') if x.strip())
# loops (Tarjan)
idx, low, st, on, loops = {}, {}, [], set(), []
sys.setrecursionlimit(9999)
def visit(n):
    idx[n] = low[n] = len(idx); st.append(n); on.add(n)
    for m in uses[n]:
        if m not in idx: visit(m); low[n] = min(low[n], low[m])
        elif m in on: low[n] = min(low[n], idx[m])
    if low[n] == idx[n]:
        k = []
        while not k or k[-1] != n: k.append(st.pop()); on.discard(k[-1])
        if len(k) > 1: loops.append(sorted(k))
for n in uses:
    if n not in idx: visit(n)
ok('no modules import each other in a loop', not loops, loops)
up = [f'{f} → {t}' for f in uses for t in uses[f] if f.startswith('core/') and not t.startswith('core/')]
ok('core/ imports only from core/', not up, up)
declared = set(re.findall(r"export const (\w+) = late\(", src['core/calls.js'])); connected = set(re.findall(r"calls\.(\w+)\.is\(", src['connect.js']))
ok('every late call is connected', declared == connected, declared ^ connected)
missing, unused = [], []
for f, s in src.items():
    for names, m in re.findall(r"^(?:import|export) \{([^}]*)\} from '(\.[^']+)'", s, re.M):
        t = os.path.normpath(os.path.join(os.path.dirname(f), m)).replace(os.sep, '/')
        for n in filter(None, (x.strip() for x in names.split(','))):
            a, _, b = n.partition(' as '); w = r'(?<![\w$])%s(?![\w$])'
            if t in src and not re.search(r'^export .*' + w % re.escape(a), src[t], re.M): missing.append(f'{f}: {a} from {t}')
            if len(re.findall(w % re.escape(b or a), s)) < 2: unused.append(f'{f}: {n}')
# A name another module exports, used here without importing or declaring it.
exported = {n for t in src.values() for n in re.findall(r'^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)', t, re.M) if len(n) > 1}
constants = {n for t in src.values() for n in re.findall(r'(?<![\w$.\'"-])([A-Z][A-Z0-9]*_[A-Z0-9_]+|[A-Z][A-Z0-9]{3,})[\[.(]', t)} - {'JSON', 'CONT'}  # CONT'D is script text
undefined = []
for f, s in src.items():
    # Without comments and plain strings; what's inside ${...} in templates still counts.
    code = re.sub(r"//[^\n]*|/\*.*?\*/|'(?:\\.|[^'\\\n])*'", ' ', s, flags=re.S)
    for n in (exported | constants) & set(re.findall(r'[\w$]+', code)):
        used = re.search(r'(?<![\w$.])%s\(' % re.escape(n), code) if n in exported and n not in constants else re.search(r'(?<![\w$.\'"])%s\s*[\[.(]' % n, code)
        if used and not re.search(r'(?:function\*?|const|let|var|class) %s\b|[{,(]\s*(?:async )?(?:\w+ as )?%s\s*[,}=)(]' % (re.escape(n), re.escape(n)), code) and not re.search(r'^\s*(?:async )?%s\([^)]*\) *\{' % re.escape(n), code, re.M): undefined.append(f'{f}: {n}')
ok('nothing is used without being imported', not undefined, undefined)
ok('every import exists', not missing, missing); ok('and is used', not unused, unused)
quiet = [f'{f}:{s[:m.start()].count(chr(10)) + 1}' for f, s in src.items() if f != 'features/beta-copy.js' for m in re.finditer(r'catch *(\([^)]*\))? *\{\s*\}|catch\(\(\) *=> *\{\s*\}\)', s)]
ok('no error is dropped without a reason', not quiet, quiet)
sw = open(os.path.join(APP, 'sw.js'), encoding='utf-8').read(); shell = set(re.findall(r"'\./([^']+\.\w+)'", sw))
disk = {'js/' + f for f in src} | {'css/' + f for f in os.listdir(os.path.join(APP, 'css'))}
ok('every file is kept for offline use', disk <= shell, disk - shell); gone = [f for f in shell if not os.path.exists(os.path.join(APP, f))]; ok('and every file listed exists', not gone, gone)
ver = lambda t: re.search(r"VERSION = '(\d+\.\d+\.\d+)'", t).group(1)
ok('the version is the same in both places', ver(sw) == ver(src['core/version.js']), (ver(sw), ver(src['core/version.js'])))
num, desk = ver(sw), lambda f: open(os.path.join(APP, '../desktop', f), encoding='utf-8').read()
if os.path.exists(os.path.join(APP, '../desktop')): ok('and in the desktop app', f'"version": "{num}"' in desk('package.json') and f'\npkgver={num}\n' in desk('arch/PKGBUILD'), num)
import preloads
ok('index.html asks for every starting module at once (python3 tools/preloads.py)', preloads.listed() == preloads.block())
from css_overlap import parse, dead, twins
lost = [f"line {r['line']}: {', '.join(r['sels'])[:50]} {d['p']}" for r, d, _ in dead(parse(open(os.path.join(APP, 'css/styles.css'), encoding='utf-8').read()))]
ok('no style setting is always overridden by a later one', not lost, lost[:8])
again = [f"lines {a['line']} and {b['line']}: {', '.join(a['sels'])[:50]}" for a, b in twins(parse(open(os.path.join(APP, 'css/styles.css'), encoding='utf-8').read()))]
ok('no style rule is written in two places', not again, again[:8])
wide = [f'{os.path.relpath(p, APP)}:{i}' for d, _, fs in os.walk(APP) if '.git' not in d for p in (os.path.join(d, f) for f in fs) if p.endswith(('.js', '.css', '.html')) and 'rhymes' not in p for i, l in enumerate(open(p, encoding='utf-8'), 1) if len(l.rstrip()) > 200]
ok('no line is over 200 characters', not wide, wide[:8])
if '--map' in sys.argv:
    for f in sorted(uses): print(f'{f} → {", ".join(sorted(uses[f])) or "nothing"}')
print(f'{sum(R)}/{len(R)} passed')
sys.exit(0 if all(R) else 1)
