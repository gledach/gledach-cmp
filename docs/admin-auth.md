# Dashboard authentication, tenants & roles

Primary authentication is **[Better Auth](https://www.better-auth.com)** (v1.7, MIT) running inside the same
Worker. All auth data – users, password hashes, sessions, organizations, members, invitations, TOTP secrets and
auth rate-limit counters – lives in the **same EU-jurisdiction D1 database** as the consent log. Better Auth's
built-in Kysely D1 dialect is used by passing the D1 binding directly as `database` (no Drizzle, no extra driver);
the schema is generated from `src/auth-config.ts` into `migrations/0002_auth.sql`
(`node packages/worker/scripts/gen-auth-schema.mjs`). Cloudflare Access is an **optional extra layer**.

## Login

| Feature | How |
|---|---|
| E-mail + password | Min. 12 chars; hashed by Better Auth (scrypt). Sign-up requires **e-mail verification** before any session is issued (`requireEmailVerification`). |
| Verification / reset / invitation mails | `src/mailer.ts` interface. Transports: `none` (production default until configured) and `dev-outbox` (D1 table + `GET /admin/api/dev/outbox`, **local/test only**). Production transport (Cloudflare Email Service or an EU provider) is a roadmap item. |
| Sessions | HttpOnly cookie `gledach.session_token` (`__Secure-` prefix + `Secure` when `BETTER_AUTH_URL` is https), `SameSite=Lax`, 7-day expiry, daily sliding refresh; revoked on password reset. |
| CSRF | Better Auth checks `Origin`/Fetch-Metadata on its endpoints; the admin API additionally rejects state-changing requests with a foreign `Origin` and non-JSON bodies (forces a CORS pre-flight). |
| 2FA | Optional TOTP (`twoFactor` plugin, issuer "gledach CMP") with backup codes; enabling needs the password and a verified code. Sign-in then returns `twoFactorRedirect` and only a 2FA-verified login gets a session. |
| Rate limiting | Better Auth limiter with **database storage** (per-isolate memory is useless on Workers), keyed by `CF-Connecting-IP`: sign-in 5/min, sign-up 10/h, password reset & verification mails 5/h, TOTP/backup code 5/min, everything else 60/min. |
| Sign-up policy | `INVITE_ONLY=true` → only addresses with a pending invitation can register. `ORG_CREATORS=a@x.de,b@y.de` → only those may create organizations. |
| Secrets | `BETTER_AUTH_SECRET` (≥ 32 chars) via `wrangler secret put` / `.dev.vars`; the Worker refuses auth requests without it. Never committed. |

## Tenants and roles

Sites belong to a Better Auth **organization** (`sites.organization_id`). A site is only reachable through
`/admin/api/orgs/:orgId/sites/:siteId/...` of the organization that owns it; non-members get **404** (no probing).

| Permission | owner | admin | editor | viewer |
|---|:-:|:-:|:-:|:-:|
| Read sites, versions, audit log, consent log, stats | ✅ | ✅ | ✅ | ✅ |
| Edit site config, texts, services, theme (draft) | ✅ | ✅ | ✅ | – |
| Publish (incl. policy bump → re-consent) | ✅ | ✅ | ✅ | – |
| Export proof of consent (JSON/CSV) | ✅ | ✅ | ✅ | – |
| Import scanner declaration | ✅ | ✅ | ✅ | – |
| Create / disable sites | ✅ | ✅ | – | – |
| Invite / remove members, change roles | ✅ | ✅ | – | – |
| Delete organization | ✅ | – | – | – |

Single source of truth: `packages/worker/src/permissions.ts` (also passed to the Better Auth organization plugin,
so member/invitation endpoints use the same roles). Every admin route declares its permission in a route table in
`src/admin.ts`; `test/admin.test.ts` checks the full matrix (role × permission) and every route for every role.
The dashboard only hides controls – enforcement is server-side.

Every change (create, update, publish, export, scan import) is written to `audit_log` with the actor's e-mail.

## Optional: Cloudflare Access in front

Set `ACCESS_TEAM_DOMAIN` (e.g. `https://gledach.cloudflareaccess.com`) and `ACCESS_AUD` (application AUD tag) and
protect `cmp.example/admin*` and `cmp.example/api/auth*` with an Access application. The Worker then **also**
requires a valid `Cf-Access-Jwt-Assertion` (RS256, verified against `${team}/cdn-cgi/access/certs`, `iss`, `aud`,
`exp`/`nbf`) before Better Auth is even reached. Useful while only gledach staff use the dashboard; remove when
clients log in. Public banner endpoints (`/v1/*`) are never behind Access.

## What changed from phase 1

The bearer-token route `GET /v1/consent/:id` and the `ADMIN_TOKEN` secret are **removed**. Proof lookups go
through the authenticated, role-checked `GET /admin/api/orgs/:org/sites/:site/consents/:consentId/export`.

## Known limits / next steps

- Production mail transport not wired yet (`MAIL_TRANSPORT=none` → nobody can verify; set up a transport before
  inviting clients).
- Password hashing (scrypt) is CPU-heavy: use the **Workers Paid** plan (Free has a 10 ms CPU limit per request).
- No SSO/OIDC for client organizations yet; Better Auth's SSO plugin is an option.
- Admin accounts' session IP/user-agent are stored by Better Auth (security purpose; document in the privacy policy).
