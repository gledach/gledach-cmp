export const CATEGORIES = ["necessary", "preferences", "statistics", "marketing"] as const;
export const METHODS = ["accept_all", "reject_all", "custom", "embed", "withdraw"] as const;
export type Method = (typeof METHODS)[number];

export interface ConsentInput {
  siteId: string;
  consentId: string;
  timestamp: string | null;
  bannerVersion: string;
  configVersion: string;
  policyVersion: string;
  method: Method;
  choices: Record<(typeof CATEGORIES)[number], boolean>;
  services: Record<string, boolean>;
  gpc: boolean;
}

export const SITE_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION_RE = /^[\w.\-]{1,32}$/;
const SERVICE_RE = /^[\w.\-]{1,64}$/;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function validateConsent(raw: unknown): Result<ConsentInput> {
  if (!isObj(raw)) return { ok: false, error: "body must be a JSON object" };
  const { siteId, consentId, timestamp, bannerVersion, configVersion, policyVersion, method, choices, services, gpc } = raw;
  if (typeof siteId !== "string" || !SITE_ID_RE.test(siteId)) return { ok: false, error: "invalid siteId" };
  if (typeof consentId !== "string" || !UUID_RE.test(consentId)) return { ok: false, error: "invalid consentId" };
  for (const [k, v] of Object.entries({ bannerVersion, configVersion, policyVersion })) {
    if (typeof v !== "string" || !VERSION_RE.test(v)) return { ok: false, error: `invalid ${k}` };
  }
  if (typeof method !== "string" || !(METHODS as readonly string[]).includes(method)) return { ok: false, error: "invalid method" };
  if (!isObj(choices)) return { ok: false, error: "invalid choices" };
  const outChoices = { necessary: true, preferences: false, statistics: false, marketing: false };
  for (const [k, v] of Object.entries(choices)) {
    if (!(CATEGORIES as readonly string[]).includes(k) || typeof v !== "boolean") return { ok: false, error: `invalid choice ${k}` };
    outChoices[k as keyof typeof outChoices] = v;
  }
  if (outChoices.necessary !== true) return { ok: false, error: "necessary must be true" };
  const outServices: Record<string, boolean> = {};
  if (services !== undefined) {
    if (!isObj(services) || Object.keys(services).length > 50) return { ok: false, error: "invalid services" };
    for (const [k, v] of Object.entries(services)) {
      if (!SERVICE_RE.test(k) || typeof v !== "boolean") return { ok: false, error: `invalid service ${k}` };
      outServices[k] = v;
    }
  }
  if (gpc !== undefined && typeof gpc !== "boolean") return { ok: false, error: "invalid gpc" };
  let ts: string | null = null;
  if (typeof timestamp === "string" && timestamp.length <= 40 && !Number.isNaN(Date.parse(timestamp))) ts = new Date(timestamp).toISOString();
  return {
    ok: true,
    value: {
      siteId, consentId, timestamp: ts, bannerVersion: bannerVersion as string, configVersion: configVersion as string,
      policyVersion: policyVersion as string, method: method as Method, choices: outChoices, services: outServices, gpc: gpc === true,
    },
  };
}
