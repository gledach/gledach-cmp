import { env } from "cloudflare:test";
import worker from "../src/index";

export const BASE = "https://cmp.test"; // = BETTER_AUTH_URL in vitest.config.ts
let ipCounter = 10;
export const freshIp = () => `198.51.100.${ipCounter++ % 250}`;

export async function call(path: string, init: RequestInit & { cookie?: string; ip?: string } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("Cookie", init.cookie);
  if (!headers.has("CF-Connecting-IP")) headers.set("CF-Connecting-IP", init.ip ?? freshIp());
  if (init.method && init.method !== "GET") {
    if (!headers.has("Origin")) headers.set("Origin", BASE);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  }
  return worker.fetch(new Request(BASE + path, { ...init, headers }), env);
}

export function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .filter((c) => !c.endsWith("="))
    .join("; ");
}

export const PASSWORD = "correct-horse-battery-9";

/** Sign up, follow the (stubbed) verification mail, return a session cookie. */
export async function signUpVerified(email: string, name = "Test"): Promise<{ cookie: string; userId: string }> {
  const r = await call("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify({ email, password: PASSWORD, name }) });
  if (r.status !== 200) throw new Error(`sign-up ${r.status} ${await r.text()}`);
  const mail = await env.DB.prepare("SELECT url FROM dev_outbox WHERE recipient = ? AND kind = 'verify-email' ORDER BY id DESC LIMIT 1").bind(email).first<{ url: string }>();
  if (!mail) throw new Error("no verification mail");
  const u = new URL(mail.url);
  const v = await call(u.pathname + u.search, { redirect: "manual" });
  if (v.status >= 400) throw new Error(`verify ${v.status}`);
  const cookie = cookiesFrom(v);
  const s = await call("/api/auth/get-session", { cookie });
  const session = await s.json<{ user: { id: string } } | null>();
  if (!session) throw new Error("no session after verification");
  return { cookie, userId: session.user.id };
}

export async function signIn(email: string): Promise<Response> {
  return call("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email, password: PASSWORD }) });
}

export async function createOrg(cookie: string, name: string, slug: string): Promise<string> {
  const r = await call("/api/auth/organization/create", { method: "POST", cookie, body: JSON.stringify({ name, slug }) });
  if (r.status !== 200) throw new Error(`org ${r.status} ${await r.text()}`);
  return (await r.json<{ id: string }>()).id;
}

export async function addMember(orgId: string, userId: string, role: string): Promise<void> {
  await env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), orgId, userId, role, new Date().toISOString()).run();
}
