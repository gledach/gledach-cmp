# Roadmap

Phase 1 ✅ banner, blocking, Consent Mode v2, GPC, consent logging API, tests, docs.

## Phase 2 – operations
- [x] **Admin dashboard** served by the Worker: organizations/team, sites, origins, texts DE/EN, services, theming
      with live preview, publish with policy versioning / re-consent, consent-log search, proof export (JSON/CSV),
      aggregate stats, audit log.
- [x] **Better Auth** login (verified e-mail, optional TOTP 2FA, DB-backed rate limits), organizations with roles
      owner/admin/editor/viewer enforced per route; Cloudflare Access as optional extra layer; bearer token removed.
- [x] Config publishing live immediately (ETag revalidation) + immutable versioned config URLs.
- [x] **Cookie/tracker scanner** CLI (Playwright) with Open Cookie Database classification and declarations.
- [ ] Production **mail transport** (Cloudflare Email Service or EU provider) behind `src/mailer.ts`; password reset UI.
- [ ] Erasure / access requests (Art. 15/17) by consent ID from the dashboard (export exists; deletion missing).
- [ ] Async CSV export of the whole log to an **R2 EU** bucket for large sites.
- [ ] QR code for TOTP setup (currently manual key + otpauth URI); WebAuthn/passkeys; SSO (OIDC/SAML) for client orgs.
- [ ] Owner-transfer UI; organization deletion UI; session list/revoke UI.
- [ ] Optional Cache API layer for `/v1/config` if D1 read volume grows (currently revalidated on each view).
- [ ] Deploy pipeline (GitHub Actions, `wrangler deploy`), staging + production environments, D1 migrations in CI.
- [ ] axe-core accessibility audit in Playwright; Firefox/WebKit e2e projects.

## Phase 3 – automation
- [ ] Scheduled scans on **Cloudflare Browser Rendering** (`@cloudflare/playwright`) from the Worker, reports in
      D1/R2 (EU), diff + e-mail on new trackers; check Browser Rendering data location first.
- [ ] Scanner: Firefox/WebKit profiles, consent-reject pass (verify nothing loads after "reject"), iframe cookies.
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
