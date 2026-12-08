# Compliance checklist – gledach CMP (phase 2)

> **Software enables compliance; it does not create it.** gledach CMP gives a site operator the technical means to
> collect, record and honour consent. Whether a concrete website is compliant also depends on correct service
> classification, accurate texts, the privacy policy, contracts (DPAs) and the services actually embedded.
> **This is not legal advice.** Have a lawyer or data protection officer review the configuration, the cookie
> declaration and the privacy policy before relying on it commercially. Sources: [`legal-research.md`](legal-research.md).

Legend: ✅ implemented & tested · 🟡 implemented, needs operator action · 🔲 roadmap / not built yet

## A. Before any choice

| # | Requirement | Source | Design decision | Where / test | Status |
|---|---|---|---|---|---|
| A1 | No non-essential storage/access before consent | ePD Art. 5(3), § 25(1) TDDDG, DSK Rn. 121–122 | Optional scripts are `type="text/plain" data-category=…`, iframes use `data-src`; CMP writes **no** cookie until a decision | `blocker.ts`; e2e "nothing fires before consent" (no hits, no tracker cookies, no consent cookie) | ✅ |
| A2 | No third-party content while banner is shown | DSK Rn. 121 | YouTube/Maps iframes never get `src` before consent; placeholder is rendered locally | e2e "Reject all…", blocker unit test | ✅ |
| A3 | Google tags only after consent (Basic Consent Mode) | § 25 TDDDG, VG Hannover 10 A 5385/22 (GTM needs consent) | Google tag snippet is blocked like any other script; Consent Mode `default` denied is still set first | e2e "Consent Mode defaults to denied", "Accept all … before the Google tag runs" | ✅ (operator must tag GTM/gtag as `text/plain`) 🟡 |
| A4 | Consent Mode v2 defaults denied before any tag, `wait_for_update` | Google consent guide | `gtag('consent','default',{ad_storage, analytics_storage, ad_user_data, ad_personalization: denied, functionality/personalization: denied, security: granted, wait_for_update: 500})` + `ads_data_redaction` synchronously on script execution | `consent-mode.ts`; unit + e2e | ✅ |
| A5 | Imprint / privacy policy reachable despite banner | DSK Rn. 121 | Links inside the dialog (first and second layer) | e2e "first layer…" | ✅ (URLs configured per site 🟡) |
| A6 | No consent wall by default | EDPB 05/2020 §3.1.2, CNIL | Site remains usable after "Reject all"; no option to hide content behind consent | e2e "Reject all keeps everything blocked" | ✅ |

## B. First layer

| # | Requirement | Source | Design decision | Where / test | Status |
|---|---|---|---|---|---|
| B1 | Reject on the first layer | EDPB TF Type A, DSK Rn. 124–125, LG München I 33 O 14776/19, OLG Köln 6 U 80/23, VG Hannover | "Alle ablehnen" is always on the first layer next to "Alle akzeptieren" | e2e text check | ✅ |
| B2 | Equal prominence / no nudging | EDPB TF Type E/F, DSK Rn. 49–50, 127–132, CNIL | Accept and Reject use **identical markup and CSS class**; e2e compares computed colour, font, border, height and width | e2e "equal prominence" | ✅ (themes cannot style them differently) |
| B3 | No "X = accept", closing ≠ consent | OLG Köln 6 U 80/23 | No close button on first visit; Escape does nothing until a decision exists; nothing is enabled without a click | e2e "Escape does not dismiss…" | ✅ |
| B4 | Concrete purposes on first layer | DSK Rn. 53, 119 | Bullet list of every used category with a concrete description; no "better experience" wording | `ui.ts` renderFirst | ✅ (operator must keep texts accurate 🟡) |
| B5 | Name recipients, their number, and third-country processing | DSK Rn. 118–120, EDPB 05/2020 §3.3.1 | First layer shows "Eingebundene Dienste: N (names)" and a line listing services with `thirdCountry: true` | e2e checks "außerhalb der EU" | ✅ 🟡 (service list must be complete) |
| B6 | Inform about withdrawal before consent | GDPR Art. 7(3) s.3 | First layer text explains the re-open button | `i18n.ts` `withdraw` | ✅ |
| B7 | Plain language, DE + EN | GDPR Art. 7(2), 12 | German and English dictionaries, auto-detect from `<html lang>`/navigator, overridable | unit i18n + e2e EN | ✅ |

## C. Second layer (preference center)

| # | Requirement | Source | Design decision | Where / test | Status |
|---|---|---|---|---|---|
| C1 | Granular per-purpose choice | GDPR Art. 4(11), 7(4), Rec. 43, DSK Rn. 52 | Categories preferences / statistics / marketing + per-service list | e2e "Granular choice" | ✅ |
| C2 | No pre-ticked boxes | CJEU C-673/17 Planet49, BGH I ZR 7/16, LG Rostock 3 O 762/19, EDPB TF Type B | All optional switches unchecked unless the user previously chose them | unit + e2e | ✅ |
| C3 | Strictly necessary is locked and narrowly defined | § 25(2) Nr. 2 TDDDG, EDPB TF Type H | "Notwendig" switch disabled/checked; operator must only list truly necessary items there | `ui.ts` | ✅ 🟡 |
| C4 | No legitimate-interest toggles for consent purposes | EDPB TF Type G | Not offered at all | – | ✅ |
| C5 | Cookie duration & third-party access disclosed | Planet49 | Per-service `provider`, `duration`, `thirdCountry`, `privacyUrl` shown in the preference center | `ui.ts` | ✅ 🟡 (fill in per service) |
| C6 | Reject/Save/Accept on the second layer, equal style | DSK Rn. 49–50 | Three identical buttons | `ui.ts` | ✅ |

## D. After the choice

| # | Requirement | Source | Design decision | Where / test | Status |
|---|---|---|---|---|---|
| D1 | Withdrawal as easy as consent, from every page | GDPR Art. 7(3), DSK Rn. 61–62, 126, EDPB TF Type I | Floating re-open button (bottom-left) on every page + `gledachCMP.open()` / `withdraw()` for a privacy-policy link; one click on "Alle ablehnen" withdraws | e2e "Reopen and withdraw" | ✅ |
| D2 | Withdrawal actually stops processing | GDPR Art. 7(3) | On revocation: delete configured cookies (`cookies: ["_ga*"]`) on host + parent domains, update Consent Mode, reload page so running scripts stop | e2e (no new hits, `_fa_id`/`_fp_id` gone) | ✅ (third-party cookies on other domains cannot be deleted by a first-party script) |
| D3 | Demonstrate consent | GDPR Art. 7(1), CNIL | POST `/v1/consent` with consent ID, server timestamp, banner/config/policy version, choices, services, method, GPC flag; full history per consent ID exportable as JSON (with the exact published config snapshots shown) or CSV from the dashboard; publish history (`config_versions`) is immutable | worker tests "exports proof of consent…", e2e dashboard proof export | ✅ |
| D4 | Data minimisation in the log | GDPR Art. 5(1)(c), 25 | No IP by default (`ip_mode=none`; opt-in `/24`/`/48` or daily-salted hash); UA family only; consent ID stored as HMAC with secret pepper; no cookies on the API call (`credentials: omit`) | worker tests "stores a pseudonymised record without IP or full UA" | ✅ |
| D5 | Storage limitation of proof | GDPR Art. 5(1)(e) | Daily cron purges records older than `retention_days` (default 1095 days ≈ German 3-year limitation period – confirm with lawyer) | worker test "retention purge" | ✅ 🟡 |
| D6 | Re-ask when purposes/policy change | GDPR Art. 4(11) "specific", EDPB 05/2020 | `policyVersion` stored in the record; mismatch → banner again, previous choices **not** applied. Dashboard *Publish* with "New policy version" bumps it; config endpoint always revalidates, so it is live immediately | unit + e2e "Policy version bump", e2e dashboard "policy bump makes the banner ask again" | ✅ 🟡 (editor must tick it when purposes/recipients change) |
| D7 | Limited consent lifetime / don't nag after refusal | EDPB 05/2020, CNIL (6 months), VG Hannover (repeated banners = pressure), Digital Omnibus drafts (4–6 months) | `expiryDays` default 365; a full rejection is respected for `rejectReaskDays` default 180 | unit tests | ✅ |
| D8 | Consent Mode update on every change | Google consent guide | `gtag('consent','update', …)` before activating tags; mapping statistics→analytics_storage, marketing→ad_*, preferences→functionality/personalization | e2e ordering check | ✅ |
| D9 | Per-embed consent for external media | DSK Rn. 121, EDPB 05/2020 granularity | Placeholder names provider and third-country transfer; "Inhalt laden" loads only that embed; "immer erlauben" stores a per-service grant (logged with method `embed`) | e2e "Per-embed consent" | ✅ |

## E. Signals, transfers, platform

| # | Requirement | Source | Design decision | Where / test | Status |
|---|---|---|---|---|---|
| E1 | Honour objection by automated means (GPC) | GDPR Art. 21(5); LG Berlin 16 O 420/19 (DNT) | `navigator.globalPrivacyControl` → marketing (configurable `gpcCategories`) stays off even on "Accept all", notice shown, `gpc: true` logged; user can still opt in explicitly per category | unit + e2e "Global Privacy Control" | ✅ |
| E2 | GPC is never treated as consent | ePD Art. 5(3) opt-in | Absence of GPC changes nothing; banner always shown | – | ✅ |
| E3 | Consent records stay in the EU | GDPR Ch. V, Schrems II | D1 created with `--jurisdiction eu`; no KV; observability off | [`cloudflare-eu-data.md`](cloudflare-eu-data.md) | 🟡 (must be created with jurisdiction) |
| E4 | Processor contract & transparency for Cloudflare | GDPR Art. 28, 13 | Accept Cloudflare DPA; list Cloudflare (US parent, SCCs/DPF) in privacy policy | – | 🟡 |
| E5 | Admin access to proof data protected | GDPR Art. 5(1)(f), 32 | Better Auth login (verified e-mail, optional TOTP 2FA, rate-limited, HttpOnly/SameSite cookies) + organization roles owner/admin/editor/viewer enforced on every admin route; tenant isolation (404 for non-members); exports only for editor+; audit log; optional Cloudflare Access layer. Bearer token removed | worker tests (permission matrix, isolation, CSRF, 2FA, rate limit, Access JWT), e2e RBAC + 2FA | ✅ 🟡 (production mail transport, Workers Paid) |
| E5a | Admin data in the EU | GDPR Ch. V | Users, sessions, orgs, TOTP secrets in the same EU-jurisdiction D1; no KV; no third-party auth service | [`admin-auth.md`](admin-auth.md) | ✅ 🟡 |
| E5b | Config injection hardening | GDPR Art. 32 | Server-side whitelist of theme values (colours, radius, font), http(s)/relative URLs only, service/cookie IDs; banner re-checks theme values and link URLs | worker + banner tests | ✅ |
| E6 | Accessibility of the banner | EAA / BFSG (from 28 Jun 2025), WCAG 2.1 AA | ARIA dialog, focus trap, keyboard, visible focus ring, 44 px targets, `prefers-reduced-motion` | e2e focus-trap test | ✅ (axe audit 🔲) |
| E7 | IAB TCF 2.2 | – | Not built (optional module) | `roadmap.md` | 🔲 |
| E8 | Complete, accurate service list | DSK Rn. 118–120, GDPR Art. 13 | `gledach-scan` crawls before/after consent, classifies via Open Cookie Database (Apache-2.0) + curated hosts, flags non-necessary items before consent (incl. Google Fonts, LG München I 3 O 17493/20), generates DE/EN declaration and a dashboard import | scanner unit + headless integration tests on `examples/demo` and `bad.html` | ✅ 🟡 (snapshot only; review unclassified items) |
| E9 | Automatic tracker blocking (without manual tagging) | DSK Rn. 121 | Not built; operator must tag scripts manually (scanner finds what was missed) | `roadmap.md` | 🔲 |

## Operator checklist (per site, before go-live)

- [ ] D1 database created with `--jurisdiction eu`; secrets `CONSENT_PEPPER`, `BETTER_AUTH_SECRET` set via `wrangler secret put`; `BETTER_AUTH_URL` is the https origin; `MAIL_TRANSPORT` is **not** `dev-outbox`.
- [ ] Admin accounts use 2FA; clients get the least role they need (viewer/editor); `INVITE_ONLY=true` once your own account exists.
- [ ] `gledach-scan <site> --fail-on-violation` passes; declaration reviewed and imported; unclassified items resolved.
- [ ] Every non-essential script / pixel / iframe on every page is converted to `type="text/plain"` / `data-src` with the right `data-category`.
- [ ] Banner script is the **first** script in `<head>`, loaded synchronously.
- [ ] Service list complete (name, provider, purpose, duration, third country, cookies).
- [ ] `privacyUrl` and `imprintUrl` configured; privacy policy describes the CMP, consent logging, Cloudflare and each service.
- [ ] Re-open control visible (floating button or link in footer calling `gledachCMP.open()`).
- [ ] `policyVersion` bumped whenever purposes or services change.
- [ ] Lawyer / DPO review done.
