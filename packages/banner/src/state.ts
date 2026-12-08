import { ALL_CATEGORIES, type CategoryId, type Choices, type CmpConfig, type ConsentMethod, type ConsentRecord } from "./types";

export const COOKIE_NAME = "gledach_consent";
export const DAY_MS = 86_400_000;

export function uuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function emptyChoices(): Choices {
  return { necessary: true, preferences: false, statistics: false, marketing: false };
}

export function allChoices(cfg: CmpConfig, value: boolean, gpc: boolean): Choices {
  const out = emptyChoices();
  for (const cat of usedCategories(cfg)) out[cat] = value && !(gpc && gpcDenied(cfg, cat));
  out.necessary = true;
  return out;
}

export function usedCategories(cfg: CmpConfig): CategoryId[] {
  const list = cfg.categories && cfg.categories.length ? cfg.categories : ALL_CATEGORIES;
  return ALL_CATEGORIES.filter((c) => c !== "necessary" && list.includes(c));
}

export function gpcDenied(cfg: CmpConfig, cat: CategoryId): boolean {
  return (cfg.gpcCategories ?? ["marketing"]).includes(cat);
}

export function gpcEnabled(): boolean {
  return typeof navigator !== "undefined" && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

export function readRecord(): ConsentRecord | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]*)`));
  if (!m) return null;
  try {
    const r = JSON.parse(decodeURIComponent(m[1]!)) as ConsentRecord;
    if (r && r.v === 1 && typeof r.id === "string" && r.c && typeof r.ts === "string") {
      r.c.necessary = true;
      r.s = r.s || {};
      return r;
    }
  } catch {
    /* corrupted cookie → treat as no consent */
  }
  return null;
}

export function writeRecord(r: ConsentRecord, cfg: CmpConfig): void {
  const days = cfg.expiryDays ?? 365;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  const domain = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : "";
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(JSON.stringify(r))}; Max-Age=${Math.round(days * 86400)}; Path=/; SameSite=Lax${domain}${secure}`;
}

export function clearRecord(cfg: CmpConfig): void {
  const domain = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : "";
  document.cookie = `${COOKIE_NAME}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/${domain}`;
}

/**
 * Is a stored record still valid for this config?
 * Re-ask when: policy version changed, consent expired, or a full rejection is older than rejectReaskDays.
 */
export function isValid(r: ConsentRecord | null, cfg: CmpConfig, now = Date.now()): r is ConsentRecord {
  if (!r) return false;
  if (r.pv !== cfg.policyVersion) return false;
  const age = now - Date.parse(r.ts);
  if (!(age >= 0)) return false;
  if (age > (cfg.expiryDays ?? 365) * DAY_MS) return false;
  const rejectedAll = usedCategories(cfg).every((c) => !r.c[c]);
  if (rejectedAll && age > (cfg.rejectReaskDays ?? 180) * DAY_MS) return false;
  return true;
}

export function makeRecord(
  cfg: CmpConfig,
  choices: Choices,
  method: ConsentMethod,
  bannerVersion: string,
  prev: ConsentRecord | null,
  services: Record<string, boolean>,
): ConsentRecord {
  return {
    v: 1,
    id: prev?.id || uuid(),
    ts: new Date().toISOString(),
    cv: cfg.configVersion,
    pv: cfg.policyVersion,
    bv: bannerVersion,
    c: { ...choices, necessary: true },
    s: services,
    gpc: gpcEnabled(),
    m: method,
  };
}

/** Categories that were granted before and are denied now. */
export function revoked(prev: Choices | undefined, next: Choices): CategoryId[] {
  if (!prev) return [];
  return ALL_CATEGORIES.filter((c) => prev[c] && !next[c]);
}

/** Delete cookies by name or prefix (`_ga*`) on the current host and its parent domains. */
export function deleteCookies(patterns: string[]): void {
  if (!patterns.length) return;
  const names = document.cookie.split(";").map((p) => p.split("=")[0]!.trim()).filter(Boolean);
  const host = location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < host.length - 1; i++) domains.push(`; Domain=.${host.slice(i).join(".")}`);
  for (const name of names) {
    if (name === COOKIE_NAME) continue;
    const hit = patterns.some((p) => (p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p));
    if (!hit) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/${d}`;
  }
}
