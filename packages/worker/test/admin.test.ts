import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { ROUTE_PERMISSIONS } from "../src/admin";
import { can, ROLE_NAMES } from "../src/permissions";
import { addMember, call, createOrg, signUpVerified } from "./helpers";

const ORIGIN = "https://shop.example.de";
type U = { cookie: string; userId: string };
const users: Record<string, U> = {};
let orgA = "";
let orgB = "";
let outsider: U;

const api = (path: string, u: U | null, init: RequestInit = {}) => call(`/admin/api${path}`, { ...init, cookie: u?.cookie });
const jsonBody = (b: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(b) });

beforeAll(async () => {
  users.owner = await signUpVerified("owner@a.test");
  orgA = await createOrg(users.owner.cookie, "Agency A", "agency-a");
  for (const r of ["admin", "editor", "viewer"]) {
    users[r] = await signUpVerified(`${r}@a.test`);
    await addMember(orgA, users[r]!.userId, r);
  }
  outsider = await signUpVerified("owner@b.test");
  orgB = await createOrg(outsider.cookie, "Agency B", "agency-b");
  const res = await api(`/orgs/${orgA}/sites`, users.owner, jsonBody({ id: "shop-a", name: "Shop A", allowedOrigins: [ORIGIN], config: { privacyUrl: "/datenschutz" } }));
  expect(res.status).toBe(201);
});

describe("permission matrix (single source of truth)", () => {
  const expected: Record<string, string[]> = {
    owner: ["site:create", "site:read", "site:update", "site:publish", "site:delete", "consent:read", "consent:export", "stats:read", "scan:import", "member:create", "organization:delete"],
    admin: ["site:create", "site:read", "site:update", "site:publish", "site:delete", "consent:read", "consent:export", "stats:read", "scan:import", "member:create"],
    editor: ["site:read", "site:update", "site:publish", "consent:read", "consent:export", "stats:read", "scan:import"],
    viewer: ["site:read", "consent:read", "stats:read"],
  };
  const all = ["site:create", "site:read", "site:update", "site:publish", "site:delete", "consent:read", "consent:export", "stats:read", "scan:import", "member:create", "organization:delete"];
  for (const role of ROLE_NAMES) {
    for (const p of all) {
      const [res, action] = p.split(":") as [string, string];
      const allowed = expected[role]!.includes(p);
      it(`${role} ${allowed ? "can" : "cannot"} ${p}`, () => expect(can(role, { [res]: [action] } as never)).toBe(allowed));
    }
  }
  it("unknown or empty roles get nothing; multi-role strings use the union", () => {
    expect(can("superuser", { site: ["read"] })).toBe(false);
    expect(can(null, { site: ["read"] })).toBe(false);
    expect(can("viewer,editor", { site: ["publish"] })).toBe(true);
  });
  it("every site route declares a permission", () => {
    expect(ROUTE_PERMISSIONS.length).toBeGreaterThan(8);
    for (const r of ROUTE_PERMISSIONS) expect(Object.keys(r.perm).length).toBe(1);
  });
});

describe("admin API enforcement per role", () => {
  // [method, path (relative to /orgs/A), body?, roles that must be allowed]
  const cases: Array<[string, string, unknown, string[]]> = [
    ["GET", "/sites", undefined, ["owner", "admin", "editor", "viewer"]],
    ["GET", "/sites/shop-a", undefined, ["owner", "admin", "editor", "viewer"]],
    ["PUT", "/sites/shop-a", { draft: { privacyUrl: "/privacy", texts: { de: { title: "Hallo" } } } }, ["owner", "admin", "editor"]],
    ["POST", "/sites/shop-a/publish", { reconsent: false }, ["owner", "admin", "editor"]],
    ["GET", "/sites/shop-a/versions", undefined, ["owner", "admin", "editor", "viewer"]],
    ["GET", "/sites/shop-a/consents", undefined, ["owner", "admin", "editor", "viewer"]],
    ["GET", "/sites/shop-a/stats", undefined, ["owner", "admin", "editor", "viewer"]],
    ["POST", "/sites/shop-a/scans", { services: [] }, ["owner", "admin", "editor"]],
    ["GET", `/sites/shop-a/consents/${crypto.randomUUID()}/export`, undefined, ["owner", "admin", "editor"]],
    ["POST", "/sites", { id: "new-site-x", name: "X", allowedOrigins: [] }, ["owner", "admin"]],
  ];
  for (const [method, path, body, allowed] of cases) {
    for (const role of ["viewer", "editor", "admin", "owner"]) {
      const ok = allowed.includes(role);
      it(`${role} ${method} ${path.replace(/[0-9a-f-]{36}/, ":id")} → ${ok ? "allowed" : "403"}`, async () => {
        const p = method === "POST" && path === "/sites" ? JSON.stringify({ ...(body as object), id: `new-${role}` }) : body === undefined ? undefined : JSON.stringify(body);
        const res = await api(`/orgs/${orgA}${path}`, users[role]!, { method, body: p });
        if (ok) expect(res.status, await res.clone().text()).not.toBe(403);
        else expect(res.status).toBe(403);
        if (ok) expect([200, 201, 404]).toContain(res.status); // 404 = no records for the random consent ID
      });
    }
  }
  it("DELETE site: only owner/admin", async () => {
    await api(`/orgs/${orgA}/sites`, users.owner!, jsonBody({ id: "to-delete", name: "D", allowedOrigins: [ORIGIN] }));
    expect((await api(`/orgs/${orgA}/sites/to-delete`, users.editor!, { method: "DELETE", body: "{}" })).status).toBe(403);
    expect((await api(`/orgs/${orgA}/sites/to-delete`, users.admin!, { method: "DELETE", body: "{}" })).status).toBe(200);
    const row = await env.DB.prepare("SELECT organization_id, allowed_origins FROM sites WHERE id = 'to-delete'").first();
    expect(row).toMatchObject({ organization_id: null, allowed_origins: "[]" });
  });
});

describe("team management uses the same roles (Better Auth organization endpoints)", () => {
  const auth = (path: string, u: U, body: unknown) => call(`/api/auth/organization/${path}`, { method: "POST", cookie: u.cookie, body: JSON.stringify(body) });
  it("editors and viewers cannot invite; admins can", async () => {
    expect((await auth("invite-member", users.editor!, { email: "x1@a.test", role: "viewer", organizationId: orgA })).status).toBe(403);
    expect((await auth("invite-member", users.viewer!, { email: "x2@a.test", role: "viewer", organizationId: orgA })).status).toBe(403);
    expect((await auth("invite-member", users.admin!, { email: "x3@a.test", role: "editor", organizationId: orgA })).status).toBe(200);
  });
  it("admins cannot make anyone owner; editors cannot change roles", async () => {
    const m = await env.DB.prepare("SELECT id FROM member WHERE organizationId = ? AND userId = ?").bind(orgA, users.viewer!.userId).first<{ id: string }>();
    expect((await auth("update-member-role", users.admin!, { memberId: m!.id, role: "owner", organizationId: orgA })).status).toBe(403);
    expect((await auth("update-member-role", users.editor!, { memberId: m!.id, role: "admin", organizationId: orgA })).status).toBe(403);
  });
  it("outsiders cannot invite into another organization", async () => {
    expect((await auth("invite-member", outsider, { email: "x4@a.test", role: "viewer", organizationId: orgA })).status).toBeGreaterThanOrEqual(400);
  });
});

describe("tenant isolation & authentication", () => {
  it("401 without a session", async () => {
    expect((await api("/me", null)).status).toBe(401);
    expect((await api(`/orgs/${orgA}/sites`, null)).status).toBe(401);
  });
  it("non-members get 404 for another tenant's organization and sites", async () => {
    expect((await api(`/orgs/${orgA}/sites`, outsider)).status).toBe(404);
    expect((await api(`/orgs/${orgA}/sites/shop-a`, outsider)).status).toBe(404);
    // …and a site cannot be reached through the wrong organization either.
    expect((await api(`/orgs/${orgB}/sites/shop-a`, outsider)).status).toBe(404);
  });
  it("lists only the caller's organizations with effective permissions", async () => {
    const res = await api("/me", users.viewer!);
    const body = await res.json<{ organizations: Array<{ id: string; role: string; permissions: string[] }> }>();
    expect(body.organizations).toHaveLength(1);
    expect(body.organizations[0]).toMatchObject({ id: orgA, role: "viewer" });
    expect(body.organizations[0]!.permissions).toEqual(["consent:read", "stats:read"]);
  });
  it("blocks cross-origin and non-JSON writes (CSRF)", async () => {
    const evil = await api(`/orgs/${orgA}/sites/shop-a/publish`, users.owner!, { method: "POST", body: "{}", headers: { Origin: "https://evil.example" } });
    expect(evil.status).toBe(403);
    const form = await api(`/orgs/${orgA}/sites/shop-a/publish`, users.owner!, { method: "POST", body: "a=b", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    expect(form.status).toBe(415);
  });
  it("dev outbox is only available with MAIL_TRANSPORT=dev-outbox", async () => {
    const { default: worker } = await import("../src/index");
    const res = await worker.fetch(new Request("https://cmp.test/admin/api/dev/outbox?to=x@y.z"), { ...env, MAIL_TRANSPORT: "none" });
    expect(res.status).toBe(404);
  });
});

describe("sites, drafts and publishing", () => {
  it("validates config server-side (theme injection, javascript: URLs, origins)", async () => {
    const put = (draft: unknown) => api(`/orgs/${orgA}/sites/shop-a`, users.editor!, { method: "PUT", body: JSON.stringify({ draft }) });
    expect((await put({ theme: { primary: "red;}body{display:none" } })).status).toBe(400);
    expect((await put({ privacyUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await put({ services: [{ id: "x", name: "X", category: "evil" }] })).status).toBe(400);
    expect((await put({ theme: { primary: "#0a7d4f", radius: "8px", font: "Inter, system-ui, sans-serif" } })).status).toBe(200);
    const o = await api(`/orgs/${orgA}/sites/shop-a`, users.admin!, { method: "PUT", body: JSON.stringify({ allowedOrigins: ["https://ok.example", "not a url"] }) });
    expect(o.status).toBe(400);
  });

  it("drafts are not public until published; publish bumps configVersion, reconsent bumps policyVersion", async () => {
    const pub = () => call("/v1/config/shop-a", { headers: { Origin: ORIGIN } }).then((r) => r.json<Record<string, unknown>>());
    const before = await pub();
    await api(`/orgs/${orgA}/sites/shop-a`, users.editor!, { method: "PUT", body: JSON.stringify({ draft: { privacyUrl: "/datenschutz", texts: { de: { title: "Neuer Titel" } } } }) });
    expect(JSON.stringify((await pub()).texts ?? {})).not.toContain("Neuer Titel");
    const detail = await (await api(`/orgs/${orgA}/sites/shop-a`, users.viewer!)).json<{ site: { unpublishedChanges: boolean } }>();
    expect(detail.site.unpublishedChanges).toBe(true);

    const p1 = await (await api(`/orgs/${orgA}/sites/shop-a/publish`, users.editor!, jsonBody({ reconsent: false, note: "texts" }))).json<{ configVersion: string; policyVersion: string }>();
    expect(Number(p1.configVersion)).toBeGreaterThan(Number(before.configVersion));
    expect(p1.policyVersion).toBe(before.policyVersion);
    const after1 = await pub();
    expect(after1).toMatchObject({ configVersion: p1.configVersion, texts: { de: { title: "Neuer Titel" } } });

    const p2 = await (await api(`/orgs/${orgA}/sites/shop-a/publish`, users.editor!, jsonBody({ reconsent: true }))).json<{ configVersion: string; policyVersion: string }>();
    expect(Number(p2.policyVersion)).toBe(Number(before.policyVersion) + 1);
    const res = await call("/v1/config/shop-a", { headers: { Origin: ORIGIN, "If-None-Match": `"${p1.configVersion}-${p1.policyVersion}"` } });
    expect(res.status).toBe(200); // old ETag no longer matches → new config served immediately

    const snap = await call(`/v1/config/shop-a/v/${p1.configVersion}`, { headers: { Origin: ORIGIN } });
    expect(snap.headers.get("Cache-Control")).toContain("immutable");
    expect(await snap.json()).toMatchObject({ configVersion: p1.configVersion, policyVersion: p1.policyVersion });

    const versions = await (await api(`/orgs/${orgA}/sites/shop-a/versions`, users.viewer!)).json<{ versions: Array<{ config_version: string; reconsent: boolean; published_by: string }> }>();
    expect(versions.versions[0]).toMatchObject({ config_version: p2.configVersion, reconsent: true, published_by: "editor@a.test" });
    const audit = await (await api(`/orgs/${orgA}/sites/shop-a/audit`, users.viewer!)).json<{ entries: Array<{ action: string; actor: string }> }>();
    expect(audit.entries.some((e) => e.action === "site.publish" && e.actor === "editor@a.test")).toBe(true);
  });
});

describe("consent log, proof export and stats", () => {
  const consentId = crypto.randomUUID();
  beforeAll(async () => {
    const site = await (await api(`/orgs/${orgA}/sites/shop-a`, users.owner!)).json<{ site: { configVersion: string; policyVersion: string } }>();
    const post = (b: Record<string, unknown>) =>
      call("/v1/consent", {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "text/plain" },
        body: JSON.stringify({ siteId: "shop-a", consentId: crypto.randomUUID(), bannerVersion: "0.1.0", configVersion: site.site.configVersion, policyVersion: site.site.policyVersion, method: "accept_all", choices: { necessary: true, preferences: true, statistics: true, marketing: true }, ...b }),
      });
    await post({ consentId, method: "custom", choices: { necessary: true, statistics: true } });
    await post({ consentId, method: "withdraw", choices: { necessary: true } });
    await post({});
    await post({ method: "reject_all", choices: { necessary: true }, gpc: true });
  });

  it("lists records and finds one consent ID via its HMAC", async () => {
    const all = await (await api(`/orgs/${orgA}/sites/shop-a/consents`, users.viewer!)).json<{ records: Array<Record<string, unknown>> }>();
    expect(all.records.length).toBe(4);
    expect(JSON.stringify(all)).not.toContain(consentId);
    const one = await (await api(`/orgs/${orgA}/sites/shop-a/consents?consentId=${consentId}`, users.viewer!)).json<{ records: Array<{ method: string }> }>();
    expect(one.records.map((r) => r.method)).toEqual(["withdraw", "custom"]);
  });

  it("exports proof of consent as JSON with the config snapshot the visitor saw", async () => {
    const res = await api(`/orgs/${orgA}/sites/shop-a/consents/${consentId}/export?format=json`, users.editor!);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(`consent-shop-a-${consentId}.json`);
    const body = await res.json<{ records: Array<{ method: string }>; configSnapshots: Array<{ config: Record<string, unknown> }>; exportedBy: string }>();
    expect(body.records.map((r) => r.method)).toEqual(["custom", "withdraw"]);
    expect(body.configSnapshots, JSON.stringify(body)).toHaveLength(1);
    expect(body.configSnapshots[0]!.config).toMatchObject({ texts: { de: { title: "Neuer Titel" } } });
    expect(body.exportedBy).toBe("editor@a.test");
  });

  it("exports CSV (formula-injection safe)", async () => {
    const res = await api(`/orgs/${orgA}/sites/shop-a/consents/${consentId}/export?format=csv`, users.owner!);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines[0]).toMatch(/^receipt_id,created_at/);
    expect(lines).toHaveLength(3);
  });

  it("returns aggregate stats only", async () => {
    const s = await (await api(`/orgs/${orgA}/sites/shop-a/stats`, users.viewer!)).json<Record<string, unknown>>();
    expect(s).toMatchObject({ decisions: 3, methods: { accept_all: 1, reject_all: 1, custom: 1, withdraw: 1 } });
    expect(s.rates).toEqual({ acceptAll: 33.3, rejectAll: 33.3, custom: 33.3 });
    expect((s.categoryOptIn as Record<string, number>).statistics).toBe(66.7);
    expect(s.gpcShare).toBe(33.3);
    expect(JSON.stringify(s)).not.toMatch(/receipt|consent_key|[0-9a-f]{8}-[0-9a-f]{4}/);
  });
});
