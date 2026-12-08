import type { ConsentRecord } from "./types";

/**
 * Send the consent record to the gledach API as proof of consent (GDPR Art. 7(1)).
 * Uses a CORS "simple request" (text/plain) so no preflight is needed, with keepalive so it
 * survives page navigation; falls back to sendBeacon. No cookies/credentials are sent.
 */
export function logConsent(apiBase: string | undefined, siteId: string, r: ConsentRecord): void {
  if (!apiBase) return;
  const url = `${apiBase.replace(/\/$/, "")}/v1/consent`;
  const body = JSON.stringify({
    siteId,
    consentId: r.id,
    timestamp: r.ts,
    bannerVersion: r.bv,
    configVersion: r.cv,
    policyVersion: r.pv,
    choices: r.c,
    services: r.s,
    gpc: r.gpc,
    method: r.m,
  });
  try {
    fetch(url, { method: "POST", body, keepalive: true, credentials: "omit", mode: "cors", headers: { "Content-Type": "text/plain;charset=UTF-8" } }).catch(() => {
      /* logging must never break the site */
    });
  } catch {
    try {
      navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain;charset=UTF-8" }));
    } catch {
      /* ignore */
    }
  }
}
