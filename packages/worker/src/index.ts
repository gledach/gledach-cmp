/**
 * gledach CMP API – Cloudflare Worker.
 *
 *   GET  /v1/health
 *   GET  /v1/config/:siteId                 public banner config (versioned, cacheable, ETag)
 *   POST /v1/consent                        proof-of-consent record (GDPR Art. 7(1))
 *   GET  /v1/consent/:consentId?site=…      proof lookup (admin bearer token)
 *   GET  /v1/banner/:version/gledach-cmp.js banner script (immutable cache)
 *
 * Privacy rules: never log request bodies, IPs or consent IDs; store no raw IP; store only a
 * coarse UA family; consent IDs are stored as HMAC(CONSENT_PEPPER, siteId:consentId).
 */
import { hmacHex, safeEqual, truncateIp, uaFamily } from "./util";
import { SITE_ID_RE, UUID_RE, validateConsent } from "./validate";

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  /** Secret (wrangler secret put CONSENT_PEPPER). Required. */
  CONSENT_PEPPER?: string;
  /** Secret (wrangler secret put ADMIN_TOKEN). Required for proof lookup. */
  ADMIN_TOKEN?: string;
  /** Optional Workers Rate Limiting binding. */
  RATE_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

interface SiteRow {
  id: string;
  allowed_origins: string;
  config_json: string;
  config_version: string;
  policy_version: string;
  ip_mode: "none" | "truncated" | "hashed";
  retention_days: number;
}

const MAX_BODY = 4096;
const BANNER_FILE_RE = /^\/v1\/banner\/(\d+\.\d+\.\d+(?:-[\w.]+)?|latest)\/gledach-cmp\.js$/;

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...headers },
  });
}

async function getSite(env: Env, siteId: string): Promise<SiteRow | null> {
  return env.DB.prepare(
    "SELECT id, allowed_origins, config_json, config_version, policy_version, ip_mode, retention_days FROM sites WHERE id = ?",
  )
    .bind(siteId)
    .first<SiteRow>();
}

function originAllowed(site: SiteRow, origin: string | null): origin is string {
  if (!origin) return false;
  try {
    const list = JSON.parse(site.allowed_origins) as unknown;
    return Array.isArray(list) && list.includes(origin);
  } catch {
    return false;
  }
}

function cors(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

async function handleConfig(req: Request, env: Env, siteId: string): Promise<Response> {
  if (!SITE_ID_RE.test(siteId)) return json({ error: "not_found" }, 404);
  const site = await getSite(env, siteId);
  if (!site) return json({ error: "not_found" }, 404);
  const origin = req.headers.get("Origin");
  // Browsers send Origin on cross-origin fetch; unknown origins get no CORS headers (→ blocked by the browser).
  const corsHeaders = originAllowed(site, origin) ? cors(origin) : { Vary: "Origin" };
  if (origin && !originAllowed(site, origin)) return json({ error: "origin_not_allowed" }, 403, { Vary: "Origin" });
  const etag = `"${site.config_version}-${site.policy_version}"`;
  const headers = {
    ...corsHeaders,
    ETag: etag,
    // Short browser cache + edge revalidation; the banner re-asks consent when policyVersion changes.
    "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
  };
  if (req.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers: { ...SECURITY_HEADERS, ...headers } });
  let cfg: Record<string, unknown> = {};
  try {
    cfg = JSON.parse(site.config_json) as Record<string, unknown>;
  } catch {
    /* fall back to empty config */
  }
  return json({ ...cfg, siteId: site.id, configVersion: site.config_version, policyVersion: site.policy_version }, 200, headers);
}

async function handleConsentPost(req: Request, env: Env): Promise<Response> {
  if (!env.CONSENT_PEPPER) return json({ error: "server_misconfigured" }, 500);
  const len = Number(req.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return json({ error: "payload_too_large" }, 413);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: "payload_too_large" }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const v = validateConsent(raw);
  if (!v.ok) return json({ error: "invalid_request", detail: v.error }, 400);
  const input = v.value;

  const site = await getSite(env, input.siteId);
  if (!site) return json({ error: "unknown_site" }, 404);
  const origin = req.headers.get("Origin");
  if (!originAllowed(site, origin)) return json({ error: "origin_not_allowed" }, 403, { Vary: "Origin" });
  const headers = cors(origin);

  const consentKey = await hmacHex(env.CONSENT_PEPPER, `${input.siteId}:${input.consentId}`);
  if (env.RATE_LIMITER) {
    const { success } = await env.RATE_LIMITER.limit({ key: `${input.siteId}:${consentKey}` });
    if (!success) return json({ error: "rate_limited" }, 429, { ...headers, "Retry-After": "60" });
  }

  const ipHeader = req.headers.get("CF-Connecting-IP");
  let ip: string | null = null;
  if (site.ip_mode === "truncated") ip = truncateIp(ipHeader);
  else if (site.ip_mode === "hashed" && ipHeader) {
    // Daily-rotating salt → cannot be linked across days, only used to spot abuse.
    const day = new Date().toISOString().slice(0, 10);
    ip = "h:" + (await hmacHex(env.CONSENT_PEPPER, `ip:${day}:${ipHeader}`)).slice(0, 16);
  }

  const receiptId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO consent_log (receipt_id, site_id, consent_key, created_at, client_ts, banner_version, config_version, policy_version, method, choices, services, gpc, ua_family, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      receiptId, input.siteId, consentKey, createdAt, input.timestamp, input.bannerVersion, input.configVersion, input.policyVersion,
      input.method, JSON.stringify(input.choices), JSON.stringify(input.services), input.gpc ? 1 : 0, uaFamily(req.headers.get("User-Agent")), ip,
    )
    .run();
  return json({ ok: true, receiptId, createdAt }, 201, headers);
}

async function handleConsentGet(req: Request, env: Env, consentId: string): Promise<Response> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  // TODO(dashboard): replace with Cloudflare Access / per-user admin auth.
  if (!env.ADMIN_TOKEN || !token || !(await safeEqual(token, env.ADMIN_TOKEN))) return json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
  if (!env.CONSENT_PEPPER) return json({ error: "server_misconfigured" }, 500);
  const siteId = new URL(req.url).searchParams.get("site") || "";
  if (!SITE_ID_RE.test(siteId) || !UUID_RE.test(consentId)) return json({ error: "invalid_request" }, 400);
  const key = await hmacHex(env.CONSENT_PEPPER, `${siteId}:${consentId}`);
  const { results } = await env.DB.prepare(
    `SELECT receipt_id, created_at, client_ts, banner_version, config_version, policy_version, method, choices, services, gpc, ua_family, ip
     FROM consent_log WHERE site_id = ? AND consent_key = ? ORDER BY created_at ASC, id ASC`,
  )
    .bind(siteId, key)
    .all<Record<string, unknown>>();
  if (!results.length) return json({ error: "not_found" }, 404);
  return json({
    siteId,
    consentId,
    records: results.map((r) => ({
      ...r,
      choices: JSON.parse(String(r.choices)),
      services: JSON.parse(String(r.services)),
      gpc: r.gpc === 1,
    })),
  });
}

async function handleBanner(req: Request, env: Env, version: string): Promise<Response> {
  if (!env.ASSETS) return json({ error: "not_found" }, 404);
  const url = new URL(req.url);
  const res = await env.ASSETS.fetch(new Request(new URL(`/v1/banner/${version}/gledach-cmp.js`, url.origin)));
  if (!res.ok) return json({ error: "not_found" }, 404);
  const immutable = version !== "latest";
  return new Response(res.body, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=300, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
}

async function preflight(req: Request, env: Env, url: URL): Promise<Response> {
  const origin = req.headers.get("Origin");
  // Preflight carries no body: allow only origins configured for the referenced site (config) or for any site (consent).
  const m = url.pathname.match(/^\/v1\/config\/([^/]+)$/);
  if (m) {
    const site = await getSite(env, decodeURIComponent(m[1]!));
    if (site && originAllowed(site, origin)) return new Response(null, { status: 204, headers: cors(origin) });
    return new Response(null, { status: 403 });
  }
  if (url.pathname === "/v1/consent" && origin) {
    const row = await env.DB.prepare("SELECT 1 AS ok FROM sites, json_each(sites.allowed_origins) WHERE json_each.value = ? LIMIT 1").bind(origin).first();
    if (row) return new Response(null, { status: 204, headers: cors(origin) });
  }
  return new Response(null, { status: 403 });
}

export async function purgeExpired(env: Env): Promise<number> {
  const res = await env.DB.prepare(
    `DELETE FROM consent_log WHERE id IN (
       SELECT c.id FROM consent_log c JOIN sites s ON s.id = c.site_id
       WHERE julianday('now') - julianday(c.created_at) > s.retention_days)`,
  ).run();
  return res.meta.changes ?? 0;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (req.method === "OPTIONS") return preflight(req, env, url);
      if (path === "/v1/health" && req.method === "GET") return json({ ok: true });
      const banner = path.match(BANNER_FILE_RE);
      if (banner && (req.method === "GET" || req.method === "HEAD")) return handleBanner(req, env, banner[1]!);
      const cfg = path.match(/^\/v1\/config\/([^/]+)$/);
      if (cfg && req.method === "GET") return handleConfig(req, env, decodeURIComponent(cfg[1]!));
      if (path === "/v1/consent" && req.method === "POST") return handleConsentPost(req, env);
      const lookup = path.match(/^\/v1\/consent\/([^/]+)$/);
      if (lookup && req.method === "GET") return handleConsentGet(req, env, decodeURIComponent(lookup[1]!));
      return json({ error: "not_found" }, 404);
    } catch {
      // Deliberately no details: errors could contain personal data.
      return json({ error: "internal_error" }, 500);
    }
  },
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(purgeExpired(env));
  },
} satisfies ExportedHandler<Env>;
