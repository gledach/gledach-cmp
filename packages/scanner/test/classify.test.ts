import { describe, expect, it } from "vitest";
import { baseDomain, classifyCookie, isThirdParty, mapOcdCategory } from "../src/classify";
import { lookupHost } from "../src/hosts";
import { normalizeUrl, parseSitemap } from "../src/scan";

describe("cookie classification (Open Cookie Database + overrides)", () => {
  it.each([
    ["_ga", "statistics", "Google Analytics"],
    ["_ga_ABC123", "statistics", "Google Analytics"], // wildcard prefix
    ["_gid", "statistics", "Google Analytics"],
    ["_fbp", "marketing", "Facebook"],
    ["IDE", "marketing", undefined],
    ["_pk_id.1.abcd", "statistics", undefined],
    ["_hjSessionUser_123", "statistics", "Hotjar"], // platform override (OCD says Functional)
  ])("%s → %s", (name, cat, platform) => {
    const c = classifyCookie(name);
    expect(c.category).toBe(cat);
    expect(c.source).toBe("ocd");
    if (platform) expect(c.platform).toBe(platform);
  });
  it("treats common session/security cookies and our own consent cookie as necessary", () => {
    for (const n of ["gledach_consent", "PHPSESSID", "__cf_bm", "wordpress_logged_in_abc", "wp_woocommerce_session_x", "XSRF-TOKEN"]) {
      expect(classifyCookie(n)).toMatchObject({ category: "necessary", source: "builtin" });
    }
  });
  it("flags OCD 'Functional' for review instead of silently calling it necessary", () => {
    expect(mapOcdCategory("Functional")).toEqual({ category: "preferences", review: true });
    expect(mapOcdCategory("Security")).toEqual({ category: "necessary" });
    expect(mapOcdCategory("whatever")).toEqual({ category: "unclassified" });
  });
  it("falls back to the third-party host list, else unclassified", () => {
    expect(classifyCookie("some_random_cookie_xyz", ".doubleclick.net")).toMatchObject({ category: "marketing", source: "host" });
    expect(classifyCookie("some_random_cookie_xyz")).toEqual({ category: "unclassified", source: "none" });
  });
  it("does not match ultra-short wildcard prefixes", () => {
    expect(classifyCookie("_session_id_custom").category).toBe("unclassified");
  });
});

describe("hosts & URLs", () => {
  it("matches parent domains", () => {
    expect(lookupHost("www.google-analytics.com")).toMatchObject({ service: "Google Analytics", category: "statistics", thirdCountry: true });
    expect(lookupHost("fonts.googleapis.com")?.note).toMatch(/3 O 17493\/20/);
    expect(lookupHost("cdn.example.org")).toBeNull();
  });
  it("computes registrable domains for the first/third-party split", () => {
    expect(baseDomain("www.shop.example.de")).toBe("example.de");
    expect(baseDomain("a.b.example.co.uk")).toBe("example.co.uk");
    expect(isThirdParty("cdn.example.de", "www.example.de")).toBe(false);
    expect(isThirdParty("www.google-analytics.com", "www.example.de")).toBe(true);
  });
  it("normalizes same-origin URLs and drops tracking params, fragments, assets", () => {
    const o = "https://www.example.de";
    expect(normalizeUrl("/a?utm_source=x&id=2#top", o)).toBe("https://www.example.de/a?id=2");
    expect(normalizeUrl("https://other.de/", o)).toBeNull();
    expect(normalizeUrl("/file.pdf", o)).toBeNull();
  });
  it("parses sitemap <loc> entries", () => {
    expect(parseSitemap("<urlset><url><loc> https://x.de/a?b=1&amp;c=2 </loc></url><url><loc>https://x.de/b</loc></url></urlset>")).toEqual(["https://x.de/a?b=1&c=2", "https://x.de/b"]);
  });
});
