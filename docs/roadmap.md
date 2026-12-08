# Roadmap

Phase 1 (this repo state): banner, blocking, Consent Mode v2, GPC, consent logging API, tests, docs.

## Phase 2 – operations
- [ ] **Admin dashboard** (Workers static assets + Cloudflare Access): sites, allowed origins, theming, texts,
      services, policy versioning with "re-ask" button, consent-log search/export (CSV to R2 EU bucket), statistics
      (aggregate accept/reject rates only).
- [ ] Replace bearer `ADMIN_TOKEN` with Cloudflare Access (JWT validation) and per-user roles.
- [ ] Erasure / access requests (Art. 15/17): `DELETE /v1/consent/:id` and export by consent ID.
- [ ] Edge caching of `/v1/config` via Cache API + purge on publish.
- [ ] Deploy pipeline (GitHub Actions, `wrangler deploy`), staging + production environments, D1 migrations in CI.
- [ ] axe-core accessibility audit in Playwright; Firefox/WebKit e2e projects.

## Phase 3 – automation
- [ ] **Cookie/tracker scanner**: headless crawl (Cloudflare Browser Run) that lists cookies, localStorage and
      third-party requests per page, classifies them against an open tracker database, and generates the cookie
      declaration + suggested service config. Results stored in R2 (EU jurisdiction).
- [ ] **Auto-blocking** of known trackers (MutationObserver/`createElement` interception for scripts inserted
      before tagging), opt-in per site.
- [ ] Cookie declaration embed (`<div data-gledach-declaration>`), generated from scanner + config.

## Phase 4 – integrations
- [ ] React / Next.js package (`<GledachCMP />` provider, `useConsent()` hook, `next/script` strategy helper).
- [ ] WordPress plugin (settings page, automatic script tagging via output buffering, WP Consent API bridge).
- [ ] Google Tag Manager community template (consent initialisation trigger).
- [ ] **IAB TCF 2.2** optional module (TC string, `__tcfapi`, GVL vendor list) – only for ad-funded clients; be aware of
      CJEU C-604/22 (IAB Europe) and the higher legal risk.
- [ ] § 26 TDDDG / EinwV recognised consent management service (PIMS) interface – monitor adoption.

## Legal watch items
- BGH I ZR 5/26 (17 Dec 2026), CJEU C-703/25 P (DPF), Digital Omnibus trilogue (re-ask cooldown, browser signals),
  DSK OH Digitale Dienste updates.
