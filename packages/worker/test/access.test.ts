import { env } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { accessLayerOk, resetCertCache, verifyAccessJwt } from "../src/access";
import worker from "../src/index";

const TEAM = "https://gledach.cloudflareaccess.com";
const AUD = "aud-tag-123";
let keys: CryptoKeyPair;
let jwk: JsonWebKey;

const b64url = (b: Uint8Array | string) => btoa(typeof b === "string" ? b : String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sign(payload: Record<string, unknown>, kid = "k1", key = keys.privateKey): Promise<string> {
  const h = b64url(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
  const p = b64url(JSON.stringify(payload));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64url(sig)}`;
}
const now = () => Math.floor(Date.now() / 1000);
const good = () => ({ iss: TEAM, aud: [AUD], email: "admin@example.com", exp: now() + 300, iat: now() });

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  jwk = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
});
afterEach(() => {
  vi.restoreAllMocks();
  resetCertCache();
});
function stubCerts() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    expect(String(input instanceof Request ? input.url : input)).toBe(`${TEAM}/cdn-cgi/access/certs`);
    return Response.json({ keys: [{ ...jwk, kid: "k1" }] });
  });
}

describe("Cloudflare Access JWT (optional extra layer)", () => {
  it("accepts a valid token and caches the certs", async () => {
    const spy = stubCerts();
    await expect(verifyAccessJwt(await sign(good()), TEAM, AUD)).resolves.toMatchObject({ email: "admin@example.com" });
    await verifyAccessJwt(await sign(good()), TEAM, AUD);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["wrong audience", { aud: ["other"] }, "aud"],
    ["wrong issuer", { iss: "https://evil.cloudflareaccess.com" }, "iss"],
    ["expired", { exp: now() - 3600 }, "expired"],
    ["not yet valid", { nbf: now() + 3600 }, "nbf"],
  ])("rejects %s", async (_n, over, err) => {
    stubCerts();
    await expect(verifyAccessJwt(await sign({ ...good(), ...over }), TEAM, AUD)).rejects.toThrow(err);
  });
  it("rejects a forged signature and unknown kid", async () => {
    stubCerts();
    const other = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    await expect(verifyAccessJwt(await sign(good(), "k1", other.privateKey), TEAM, AUD)).rejects.toThrow("signature");
    await expect(verifyAccessJwt(await sign(good(), "k2"), TEAM, AUD)).rejects.toThrow("kid");
    const [h, p] = (await sign(good())).split(".");
    const none = `${b64url(JSON.stringify({ alg: "none", kid: "k1" }))}.${p}.`;
    await expect(verifyAccessJwt(none, TEAM, AUD)).rejects.toThrow("alg");
    expect(h).toBeTruthy();
  });
  it("is a no-op when not configured, and gates /admin + /api/auth when configured", async () => {
    expect(await accessLayerOk(new Request("https://x/admin/"), {})).toBe(true);
    stubCerts();
    const e = { ...env, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
    expect((await worker.fetch(new Request("https://cmp.test/api/auth/get-session"), e)).status).toBe(403);
    expect((await worker.fetch(new Request("https://cmp.test/admin/api/me"), e)).status).toBe(403);
    const ok = await worker.fetch(new Request("https://cmp.test/admin/api/me", { headers: { "Cf-Access-Jwt-Assertion": await sign(good()) } }), e);
    expect(ok.status).toBe(401); // passed Access, still needs a Better Auth session
    // Public banner endpoints are never behind Access.
    expect((await worker.fetch(new Request("https://cmp.test/v1/health"), e)).status).toBe(200);
  });
});
