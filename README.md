# gledach CMP

A small, self-hosted **consent management platform** – an alternative to Cookiebot / Usercentrics / CookieYes –
built by [gledach](https://gledach.de) on Cloudflare Workers with consent records stored in the EU.

> ⚖️ **Not legal advice.** gledach CMP provides the technical building blocks for GDPR / ePrivacy / TDDDG-compliant
> consent. Compliance of a concrete website also depends on its configuration, texts, privacy policy and embedded
> services. Have a lawyer or data protection officer review your setup before relying on it commercially.

## Screenshots

Shown on a fictional example site (“Café Lindenhof”, [`examples/showcase`](examples/showcase)) with seeded demo data
(fake account `owner@example.com`, pseudonymous consent IDs). Regenerate them with `pnpm screenshots`
([`scripts/screenshots.mjs`](scripts/screenshots.mjs)): it starts the example site and the real Worker with a fresh
local D1 on free ports, seeds the demo data through the APIs, captures the PNGs with Playwright at 2× pixel density and
optimises them. Nothing is deployed.

| Banner – first layer (German) | Banner – first layer (English) |
|---|---|
| ![Consent banner, first layer in German, on the Café Lindenhof example site: purposes, services used, third-country note, and equally styled “Alle ablehnen” and “Alle akzeptieren” buttons plus “Einstellungen”](docs/screenshots/banner-de.png) | ![Consent banner, first layer in English: “Reject all” and “Accept all” with identical styling plus “Settings”](docs/screenshots/banner-en.png) |

![Admin dashboard – Theme & preview: colour, radius and font controls on the left, live preview of the draft banner on a sample page on the right](docs/screenshots/dashboard-editor.png)

<details>
<summary><b>Banner: settings layer, embed placeholders, GPC, mobile</b></summary>

| Settings layer with categories | YouTube / Google Maps placeholders |
|---|---|
| ![Settings layer with switches for Necessary (always on), Preferences, Statistics and Marketing & external media, listing the services per category; buttons “Alle ablehnen”, “Auswahl speichern”, “Alle akzeptieren”](docs/screenshots/banner-settings.png) | ![YouTube and Google Maps embeds blocked by privacy placeholders with “Inhalt laden” and “YouTube immer erlauben”; floating privacy-settings button bottom left](docs/screenshots/embed-placeholder.png) |

| Global Privacy Control notice | Mobile banner (390 × 844) |
|---|---|
| ![First layer with the Global Privacy Control notice: marketing stays off unless explicitly enabled in the settings](docs/screenshots/banner-gpc.png) | <img src="docs/screenshots/banner-mobile.png" width="300" alt="Consent banner on a mobile viewport: stacked full-width buttons “Alle ablehnen”, “Alle akzeptieren”, “Einstellungen”"> |

</details>

<details>
<summary><b>Dashboard: login, texts, consent log, stats</b></summary>

| Dashboard login | Dashboard – texts (DE/EN) |
|---|---|
| ![Dashboard sign-in form with e-mail and password](docs/screenshots/dashboard-login.png) | ![Dashboard texts editor: privacy/imprint URLs, default language, categories shown, and a table of banner texts in German and English with the built-in defaults as placeholders](docs/screenshots/dashboard-texts.png) |

| Consent log & proof-of-consent export | Stats (aggregates only) |
|---|---|
| ![Consent log filtered by one consent ID: the visitor accepted all, later changed to a custom selection; JSON and CSV proof-of-consent export buttons](docs/screenshots/dashboard-consent-log.png) | ![Stats: bar charts for accept all / reject all / custom rates and opt-in per category, aggregates only](docs/screenshots/dashboard-stats.png) |

</details>


## What's inside

| Package | What |
|---|---|
| [`packages/banner`](packages/banner) | `gledach-cmp.js` – vanilla TypeScript, **zero runtime dependencies**, single IIFE, **~9.2 KB gzipped** (CI budget 15 KB). Shadow DOM UI, DE/EN, accessible, script/iframe blocking, Google Consent Mode v2, GPC. |
| [`packages/worker`](packages/worker) | Cloudflare Worker API + D1 (EU jurisdiction): versioned site config, proof-of-consent log, immutable banner delivery, retention purge cron, **Better Auth** login (organizations, roles, optional TOTP 2FA) and the role-checked **admin API**. |
| [`packages/dashboard`](packages/dashboard) | Admin dashboard (Preact, 14.7 KB gzip) served by the Worker at `/admin/`: organizations & team, sites, texts DE/EN, services, theming with live preview, publish/re-consent, consent log + proof export, stats. |
| [`packages/scanner`](packages/scanner) | `gledach-scan` CLI: Playwright crawl before/after consent, Open Cookie Database classification, violations, cookie declaration (JSON for the dashboard + DE/EN Markdown/HTML). |
| [`examples/demo`](examples/demo) | Demo page with a fake tracker, fake pixel, gtag stub and YouTube embed + a tiny Node server that mimics the API (used by e2e tests). |
| [`e2e`](e2e) | Playwright tests proving that nothing fires before consent, plus dashboard flows against the real Worker. |
| [`docs`](docs) | [Legal research](docs/legal-research.md) · [Compliance checklist](docs/compliance-checklist.md) · [Cloudflare EU data](docs/cloudflare-eu-data.md) · [Dashboard auth & roles](docs/admin-auth.md) · [Roadmap](docs/roadmap.md) |

## Architecture

```
 Browser (site.de)                                   Cloudflare (gledach account)
 ┌──────────────────────────────┐   GET /v1/banner/0.1.0/gledach-cmp.js  ┌────────────────────────────┐
 │ <script gledach-cmp.js>      │ ─────────────────────────────────────▶ │ Worker (global edge)       │
 │  1. gtag consent default     │   (immutable, cached worldwide)        │  • static assets (banner)  │
 │  2. read cookie gledach_consent   GET /v1/config/:site (ETag, revalid.)│  • /v1/config  ──┐         │
 │  3. show banner / apply      │ ─────────────────────────────────────▶ │  • /v1/consent ──┼──▶ D1   │
 │  4. activate text/plain tags │   POST /v1/consent (text/plain,        │  • cron purge  ──┘  (EU    │
 │  5. gtag consent update      │   keepalive, no cookies)               │                jurisdiction)│
 └──────────────────────────────┘ ─────────────────────────────────────▶ └────────────────────────────┘
```

- The consent decision lives in a first-party cookie `gledach_consent` (strictly necessary, no consent needed):
  `{ id: <random UUID>, ts, cv: configVersion, pv: policyVersion, bv: bannerVersion, c: {categories}, s: {services}, gpc, m: method }`.
- The API stores `HMAC(CONSENT_PEPPER, siteId:consentId)`, server timestamp, versions, choices, GPC flag and the
  UA family. **No IP address by default.**
- Admins use the same Worker: `/admin/` (dashboard), `/api/auth/*` (Better Auth), `/admin/api/*` (role-checked
  admin API). Users, sessions and organizations are stored in the same EU D1. Details: [docs/admin-auth.md](docs/admin-auth.md).

## Dashboard, publishing and re-consent

- **Organizations** own sites; members have roles **owner / admin / editor / viewer**, enforced on every admin
  API route (see the matrix in [docs/admin-auth.md](docs/admin-auth.md)).
- Edits go to a **draft**. *Publish* snapshots it as a new immutable `configVersion` (`config_versions` table,
  also served at `/v1/config/:site/v/:version` with immutable caching). Ticking *"New policy version"* also bumps
  `policyVersion` → every visitor is asked again.
- `/v1/config/:site` is served with `Cache-Control: public, max-age=0, must-revalidate` + ETag
  (`"configVersion-policyVersion"`): browsers and the edge revalidate on every page view (cheap 304), so a
  publish is live immediately without a cache purge.
- **Consent log** per site with search by consent ID (via its HMAC), **proof-of-consent export** (JSON incl. the
  exact published config snapshots the visitor saw, or CSV), **stats** with aggregates only.
- **Scanner** results (`declaration.json`) can be imported into a site's services.

## Embed snippet

Put this **first** in `<head>` (synchronous on purpose – it must set Consent Mode defaults before any tag):

```html
<script src="https://cmp.gledach.de/v1/banner/0.1.0/gledach-cmp.js" data-site-id="your-site"></script>
```

Optional attributes: `data-api` (API origin, default = script origin), `data-lang` (`de`/`en`), `data-config`
(config URL), `data-wait-for-update` (ms). Instead of fetching config you can inline it:
`<script>window.gledachCMPConfig = { siteId, configVersion, policyVersion, services: [...] }</script>`.

### Blocking scripts and embeds

```html
<!-- Google tag: blocked until "statistics" consent -->
<script type="text/plain" data-category="statistics" data-src="https://www.googletagmanager.com/gtag/js?id=G-XXXX"></script>
<script type="text/plain" data-category="statistics">gtag('js', new Date()); gtag('config', 'G-XXXX');</script>

<!-- Marketing pixel -->
<script type="text/plain" data-category="marketing" data-src="https://example-ads.com/pixel.js"></script>

<!-- YouTube / Google Maps: privacy placeholder with per-embed consent -->
<iframe data-src="https://www.youtube-nocookie.com/embed/VIDEO" data-category="marketing" data-service="youtube"
        width="560" height="315" title="Video"></iframe>
```

`data-category` may list several categories (all required). `data-service` lets a per-embed "always allow" grant
unlock just that service. Elements added later (SPAs) are picked up by a `MutationObserver`.

### JavaScript API & events

```js
gledachCMP.open();            // first layer (e.g. footer link "Cookie-Einstellungen")
gledachCMP.openSettings();    // preference center
gledachCMP.acceptAll(); gledachCMP.rejectAll(); gledachCMP.withdraw();
gledachCMP.getConsent();      // current record or null
gledachCMP.hasConsent('statistics');
const off = gledachCMP.on(({ consent, revoked, initial }) => { /* ... */ });
window.addEventListener('gledach:consent', (e) => console.log(e.detail));
await gledachCMP.ready;
```

### Site config (served by `/v1/config/:siteId`, stored in D1 `sites.config_json`)

```json
{
  "privacyUrl": "/datenschutz", "imprintUrl": "/impressum",
  "categories": ["statistics", "marketing"],
  "expiryDays": 365, "rejectReaskDays": 180, "gpcCategories": ["marketing"],
  "services": [
    { "id": "google-analytics", "name": "Google Analytics", "category": "statistics", "provider": "Google Ireland Ltd.",
      "thirdCountry": true, "duration": "2 Jahre", "cookies": ["_ga*"], "privacyUrl": "https://policies.google.com/privacy" }
  ],
  "consentMode": { "waitForUpdate": 500, "adsDataRedaction": true },
  "theme": { "primary": "#1f3a5f", "radius": "10px" },
  "texts": { "de": { "title": "Ihre Privatsphäre" } }
}
```

`configVersion` and `policyVersion` are set by the dashboard's *Publish*; bump `policyVersion` and every visitor is asked again.

## Cookie scanner

```bash
pnpm --filter @gledach/cmp-scanner build
node packages/scanner/bin/gledach-scan.mjs https://www.example.de --max-pages 30 --fail-on-violation
```

Crawls sitemap + same-origin links, records cookies, storage and third-party requests **before** (fresh profile per
page) and **after** accepting, classifies them with the bundled [Open Cookie Database](https://github.com/jkwakman/Open-Cookie-Database)
(Apache-2.0) and a curated host list, flags anything non-necessary before consent and writes the cookie declaration.
See [packages/scanner/README.md](packages/scanner/README.md).

## How the legal rules are met (short version)

Full mapping with sources: **[docs/compliance-checklist.md](docs/compliance-checklist.md)**.

- **Prior consent** (ePrivacy Art. 5(3), § 25 TDDDG, DSK OH Rn. 121): optional scripts/iframes are inert until a
  click; no CMP cookie before a decision; YouTube/Maps never load before consent – proven by Playwright.
- **Reject on first layer, equal prominence** (EDPB cookie banner taskforce, DSK Rn. 49–50, LG München I, OLG Köln
  6 U 80/23, VG Hannover 2025): identical buttons; e2e compares computed styles. No "X = accept".
- **No pre-ticked boxes, granular** (Planet49 C-673/17, BGH I ZR 7/16, LG Rostock): unit + e2e tests.
- **Informed** (GDPR Art. 4(11), DSK Rn. 53, 119–120): concrete purposes, number and names of services,
  non-EU processing on the first layer; provider, duration, third country per service in layer 2.
- **Withdrawal as easy as consent** (Art. 7(3), DSK Rn. 126): floating button on every page, `gledachCMP.withdraw()`;
  revoked cookies deleted, page reloaded, Consent Mode updated.
- **Proof of consent** (Art. 7(1)) with **minimisation** (Art. 5, 25): pseudonymous, peppered consent key, no IP;
  export per consent ID with the config snapshot shown to the visitor; access only for authenticated, authorised
  organization members (Art. 32), audited.
- **Re-consent** on policy change; 12-month lifetime; refusals respected for 6 months.
- **Google Consent Mode v2**: defaults denied before any tag (+ `wait_for_update`), `update` on every choice; Basic
  mode by default (Google tags blocked until consent) because Advanced mode is risky under § 25 TDDDG.
- **GPC** (GDPR Art. 21(5)): marketing stays off, visible notice, logged; never interpreted as consent.

## EU data guarantees and limits

Details & sources: **[docs/cloudflare-eu-data.md](docs/cloudflare-eu-data.md)**.

- ✅ **Guaranteed (Free/Paid plans):** consent records at rest in **D1 created with `--jurisdiction eu`** are stored
  and processed only in the EU. Same for R2 buckets / Durable Objects with EU jurisdiction (used later).
- ❌ **Not guaranteed without Enterprise Data Localization Suite:** where a request is TLS-terminated and the Worker
  runs (nearest PoP to the visitor), Cloudflare's own traffic logs/analytics, Workers Logs (kept off), and
  Workers KV (global – **never used for personal data**). Durable Object IDs are logged outside the jurisdiction.
- Cloudflare is a US company: sign its DPA (SCCs / EU-US DPF) and mention it in the privacy policy.

## Development

Requirements: Node ≥ 20, pnpm 10.

```bash
pnpm install
pnpm build            # banner (size budget) + dashboard → worker/public, scanner, worker dry-run bundle
pnpm test             # vitest: banner (happy-dom), worker (workerd), dashboard helpers, scanner (incl. headless scan of the demo)
pnpm exec playwright install chromium
pnpm test:e2e         # Playwright: examples/demo + dashboard against the real Worker (wrangler dev, fresh local D1)
pnpm check            # everything
node examples/demo/server.mjs   # open http://localhost:4173
```

Local Worker with a local D1:

```bash
cd packages/worker
cp .dev.vars.example .dev.vars   # fill with random values; never commit
pnpm wrangler d1 migrations apply gledach-cmp --local
pnpm wrangler d1 execute gledach-cmp --local --file seed/demo.sql
pnpm dev                         # dashboard: http://localhost:8787/admin/
```

With `MAIL_TRANSPORT=dev-outbox` (local only) the verification link is at
`http://localhost:8787/admin/api/dev/outbox?to=you@example.com`. The seeded `demo` site has no organization; to
manage it in the dashboard run `pnpm wrangler d1 execute gledach-cmp --local --command "UPDATE sites SET organization_id='<org id>' WHERE id='demo'"`.

### Deploying (not done yet)

```bash
pnpm wrangler d1 create gledach-cmp --jurisdiction eu   # paste database_id into wrangler.jsonc
pnpm wrangler d1 migrations apply gledach-cmp --remote
pnpm wrangler secret put CONSENT_PEPPER                  # random ≥ 32 bytes
pnpm wrangler secret put BETTER_AUTH_SECRET              # random ≥ 32 bytes
# wrangler.jsonc vars: BETTER_AUTH_URL=https://cmp.gledach.de, MAIL_TRANSPORT (never dev-outbox), INVITE_ONLY, ORG_CREATORS
pnpm build && pnpm --filter @gledach/cmp-worker exec wrangler deploy
```

Workers **Paid** plan recommended (password hashing exceeds the Free plan's 10 ms CPU limit).
Optional: put Cloudflare Access in front of `/admin*` and `/api/auth*` (see docs/admin-auth.md).

## License

© 2026 gledach. Dual-licensed: [AGPL-3.0-only](LICENSE) with an attribution term (see [NOTICE](NOTICE)), or a [commercial license](COMMERCIAL.md) from gledach for closed-source, white-label or hosted use without publishing changes. Third-party components keep their own licenses (e.g. Open Cookie Database, Apache-2.0).
