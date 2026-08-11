/* Pre-render every route to a static page.
 *
 * The app's own render functions do the work, run here in a vm sandbox with a
 * stub DOM (the technique smoke.js already uses). Nothing about a pattern is
 * described twice, so the static HTML a crawler sees and the HTML the client
 * router draws cannot drift apart.
 *
 * Driven by build.py:  node prerender.js dist/_build.json
 */
const fs   = require('fs');
const path = require('path');
const vm   = require('vm');

const cfg   = JSON.parse(fs.readFileSync(process.argv[2] || 'dist/_build.json', 'utf-8'));
const shell = fs.readFileSync(cfg.shell, 'utf-8');
const BASE  = cfg.base;
const ORIGIN = cfg.origin || '';

/* ---------------------------------------------------------------- sandbox */
/* Deliberately without querySelectorAll: paint() treats its absence on #scene
 * as "not a browser" and skips the drawing, which is exactly what we want
 * here. The mode class is decided per route below instead. */
const els = {};
const fakeEl = () => ({
  innerHTML: '', className: '', dataset: {}, style: {},
  classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
  addEventListener(){}, setAttribute(){}, removeAttribute(){},
  hasAttribute(){ return false; }, getAttribute(){ return null; }
});
const sandbox = {
  document: {
    title: '',
    body: fakeEl(),
    getElementById(id){ return els[id] || (els[id] = fakeEl()); },
    querySelector(){ return null; },
    querySelectorAll(){ return []; },
    addEventListener(){}
  },
  window: { addEventListener(){}, scrollTo(){}, history: null },
  location: { pathname: BASE, hash: '', origin: '', href: '' },
  history: { pushState(){} },
  URL, console
};
sandbox.globalThis = sandbox;

/* the browser loads library.js and then app.js; do the same here, so the
 * sandbox executes exactly what a real page executes */
vm.runInNewContext(fs.readFileSync(cfg.lib, 'utf-8'), sandbox);
vm.runInNewContext(fs.readFileSync(cfg.app, 'utf-8'), sandbox);

const read = expr => vm.runInNewContext(expr, sandbox);
const patterns = read('patterns');
const levels   = read('levels');
const byLevel  = read('byLevel');
const lvHe     = id => read(`lvHe(${JSON.stringify(id)})`);
const PAGES    = read('PAGES');
const PLATE    = read('typeof PLATE !== "undefined" ? PLATE : {}');

function render(routePath){
  sandbox.location.pathname = routePath;
  sandbox.location.hash = '';
  vm.runInNewContext('route()', sandbox);
  return {
    view:  (els.view || {}).innerHTML || '',
    nav:   (els.nav  || {}).innerHTML || '',
    title: sandbox.document.title
  };
}

/* ------------------------------------------------------------------ pages */
const A = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, n) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s;
};

function head(pg){
  const abs  = ORIGIN ? ORIGIN + pg.route : pg.route;
  const card = cfg.hasCards && ORIGIN ? `${ORIGIN}${BASE}og/${pg.card || 'default'}.jpg` : '';
  const ld = pg.kind === 'home'
    ? { '@context':'https://schema.org', '@type':'WebSite', name: cfg.name,
        description: cfg.description, url: abs, inLanguage: 'he' }
    : { '@context':'https://schema.org', '@type':'Article', headline: pg.title,
        description: pg.desc, url: abs, inLanguage: 'he',
        isPartOf: { '@type':'WebSite', name: cfg.name,
                    url: ORIGIN ? ORIGIN + BASE : BASE } };

  const t = [
    `<meta name="description" content="${A(pg.desc)}">`,
    `<meta name="color-scheme" content="dark">`,
    `<meta name="theme-color" content="#0E1418">`,
    `<link rel="icon" href="${A(BASE + 'favicon.svg')}">`,
    pg.kind === 'notfound'
      ? `<meta name="robots" content="noindex">`
      : `<link rel="canonical" href="${A(abs)}">`,
    `<meta property="og:type" content="${pg.kind === 'home' ? 'website' : 'article'}">`,
    `<meta property="og:site_name" content="${A(cfg.name)}">`,
    `<meta property="og:locale" content="he_IL">`,
    `<meta property="og:title" content="${A(pg.title)}">`,
    `<meta property="og:description" content="${A(pg.desc)}">`,
    `<meta property="og:url" content="${A(abs)}">`
  ];
  if (card) {
    t.push(`<meta property="og:image" content="${A(card)}">`,
           `<meta property="og:image:width" content="1200">`,
           `<meta property="og:image:height" content="630">`,
           `<meta name="twitter:card" content="summary_large_image">`);
  }
  if (pg.kind !== 'notfound') {
    t.push(`<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  }
  return t.join('\n');
}

const MARKERS = {
  title: `<title>${cfg.name}</title>`,
  meta:  `<!--__HEAD_META__-->`,
  view:  `<main class="panel" id="view"></main>`,
  nav:   `<nav class="nav" id="nav" aria-label="ניווט ראשי"></nav>`,
  body:  `<body class="mode-atlas">`
};
for (const [k, m] of Object.entries(MARKERS)) {
  if (shell.split(m).length !== 2) {
    console.error(`prerender: marker "${k}" is missing or repeated in the shell`);
    process.exit(1);
  }
}

let written = 0;
function emit(pg){
  const r = render(pg.render || pg.route);
  const html = shell
    .replace(MARKERS.title, `<title>${A(r.title || pg.title)}</title>`)
    .replace(MARKERS.meta,  head(pg))
    .replace(MARKERS.body,  `<body class="mode-${pg.mode}">`)
    .replace(MARKERS.nav,   `<nav class="nav" id="nav" aria-label="ניווט ראשי">${r.nav}</nav>`)
    .replace(MARKERS.view,  `<main class="panel" id="view">${r.view}</main>`);

  const rel = pg.file != null ? pg.file
            : (pg.route === BASE ? 'index.html' : pg.route.slice(BASE.length) + 'index.html');
  const dest = path.join(cfg.out, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html, 'utf-8');
  written++;
}

/* ------------------------------------------------------------------ routes */
emit({
  route: BASE, kind: 'home', mode: 'atlas', card: 'default',
  title: cfg.name, desc: cfg.description
});

levels.forEach((lid, i) => {
  const items = byLevel[lid] || [];
  const names = items.slice(0, 4).map(p => p.name.he).join(', ');
  emit({
    route: `${BASE}lv/${encodeURIComponent(lid)}/`, kind: 'level', mode: 'level', card: lid,
    title: `${lvHe(lid)} — ${cfg.name}`,
    desc: `מפלס ${lvHe(lid)} (${i + 1} מתוך ${levels.length}): ${items.length} תבניות` +
          (names ? ` — ${names}${items.length > 4 ? ' ועוד' : ''}.` : '.')
  });
});

patterns.forEach(p => {
  emit({
    route: `${BASE}p/${encodeURIComponent(p.id)}/`, kind: 'pattern', mode: 'pattern',
    card: (PLATE[p.id] && PLATE[p.id][0]) || p.level,
    title: `${p.name.he} — ${cfg.name}`,
    desc: clip(p.problem, 155)
  });
});

Object.keys(PAGES).forEach(slug => {
  const pg = PAGES[slug];
  emit({
    route: `${BASE}${encodeURIComponent(slug)}/`, kind: 'page', mode: 'page', card: 'default',
    title: `${pg.name.he} — ${cfg.name}`,
    desc: pg.description || cfg.description
  });
});

/* GitHub Pages serves this for anything that does not resolve. It is a real
   page, not a redirect, so the URL the reader typed stays in the bar. */
emit({
  route: BASE, render: `${BASE}__not-found__/`, file: '404.html',
  kind: 'notfound', mode: 'nf', card: 'default',
  title: `הדף לא נמצא — ${cfg.name}`,
  desc: 'הדף המבוקש אינו קיים בשפת התבניות היהודית.'
});

console.log(`prerendered ${written} pages -> ${cfg.out}/`);
