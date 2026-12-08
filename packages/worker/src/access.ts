/**
 * OPTIONAL extra layer: Cloudflare Access in front of /admin/* and /api/auth/*.
 *
 * Primary authentication is Better Auth (src/auth-config.ts). If ACCESS_TEAM_DOMAIN and ACCESS_AUD are set,
 * every dashboard/auth request must ALSO carry a valid Access JWT (`Cf-Access-Jwt-Assertion`, RS256),
 * verified against `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` with `iss` = team domain, `aud` contains
 * ACCESS_AUD, and `exp`/`nbf` checked. Useful while the dashboard is only for gledach staff; turn it off
 * when clients log in. Docs: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 */
export interface AccessEnv {
  ACCESS_TEAM_DOMAIN?: string; // e.g. https://gledach.cloudflareaccess.com
  ACCESS_AUD?: string; // Application Audience (AUD) tag
}

type Jwk = JsonWebKey & { kid?: string };
const CLOCK_SKEW_S = 60;
const CERT_TTL_MS = 10 * 60_000;
let certCache: { url: string; at: number; keys: Jwk[] } | null = null;

export function resetCertCache(): void {
  certCache = null;
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const decodeJson = (s: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(b64urlDecode(s))) as Record<string, unknown>;

async function getKeys(teamDomain: string, force = false): Promise<Jwk[]> {
  const url = `${teamDomain.replace(/\/$/, "")}/cdn-cgi/access/certs`;
  if (!force && certCache && certCache.url === url && Date.now() - certCache.at < CERT_TTL_MS) return certCache.keys;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  certCache = { url, at: Date.now(), keys };
  return keys;
}

export async function verifyAccessJwt(token: string, teamDomain: string, aud: string, now = Date.now()): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const [h, p, s] = parts as [string, string, string];
  const header = decodeJson(h);
  if (header.alg !== "RS256") throw new Error("alg");
  let keys = await getKeys(teamDomain);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getKeys(teamDomain, true); // key rotation
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error("kid");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("signature");
  const payload = decodeJson(p);
  const t = Math.floor(now / 1000);
  if (typeof payload.exp !== "number" || payload.exp + CLOCK_SKEW_S < t) throw new Error("expired");
  if (typeof payload.nbf === "number" && payload.nbf - CLOCK_SKEW_S > t) throw new Error("nbf");
  if (payload.iss !== teamDomain.replace(/\/$/, "")) throw new Error("iss");
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) throw new Error("aud");
  return payload;
}

/** True when Access is not configured, or the request carries a valid Access JWT. Never throws. */
export async function accessLayerOk(req: Request, env: AccessEnv): Promise<boolean> {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return true;
  const jwt = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return false;
  try {
    await verifyAccessJwt(jwt, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
    return true;
  } catch {
    return false;
  }
}
