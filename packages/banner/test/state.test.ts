import { beforeEach, describe, expect, it } from "vitest";
import { allChoices, COOKIE_NAME, DAY_MS, deleteCookies, isValid, makeRecord, readRecord, revoked, usedCategories, uuid, writeRecord } from "../src/state";
import type { CmpConfig, ConsentRecord } from "../src/types";

const cfg: CmpConfig = { siteId: "demo", configVersion: "c1", policyVersion: "p1" };

function clearCookies() {
  for (const c of document.cookie.split(";")) {
    const n = c.split("=")[0]!.trim();
    if (n) document.cookie = `${n}=; Max-Age=0; Path=/`;
  }
}

describe("state", () => {
  beforeEach(clearCookies);

  it("generates RFC 4122 v4 UUIDs", () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("accept/reject all never touch necessary=false and honour GPC for marketing", () => {
    expect(allChoices(cfg, true, false)).toEqual({ necessary: true, preferences: true, statistics: true, marketing: true });
    expect(allChoices(cfg, false, false)).toEqual({ necessary: true, preferences: false, statistics: false, marketing: false });
    expect(allChoices(cfg, true, true)).toEqual({ necessary: true, preferences: true, statistics: true, marketing: false });
  });

  it("only offers configured categories", () => {
    expect(usedCategories({ ...cfg, categories: ["statistics"] })).toEqual(["statistics"]);
    expect(allChoices({ ...cfg, categories: ["statistics"] }, true, false).marketing).toBe(false);
  });

  it("round-trips the record through a first-party cookie", () => {
    const r = makeRecord(cfg, allChoices(cfg, true, false), "accept_all", "0.1.0", null, {});
    writeRecord(r, cfg);
    expect(document.cookie).toContain(COOKIE_NAME + "=");
    expect(readRecord()).toEqual(r);
  });

  it("keeps the consent ID stable across updates", () => {
    const a = makeRecord(cfg, allChoices(cfg, true, false), "accept_all", "x", null, {});
    const b = makeRecord(cfg, allChoices(cfg, false, false), "withdraw", "x", a, {});
    expect(b.id).toBe(a.id);
  });

  it("ignores corrupted cookies", () => {
    document.cookie = `${COOKIE_NAME}=%7Bnot-json; Path=/`;
    expect(readRecord()).toBeNull();
  });

  describe("isValid / re-ask rules", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    const rec = (days: number, accept = true, pv = "p1"): ConsentRecord => ({
      v: 1, id: uuid(), ts: new Date(now - days * DAY_MS).toISOString(), cv: "c1", pv, bv: "x",
      c: allChoices(cfg, accept, false), s: {}, gpc: false, m: accept ? "accept_all" : "reject_all",
    });
    it("valid when fresh and same policy", () => expect(isValid(rec(10), cfg, now)).toBe(true));
    it("re-asks when policy version changes", () => expect(isValid(rec(1, true, "p0"), cfg, now)).toBe(false));
    it("expires after expiryDays (default 365)", () => {
      expect(isValid(rec(364), cfg, now)).toBe(true);
      expect(isValid(rec(366), cfg, now)).toBe(false);
      expect(isValid(rec(31), { ...cfg, expiryDays: 30 }, now)).toBe(false);
    });
    it("re-asks a full rejection after rejectReaskDays (default 180)", () => {
      expect(isValid(rec(179, false), cfg, now)).toBe(true);
      expect(isValid(rec(181, false), cfg, now)).toBe(false);
    });
    it("rejects future timestamps", () => expect(isValid(rec(-2), cfg, now)).toBe(false));
  });

  it("detects revoked categories", () => {
    expect(revoked(allChoices(cfg, true, false), allChoices(cfg, false, false))).toEqual(["preferences", "statistics", "marketing"]);
    expect(revoked(undefined, allChoices(cfg, false, false))).toEqual([]);
  });

  it("deletes tracker cookies by name and prefix but never the consent cookie", () => {
    document.cookie = "_ga=1; Path=/";
    document.cookie = "_ga_ABC=1; Path=/";
    document.cookie = "keep=1; Path=/";
    document.cookie = `${COOKIE_NAME}=x; Path=/`;
    deleteCookies(["_ga*"]);
    expect(document.cookie).not.toContain("_ga");
    expect(document.cookie).toContain("keep=1");
    expect(document.cookie).toContain(COOKIE_NAME);
  });
});
