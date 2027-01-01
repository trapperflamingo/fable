"""The modules index.html asks for all at once, so a first visit needn't discover them level by level.
python3 tools/preloads.py   writes the list again, after adding, removing or renaming a module"""
import pathlib, re
from harness import APP
ROOT = pathlib.Path(APP).resolve(); START, END = '<!-- preloads: tools/preloads.py -->\n', '<!-- /preloads -->'

def wanted():
    seen, level = [], [ROOT / 'js/main.js']
    while level:
        found = []
        for f in level:
            if f in seen: continue
            seen.append(f); found += [(f.parent / (a or b)).resolve() for a, b in re.findall(r"^(?:import|export)\b[^;]*?\bfrom\s+'(\.[^']+)'|^import\s+'(\.[^']+)'", f.read_text(encoding='utf-8'), re.M)]
        level = found
    return [f.relative_to(ROOT).as_posix() for f in seen]

def block(): return START + ''.join(f'<link rel="modulepreload" href="{n}">\n' for n in wanted()) + END
def listed():
    page = (ROOT / 'index.html').read_text(encoding='utf-8'); return page[page.index(START):page.index(END) + len(END)] if START in page else ''

if __name__ == '__main__':
    page, now = ROOT / 'index.html', listed(); text = page.read_text(encoding='utf-8')
    page.write_text(text.replace(now, block()) if now else text.replace('</head>', block() + '\n</head>', 1), encoding='utf-8'); print(len(wanted()), 'modules listed')
