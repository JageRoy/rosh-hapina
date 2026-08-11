# שפת תבניות יהודית — Jewish Pattern Language

A pattern language for Jewish building: 39 planning patterns across six levels,
each anchored to an explicit source in Tanakh, Mishnah, Talmud or the poskim.
The form is borrowed from Christopher Alexander's *A Pattern Language*; the
material is Jewish.

The site is Hebrew, right-to-left, and entirely static.

---

## The one rule

**`patterns.json` is the library.** Everything else — the index, the level
pages, the exploded atlas drawing, the search, the sitemap, the share cards —
is derived from it. Add a pattern there, rebuild, and it appears everywhere.

`pages.json` holds the editorial prose (the *שיטה* and *איך לקרוא תבנית*
pages). Its blocks that describe the library — the level list, the badge
glossaries, the amah conversion, the annotated example — read from
`patterns.json` at render time, so they cannot fall out of step with it.

---

## Files

| | |
|---|---|
| `patterns.json` | the library: 39 patterns, sources, relationships, criteria |
| `pages.json` | editorial prose, as typed blocks rather than raw HTML |
| `template.html` | the whole app — markup, stylesheet, router, SVG atlas |
| `fonts.css` | base64 `@font-face`, so the single-file build runs offline |
| `build.py` | assembles the three builds |
| `prerender.js` | renders every route to static HTML |
| `smoke.js` | checks the built app and the built site |
| `embed_fonts.py` | regenerates `fonts.css` (only when typefaces change) |
| `PICTURES/web/*.webp` | the seven plates the site serves |
| `PICTURES/*.png` | the source plates the WebP files were made from (~22 MB, tracked because they are not reproducible) |

Build output — `dist/`, `pattern-library-app.html`,
`pattern-library-standalone.html` — is generated and git-ignored.

---

## Builds

```bash
python build.py
```

The working copy. `pattern-library-app.html`, plates loading from
`PICTURES/web/`. Open it directly in a browser.

```bash
python build.py --standalone
```

One self-contained file with the plates inlined as data URIs — the version to
email to someone. No companion folder, works offline.

```bash
python build.py --site --url https://example.com
```

`dist/`, ready to deploy: a real page for every route, shared content-hashed
assets, sitemap, robots, favicon, 404 and OG share cards.

| flag | |
|---|---|
| `--base /repo/` | where the site is mounted (a GitHub Pages *project* site) |
| `--url https://host` | origin for canonical/OG tags and the sitemap |
| `--cname example.com` | write a `CNAME` file for a custom domain |
| `--out DIR` | output directory (default `dist`) |

> On Windows, run the `--base` flag from PowerShell. Git Bash rewrites a
> leading `/` into a Windows path.

### Why pre-render

Hash routing meant one indexable page. Now each pattern is its own document,
so it can be found, shared and read with JavaScript off. The static HTML is
produced by the app's **own** render functions, executed in a `vm` sandbox
(`prerender.js`) — no second implementation exists to drift. The client router
takes over after the first load, so the atlas animation is unchanged.

---

## Checks

```bash
python build.py && node smoke.js && node smoke.js --site dist
```

Nothing is hardcoded; both suites derive their expectations from
`patterns.json`. They verify that every source quote renders **verbatim**, that
every relationship is reciprocal on both sides, that no English leaks into the
Hebrew UI, that every route was written, that no placeholder shipped unfilled,
and that every referenced asset exists.

---

## Deploying to GitHub Pages

`.github/workflows/deploy.yml` builds and publishes on every push to `main`.
`base` and `url` are resolved automatically by `actions/configure-pages`, so a
project site, a user site and a custom domain all work without editing it.

One-time setup:

1. Push the repository to GitHub.
2. **Settings → Pages → Source: GitHub Actions.**
3. Push to `main`. The workflow runs the smoke tests, builds, and deploys.

For a custom domain, set it under Settings → Pages; `configure-pages` picks it
up on the next run.

---

## Adding a pattern

1. Add an object to `patterns.json` with a unique `id` and the next `number`.
2. Give it at least one source with a verbatim `quote` and a `verification`
   level.
3. Add the reciprocal side of every relationship — if A lists B under
   `smaller`, B must list A under `larger`. The smoke test enforces this.
4. `python build.py && node smoke.js`
5. Commit. The site rebuilds itself on push.

---

## A note on what this is

The patterns offer a planning reading of Jewish sources. They are not a
*pesak halacha*, and the measurements they cite were often stated in specific
legal contexts that are not the planning question in front of you. This is
stated on the *שיטה* page, and it should stay there.
