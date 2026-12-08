/**
 * Admin API (/admin/api/*). Every route requires a Better Auth session (resolved in index.ts) and an
 * organization membership whose role grants the route's permission (src/permissions.ts). Sites are scoped
 * to organizations: a site is only reachable through the organization that owns it.
 * Responses never contain raw consent IDs except the one the admin explicitly looked up, and never IP
 * addresses beyond what the site's ip_mode stored.
 */
import { can, type Permission } from "./permissions";
import { validateOrigins, validateSiteConfig } from "./site-config";
import { hmacHex } from "./util";
import { SITE_ID_RE, UUID_RE } from "./validate";

export interface AdminEnv {
  DB: D1Database;
  CONSENT_PEPPER?: string;
}

export interface Admin {
  userId: string;
  email: string;
}

interface Membership {
  organizationId: string;
  role: string;
}

interface SiteRow {
  id: string;
  organization_id: string | null;
  name: string;
  allowed_origins: string;
  config_json: string;
  draft_json: string | null;
  config_version: string;
  policy_version: string;
  ip_mode: string;
  retention_days: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  published_by: string | null;
}

const IP_MODES = ["none", "truncated", "hashed"];
const MAX_BODY = 256 * 1024;

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}
const bad = (detail: string, status = 400) => json({ error: status === 404 ? "not_found" : "invalid_request", detail }, status);
const next = (v: string) => String((parseInt(v, 10) || 0) + 1);
const now = () => new Date().toISOString();

async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Error("too large");
  return text ? JSON.parse(text) : {};
}

function parse<T>(s: string | null, fallback: T): T {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function getSite(env: AdminEnv, id: string): Promise<SiteRow | null> {
  return env.DB.prepare("SELECT * FROM sites WHERE id = ?").bind(id).first<SiteRow>();
}

function audit(env: AdminEnv, admin: Admin, action: string, siteId: string | null, detail?: unknown): D1PreparedStatement {
  return env.DB.prepare("INSERT INTO audit_log (at, actor, action, site_id, detail) VALUES (?, ?, ?, ?, ?)").bind(now(), admin.email, action, siteId, detail === undefined ? null : JSON.stringify(detail));
}

function siteDto(s: SiteRow) {
  const draft = parse<Record<string, unknown>>(s.draft_json ?? s.config_json, {});
  const published = parse<Record<string, unknown>>(s.config_json, {});
  return {
    id: s.id,
    organizationId: s.organization_id,
    name: s.name,
    allowedOrigins: parse<string[]>(s.allowed_origins, []),
    ipMode: s.ip_mode,
    retentionDays: s.retention_days,
    configVersion: s.config_version,
    policyVersion: s.policy_version,
    publishedAt: s.published_at,
    publishedBy: s.published_by,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
    draft,
    published,
    unpublishedChanges: JSON.stringify(draft) !== JSON.stringify(published),
  };
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // CSV/formula injection guard
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function listSites(env: AdminEnv, orgId: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT s.*, (SELECT COUNT(*) FROM consent_log c WHERE c.site_id = s.id AND c.created_at >= ?) AS consents_30d FROM sites s WHERE s.organization_id = ? ORDER BY s.name COLLATE NOCASE`,
  )
    .bind(new Date(Date.now() - 30 * 86_400_000).toISOString(), orgId)
    .all<SiteRow & { consents_30d: number }>();
  return json({ sites: results.map((s) => ({ ...siteDto(s), consents30d: s.consents_30d })) });
}

async function createSite(req: Request, env: AdminEnv, admin: Admin, orgId: string): Promise<Response> {
  const body = (await readJson(req)) as Record<string, unknown>;
  const id = body.id;
  if (typeof id !== "string" || !SITE_ID_RE.test(id)) return bad("id must be 2-63 chars: a-z, 0-9, -");
  if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120) return bad("name required");
  const origins = validateOrigins(body.allowedOrigins ?? []);
  if (!origins.ok) return bad(origins.error);
  const cfg = validateSiteConfig(body.config ?? {});
  if (!cfg.ok) return bad(cfg.error);
  if (await getSite(env, id)) return bad("site id already exists", 409);
  const ts = now();
  const c = JSON.stringify(cfg.value);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sites (id, organization_id, name, allowed_origins, config_json, draft_json, config_version, policy_version, ip_mode, retention_days, created_at, updated_at, published_at, published_by)
       VALUES (?, ?, ?, ?, ?, ?, '1', '1', 'none', 1095, ?, ?, ?, ?)`,
    ).bind(id, orgId, body.name.trim(), JSON.stringify(origins.value), c, c, ts, ts, ts, admin.email),
    env.DB.prepare("INSERT INTO config_versions (site_id, config_version, policy_version, config_json, reconsent, note, published_at, published_by) VALUES (?, '1', '1', ?, 1, 'created', ?, ?)").bind(id, c, ts, admin.email),
    audit(env, admin, "site.create", id),
  ]);
  return json({ site: siteDto((await getSite(env, id))!) }, 201);
}

async function updateSite(req: Request, env: AdminEnv, admin: Admin, site: SiteRow): Promise<Response> {
  const body = (await readJson(req)) as Record<string, unknown>;
  const sets: string[] = [];
  const vals: unknown[] = [];
  const changed: string[] = [];
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120) return bad("invalid name");
    sets.push("name = ?"), vals.push(body.name.trim()), changed.push("name");
  }
  if (body.allowedOrigins !== undefined) {
    const o = validateOrigins(body.allowedOrigins);
    if (!o.ok) return bad(o.error);
    sets.push("allowed_origins = ?"), vals.push(JSON.stringify(o.value)), changed.push("allowedOrigins");
  }
  if (body.ipMode !== undefined) {
    if (!IP_MODES.includes(body.ipMode as string)) return bad("ipMode must be none|truncated|hashed");
    sets.push("ip_mode = ?"), vals.push(body.ipMode), changed.push("ipMode");
  }
  if (body.retentionDays !== undefined) {
    const n = body.retentionDays;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 30 || n > 3650) return bad("retentionDays must be 30-3650");
    sets.push("retention_days = ?"), vals.push(n), changed.push("retentionDays");
  }
  if (body.draft !== undefined) {
    const cfg = validateSiteConfig(body.draft);
    if (!cfg.ok) return bad(cfg.error);
    sets.push("draft_json = ?"), vals.push(JSON.stringify(cfg.value)), changed.push("draft");
  }
  if (!sets.length) return bad("nothing to update");
  sets.push("updated_at = ?"), vals.push(now());
  await env.DB.batch([env.DB.prepare(`UPDATE sites SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, site.id), audit(env, admin, "site.update", site.id, { changed })]);
  return json({ site: siteDto((await getSite(env, site.id))!) });
}

/**
 * Publish the draft: new config_version (always) and, if `reconsent`, a new policy_version, which makes
 * every banner ask again. The config endpoint revalidates on every request (ETag), so the new version is
 * served immediately; versioned URLs are immutable.
 */
async function publish(req: Request, env: AdminEnv, admin: Admin, site: SiteRow): Promise<Response> {
  const body = (await readJson(req)) as Record<string, unknown>;
  const reconsent = body.reconsent === true;
  const note = typeof body.note === "string" ? body.note.slice(0, 500) : null;
  const cfg = validateSiteConfig(parse(site.draft_json ?? site.config_json, {}));
  if (!cfg.ok) return bad(`draft invalid: ${cfg.error}`);
  const maxRow = await env.DB.prepare("SELECT MAX(CAST(config_version AS INTEGER)) AS v FROM config_versions WHERE site_id = ?").bind(site.id).first<{ v: number | null }>();
  const cv = String(Math.max(parseInt(site.config_version, 10) || 0, maxRow?.v ?? 0) + 1);
  const pv = reconsent ? next(site.policy_version) : site.policy_version;
  const ts = now();
  const c = JSON.stringify(cfg.value);
  await env.DB.batch([
    env.DB.prepare("UPDATE sites SET config_json = ?, draft_json = ?, config_version = ?, policy_version = ?, published_at = ?, published_by = ?, updated_at = ? WHERE id = ?").bind(c, c, cv, pv, ts, admin.email, ts, site.id),
    env.DB.prepare("INSERT INTO config_versions (site_id, config_version, policy_version, config_json, reconsent, note, published_at, published_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(site.id, cv, pv, c, reconsent ? 1 : 0, note, ts, admin.email),
    audit(env, admin, "site.publish", site.id, { configVersion: cv, policyVersion: pv, reconsent }),
  ]);
  return json({ site: siteDto((await getSite(env, site.id))!), configVersion: cv, policyVersion: pv, reconsent });
}

async function deleteSite(env: AdminEnv, admin: Admin, site: SiteRow): Promise<Response> {
  // Consent records are proof documents: they are kept until their retention ends, then purged by the cron.
  await env.DB.batch([env.DB.prepare("UPDATE sites SET organization_id = NULL, allowed_origins = '[]', updated_at = ? WHERE id = ?").bind(now(), site.id), audit(env, admin, "site.delete", site.id)]);
  return json({ ok: true, note: "Site detached and disabled (no allowed origins). Consent records are kept until their retention period ends." });
}

async function versions(env: AdminEnv, site: SiteRow): Promise<Response> {
  const { results } = await env.DB.prepare(
    "SELECT config_version, policy_version, reconsent, note, published_at, published_by FROM config_versions WHERE site_id = ? ORDER BY CAST(config_version AS INTEGER) DESC LIMIT 200",
  )
    .bind(site.id)
    .all<Record<string, unknown>>();
  return json({ versions: results.map((r) => ({ ...r, reconsent: r.reconsent === 1 })) });
}

const LOG_COLS = "receipt_id, created_at, client_ts, banner_version, config_version, policy_version, method, choices, services, gpc, ua_family, ip";
type LogRow = Record<string, unknown> & { choices: unknown; services: unknown; gpc: boolean };
const mapLog = (r: Record<string, unknown>): LogRow => ({ ...r, choices: parse(String(r.choices), {}), services: parse(String(r.services), {}), gpc: r.gpc === 1 });

async function consents(req: Request, env: AdminEnv, site: SiteRow): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const limit = Math.min(Math.max(parseInt(q.get("limit") || "50", 10) || 50, 1), 200);
  const where = ["site_id = ?"];
  const vals: unknown[] = [site.id];
  const consentId = q.get("consentId");
  if (consentId) {
    if (!UUID_RE.test(consentId)) return bad("consentId must be a UUID");
    if (!env.CONSENT_PEPPER) return json({ error: "server_misconfigured" }, 500);
    where.push("consent_key = ?"), vals.push(await hmacHex(env.CONSENT_PEPPER, `${site.id}:${consentId}`));
  }
  const method = q.get("method");
  if (method) where.push("method = ?"), vals.push(method);
  const before = q.get("before");
  if (before) where.push("created_at < ?"), vals.push(before);
  const { results } = await env.DB.prepare(`SELECT ${LOG_COLS}, substr(consent_key, 1, 12) AS key_prefix FROM consent_log WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .bind(...vals, limit + 1)
    .all<Record<string, unknown>>();
  const more = results.length > limit;
  const rows = results.slice(0, limit).map(mapLog);
  return json({ records: rows, nextBefore: more ? rows[rows.length - 1]!.created_at : null });
}

/** Proof-of-consent export for one consent ID, including the exact published configs the visitor saw. */
async function exportProof(req: Request, env: AdminEnv, admin: Admin, site: SiteRow, consentId: string): Promise<Response> {
  if (!UUID_RE.test(consentId)) return bad("consentId must be a UUID");
  if (!env.CONSENT_PEPPER) return json({ error: "server_misconfigured" }, 500);
  const key = await hmacHex(env.CONSENT_PEPPER, `${site.id}:${consentId}`);
  const { results } = await env.DB.prepare(`SELECT ${LOG_COLS} FROM consent_log WHERE site_id = ? AND consent_key = ? ORDER BY created_at ASC, id ASC`).bind(site.id, key).all<Record<string, unknown>>();
  if (!results.length) return bad("no records for this consent ID", 404);
  const records = results.map(mapLog);
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "json";
  await audit(env, admin, "consent.export", site.id, { format }).run();
  const filename = `consent-${site.id}-${consentId}.${format}`;
  const disp = { "Content-Disposition": `attachment; filename="${filename}"` };
  if (format === "csv") {
    const cols = ["receipt_id", "created_at", "client_ts", "method", "policy_version", "config_version", "banner_version", "necessary", "preferences", "statistics", "marketing", "services", "gpc", "ua_family", "ip"];
    const lines = [cols.join(",")];
    for (const r of records) {
      const ch = r.choices as Record<string, boolean>;
      lines.push([r.receipt_id, r.created_at, r.client_ts, r.method, r.policy_version, r.config_version, r.banner_version, ch.necessary, ch.preferences, ch.statistics, ch.marketing, r.services, r.gpc, r.ua_family, r.ip].map(csvCell).join(","));
    }
    return new Response(lines.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", ...disp } });
  }
  const cvs = [...new Set(records.map((r) => String(r.config_version)))];
  const snaps = cvs.length
    ? (
        await env.DB.prepare(`SELECT config_version, policy_version, config_json, published_at FROM config_versions WHERE site_id = ? AND config_version IN (${cvs.map(() => "?").join(",")})`)
          .bind(site.id, ...cvs)
          .all<Record<string, unknown>>()
      ).results.map((s) => ({ ...s, config_json: undefined, config: parse(String(s.config_json), {}) }))
    : [];
  return json(
    { siteId: site.id, siteName: site.name, consentId, exportedAt: now(), exportedBy: admin.email, records, configSnapshots: snaps },
    200,
    disp,
  );
}

/** Aggregate statistics only – no identifiers. */
async function stats(req: Request, env: AdminEnv, site: SiteRow): Promise<Response> {
  const days = Math.min(Math.max(parseInt(new URL(req.url).searchParams.get("days") || "30", 10) || 30, 1), 365);
  const from = new Date(Date.now() - days * 86_400_000).toISOString();
  const [byMethod, totals, perDay] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare("SELECT method, COUNT(*) AS n FROM consent_log WHERE site_id = ? AND created_at >= ? GROUP BY method").bind(site.id, from),
    env.DB.prepare(
      `SELECT COUNT(*) AS total, SUM(gpc) AS gpc,
              SUM(json_extract(choices, '$.preferences')) AS preferences,
              SUM(json_extract(choices, '$.statistics')) AS statistics,
              SUM(json_extract(choices, '$.marketing')) AS marketing
       FROM consent_log WHERE site_id = ? AND created_at >= ? AND method IN ('accept_all','reject_all','custom')`,
    ).bind(site.id, from),
    env.DB.prepare("SELECT substr(created_at, 1, 10) AS day, method, COUNT(*) AS n FROM consent_log WHERE site_id = ? AND created_at >= ? GROUP BY day, method ORDER BY day").bind(site.id, from),
  ]);
  const methods: Record<string, number> = { accept_all: 0, reject_all: 0, custom: 0, embed: 0, withdraw: 0 };
  for (const r of byMethod!.results) methods[String(r.method)] = Number(r.n);
  const t = totals!.results[0] ?? {};
  const decisions = Number(t.total ?? 0);
  const rate = (n: number) => (decisions ? Math.round((n / decisions) * 1000) / 10 : 0);
  return json({
    days,
    decisions,
    methods,
    rates: { acceptAll: rate(methods.accept_all!), rejectAll: rate(methods.reject_all!), custom: rate(methods.custom!) },
    categoryOptIn: { preferences: rate(Number(t.preferences ?? 0)), statistics: rate(Number(t.statistics ?? 0)), marketing: rate(Number(t.marketing ?? 0)) },
    gpcShare: rate(Number(t.gpc ?? 0)),
    perDay: perDay!.results,
  });
}

async function importScan(req: Request, env: AdminEnv, admin: Admin, site: SiteRow): Promise<Response> {
  const body = await readJson(req);
  if (typeof body !== "object" || body === null) return bad("report must be JSON");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO scan_reports (site_id, created_at, report_json) VALUES (?, ?, ?)").bind(site.id, now(), JSON.stringify(body)),
    audit(env, admin, "scan.import", site.id),
  ]);
  return json({ ok: true }, 201);
}

async function auditList(env: AdminEnv, site: SiteRow): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT at, actor, action, detail FROM audit_log WHERE site_id = ? ORDER BY id DESC LIMIT 100").bind(site.id).all();
  return json({ entries: results });
}

async function membership(env: AdminEnv, userId: string, orgId: string): Promise<Membership | null> {
  return env.DB.prepare('SELECT organizationId, role FROM member WHERE organizationId = ? AND userId = ?').bind(orgId, userId).first<Membership>();
}

async function me(env: AdminEnv, admin: Admin): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT o.id, o.name, o.slug, m.role FROM member m JOIN organization o ON o.id = m.organizationId WHERE m.userId = ? ORDER BY o.name COLLATE NOCASE',
  )
    .bind(admin.userId)
    .all<{ id: string; name: string; slug: string; role: string }>();
  const perms: Array<[string, Permission]> = [
    ["site:create", { site: ["create"] }], ["site:update", { site: ["update"] }], ["site:publish", { site: ["publish"] }], ["site:delete", { site: ["delete"] }],
    ["consent:read", { consent: ["read"] }], ["consent:export", { consent: ["export"] }], ["stats:read", { stats: ["read"] }], ["scan:import", { scan: ["import"] }],
    ["member:create", { member: ["create"] }], ["invitation:create", { invitation: ["create"] }],
  ];
  return json({
    user: { id: admin.userId, email: admin.email },
    organizations: results.map((o) => ({ ...o, permissions: perms.filter(([, p]) => can(o.role, p)).map(([k]) => k) })),
  });
}

/** Route table: [method, sub-path regex, required permission]. Anything not listed is 404. */
type Handler = (ctx: { req: Request; env: AdminEnv; admin: Admin; site: SiteRow; m: RegExpMatchArray }) => Promise<Response>;
const SITE_ROUTES: Array<[string, RegExp, Permission, Handler]> = [
  ["GET", /^$/, { site: ["read"] }, async ({ site }) => json({ site: siteDto(site) })],
  ["PUT", /^$/, { site: ["update"] }, ({ req, env, admin, site }) => updateSite(req, env, admin, site)],
  ["DELETE", /^$/, { site: ["delete"] }, ({ env, admin, site }) => deleteSite(env, admin, site)],
  ["POST", /^\/publish$/, { site: ["publish"] }, ({ req, env, admin, site }) => publish(req, env, admin, site)],
  ["GET", /^\/versions$/, { site: ["read"] }, ({ env, site }) => versions(env, site)],
  ["GET", /^\/audit$/, { site: ["read"] }, ({ env, site }) => auditList(env, site)],
  ["GET", /^\/consents$/, { consent: ["read"] }, ({ req, env, site }) => consents(req, env, site)],
  ["GET", /^\/consents\/([^/]+)\/export$/, { consent: ["export"] }, ({ req, env, admin, site, m }) => exportProof(req, env, admin, site, decodeURIComponent(m[1]!))],
  ["GET", /^\/stats$/, { stats: ["read"] }, ({ req, env, site }) => stats(req, env, site)],
  ["POST", /^\/scans$/, { scan: ["import"] }, ({ req, env, admin, site }) => importScan(req, env, admin, site)],
];

export const ROUTE_PERMISSIONS = SITE_ROUTES.map(([method, re, perm]) => ({ method, path: re.source, perm }));

export async function handleAdminApi(req: Request, env: AdminEnv, admin: Admin, path: string): Promise<Response> {
  // CSRF: state-changing requests must be same-origin JSON (forces a CORS preflight cross-site).
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("Origin");
    if (origin && origin !== new URL(req.url).origin) return json({ error: "forbidden" }, 403);
    if (!(req.headers.get("Content-Type") || "").includes("application/json")) return json({ error: "unsupported_media_type" }, 415);
  }
  try {
    if (path === "/me" && req.method === "GET") return await me(env, admin);
    const om = path.match(/^\/orgs\/([^/]+)(\/.*)?$/);
    if (!om) return bad("unknown route", 404);
    const orgId = decodeURIComponent(om[1]!);
    const member = await membership(env, admin.userId, orgId);
    // Non-members get 404 (not 403) so organization IDs cannot be probed.
    if (!member) return bad("unknown organization", 404);
    const forbidden = () => json({ error: "forbidden", detail: `role ${member.role} lacks permission` }, 403);
    const rest = om[2] || "";
    if (rest === "/sites" && req.method === "GET") return can(member.role, { site: ["read"] }) ? await listSites(env, orgId) : forbidden();
    if (rest === "/sites" && req.method === "POST") return can(member.role, { site: ["create"] }) ? await createSite(req, env, admin, orgId) : forbidden();
    const sm = rest.match(/^\/sites\/([^/]+)(\/.*)?$/);
    if (!sm) return bad("unknown route", 404);
    const siteId = decodeURIComponent(sm[1]!);
    if (!SITE_ID_RE.test(siteId)) return bad("unknown site", 404);
    const site = await getSite(env, siteId);
    if (!site || site.organization_id !== orgId) return bad("unknown site", 404);
    const sub = sm[2] || "";
    for (const [method, re, perm, handler] of SITE_ROUTES) {
      if (method !== req.method) continue;
      const m = sub.match(re);
      if (!m) continue;
      if (!can(member.role, perm)) return forbidden();
      return await handler({ req, env, admin, site, m });
    }
    return bad("unknown route", 404);
  } catch (e) {
    if (e instanceof SyntaxError || (e instanceof Error && e.message === "too large")) return bad("invalid JSON body");
    throw e;
  }
}
