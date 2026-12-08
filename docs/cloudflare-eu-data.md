# Cloudflare & EU data residency – what is and is not guaranteed

Research date: 8 December 2026, from Cloudflare developer docs (fetched via the Cloudflare docs MCP tool and
`developers.cloudflare.com/*/index.md`). Re-verify before production; Cloudflare changes these regularly.

## Account checked

The Cloudflare connector on this box is authenticated to a different Cloudflare account than the one that will host gledach CMP,
so nothing was created or changed there (read-only `whoami` + `GET /accounts` only). The plan of the
account that will actually host gledach CMP must be confirmed by the operator. The analysis below assumes a
**Workers Free or Workers Paid ($5/month) plan without Enterprise add-ons** – the realistic setup for a one-person
business.

## Summary table

| Component | Used for | EU control available on Free/Paid? | Guarantee |
|---|---|---|---|
| **D1** with `jurisdiction: "eu"` | consent log, site config, config snapshots, audit log, **dashboard users, sessions, organizations, TOTP secrets, auth rate-limit counters** (Better Auth) | **Yes** (all plans) | DB "only runs and stores data within" the EU. Must be set **at creation**; cannot be changed later. |
| D1 with `--location weur` only | – | Yes | **Not a guarantee** ("does not guarantee that D1 runs in your preferred location"). Don't rely on it. |
| **R2** bucket with jurisdiction `eu` | consent-log exports, scanner reports (later) | **Yes** | "guarantee objects in a bucket are stored within a specific jurisdiction"; access via `https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com` or binding with `jurisdiction = "eu"`. |
| **Durable Objects** via `env.NS.jurisdiction("eu")` | rate limiting / counters (later) | **Yes** | Object "only runs and stores data" in the EU. **But** the `DurableObjectId` itself is logged outside the jurisdiction for billing/debugging. |
| **Workers KV** | public, non-personal config cache only | **No** | "Jurisdictional Restrictions (storage) for Workers KV pairs is not supported today." KV is globally replicated. **Never store personal data in KV.** |
| **Worker execution** | API + banner serving | **No** (Regional Services is Enterprise DLS) | A request from a visitor in e.g. the US is executed in a US data centre. Data in transit is processed (TLS-terminated) wherever the visitor connects. |
| Smart Placement / Placement Hints (`aws:eu-central-1`) | – | Yes | Latency optimisation only; **not** a compliance control (Smart Placement is not DLS-compatible). |
| **Workers Logs / invocation logs** | debugging | Partly | "If no boundary is configured, logs may be stored in Cloudflare's core data centers globally." Customer Metadata Boundary is Enterprise DLS. → We disable invocation logs and never log personal data. |
| Dashboard analytics / traffic metadata (URLs, IPs in security events) | – | **No** | Kept in Cloudflare core (US) unless Customer Metadata Boundary (Enterprise). |
| **Regional Services** (TLS termination + Workers only in EU DCs) | – | **No – Enterprise add-on** | Part of the Data Localization Suite, "Enterprise-only paid add-on". |
| **Customer Metadata Boundary** (logs/analytics in EU) | – | **No – Enterprise add-on** | idem |
| **Geo Key Manager** (TLS private keys in EU) | – | **No – Enterprise add-on** | idem |
| Static assets / CDN cache of `gledach-cmp.js` | banner script, dashboard bundle | n/a | Cached globally – fine, contains no personal data. |
| Dashboard requests (login, admin API) | admins | **No** (same as Worker execution) | Transit/processing at the PoP nearest to the admin; storage only in the EU D1. Admin session IP + user agent are stored in D1 (security purpose). |

## What IS guaranteed on Free/Paid

- **Data at rest** for consent records: stored and processed only inside the EU when the D1 database is created
  with `--jurisdiction eu` (and R2 buckets / DO namespaces with jurisdiction `eu`).
- Sources: D1 <https://developers.cloudflare.com/d1/configuration/data-location/>, R2
  <https://developers.cloudflare.com/r2/reference/data-location/#jurisdictional-restrictions>, Durable Objects
  <https://developers.cloudflare.com/durable-objects/reference/data-location/>, D1 jurisdiction changelog (5 Nov 2025)
  <https://developers.cloudflare.com/changelog/post/2025-11-05-d1-jurisdiction/>.

## What is NOT guaranteed on Free/Paid

1. **Processing in transit**: "Workers may still access the database constrained to a jurisdiction from anywhere in the
   world. The jurisdiction constraint only controls where the database itself runs and persists data." The POST
   `/v1/consent` body (pseudonymous consent ID, choices) and the visitor's IP address are processed in whichever
   Cloudflare data centre is closest to the visitor – for an EU visitor that is almost always an EU PoP, but this is
   not contractually guaranteed without Regional Services.
2. **Traffic metadata / logs** (IP, URL, user agent in Cloudflare's own logs and analytics) may be stored in
   Cloudflare core data centres (US) – <https://developers.cloudflare.com/workers/observability/logs/workers-logs/>,
   <https://developers.cloudflare.com/data-localization/metadata-boundary/>.
3. **KV** – global; no jurisdiction (<https://developers.cloudflare.com/data-localization/compatibility/>, footnote 28).
4. **Durable Object IDs** are logged outside the jurisdiction.
5. Cloudflare, Inc. is a US company → US legal access risk (CLOUD Act) remains regardless of storage location;
   mitigated by Cloudflare's DPA (SCCs, DPF certification) and by our data minimisation. See `legal-research.md` §4.

## Design rules that follow

- D1 binding `DB` **must** be created with `wrangler d1 create gledach-cmp --jurisdiction eu`
  (location hint `weur` is ignored when a jurisdiction is set; kept only as documentation fallback).
- No IP address stored by default (`IP_STORAGE=none`). Optional `truncated` mode stores /24 (IPv4) or /48 (IPv6) only.
- User agent stored only as a coarse family (e.g. `chrome`, `firefox`, `safari`, `other`).
- KV is not used in phase 1. If added later, only for public, non-personal data (site config JSON).
- `observability.enabled = false` / `invocation_logs = false` in `wrangler.jsonc`; the Worker never `console.log`s
  request bodies, IPs or consent IDs.
- Banner script served with `Cache-Control: public, max-age=31536000, immutable` under a versioned path – it carries
  no personal data, so global caching is fine.
- If gledach CMP is later sold to clients who need contractual "EU-only processing", that requires the Enterprise
  Data Localization Suite (Regional Services + Customer Metadata Boundary) or an EU-only host for the API.

## Sources

- Data Localization Suite (Enterprise-only): <https://developers.cloudflare.com/data-localization/>
- Regional Services: <https://developers.cloudflare.com/data-localization/regional-services/>
- Customer Metadata Boundary: <https://developers.cloudflare.com/data-localization/metadata-boundary/>
- Product compatibility matrix: <https://developers.cloudflare.com/data-localization/compatibility/>
- KV: <https://developers.cloudflare.com/kv/concepts/how-kv-works/>
- Workers placement: <https://developers.cloudflare.com/workers/configuration/placement/>
- Wrangler D1 commands (`--jurisdiction eu|us|fedramp`, `--location weur|eeur|...`): <https://developers.cloudflare.com/workers/wrangler/commands/d1/>
