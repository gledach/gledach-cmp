import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, cookiesFrom, createOrg, PASSWORD, signIn, signUpVerified } from "./helpers";

describe("Better Auth: e-mail + password", () => {
  it("requires e-mail verification before a session is issued", async () => {
    const email = "unverified@example.test";
    const up = await call("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify({ email, password: PASSWORD, name: "U" }) });
    expect(up.status).toBe(200);
    expect(cookiesFrom(up)).not.toContain("session_token");
    const r = await signIn(email);
    expect(r.status).toBe(403);
    const mail = await env.DB.prepare("SELECT kind, url FROM dev_outbox WHERE recipient = ?").bind(email).first<{ kind: string; url: string }>();
    expect(mail?.kind).toBe("verify-email");
    expect(mail?.url).toContain("/api/auth/verify-email?token=");
  });

  it("rejects short passwords", async () => {
    const r = await call("/api/auth/sign-up/email", { method: "POST", body: JSON.stringify({ email: "short@example.test", password: "short", name: "S" }) });
    expect(r.status).toBe(400);
  });

  it("issues HttpOnly, SameSite=Lax, Secure session cookies after verification", async () => {
    await signUpVerified("cookie@example.test");
    const r = await signIn("cookie@example.test");
    expect(r.status).toBe(200);
    const raw = r.headers.getSetCookie().find((c) => c.includes("session_token"))!;
    expect(raw).toMatch(/^__Secure-gledach\.session_token=/);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
    expect(raw).toMatch(/Secure/i);
  });

  it("rate-limits sign-in attempts per IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await call("/api/auth/sign-in/email", { method: "POST", ip: "192.0.2.200", body: JSON.stringify({ email: "nobody@example.test", password: "wrong-password-123" }) });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(-1)[0]).toBe(429);
  });

  it("rejects cross-site auth POSTs (CSRF)", async () => {
    const r = await call("/api/auth/sign-in/email", { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ email: "cookie@example.test", password: PASSWORD }) });
    expect(r.status).toBe(403);
  });

  it("fails closed without BETTER_AUTH_SECRET", async () => {
    const { default: worker } = await import("../src/index");
    const r = await worker.fetch(new Request("https://cmp.test/api/auth/get-session"), { ...env, BETTER_AUTH_SECRET: undefined });
    expect(r.status).toBe(500);
  });
});

describe("Better Auth: TOTP 2FA (optional)", () => {
  it("enables TOTP and then requires a code at sign-in", async () => {
    const email = "twofa@example.test";
    const { cookie } = await signUpVerified(email);
    const en = await call("/api/auth/two-factor/enable", { method: "POST", cookie, body: JSON.stringify({ password: PASSWORD }) });
    expect(en.status).toBe(200);
    const { totpURI } = await en.json<{ totpURI: string }>();
    expect(totpURI).toMatch(/^otpauth:\/\/totp\/gledach%20CMP/);
    const secret = new URL(totpURI).searchParams.get("secret")!;
    const code = await totp(secret);
    const ver = await call("/api/auth/two-factor/verify-totp", { method: "POST", cookie: [cookie, cookiesFrom(en)].filter(Boolean).join("; "), body: JSON.stringify({ code }) });
    expect(ver.status).toBe(200);
    const si = await signIn(email);
    expect(si.status).toBe(200);
    expect(await si.json()).toMatchObject({ twoFactorRedirect: true });
    expect(cookiesFrom(si)).not.toMatch(/session_token=/);
    const fin = await call("/api/auth/two-factor/verify-totp", { method: "POST", cookie: cookiesFrom(si), body: JSON.stringify({ code: await totp(secret) }) });
    expect(fin.status).toBe(200);
    expect(cookiesFrom(fin)).toMatch(/session_token=/);
  });
});

describe("organizations", () => {
  it("creator becomes owner; custom roles are accepted for invitations", async () => {
    const { cookie } = await signUpVerified("orgowner@example.test");
    const orgId = await createOrg(cookie, "Org A", "org-a-auth");
    const row = await env.DB.prepare("SELECT role FROM member WHERE organizationId = ?").bind(orgId).first<{ role: string }>();
    expect(row?.role).toBe("owner");
    const inv = await call("/api/auth/organization/invite-member", { method: "POST", cookie, body: JSON.stringify({ email: "invitee@example.test", role: "editor", organizationId: orgId }) });
    expect(inv.status).toBe(200);
    const mail = await env.DB.prepare("SELECT kind, url FROM dev_outbox WHERE recipient = 'invitee@example.test'").first<{ kind: string; url: string }>();
    expect(mail).toMatchObject({ kind: "invitation" });
    expect(mail!.url).toContain("/admin/#/invite/");
  });
});

// RFC 6238 TOTP (SHA-1, 30 s, 6 digits) for the test.
async function totp(base32: string): Promise<string> {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const counter = Math.floor(Date.now() / 30000);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(4, counter);
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}
