"""Runs the tests, several at once, and says which failed.

  python3 tools/run.py              all of them
  python3 tools/run.py home script  those with a name containing either word
  --exact home                      only the one called exactly that
  -j 2                              how many at once (3 unless you say)"""
import concurrent.futures as cf, os, pathlib, re, subprocess, sys, time
from harness import HERE, OUT
args = sys.argv[1:]; jobs = 3; exact = '--exact' in args; args = [a for a in args if a != '--exact']
if '-j' in args: i = args.index('-j'); jobs = int(args[i + 1]); del args[i:i + 2]
SLOW = ['home', 'customize2', 'safety', 'quick_note', 'verse_help', 'note_place', 'notes_page', 'calmer']  # first, so none is left to the end
names = sorted((p.name[:-8] for p in pathlib.Path(HERE).glob('*_test.py')), key=lambda n: SLOW.index(n) if n in SLOW else 99)
names = [n for n in names if not args or any(a == n if exact else a in n for a in args)]

def once(n):
    t = time.time()
    try: r = subprocess.run([sys.executable, str(HERE / f'{n}_test.py')], capture_output=True, text=True, timeout=240); out, rc = r.stdout + r.stderr, r.returncode
    except subprocess.TimeoutExpired as e: out, rc = str(e), 1
    pathlib.Path(OUT, f'{n}.txt').write_text(out)
    m = re.findall(r'^(\d+)/(\d+) passed', out, re.M); bad = re.findall(r'^(?:FAIL|✗).*|^.*Error:.*|^ERRORS: (?!none).*', out, re.M)
    if not m: bad.append('it never said how many checks passed')
    good = rc == 0 and not bad and all(a == b for a, b in m)
    return n, good, f'{m[-1][0]}/{m[-1][1]}' if m else 'failed', time.time() - t, bad or ([out[-300:]] if rc else [])

start = time.time(); failed = []
with cf.ThreadPoolExecutor(jobs) as pool:
    for n, good, count, secs, bad in pool.map(once, names):
        print(f'{"pass" if good else "FAIL"}  {n:<20} {count:>7}  {secs:4.0f}s', flush=True)
        if not good: failed.append(n); [print('      ', b[:400]) for b in bad[:6]]
print(f'\n{len(names) - len(failed)} of {len(names)} passed in {time.time() - start:.0f}s' + (f'. Failed: {", ".join(failed)}' if failed else '') + f'\nFull output: {OUT}')
sys.exit(1 if failed else 0)
