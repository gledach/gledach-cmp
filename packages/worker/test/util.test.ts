import { describe, expect, it } from "vitest";
import { hmacHex, safeEqual, truncateIp, uaFamily } from "../src/util";
import { validateConsent } from "../src/validate";

describe("util", () => {
  it("truncates IPv4 to /24 and IPv6 to /48", () => {
    expect(truncateIp("203.0.113.77")).toBe("203.0.113.0/24");
    expect(truncateIp("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3::/48");
    expect(truncateIp("2001:db8::1")).toBe("2001:db8:0::/48");
    expect(truncateIp("not-an-ip")).toBeNull();
    expect(truncateIp(null)).toBeNull();
  });
  it("reduces user agents to a coarse family", () => {
    expect(uaFamily("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36")).toBe("chrome");
    expect(uaFamily("Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toBe("safari");
    expect(uaFamily("Mozilla/5.0 (Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("firefox");
    expect(uaFamily("Mozilla/5.0 ... Chrome/130 Safari/537.36 Edg/130.0")).toBe("edge");
    expect(uaFamily("Googlebot/2.1")).toBe("bot");
    expect(uaFamily(null)).toBe("other");
  });
  it("HMAC is deterministic and keyed", async () => {
    expect(await hmacHex("k", "m")).toBe(await hmacHex("k", "m"));
    expect(await hmacHex("k", "m")).not.toBe(await hmacHex("k2", "m"));
    expect(await hmacHex("k", "m")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("constant-time compare", async () => {
    expect(await safeEqual("abc", "abc")).toBe(true);
    expect(await safeEqual("abc", "abd")).toBe(false);
    expect(await safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("validateConsent", () => {
  const ok = {
    siteId: "demo", consentId: "3f1c6a52-8d2e-4b6f-9a3c-1e2d3c4b5a69", timestamp: "2026-12-08T10:00:00.000Z",
    bannerVersion: "0.1.0", configVersion: "1", policyVersion: "1", method: "custom",
    choices: { necessary: true, statistics: true }, services: { youtube: true }, gpc: false,
  };
  it("accepts a valid record and fills missing categories with false", () => {
    const r = validateConsent(ok);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.choices).toEqual({ necessary: true, preferences: false, statistics: true, marketing: false });
  });
  it.each([
    ["siteId", "Bad Site!"],
    ["consentId", "not-a-uuid"],
    ["method", "maybe"],
    ["policyVersion", "x".repeat(40)],
    ["choices", { necessary: false }],
    ["choices", { tracking: true }],
    ["services", { "bad key!": true }],
    ["gpc", "yes"],
  ])("rejects invalid %s", (k, v) => {
    expect(validateConsent({ ...ok, [k]: v }).ok).toBe(false);
  });
  it("rejects non-objects", () => {
    expect(validateConsent([]).ok).toBe(false);
    expect(validateConsent(null).ok).toBe(false);
  });
});
