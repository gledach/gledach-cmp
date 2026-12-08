/**
 * Headless crawl with Playwright: visits pages twice – without consent (fresh browser context per page)
 * and after accepting all – and records cookies, local/session storage keys and third-party requests.
 * Anything non-necessary that appears BEFORE consent is a violation of TDDDG §25 / ePrivacy Art. 5(3).
 *
 * Later option: run the same logic on Cloudflare Browser Rendering (@cloudflare/playwright) from a Worker.
 */
import { chromium, type BrowserContext, type Page } from "playwright";
import { classifyCookie, isThirdParty, type Classification, type CookieInfo } from "./classify";
import { lookupHost } from "./hosts";

export interface ScanOptions {
  url: string;
  maxPages?: number;
  acceptSelector?: string;
  /** Answer third-party requests with an empty 204 (still recorded). Deterministic tests / offline CI. */
  stubThirdParty?: boolean;
  /** Extra settle time after load, ms. */
  waitMs?: number;
  timeoutMs?: number;
  /** Extra URLs to scan (same origin). */
  extraUrls?: string[];
  log?: (msg: string) => void;
}

export type ItemType = "cookie" | "localStorage" | "sessionStorage" | "request";
export interface Item {
  type: ItemType;
  /** Cookie name, storage key or request host. */
  name: string;
  host: string;
  thirdParty: boolean;
  beforeConsent: boolean;
  afterConsent: boolean;
  pages: string[];
  expiresDays?: number | null;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: string;
  classification: CookieInfo & { service?: string; provider?: string; thirdCountry?: boolean; note?: string };
}
export interface Finding {
  severity: "violation" | "warning";
  type: ItemType;
  name: string;
  host: string;
  category: Classification;
  message: string;
  pages: string[];
}
export interface ScanReport {
  tool: string;
  scannedAt: string;
  site: string;
  pages: string[];
  acceptMethod: string | null;
  items: Item[];
  violations: Finding[];
  warnings: Finding[];
  summary: { cookies: number; storage: number; thirdPartyHosts: number; violations: number; warnings: number; byCategory: Record<string, number> };
}

const NON_HTML = /\.(pdf|jpe?g|png|gif|webp|svg|ico|css|js|mjs|json|xml|zip|gz|mp4|mp3|webm|woff2?|ttf|eot|txt|csv|docx?|xlsx?)$/i;

export function normalizeUrl(href: string, origin: string): string | null {
  try {
    const u = new URL(href, origin);
    if (u.origin !== origin || NON_HTML.test(u.pathname)) return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|gclid|fbclid|msclkid)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

export function parseSitemap(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));
}

async function discoverSitemap(ctx: BrowserContext, origin: string, log: (m: string) => void): Promise<string[]> {
  const out: string[] = [];
  const candidates = new Set([`${origin}/sitemap.xml`]);
  try {
    const robots = await ctx.request.get(`${origin}/robots.txt`, { timeout: 10000 });
    if (robots.ok()) for (const m of (await robots.text()).matchAll(/^sitemap:\s*(\S+)/gim)) candidates.add(m[1]!);
  } catch {
    /* ignore */
  }
  for (const sm of candidates) {
    try {
      const r = await ctx.request.get(sm, { timeout: 10000 });
      if (!r.ok()) continue;
      const locs = parseSitemap(await r.text());
      for (const loc of locs) {
        if (/\.xml(\?|$)/i.test(loc)) {
          const sub = await ctx.request.get(loc, { timeout: 10000 }).catch(() => null);
          if (sub?.ok()) out.push(...parseSitemap(await sub.text()));
        } else out.push(loc);
      }
      log(`sitemap ${sm}: ${locs.length} entries`);
    } catch {
      /* ignore */
    }
  }
  return out;
}

const ACCEPT_TEXT = /^\s*(alle akzeptieren|alle annehmen|accept all|allow all|alle zulassen|akzeptieren|accept|zustimmen|agree|einverstanden|ok)\s*$/i;

async function accept(page: Page, selector?: string): Promise<string | null> {
  const api = await page.evaluate(() => {
    const w = window as unknown as { gledachCMP?: { acceptAll(): void } };
    if (w.gledachCMP?.acceptAll) {
      w.gledachCMP.acceptAll();
      return true;
    }
    return false;
  });
  if (api) return "gledachCMP.acceptAll()";
  if (selector) {
    await page.locator(selector).first().click({ timeout: 5000 });
    return `selector ${selector}`;
  }
  const btn = page.getByRole("button", { name: ACCEPT_TEXT }).first();
  try {
    await btn.click({ timeout: 4000 });
    return "button text";
  } catch {
    return null;
  }
}

interface Raw {
  cookies: Array<{ name: string; domain: string; expires: number; secure: boolean; httpOnly: boolean; sameSite: string }>;
  storage: Array<{ type: "localStorage" | "sessionStorage"; key: string }>;
  hosts: Set<string>;
  links: string[];
}

async function collect(page: Page, ctx: BrowserContext, hosts: Set<string>): Promise<Raw> {
  const cookies = (await ctx.cookies()).map((c) => ({ name: c.name, domain: c.domain, expires: c.expires, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite }));
  const { storage, links } = await page
    .evaluate(() => {
      const st: Array<{ type: "localStorage" | "sessionStorage"; key: string }> = [];
      for (const type of ["localStorage", "sessionStorage"] as const) {
        try {
          const s = window[type];
          for (let i = 0; i < s.length; i++) st.push({ type, key: s.key(i)! });
        } catch {
          /* blocked */
        }
      }
      return { storage: st, links: Array.from(document.querySelectorAll("a[href]")).map((a) => (a as HTMLAnchorElement).href) };
    })
    .catch(() => ({ storage: [], links: [] }));
  return { cookies, storage, hosts, links };
}

export async function scan(opts: ScanOptions): Promise<ScanReport> {
  const log = opts.log ?? (() => {});
  const start = new URL(opts.url);
  const origin = start.origin;
  const siteHost = start.hostname;
  const maxPages = opts.maxPages ?? 20;
  const waitMs = opts.waitMs ?? 1500;
  const timeout = opts.timeoutMs ?? 30000;
  const browser = await chromium.launch({ headless: true });
  const items = new Map<string, Item>();
  const visited: string[] = [];
  let acceptMethod: string | null = null;

  const newContext = async () => {
    const ctx = await browser.newContext({ userAgent: undefined, locale: "de-DE", ignoreHTTPSErrors: false });
    if (opts.stubThirdParty) {
      await ctx.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (/^https?:$/.test(u.protocol) && isThirdParty(u.hostname, siteHost)) return route.fulfill({ status: 204, body: "" });
        return route.continue();
      });
    }
    return ctx;
  };

  const record = (raw: Raw, pageUrl: string, phase: "before" | "after") => {
    const add = (key: string, make: () => Omit<Item, "pages" | "beforeConsent" | "afterConsent">) => {
      let it = items.get(key);
      if (!it) {
        it = { ...make(), pages: [], beforeConsent: false, afterConsent: false };
        items.set(key, it);
      }
      if (phase === "before") it.beforeConsent = true;
      else it.afterConsent = true;
      if (!it.pages.includes(pageUrl) && it.pages.length < 20) it.pages.push(pageUrl);
    };
    for (const c of raw.cookies) {
      const host = c.domain.replace(/^\./, "");
      add(`cookie|${c.name}|${host}`, () => {
        const third = isThirdParty(host, siteHost);
        const info = classifyCookie(c.name, third ? host : undefined);
        const h = lookupHost(host);
        return {
          type: "cookie", name: c.name, host, thirdParty: third,
          expiresDays: c.expires > 0 ? Math.max(0, Math.round((c.expires * 1000 - Date.now()) / 86_400_000)) : null,
          secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
          classification: { ...info, ...(h && third ? { service: h.service, provider: h.provider, thirdCountry: h.thirdCountry, note: h.note } : {}) },
        };
      });
    }
    for (const s of raw.storage) {
      add(`${s.type}|${s.key}|${siteHost}`, () => ({ type: s.type, name: s.key, host: siteHost, thirdParty: false, classification: classifyCookie(s.key) }));
    }
    for (const host of raw.hosts) {
      add(`request|${host}`, () => {
        const h = lookupHost(host);
        const classification: Item["classification"] = h
          ? { category: h.category, source: "host", platform: h.service, controller: h.provider, service: h.service, provider: h.provider, thirdCountry: h.thirdCountry, note: h.note }
          : { category: "unclassified", source: "none" };
        return { type: "request", name: host, host, thirdParty: true, classification };
      });
    }
  };

  const trackHosts = (page: Page) => {
    const hosts = new Set<string>();
    page.on("request", (req) => {
      try {
        const u = new URL(req.url());
        if (/^https?:$/.test(u.protocol) && isThirdParty(u.hostname, siteHost)) hosts.add(u.hostname);
      } catch {
        /* data: etc. */
      }
    });
    return hosts;
  };

  try {
    // ---- discovery + BEFORE consent (fresh context per page = first visit) ----
    const discoveryCtx = await newContext();
    const queue: string[] = [];
    const seen = new Set<string>();
    const enqueue = (u: string | null) => {
      if (u && !seen.has(u)) {
        seen.add(u);
        queue.push(u);
      }
    };
    enqueue(normalizeUrl(opts.url, origin));
    for (const u of opts.extraUrls || []) enqueue(normalizeUrl(u, origin));
    for (const u of await discoverSitemap(discoveryCtx, origin, log)) enqueue(normalizeUrl(u, origin));
    await discoveryCtx.close();

    while (queue.length && visited.length < maxPages) {
      const url = queue.shift()!;
      const ctx = await newContext();
      const page = await ctx.newPage();
      const hosts = trackHosts(page);
      try {
        const res = await page.goto(url, { waitUntil: "load", timeout });
        if (!res || !res.ok() || !(res.headers()["content-type"] || "").includes("text/html")) {
          await ctx.close();
          continue;
        }
        await page.waitForTimeout(waitMs);
        const raw = await collect(page, ctx, hosts);
        visited.push(url);
        record(raw, url, "before");
        for (const l of raw.links) enqueue(normalizeUrl(l, origin));
        log(`before consent: ${url}`);
      } catch (e) {
        log(`skip ${url}: ${(e as Error).message.split("\n")[0]}`);
      } finally {
        await ctx.close();
      }
    }

    // ---- AFTER consent ----
    if (visited.length) {
      const ctx = await newContext();
      const page = await ctx.newPage();
      const hosts = trackHosts(page);
      await page.goto(visited[0]!, { waitUntil: "load", timeout });
      await page.waitForTimeout(Math.min(waitMs, 1000));
      acceptMethod = await accept(page, opts.acceptSelector);
      log(acceptMethod ? `accepted consent via ${acceptMethod}` : "could not find an accept button");
      for (const url of visited) {
        if (url !== visited[0] || !acceptMethod) await page.goto(url, { waitUntil: "load", timeout }).catch(() => null);
        await page.waitForTimeout(waitMs);
        record(await collect(page, ctx, hosts), url, "after");
        log(`after consent: ${url}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  return buildReport(origin, visited, acceptMethod, [...items.values()]);
}

export function buildReport(site: string, pages: string[], acceptMethod: string | null, items: Item[]): ScanReport {
  const violations: Finding[] = [];
  const warnings: Finding[] = [];
  for (const it of items) {
    if (!it.beforeConsent) continue;
    const cat = it.classification.category;
    const what = it.type === "request" ? `request to ${it.host}` : `${it.type} "${it.name}"${it.thirdParty ? ` (${it.host})` : ""}`;
    const base = { type: it.type, name: it.name, host: it.host, category: cat, pages: it.pages };
    if (cat === "necessary") continue;
    if (cat === "unclassified") {
      warnings.push({ ...base, severity: "warning", message: `Unclassified ${what} before consent – check whether it is strictly necessary.` });
    } else if (it.classification.review) {
      warnings.push({ ...base, severity: "warning", message: `${what} before consent looks like ${cat} (${it.classification.platform}) – review: necessary only if essential for a service the user requested.` });
    } else {
      violations.push({ ...base, severity: "violation", message: `${what} (${cat}${it.classification.platform ? `, ${it.classification.platform}` : ""}) is set/loaded BEFORE consent.${it.classification.note ? " " + it.classification.note : ""}` });
    }
  }
  if (!acceptMethod) warnings.push({ severity: "warning", type: "request", name: "consent", host: new URL(site).hostname, category: "unclassified", message: "Could not accept consent automatically (use --accept-selector) – the after-consent inventory is incomplete.", pages: [] });
  const byCategory: Record<string, number> = {};
  for (const it of items) byCategory[it.classification.category] = (byCategory[it.classification.category] || 0) + 1;
  items.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  return {
    tool: "gledach-scan 0.1.0",
    scannedAt: new Date().toISOString(),
    site,
    pages,
    acceptMethod,
    items,
    violations,
    warnings,
    summary: {
      cookies: items.filter((i) => i.type === "cookie").length,
      storage: items.filter((i) => i.type === "localStorage" || i.type === "sessionStorage").length,
      thirdPartyHosts: items.filter((i) => i.type === "request").length,
      violations: violations.length,
      warnings: warnings.length,
      byCategory,
    },
  };
}
