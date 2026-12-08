import type { Choices, CmpConfig } from "./types";

type Gtag = (...args: unknown[]) => void;
type ConsentState = Record<string, "granted" | "denied">;

function gtag(): Gtag {
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: Gtag };
  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== "function") {
    // Same shape as Google's snippet: gtag pushes the `arguments` object.
    w.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
  }
  return w.gtag;
}

/** Map gledach categories to Google Consent Mode v2 consent types. */
export function toConsentMode(c: Choices): ConsentState {
  const g = (b: boolean) => (b ? "granted" : "denied");
  return {
    ad_storage: g(c.marketing),
    ad_user_data: g(c.marketing),
    ad_personalization: g(c.marketing),
    analytics_storage: g(c.statistics),
    functionality_storage: g(c.preferences),
    personalization_storage: g(c.preferences),
    security_storage: "granted",
  };
}

/** Must run synchronously before any Google tag: everything except security denied. */
export function setDefaults(cfg: CmpConfig): void {
  if (cfg.consentMode?.enabled === false) return;
  const t = gtag();
  t("consent", "default", {
    ...toConsentMode({ necessary: true, preferences: false, statistics: false, marketing: false }),
    wait_for_update: cfg.consentMode?.waitForUpdate ?? 500,
  });
  if (cfg.consentMode?.adsDataRedaction !== false) t("set", "ads_data_redaction", true);
  if (cfg.consentMode?.urlPassthrough) t("set", "url_passthrough", true);
}

export function update(cfg: CmpConfig, c: Choices): void {
  if (cfg.consentMode?.enabled === false) return;
  gtag()("consent", "update", toConsentMode(c));
}
