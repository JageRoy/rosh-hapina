#!/usr/bin/env python3
"""Generate fonts.css: the typefaces inlined as base64 @font-face, so the built
app runs with no network at all.

Two things keep it small:

  * Frank Ruhl Libre is a variable font - Google serves one identical file for
    every weight you ask for and just declares it three times. Emitting it once
    with a `font-weight: 300 700` range drops two redundant copies.
  * Inside Hebrew prose the only Latin that ever appears is digits and
    punctuation, so the Latin subset of the Hebrew families is cut down to
    those. IBM Plex Mono keeps its full Latin - every Latin label is set in it.

Run only when the typefaces or the weights in template.html change:
    python embed_fonts.py fonts.css
"""
import re, io, sys, base64, hashlib, urllib.request
from fontTools import subset
from fontTools.ttLib import TTFont

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0 Safari/537.36')
URL = ('https://fonts.googleapis.com/css2'
       '?family=Suez+One'
       '&family=Frank+Ruhl+Libre:wght@300;400;700'
       '&family=IBM+Plex+Mono:wght@400'
       '&display=swap')
KEEP = {'hebrew', 'latin'}
FULL_LATIN = {'IBM Plex Mono'}

TRIM = ('0123456789 .,:;!?()[]{}<>/\\|@#%&*+-=_"\''
        '–—‘’“”…°²³≤≥×÷')
TRIM_RANGE = ('U+0020-002F,U+0030-0039,U+003A-0040,U+005B-0060,U+007B-007E,'
              'U+00B0,U+00B2-00B3,U+00D7,U+00F7,U+2013-2014,U+2018-2019,'
              'U+201C-201D,U+2026,U+2264-2265')

_cache = {}
def get(url, binary=False):
    if binary and url in _cache:
        return _cache[url]
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    if binary:
        _cache[url] = data
        return data
    return data.decode('utf-8')

def trim(woff2_bytes, text):
    font = TTFont(io.BytesIO(woff2_bytes))
    opts = subset.Options()
    opts.layout_features = ['*']
    opts.notdef_outline = True
    s = subset.Subsetter(options=opts)
    s.populate(text=text)
    s.subset(font)
    font.flavor = 'woff2'
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()

css = get(URL)
blocks = re.findall(r'/\*\s*([a-z\-]+)\s*\*/\s*@font-face\s*\{([^}]*)\}', css)
if not blocks:
    sys.exit('could not parse Google Fonts CSS - output shape changed?')

# group faces that turn out to be the same file: (family, subset, sha) -> weights
groups = {}
for sub, blk in blocks:
    if sub not in KEEP:
        continue
    fam = re.search(r"font-family:\s*'([^']+)'", blk).group(1)
    wt  = int(re.search(r'font-weight:\s*(\d+)', blk).group(1))
    url = re.search(r'url\((https://[^)]+\.woff2)\)', blk).group(1)
    ur  = re.search(r'unicode-range:\s*([^;}]+)', blk)
    data = get(url, binary=True)
    key = (fam, sub, hashlib.sha256(data).hexdigest())
    g = groups.setdefault(key, {'weights': [], 'data': data,
                                'range': ur.group(1).strip() if ur else None})
    g['weights'].append(wt)

rules, raw, dropped = [], 0, 0
for (fam, sub, _), g in groups.items():
    data, ur = g['data'], g['range']
    weights = sorted(set(g['weights']))
    dropped += len(g['weights']) - 1
    note = ''
    if sub == 'latin' and fam not in FULL_LATIN:
        data = trim(data, TRIM)
        ur = TRIM_RANGE
        note = ' trimmed'
    raw += len(data)
    wt = f'{weights[0]} {weights[-1]}' if len(weights) > 1 else str(weights[0])
    if len(weights) > 1:
        note += f' range({wt})'
    b64 = base64.b64encode(data).decode('ascii')
    rule = (f"@font-face{{font-family:'{fam}';font-style:normal;font-weight:{wt};"
            f"font-display:swap;src:url(data:font/woff2;base64,{b64}) format('woff2');")
    if ur:
        rule += f"unicode-range:{ur};"
    rules.append(rule + "}")
    print(f'  {fam:20} {sub:<7} {len(data)/1024:6.1f} KB{note}', file=sys.stderr)

out = '\n'.join(rules)
print(f'\n  {len(rules)} faces ({dropped} duplicate copies dropped), '
      f'{raw/1024:.0f} KB raw -> {len(out)/1024:.0f} KB base64', file=sys.stderr)
open(sys.argv[1], 'w', encoding='utf-8').write(out)
