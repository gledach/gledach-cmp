import { readFileSync } from "node:fs";
import { lookupHost, type Category } from "./hosts";

export type Classification = Category | "unclassified";

export interface CookieInfo {
  category: Classification;
  source: "builtin" | "ocd" | "host" | "none";
  platform?: string;
  description?: string;
  retention?: string;
  controller?: string;
  privacyUrl?: string;
  /** OCD "Functional" is ambiguous (session vs. preference cookies) → flagged for manual review. */
  review?: boolean;
}

type Entry = [platform: string, category: string, name: string, domain: string, description: string, retention: string, controller: string, privacyUrl: string, wildcard: string];
let db: { exact: Map<string, Entry>; prefix: Entry[] } | null = null;

export function loadOcd(path = new URL("../data/ocd.json", import.meta.url)): void {
  const raw = JSON.parse(readFileSync(path, "utf8")) as { entries: Entry[] };
  const exact = new Map<string, Entry>();
  const prefix: Entry[] = [];
  for (const e of raw.entries) {
    if (e[8] === "1") {
      if (e[2].length >= 3) prefix.push(e); // 1–2 char prefixes ("_s", "tp") match far too much
    }
    else if (!exact.has(e[2])) exact.set(e[2], e);
  }
  prefix.sort((a, b) => b[2].length - a[2].length); // longest prefix wins
  db = { exact, prefix };
}

/** Our own overrides: strictly necessary first-party cookies of common stacks, and platform corrections. */
const NECESSARY: Array<string | RegExp> = [
  "gledach_consent", "PHPSESSID", "JSESSIONID", "ASP.NET_SessionId", "__cf_bm", "cf_clearance", "_cfuvid", "__Host-next-auth.csrf-token",
  "woocommerce_cart_hash", "woocommerce_items_in_cart", /^wp_woocommerce_session_/, /^wordpress_logged_in_/, /^wordpress_sec_/, "wordpress_test_cookie", /^wp-settings-/,
  "csrftoken", "XSRF-TOKEN", "laravel_session", "_shopify_s", "cart", "cart_sig",
];
const PLATFORM_CATEGORY: Record<string, Category> = { Hotjar: "statistics", Youtube: "marketing", YouTube: "marketing", "Microsoft Clarity": "statistics" };

export function mapOcdCategory(c: string): { category: Classification; review?: boolean } {
  switch (c.toLowerCase()) {
    case "necessary":
    case "security":
      return { category: "necessary" };
    case "analytics":
      return { category: "statistics" };
    case "marketing":
      return { category: "marketing" };
    case "personalization":
      return { category: "preferences" };
    case "functional":
      return { category: "preferences", review: true };
    default:
      return { category: "unclassified" };
  }
}

export function classifyCookie(name: string, domain?: string): CookieInfo {
  if (NECESSARY.some((n) => (typeof n === "string" ? n === name : n.test(name)))) return { category: "necessary", source: "builtin" };
  if (!db) loadOcd();
  const exact = db!.exact.get(name);
  const e = exact ?? db!.prefix.find((p) => name.startsWith(p[2]));
  if (e) {
    const forced = PLATFORM_CATEGORY[e[0]];
    const m: { category: Classification; review?: boolean } = forced ? { category: forced } : mapOcdCategory(e[1]);
    if (!exact && e[2].length < 5) m.review = true; // short wildcard prefix → plausible but unsure
    return { ...m, source: "ocd", platform: e[0], description: e[4] || undefined, retention: e[5] || undefined, controller: e[6] || undefined, privacyUrl: e[7] || undefined };
  }
  if (domain) {
    const h = lookupHost(domain.replace(/^\./, ""));
    if (h) return { category: h.category, source: "host", platform: h.service, controller: h.provider };
  }
  return { category: "unclassified", source: "none" };
}

/** Rough registrable domain (eTLD+1) without a PSL dependency – good enough for first/third-party split. */
const TWO_LEVEL = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.at", "or.at", "gv.at", "co.nz", "co.jp", "com.br", "com.tr", "co.za", "com.cn"]);
export function baseDomain(host: string): string {
  const h = host.toLowerCase().replace(/^\./, "").replace(/\.$/, "");
  if (/^[\d.]+$/.test(h) || h === "localhost" || h.includes(":")) return h;
  const p = h.split(".");
  if (p.length <= 2) return h;
  const last2 = p.slice(-2).join(".");
  return TWO_LEVEL.has(last2) ? p.slice(-3).join(".") : last2;
}
export const isThirdParty = (host: string, siteHost: string) => baseDomain(host) !== baseDomain(siteHost);
