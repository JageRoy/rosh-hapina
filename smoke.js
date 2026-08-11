/* Smoke tests for the Jewish Pattern Language.
   Everything is derived from the current library - no hardcoded counts or ids.

     node smoke.js [pattern-library-app.html] [patterns.json]   the built app
     node smoke.js --site [dist]                                the built site
*/
const fs   = require('fs');
const path = require('path');
const vm   = require('vm');

const fail = m => { console.error('smoke FAILED - ' + m); process.exit(1); };
const esc  = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

/* the app renders a quote with its first word in a rubric span; this rebuilds
   that exact markup so a mangled quote cannot slip through */
function rubric(quote){
  const e = esc(quote), i = e.indexOf(' ');
  return i < 0 ? `<span class="dh">${e}</span>`
               : `<span class="dh">${e.slice(0, i)}</span>${e.slice(i)}`;
}

/* ====================================================== the built app */
function appChecks(APP, LIB){
  const html   = fs.readFileSync(APP, 'utf-8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const source = JSON.parse(fs.readFileSync(LIB, 'utf-8'));

  const elements = {};
  const fakeEl = () => ({ innerHTML:'', classList:{add(){},remove(){},toggle(){}},
    addEventListener(){}, dataset:{}, style:{}, setAttribute(){}, removeAttribute(){} });
  const sandbox = {
    document:{ getElementById(id){ return elements[id] || (elements[id] = fakeEl()); },
               querySelectorAll(){ return []; }, title:'' },
    window:{ addEventListener(){}, scrollTo(){} },
    location:{ pathname:'/', hash:'', origin:'' },
    URL, console, elements
  };
  sandbox.globalThis = sandbox;
  const built = vm.runInNewContext(script + '\n;patterns', sandbox);

  const patterns = source.patterns.slice().sort((a, b) => a.number - b.number);
  const byId = Object.fromEntries(patterns.map(p => [p.id, p]));
  /* the single-file builds route on the hash, so drive them the way a reader
     clicking a link in the file would */
  const view = p => {
    sandbox.location.hash = '#' + p;
    vm.runInNewContext('route()', sandbox);
    return elements['view'].innerHTML;
  };

  /* 1. the built app matches the library file it was built from */
  if (built.length !== patterns.length)
    fail(`built app has ${built.length} patterns but ${LIB} has ${patterns.length} - rebuild`);
  for (const p of patterns)
    if (!built.some(b => b.id === p.id)) fail(`${p.id} is in ${LIB} but not in the built app - rebuild`);
  if (source.library.version !== vm.runInNewContext('LIBRARY.library.version', sandbox))
    fail('version mismatch between built app and library - rebuild');
  const N = patterns.length;

  /* 2. index lists every pattern, including the highest number (gematria) */
  const home = view('/');
  const last = Math.max(...patterns.map(p => p.number));
  const lastHe = vm.runInNewContext(`heNum(${last})`, sandbox);
  if (!home.includes(lastHe)) fail(`pattern ${last} (${lastHe}) missing from the index`);

  /* 3. every page renders, every quote appears verbatim */
  let quotes = 0;
  for (const p of patterns) {
    const v = view('/p/' + p.id + '/');
    if (!v.includes(esc(p.name.he))) fail(`${p.id}: title missing`);
    for (const s of p.sources) {
      if (!s.quote) continue;
      if (!v.includes(rubric(s.quote)))
        fail(`${p.id}: quote is not rendered verbatim - "${s.quote.slice(0, 30)}..."`);
      quotes++;
    }
  }

  /* 4. every declared link renders as a chip, on both sides */
  const MIRROR = { larger:'smaller', smaller:'larger', related:'related', conflicts:'conflicts' };
  let links = 0;
  for (const p of patterns) {
    const v = view('/p/' + p.id + '/');
    for (const kind of Object.keys(MIRROR)) {
      for (const t of (p.relationships[kind] || [])) {
        if (!byId[t]) fail(`${p.id}: ${kind} -> ${t} does not exist`);
        if (!v.includes(esc(byId[t].name.he))) fail(`${p.id}: ${kind} chip for ${t} not rendered`);
        if (!byId[t].relationships[MIRROR[kind]].includes(p.id))
          fail(`${p.id} <-> ${t}: ${kind} link is not reciprocal`);
        links++;
      }
    }
  }

  /* 5. every level page renders and lists its own patterns */
  const levels = vm.runInNewContext('levels', sandbox);
  for (const lid of levels) {
    const v = view('/lv/' + lid + '/');
    for (const p of patterns.filter(p => p.level === lid))
      if (!v.includes(esc(p.name.he))) fail(`level ${lid}: ${p.id} missing from the list`);
  }

  /* 6. the editorial pages render, and the blocks that read from the library
        really do read from it */
  const PAGES = vm.runInNewContext('PAGES', sandbox);
  const slugs = Object.keys(PAGES);
  for (const slug of slugs) {
    const v = view('/' + slug + '/');
    if (!v.includes(esc(PAGES[slug].name.he))) fail(`page ${slug}: title missing`);
    for (const b of PAGES[slug].blocks || []) {
      if (b.type === 'levels')
        for (const lid of levels)
          if (!v.includes(esc(vm.runInNewContext(`lvHe(${JSON.stringify(lid)})`, sandbox))))
            fail(`page ${slug}: level ${lid} missing from the generated list`);
      if (b.type === 'amah') {
        const a = source.library.amahConversion || {};
        for (const n of (a.amah_m || []))
          if (!v.includes(String(n))) fail(`page ${slug}: amah value ${n} not rendered`);
      }
      if (b.type === 'anatomy') {
        if (!byId[b.pattern]) fail(`page ${slug}: anatomy references unknown pattern ${b.pattern}`);
        if (!v.includes(esc(byId[b.pattern].name.he)))
          fail(`page ${slug}: anatomy example ${b.pattern} not rendered`);
      }
    }
  }

  /* 7. an unknown path is a 404, not a silent fallback to the index */
  const nf = view('/__no_such_page__/');
  if (!nf.includes('404')) fail('an unknown path does not render the not-found view');

  /* 8. no English leaks into the Hebrew UI */
  const ENGLISH = ['Vision','Community','Neighborhood','Building','Detail','Draft','Reviewed','Approved',
                   'Sources','Context','Therefore','Verified against','High confidence','Needs review',
                   'Jewish Pattern Language','No. ','Version ','Rule</th>'];
  for (const p of ['/', '/p/' + patterns[0].id + '/', '/p/' + patterns[N-1].id + '/'].concat(slugs.map(s => '/' + s + '/'))) {
    const v = view(p);
    for (const bad of ENGLISH) if (v.includes(bad)) fail(`English string "${bad}" renders on ${p}`);
  }

  console.log(`smoke OK - v${source.library.version}: ${N} patterns, ${levels.length} levels, ` +
              `${slugs.length} pages, ${quotes} quotes verbatim, ${links} links reciprocal, Hebrew-only UI`);
}

/* ===================================================== the built site */
function siteChecks(DIST){
  const read = f => fs.readFileSync(path.join(DIST, f), 'utf-8');
  const has  = f => fs.existsSync(path.join(DIST, f));
  if (!has('index.html')) fail(`${DIST}/index.html is missing - run: python build.py --site`);

  const index = read('index.html');
  const m = index.match(/src="([^"]*)assets\/library\.[0-9a-f]+\.js"/);
  if (!m) fail('index.html does not link the shared library asset');
  const BASE = m[1] || '/';
  const local = url => url.startsWith(BASE) ? url.slice(BASE.length) : url.replace(/^\//, '');

  const source = JSON.parse(fs.readFileSync('patterns.json', 'utf-8'));
  const pages  = fs.existsSync('pages.json')
    ? JSON.parse(fs.readFileSync('pages.json', 'utf-8')).pages || [] : [];

  const routes = ['index.html']
    .concat(source.library.levels.map(l => `lv/${l}/index.html`))
    .concat(source.patterns.map(p => `p/${p.id}/index.html`))
    .concat(pages.map(pg => `${pg.slug}/index.html`));

  /* 1. every route was written */
  for (const r of routes) if (!has(r)) fail(`${r} was not generated`);
  if (!has('404.html'))    fail('404.html was not generated');
  if (!has('favicon.svg')) fail('favicon.svg was not generated');
  if (!has('robots.txt'))  fail('robots.txt was not generated');

  /* 2. nothing shipped with an unfilled placeholder */
  const HOLES = ['__BASE__','__PLATE_DIR__','__HEAD_META__','__ASSET_LINKS__',
                 '__LIBRARY_JSON__','__PAGES_JSON__','__PLATE_DATA__','__FONTS_CSS__'];
  for (const r of routes.concat('404.html')) {
    const h = read(r);
    for (const hole of HOLES) if (h.includes(hole)) fail(`${r} still contains the placeholder ${hole}`);
  }

  /* 3. each pattern page carries its own content, quotes intact, and is
        canonical to itself - the point of pre-rendering */
  let quotes = 0;
  const seen = new Set();
  for (const p of source.patterns) {
    const r = `p/${p.id}/index.html`, h = read(r);
    if (!h.includes(esc(p.name.he))) fail(`${r}: the pattern name is not in the static HTML`);
    const c = h.match(/<link rel="canonical" href="([^"]+)"/);
    if (!c) fail(`${r}: no canonical link`);
    if (seen.has(c[1])) fail(`${r}: canonical ${c[1]} is duplicated`);
    seen.add(c[1]);
    if (!/<meta property="og:title"/.test(h)) fail(`${r}: no og:title`);
    for (const s of p.sources || []) {
      if (!s.quote) continue;
      if (!h.includes(rubric(s.quote)))
        fail(`${r}: quote is not verbatim in the static HTML - "${s.quote.slice(0, 30)}..."`);
      quotes++;
    }
  }

  /* 4. 404 must not be indexed, and must not claim to be another page */
  const nf = read('404.html');
  if (!/<meta name="robots" content="noindex">/.test(nf)) fail('404.html is not noindex');
  if (/<link rel="canonical"/.test(nf)) fail('404.html carries a canonical link');

  /* 5. every asset the pages reference is actually in the output */
  const missing = new Set();
  for (const r of routes.concat('404.html')) {
    for (const [, url] of read(r).matchAll(/(?:href|src)="([^"]+\.(?:css|js|svg|webp|jpg|png))"/g)) {
      if (/^https?:/.test(url)) continue;
      if (!has(local(url))) missing.add(`${url} (referenced by ${r})`);
    }
  }
  if (missing.size) fail('referenced files are absent from the build:\n  ' + [...missing].join('\n  '));

  /* 6. the sitemap, when built, covers exactly the routes */
  let mapped = 0;
  if (has('sitemap.xml')) {
    const map = read('sitemap.xml');
    for (const r of routes) {
      const url = BASE + r.replace(/index\.html$/, '');
      if (!map.includes('<loc>') || !map.includes(url))
        fail(`sitemap.xml does not list ${url}`);
      mapped++;
    }
    if (/<loc>[^<]*404/.test(map)) fail('sitemap.xml lists the 404 page');
  }

  const files = fs.readdirSync(DIST, { recursive: true }).length;
  console.log(`site OK - ${routes.length} routes at base "${BASE}", ${quotes} quotes verbatim, ` +
              `${mapped} in sitemap, ${files} files, no unresolved assets or placeholders`);
}

/* ------------------------------------------------------------------ main */
const argv = process.argv.slice(2);
if (argv[0] === '--site') siteChecks(argv[1] || 'dist');
else appChecks(argv[0] || 'pattern-library-app.html', argv[1] || 'patterns.json');
