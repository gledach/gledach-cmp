/**
 * Server-side validation of the banner config edited in the dashboard. Everything here ends up in a
 * public JSON document and in the banner's Shadow DOM, so values are strictly whitelisted (theme values
 * are injected into CSS, URLs into href attributes).
 */
import type { Result } from "./validate";

const CATS = ["preferences", "statistics", "marketing"] as const;
const ALL_CATS = ["necessary", ...CATS] as const;
const LANGS = ["de", "en"] as const;
const SERVICE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/;
const RADIUS = /^\d{1,2}(px|rem|em)$/;
const FONT = /^[\w\s,'"-]{1,120}$/;
const TEXT_KEY = /^[a-zA-Z_]{1,40}$/;
const COOKIE = /^[\w.\-*]{1,100}$/;

export const ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

export function safeUrl(v: unknown): v is string {
  if (!str(v, 500) || !v) return false;
  if (v.startsWith("/") && !v.startsWith("//")) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export interface SiteConfig {
  privacyUrl?: string;
  imprintUrl?: string;
  lang?: string;
  categories?: string[];
  expiryDays?: number;
  rejectReaskDays?: number;
  gpcCategories?: string[];
  floatingButton?: boolean;
  reloadOnWithdraw?: boolean;
  cookieDomain?: string;
  consentMode?: { enabled?: boolean; waitForUpdate?: number; adsDataRedaction?: boolean; urlPassthrough?: boolean };
  services?: Array<Record<string, unknown>>;
  theme?: Record<string, string>;
  texts?: Record<string, Record<string, string>>;
}

export function validateSiteConfig(raw: unknown): Result<SiteConfig> {
  if (!isObj(raw)) return { ok: false, error: "config must be an object" };
  const out: SiteConfig = {};
  for (const k of ["privacyUrl", "imprintUrl"] as const) {
    if (raw[k] === undefined || raw[k] === "") continue;
    if (!safeUrl(raw[k])) return { ok: false, error: `${k} must be an http(s) URL or a path` };
    out[k] = raw[k] as string;
  }
  if (raw.lang !== undefined && raw.lang !== "") {
    if (!(LANGS as readonly unknown[]).includes(raw.lang)) return { ok: false, error: "lang must be de or en" };
    out.lang = raw.lang as string;
  }
  for (const k of ["categories", "gpcCategories"] as const) {
    if (raw[k] === undefined) continue;
    const v = raw[k];
    if (!Array.isArray(v) || !v.every((c) => (CATS as readonly unknown[]).includes(c))) return { ok: false, error: `${k} must be a subset of ${CATS.join(", ")}` };
    out[k] = [...new Set(v as string[])];
  }
  for (const [k, min, max] of [["expiryDays", 1, 395], ["rejectReaskDays", 1, 395]] as const) {
    if (raw[k] === undefined) continue;
    const n = raw[k];
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) return { ok: false, error: `${k} must be an integer ${min}-${max}` };
    out[k] = n;
  }
  for (const k of ["floatingButton", "reloadOnWithdraw"] as const) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== "boolean") return { ok: false, error: `${k} must be boolean` };
    out[k] = raw[k] as boolean;
  }
  if (raw.cookieDomain !== undefined && raw.cookieDomain !== "") {
    if (!str(raw.cookieDomain, 253) || !/^\.?[a-z0-9.-]+$/.test(raw.cookieDomain)) return { ok: false, error: "invalid cookieDomain" };
    out.cookieDomain = raw.cookieDomain;
  }
  if (raw.consentMode !== undefined) {
    const cm = raw.consentMode;
    if (!isObj(cm)) return { ok: false, error: "invalid consentMode" };
    const o: NonNullable<SiteConfig["consentMode"]> = {};
    for (const b of ["enabled", "adsDataRedaction", "urlPassthrough"] as const) {
      if (cm[b] === undefined) continue;
      if (typeof cm[b] !== "boolean") return { ok: false, error: `consentMode.${b} must be boolean` };
      o[b] = cm[b] as boolean;
    }
    if (cm.waitForUpdate !== undefined) {
      if (typeof cm.waitForUpdate !== "number" || cm.waitForUpdate < 0 || cm.waitForUpdate > 10000) return { ok: false, error: "consentMode.waitForUpdate 0-10000" };
      o.waitForUpdate = Math.round(cm.waitForUpdate);
    }
    out.consentMode = o;
  }
  if (raw.services !== undefined) {
    if (!Array.isArray(raw.services) || raw.services.length > 100) return { ok: false, error: "services must be an array (max 100)" };
    const ids = new Set<string>();
    out.services = [];
    for (const s of raw.services) {
      if (!isObj(s)) return { ok: false, error: "service must be an object" };
      if (!str(s.id, 64) || !SERVICE_ID.test(s.id)) return { ok: false, error: `invalid service id ${String(s.id)}` };
      if (ids.has(s.id)) return { ok: false, error: `duplicate service id ${s.id}` };
      ids.add(s.id);
      if (!str(s.name, 100) || !s.name.trim()) return { ok: false, error: `service ${s.id}: name required` };
      if (!(ALL_CATS as readonly unknown[]).includes(s.category)) return { ok: false, error: `service ${s.id}: invalid category` };
      const svc: Record<string, unknown> = { id: s.id, name: s.name.trim(), category: s.category };
      if (s.provider !== undefined && s.provider !== "") {
        if (!str(s.provider, 200)) return { ok: false, error: `service ${s.id}: provider too long` };
        svc.provider = s.provider;
      }
      if (s.duration !== undefined && s.duration !== "") {
        if (!str(s.duration, 100)) return { ok: false, error: `service ${s.id}: duration too long` };
        svc.duration = s.duration;
      }
      if (s.thirdCountry !== undefined) {
        if (typeof s.thirdCountry !== "boolean") return { ok: false, error: `service ${s.id}: thirdCountry must be boolean` };
        svc.thirdCountry = s.thirdCountry;
      }
      if (s.privacyUrl !== undefined && s.privacyUrl !== "") {
        if (!safeUrl(s.privacyUrl)) return { ok: false, error: `service ${s.id}: invalid privacyUrl` };
        svc.privacyUrl = s.privacyUrl;
      }
      if (s.cookies !== undefined) {
        if (!Array.isArray(s.cookies) || s.cookies.length > 50 || !s.cookies.every((c) => typeof c === "string" && COOKIE.test(c))) return { ok: false, error: `service ${s.id}: invalid cookies` };
        svc.cookies = s.cookies;
      }
      if (s.purpose !== undefined) {
        if (!isObj(s.purpose)) return { ok: false, error: `service ${s.id}: invalid purpose` };
        const p: Record<string, string> = {};
        for (const [l, t] of Object.entries(s.purpose)) {
          if (!(LANGS as readonly string[]).includes(l) || !str(t, 1000)) return { ok: false, error: `service ${s.id}: invalid purpose.${l}` };
          if (t) p[l] = t;
        }
        svc.purpose = p;
      }
      out.services.push(svc);
    }
  }
  if (raw.theme !== undefined) {
    if (!isObj(raw.theme)) return { ok: false, error: "invalid theme" };
    const th: Record<string, string> = {};
    const rules: Record<string, RegExp> = { primary: COLOR, primaryText: COLOR, background: COLOR, text: COLOR, radius: RADIUS, font: FONT };
    for (const [k, v] of Object.entries(raw.theme)) {
      if (v === "" || v === undefined) continue;
      const re = rules[k];
      if (!re || typeof v !== "string" || !re.test(v)) return { ok: false, error: `invalid theme.${k}` };
      th[k] = v;
    }
    out.theme = th;
  }
  if (raw.texts !== undefined) {
    if (!isObj(raw.texts)) return { ok: false, error: "invalid texts" };
    const tx: Record<string, Record<string, string>> = {};
    for (const [lang, dict] of Object.entries(raw.texts)) {
      if (!(LANGS as readonly string[]).includes(lang) || !isObj(dict)) return { ok: false, error: `invalid texts.${lang}` };
      const d: Record<string, string> = {};
      for (const [k, v] of Object.entries(dict)) {
        if (!TEXT_KEY.test(k) || !str(v, 2000)) return { ok: false, error: `invalid texts.${lang}.${k}` };
        if (v.trim()) d[k] = v;
      }
      tx[lang] = d;
    }
    out.texts = tx;
  }
  return { ok: true, value: out };
}

export function validateOrigins(raw: unknown): Result<string[]> {
  if (!Array.isArray(raw) || raw.length > 50) return { ok: false, error: "allowedOrigins must be an array (max 50)" };
  const out: string[] = [];
  for (const o of raw) {
    if (typeof o !== "string") return { ok: false, error: "origin must be a string" };
    const v = o.trim().replace(/\/$/, "").toLowerCase();
    if (!ORIGIN_RE.test(v)) return { ok: false, error: `invalid origin ${o} (use https://example.com)` };
    out.push(v);
  }
  return { ok: true, value: [...new Set(out)] };
}
