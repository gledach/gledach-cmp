# @gledach/cmp-scanner – cookie & tracker scanner

Headless Chromium (Playwright) crawl that answers: *what does this site store or load before the visitor
has consented, and what after?*

```bash
pnpm --filter @gledach/cmp-scanner build
node packages/scanner/bin/gledach-scan.mjs https://www.example.de --max-pages 30 --out scan-report --fail-on-violation
```

1. **Discovery** – `robots.txt` → `sitemap.xml` (incl. sitemap indexes) + same-origin links, up to `--max-pages`.
2. **Before consent** – each page in a *fresh* browser context (first visit): cookies, localStorage/sessionStorage
   keys, third-party request hosts.
3. **After consent** – one context, "accept all" via `window.gledachCMP.acceptAll()`, `--accept-selector`, or
   a button labelled *Alle akzeptieren / Accept all …* (also inside open Shadow DOM), then every page again.
4. **Classification** – cookie/storage names against the bundled **Open Cookie Database** (Apache-2.0, exact
   and wildcard-prefix matches, see `data/NOTICE.md`) plus our own overrides for common session/security cookies;
   third-party hosts against our curated `src/hosts.ts`. OCD "Functional" entries are flagged for review rather
   than assumed necessary.
5. **Findings** – anything non-necessary before consent is a **violation** (exit code 2 with
   `--fail-on-violation`); unclassified items before consent are **warnings**. Google Fonts from Google servers
   are flagged with LG München I, 3 O 17493/20.
6. **Outputs** – `report.json`, `declaration.json` (import in the dashboard: *Services → Import scanner
   declaration.json*), `declaration.{de,en}.{md,html}`.

`--stub-third-party` answers third-party requests with an empty 204 (still recorded) – for offline CI and tests.

**Limits:** a scan is a snapshot of one browser profile/locale (de-DE, Chromium); server-side tracking,
geo-dependent tags, logged-in areas and A/B variants are not seen. It is a technical aid, not a legal assessment.

**Later option:** run the same logic on Cloudflare Browser Rendering (`@cloudflare/playwright`) from a Worker on a
schedule, storing reports in D1 (`scan_reports`). Note Browser Rendering's data location before enabling it.
