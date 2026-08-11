#!/usr/bin/env python3
"""Assemble the app, and the deployable site.

  patterns.json  -> /*__LIBRARY_JSON__*/   the library, the only data source
  pages.json     -> /*__PAGES_JSON__*/     the editorial prose around it
  fonts.css      -> /*__FONTS_CSS__*/      base64 @font-face, so it runs offline

Three builds out of one template:

  python build.py                 working copy; plates load from PICTURES/web/
  python build.py --standalone    one self-contained file to hand to someone
  python build.py --site          dist/ ready to deploy: a real page per route

The site build pre-renders every route through the app's own render functions
(see prerender.js), so a crawler and a reader with no JavaScript get the whole
library, and the static HTML cannot drift from what the app would draw.

  --base /repo/          where the site is mounted (GitHub Pages project site)
  --url  https://host    absolute origin, for canonical/OG tags and the sitemap
  --cname example.com    write a CNAME file for a custom domain
  --out  DIR             output directory (default: dist)

Regenerate fonts.css only when the typefaces or weights change:
  python embed_fonts.py fonts.css
"""
import base64, hashlib, json, mimetypes, pathlib, re, shutil, subprocess, sys
from datetime import date, timezone, datetime

# ---------------------------------------------------------------- arguments
VALUE_FLAGS = {'--base', '--url', '--cname', '--out'}
argv, opts, pos = sys.argv[1:], {}, []
i = 0
while i < len(argv):
    a = argv[i]
    if a in VALUE_FLAGS:
        if i + 1 >= len(argv):
            sys.exit(f'{a} needs a value')
        opts[a], i = argv[i + 1], i + 2
    elif a.startswith('--'):
        opts[a], i = True, i + 1
    else:
        pos.append(a); i += 1

standalone = bool(opts.get('--standalone'))
site       = bool(opts.get('--site'))
if standalone and site:
    sys.exit('--standalone and --site are different outputs; run them separately')

src   = pathlib.Path(pos[0] if len(pos) > 0 else 'patterns.json')
tpl_p = pathlib.Path(pos[1] if len(pos) > 1 else 'template.html')
fnt_p = tpl_p.with_name('fonts.css')
pgs_p = tpl_p.with_name('pages.json')
img_d = tpl_p.with_name('PICTURES') / 'web'

base = opts.get('--base', '/')
if not base.startswith('/'): base = '/' + base
if not base.endswith('/'):   base = base + '/'
origin = str(opts.get('--url', '')).rstrip('/')

# ---------------------------------------------------------------- inputs
tpl = tpl_p.read_text(encoding='utf-8')
for ph in ('/*__LIBRARY_JSON__*/', '/*__FONTS_CSS__*/', '/*__PLATE_DATA__*/',
           '/*__PAGES_JSON__*/', '__BASE__', '__PLATE_DIR__', '__HASH_ROUTING__',
           '<!--__HEAD_META__-->', '<!--__ASSET_LINKS__-->'):
    assert tpl.count(ph) >= 1, f'placeholder {ph} missing from {tpl_p}'
if not fnt_p.exists():
    sys.exit(f'{fnt_p} is missing - run: python embed_fonts.py {fnt_p}')

data  = json.loads(src.read_text(encoding='utf-8'))
pages = json.loads(pgs_p.read_text(encoding='utf-8')) if pgs_p.exists() else {'pages': []}
fonts = fnt_p.read_text(encoding='utf-8')

def payload(obj):
    """JSON that is safe to sit inside a <script> block."""
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':')).replace('</script', '<\\/script')

FAVICON = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
    '<rect width="32" height="32" fill="#0E1418"/>'
    '<circle cx="16" cy="16" r="12.5" fill="none" stroke="#E8E2D4" stroke-opacity=".38" stroke-width="1.4"/>'
    '<circle cx="16" cy="16" r="8" fill="none" stroke="#5FA8D3" stroke-opacity=".85" stroke-width="1.4"/>'
    '<circle cx="16" cy="16" r="3.4" fill="#C4A155"/></svg>'
)
FAVICON_URI = 'data:image/svg+xml,' + FAVICON.replace('#', '%23').replace('"', "'").replace(' ', '%20')

LIB_NAME = data['library']['name']['he']
LIB_DESC = ('שפת תבניות לבנייה יהודית: %d תבניות תכנון ב-%d מפלסים, '
            'כל אחת עם המקור שממנו נגזרה.' % (len(data['patterns']), len(data['library']['levels'])))

def assemble(plate_dir, head_meta, inline_plates=False, asset_links='',
             inline_fonts=True, lib_expr=None, pages_expr=None, hash_routing=True):
    """Fill the template. Tokens go first so that no data payload can be
       mistaken for one.

       The single-file builds inline the library and the fonts. The site build
       points at shared, content-hashed assets instead, so 49 pages do not each
       carry their own copy of the same 250 kB."""
    html = (tpl.replace('__BASE__', base)
               .replace('__PLATE_DIR__', plate_dir)
               .replace('__HASH_ROUTING__', 'true' if hash_routing else 'false')
               .replace('<!--__HEAD_META__-->', head_meta)
               .replace('<!--__ASSET_LINKS__-->', asset_links)
               .replace('/*__LIBRARY_JSON__*/', lib_expr or payload(data))
               .replace('/*__PAGES_JSON__*/null', pages_expr or payload(pages))
               .replace('/*__FONTS_CSS__*/', fonts if inline_fonts else ''))
    n = 0
    if inline_plates:
        if not img_d.is_dir():
            sys.exit(f'{img_d} is missing - the plates cannot be inlined')
        m = {}
        for p in sorted(img_d.glob('*.webp')):
            mime = mimetypes.guess_type(p.name)[0] or 'image/webp'
            m[p.stem] = f'data:{mime};base64,' + base64.b64encode(p.read_bytes()).decode('ascii')
            n += 1
        html = html.replace('/*__PLATE_DATA__*/null', payload(m))
    return html, n

# ================================================================ site build
if site:
    out_d = pathlib.Path(opts.get('--out', 'dist'))
    stamp = out_d / '.build-stamp'
    if out_d.exists() and any(out_d.iterdir()) and not stamp.exists():
        sys.exit(f'{out_d} exists and was not made by this script - move it aside first')
    if out_d.exists():
        shutil.rmtree(out_d)
    (out_d / 'plates').mkdir(parents=True)
    stamp.write_text(datetime.now(timezone.utc).isoformat(), encoding='utf-8')

    if not img_d.is_dir():
        sys.exit(f'{img_d} is missing - the site needs the plates')
    plates = sorted(img_d.glob('*.webp'))
    for p in plates:
        shutil.copy2(p, out_d / 'plates' / p.name)

    (out_d / 'favicon.svg').write_text(FAVICON, encoding='utf-8')

    # share cards, cropped from the plates; no text overlay, because shaping
    # Hebrew without harfbuzz produces broken glyphs and a wrong card is worse
    # than a plain one. The title travels in og:title.
    cards = 0
    try:
        from PIL import Image, ImageEnhance
        (out_d / 'og').mkdir()
        for p in plates:
            im = Image.open(p).convert('RGB')
            tw, th = 1200, 630
            scale = max(tw / im.width, th / im.height)
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
            left, top = (im.width - tw) // 2, (im.height - th) // 2
            im = im.crop((left, top, left + tw, top + th))
            im = ImageEnhance.Brightness(im).enhance(.93)
            im.save(out_d / 'og' / f'{p.stem}.jpg', 'JPEG', quality=82, optimize=True)
            cards += 1
        shutil.copy2(out_d / 'og' / 'vision.jpg', out_d / 'og' / 'default.jpg')
    except ImportError:
        print('note: Pillow not installed - no OG share cards generated')

    # shared assets, content-hashed so a rebuild is never served from cache
    (out_d / 'assets').mkdir()
    def asset(name, ext, text):
        h = hashlib.sha256(text.encode('utf-8')).hexdigest()[:8]
        p = out_d / 'assets' / f'{name}.{h}.{ext}'
        p.write_text(text, encoding='utf-8')
        return f'{base}assets/{p.name}', p

    # Assemble once, then lift out everything the pages share. Inlining the
    # stylesheet and the script 49 times would cost more than the library does.
    full = assemble(base + 'plates/', '<!--__HEAD_META__-->',
                    asset_links='<!--__ASSET_LINKS__-->', inline_fonts=False,
                    lib_expr='window.__LIB__', pages_expr='window.__PAGES__',
                    hash_routing=False)[0]
    m_css = re.search(r'<style>([\s\S]*?)</style>\n?', full)
    m_js  = re.search(r'<script>([\s\S]*?)</script>\n?', full)
    if not (m_css and m_js):
        sys.exit('could not split the stylesheet and script out of the template')

    fonts_url, _     = asset('fonts', 'css', fonts)
    css_url, _       = asset('app', 'css', m_css.group(1).strip('\n'))
    lib_url, lib_p   = asset('library', 'js',
        f'window.__LIB__={payload(data)};window.__PAGES__={payload(pages)};')
    app_url, app_p   = asset('app', 'js', m_js.group(1))

    # library.js is in the head and blocks; app.js keeps its place at the end
    # of the body, so it still runs with the document already parsed
    shell_p = out_d / '_shell.html'
    shell_p.write_text(
        full.replace(m_css.group(0), '')
            .replace(m_js.group(0), f'<script src="{app_url}"></script>\n')
            .replace('<!--__ASSET_LINKS__-->',
                     f'<link rel="stylesheet" href="{fonts_url}">\n'
                     f'<link rel="stylesheet" href="{css_url}">\n'
                     f'<script src="{lib_url}"></script>'), encoding='utf-8')
    cfg_p = out_d / '_build.json'
    cfg_p.write_text(json.dumps({
        'shell': str(shell_p), 'lib': str(lib_p), 'app': str(app_p),
        'out': str(out_d), 'base': base, 'origin': origin,
        'name': LIB_NAME, 'description': LIB_DESC, 'hasCards': cards > 0,
    }, ensure_ascii=False), encoding='utf-8')

    r = subprocess.run([shutil.which('node') or 'node', 'prerender.js', str(cfg_p)],
                       cwd=str(tpl_p.parent or '.'))
    if r.returncode != 0:
        sys.exit('prerender failed')
    shell_p.unlink(); cfg_p.unlink()

    # ---- routes, robots, sitemap
    routes = [base]
    routes += [f'{base}lv/{lv}/' for lv in data['library']['levels']]
    routes += [f'{base}p/{p["id"]}/' for p in sorted(data['patterns'], key=lambda p: p['number'])]
    routes += [f'{base}{pg["slug"]}/' for pg in pages.get('pages', [])]

    if origin:
        today = data['library'].get('lastUpdated') or date.today().isoformat()
        urls = '\n'.join(
            f'  <url><loc>{origin}{r}</loc><lastmod>{today}</lastmod>'
            f'<priority>{"1.0" if r == base else "0.7"}</priority></url>' for r in routes)
        (out_d / 'sitemap.xml').write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            f'{urls}\n</urlset>\n', encoding='utf-8')
        (out_d / 'robots.txt').write_text(
            f'User-agent: *\nAllow: /\n\nSitemap: {origin}{base}sitemap.xml\n', encoding='utf-8')
    else:
        (out_d / 'robots.txt').write_text('User-agent: *\nAllow: /\n', encoding='utf-8')
        print('note: no --url given - sitemap.xml skipped and canonical tags are relative')

    (out_d / '.nojekyll').write_text('', encoding='utf-8')          # keep _/ paths on Pages
    if opts.get('--cname'):
        (out_d / 'CNAME').write_text(str(opts['--cname']).strip() + '\n', encoding='utf-8')

    files = sum(1 for _ in out_d.rglob('*') if _.is_file())
    total = sum(f.stat().st_size for f in out_d.rglob('*') if f.is_file())
    print(f'built {out_d}/ ({len(routes)} routes, {files} files, {total:,} bytes, '
          f'{len(plates)} plates, {cards} share cards, base {base}'
          + (f', {origin}' if origin else ', no origin') + ')')
    sys.exit(0)

# ================================================ working copy / standalone
out_p = pathlib.Path(pos[2] if len(pos) > 2 else
                     ('pattern-library-standalone.html' if standalone
                      else 'pattern-library-app.html'))
head = (f'<meta name="description" content="{LIB_DESC}">\n'
        f'<meta name="color-scheme" content="dark">\n'
        f'<link rel="icon" href="{FAVICON_URI}">')
html, n_plates = assemble('PICTURES/web/', head, inline_plates=standalone)
out_p.write_text(html, encoding='utf-8')

print(f'built {out_p} ({out_p.stat().st_size:,} bytes, {len(data["patterns"])} patterns, '
      f'{len(pages.get("pages", []))} pages, {fonts.count("@font-face")} font faces'
      + (f', {n_plates} plates inlined - self-contained' if standalone
         else ', plates load from PICTURES/web/') + ')')
