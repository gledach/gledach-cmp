import { createScheduledController, createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker, { type Env } from "../src/index";

const ORIGIN = "https://www.example.de";
const SITE = "test-site";
const base = "https://cmp.gledach.test";

async function call(req: Request, e: Env = env): Promise<Response> {
  return worker.fetch(req, e);
}
const consentBody = (over: Record<string, unknown> = {}) => ({
  siteId: SITE, consentId: crypto.randomUUID(), timestamp: new Date().toISOString(), bannerVersion: "0.1.0",
  configVersion: "3", policyVersion: "2", method: "accept_all",
  choices: { necessary: true, preferences: true, statistics: true, marketing: true }, services: {}, gpc: false, ...over,
});
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${base}/v1/consent`, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { Origin: ORIGIN, "Content-Type": "text/plain;charset=UTF-8", "CF-Connecting-IP": "203.0.113.77", "User-Agent": "Mozilla/5.0 Chrome/130.0 Safari/537.36", ...headers },
  });

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sites (id, name, allowed_origins, config_json, config_version, policy_version, ip_mode) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(
      SITE, "Test", JSON.stringify([ORIGIN]), JSON.stringify({ privacyUrl: "/datenschutz", services: [{ id: "yt", name: "YouTube", category: "marketing" }] }), "3", "2", "none",
    ),
    env.DB.prepare("INSERT INTO sites (id, name, allowed_origins, config_json, config_version, policy_version, ip_mode) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(
      "trunc-site", "Trunc", JSON.stringify([ORIGIN]), "{}", "1", "1", "truncated",
    ),
  ]);
});

describe("GET /v1/config/:siteId", () => {
  it("returns versioned config with ETag, cache headers and CORS for allowed origins", async () => {
    const res = await call(new Request(`${base}/v1/config/${SITE}`, { headers: { Origin: ORIGIN } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(res.headers.get("ETag")).toBe('"3-2"');
    expect(res.headers.get("Cache-Control")).toContain("public");
    const body = await res.json<Record<string, unknown>>();
    expect(body).toMatchObject({ siteId: SITE, configVersion: "3", policyVersion: "2", privacyUrl: "/datenschutz" });
  });
  it("answers 304 for a matching If-None-Match", async () => {
    const res = await call(new Request(`${base}/v1/config/${SITE}`, { headers: { "If-None-Match": '"3-2"' } }));
    expect(res.status).toBe(304);
  });
  it("rejects foreign origins and unknown sites", async () => {
    expect((await call(new Request(`${base}/v1/config/${SITE}`, { headers: { Origin: "https://evil.example" } }))).status).toBe(403);
    expect((await call(new Request(`${base}/v1/config/nope-site`))).status).toBe(404);
  });
});

describe("POST /v1/consent", () => {
  it("stores a pseudonymised record without IP or full UA", async () => {
    const body = consentBody();
    const res = await call(post(body));
    expect(res.status).toBe(201);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const { receiptId } = await res.json<{ receiptId: string }>();
    const row = await env.DB.prepare("SELECT * FROM consent_log WHERE receipt_id = ?").bind(receiptId).first<Record<string, unknown>>();
    expect(row).toMatchObject({ site_id: SITE, policy_version: "2", config_version: "3", banner_version: "0.1.0", method: "accept_all", gpc: 0, ua_family: "chrome", ip: null });
    expect(row!.consent_key).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(body.consentId as string);
    expect(JSON.stringify(row)).not.toContain("203.0.113");
  });
  it("stores only a /24 when the site opted into truncated IPs", async () => {
    const res = await call(post(consentBody({ siteId: "trunc-site", configVersion: "1", policyVersion: "1" })));
    const { receiptId } = await res.json<{ receiptId: string }>();
    const row = await env.DB.prepare("SELECT ip FROM consent_log WHERE receipt_id = ?").bind(receiptId).first<{ ip: string }>();
    expect(row!.ip).toBe("203.0.113.0/24");
  });
  it("records the GPC flag", async () => {
    const res = await call(post(consentBody({ gpc: true, choices: { necessary: true, marketing: false } })));
    const { receiptId } = await res.json<{ receiptId: string }>();
    const row = await env.DB.prepare("SELECT gpc FROM consent_log WHERE receipt_id = ?").bind(receiptId).first<{ gpc: number }>();
    expect(row!.gpc).toBe(1);
  });
  it("rejects disallowed or missing origins", async () => {
    expect((await call(post(consentBody(), { Origin: "https://evil.example" }))).status).toBe(403);
    const req = post(consentBody());
    const noOrigin = new Request(req, { headers: { "Content-Type": "text/plain" } });
    expect((await call(noOrigin)).status).toBe(403);
  });
  it("validates input", async () => {
    expect((await call(post("{nope"))).status).toBe(400);
    expect((await call(post(consentBody({ consentId: "123" })))).status).toBe(400);
    expect((await call(post(consentBody({ choices: { necessary: false } })))).status).toBe(400);
    expect((await call(post(consentBody({ siteId: "unknown-site" })))).status).toBe(404);
  });
  it("rejects oversized bodies", async () => {
    const res = await call(post(consentBody({ padding: "x".repeat(5000) })));
    expect(res.status).toBe(413);
  });
  it("fails closed without CONSENT_PEPPER", async () => {
    expect((await call(post(consentBody()), { ...env, CONSENT_PEPPER: undefined })).status).toBe(500);
  });
  it("answers CORS preflight only for configured origins", async () => {
    const ok = await call(new Request(`${base}/v1/consent`, { method: "OPTIONS", headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const bad = await call(new Request(`${base}/v1/consent`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } }));
    expect(bad.status).toBe(403);
  });
});

describe("GET /v1/consent/:consentId (proof lookup)", () => {
  it("requires the admin token", async () => {
    const id = crypto.randomUUID();
    expect((await call(new Request(`${base}/v1/consent/${id}?site=${SITE}`))).status).toBe(401);
    expect((await call(new Request(`${base}/v1/consent/${id}?site=${SITE}`, { headers: { Authorization: "Bearer wrong" } }))).status).toBe(401);
  });
  it("returns the full history for a consent ID, oldest first", async () => {
    const consentId = crypto.randomUUID();
    await call(post(consentBody({ consentId })));
    await call(post(consentBody({ consentId, method: "withdraw", choices: { necessary: true } })));
    const res = await call(new Request(`${base}/v1/consent/${consentId}?site=${SITE}`, { headers: { Authorization: "Bearer test-admin-token" } }));
    expect(res.status).toBe(200);
    const body = await res.json<{ records: Array<{ method: string; choices: Record<string, boolean> }> }>();
    expect(body.records.map((r) => r.method)).toEqual(["accept_all", "withdraw"]);
    expect(body.records[1]!.choices.statistics).toBe(false);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
  it("404s for unknown IDs", async () => {
    const res = await call(new Request(`${base}/v1/consent/${crypto.randomUUID()}?site=${SITE}`, { headers: { Authorization: "Bearer test-admin-token" } }));
    expect(res.status).toBe(404);
  });
});

describe("banner delivery", () => {
  const assets = { fetch: async (r: Request) => (new URL(r.url).pathname === "/v1/banner/0.1.0/gledach-cmp.js" ? new Response("/*banner*/") : new Response("nf", { status: 404 })) } as unknown as Fetcher;
  it("serves versioned banner with immutable caching", async () => {
    const res = await call(new Request(`${base}/v1/banner/0.1.0/gledach-cmp.js`), { ...env, ASSETS: assets });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("Content-Type")).toContain("javascript");
    expect(await res.text()).toBe("/*banner*/");
  });
  it("404s for unknown versions and paths", async () => {
    expect((await call(new Request(`${base}/v1/banner/9.9.9/gledach-cmp.js`), { ...env, ASSETS: assets })).status).toBe(404);
    expect((await call(new Request(`${base}/v1/banner/../secret`), { ...env, ASSETS: assets })).status).toBe(404);
  });
});

describe("retention purge (cron)", () => {
  it("deletes records older than the site's retention period", async () => {
    await env.DB.prepare(
      "INSERT INTO consent_log (receipt_id, site_id, consent_key, created_at, banner_version, config_version, policy_version, method, choices) VALUES (?, ?, ?, ?, '0', '1', '1', 'reject_all', '{}')",
    ).bind(crypto.randomUUID(), SITE, "old", "2020-01-01T00:00:00.000Z").run();
    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController(), env, ctx);
    await waitOnExecutionContext(ctx);
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM consent_log WHERE consent_key = 'old'").first<{ n: number }>();
    expect(row!.n).toBe(0);
  });
});
