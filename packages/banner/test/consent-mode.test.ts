import { beforeEach, describe, expect, it } from "vitest";
import { setDefaults, toConsentMode, update } from "../src/consent-mode";
import type { CmpConfig } from "../src/types";

const cfg: CmpConfig = { siteId: "demo", configVersion: "1", policyVersion: "1" };
type W = { dataLayer?: unknown[]; gtag?: unknown };

describe("Google Consent Mode v2", () => {
  beforeEach(() => {
    delete (window as W).dataLayer;
    delete (window as W).gtag;
  });

  it("sets all four v2 signals denied by default with wait_for_update", () => {
    setDefaults(cfg);
    const dl = (window as W).dataLayer as IArguments[];
    const first = Array.from(dl[0]!);
    expect(first[0]).toBe("consent");
    expect(first[1]).toBe("default");
    expect(first[2]).toMatchObject({
      ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
      functionality_storage: "denied", personalization_storage: "denied", security_storage: "granted", wait_for_update: 500,
    });
    expect(Array.from(dl[1]!)).toEqual(["set", "ads_data_redaction", true]);
  });

  it("reuses an existing gtag stub", () => {
    const calls: unknown[][] = [];
    (window as W).gtag = (...a: unknown[]) => calls.push(a);
    setDefaults({ ...cfg, consentMode: { waitForUpdate: 800 } });
    expect(calls[0]![2]).toMatchObject({ wait_for_update: 800 });
  });

  it("maps categories on update", () => {
    update(cfg, { necessary: true, preferences: false, statistics: true, marketing: false });
    const last = Array.from(((window as W).dataLayer as IArguments[]).slice(-1)[0]!);
    expect(last.slice(0, 2)).toEqual(["consent", "update"]);
    expect(last[2]).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  });

  it("marketing drives all ad signals", () => {
    expect(toConsentMode({ necessary: true, preferences: true, statistics: false, marketing: true })).toMatchObject({
      ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "denied", functionality_storage: "granted",
    });
  });

  it("can be disabled", () => {
    setDefaults({ ...cfg, consentMode: { enabled: false } });
    expect((window as W).dataLayer).toBeUndefined();
  });
});
