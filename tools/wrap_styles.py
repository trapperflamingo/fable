"""Breaks over-long lines in the stylesheet and index.html, only where a line break changes nothing, then has Chrome confirm
both still say the same.   python3 tools/wrap_styles.py"""
import re, sys
from harness import APP, CHROME
from playwright.sync_api import sync_playwright
MAX, TO = 200, 140
def css(line):
    """After a finished rule if there is one, else after the last setting (or comma) that fits."""
    q = None; paren = depth = 0; rules, fits, commas, note = [], [], [], []; i = 0; inside = False
    while i < len(line):
        c = line[i]
        if inside:
            if line.startswith('*/', i): inside = False; i += 1
            elif c == ' ' and 30 < i <= TO: note.append(i + 1)
        elif q: q = None if c == q else q
        elif line.startswith('/*', i): inside = True; i += 1
        elif c in '"\'': q = c
        elif c == '(': paren += 1
        elif c == ')': paren -= 1
        elif c == '{': depth += 1
        elif c == '}':
            depth -= 1
            if depth <= 0 and re.match(r'\s*[^\s}/]', line[i + 1:]): rules.append(i + 1)
        elif c == ';' and not paren and i <= TO and re.match(r'\s*[^\s}/]', line[i + 1:]): fits.append(i + 1)
        elif c == ',' and i <= TO and paren <= (1 if not commas else 0): commas.append(i + 1)
        i += 1
    if rules: return rules[0], 0
    at = [x for x in fits if x > 40] or [x for x in commas if x > 40] or [x for x in note if x > 60]
    return (at[-1], 2) if at else None
def html(line):
    q = None; tag = False; attrs, names, text = [], [], []; sprite = '<symbol' in line
    for i, c in enumerate(line):
        if i > TO: break
        if tag:
            if q: q = None if c == q else q
            elif c == '"': q = c
            elif c == '>': tag = False
            elif c == ' ' and i > 40: (names if re.search(r'<[\w-]+$', line[:i]) else attrs).append(i + 1)
            if c == ' ' and q and re.search(r'\bd="[^"]*$', line[:i]) and i > 100: text.append(i + 1)
        elif c == '<':
            if sprite and i > 40 and line[i + 1] != '/': attrs.append(i)
            tag = True
        elif c == ' ' and i > 60 and line[i + 1] != ' ' and line[i - 1] not in '> ': text.append(i + 1)
    at = attrs or names or text
    return (at[-1], 2) if at else None
def wrap(src, find):
    out = []; stuck = 0
    for line in src.split('\n'):
        made = False
        while len(line) > (TO + 10 if made else MAX):
            cut = find(line)
            if not cut: stuck += len(line) > MAX; break
            pad = len(line) - len(line.lstrip()); at, more = cut
            out.append(line[:at].rstrip()); line = ' ' * (pad + (0 if made else more)) + line[at:].lstrip(); made = more > 0 or made and False
        out.append(line)
    return '\n'.join(out), stuck
RULES = "t=>{const s=new CSSStyleSheet();s.replaceSync(t);return [...s.cssRules].map(r=>r.cssText).join('\\n').replace(/\\s+/g,' ')}"
TREE = """t=>{const d=new DOMParser().parseFromString(t,'text/html');const f=n=>n.nodeType===3?n.data.replace(/\\s+/g,' '):n.nodeType!==1?'':
 '<'+n.tagName+[...n.attributes].map(a=>' '+a.name+'='+(a.name==='d'?a.value.replace(/\\s+/g,' '):a.value)).join('')+'>'+[...n.childNodes].filter(c=>!(n.closest('svg')&&c.nodeType===3)).map(f).join('')+'</>';return f(d.documentElement)}"""
if __name__ == '__main__':
    bad = 0
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox']); g = b.new_page()
        for name, find, same in (('css/styles.css', css, RULES), ('index.html', html, TREE)):
            f = f'{APP}/{name}'; old = open(f, encoding='utf-8').read(); new, stuck = wrap(old, find)
            if g.evaluate(same, old) != g.evaluate(same, new): print('CHANGED, left alone:', name); bad += 1; continue
            open(f, 'w', encoding='utf-8').write(new); bad += stuck; print(f'{name}: the same to the browser, {stuck} still long, longest {max(map(len, new.split(chr(10))))}')
        b.close()
    sys.exit(bad)
