/** Category identifiers. `necessary` is always granted and cannot be toggled. */
export type CategoryId = "necessary" | "preferences" | "statistics" | "marketing";
export const OPTIONAL_CATEGORIES: readonly CategoryId[] = ["preferences", "statistics", "marketing"];
export const ALL_CATEGORIES: readonly CategoryId[] = ["necessary", ...OPTIONAL_CATEGORIES];

export type Choices = Record<CategoryId, boolean>;

export type ConsentMethod = "accept_all" | "reject_all" | "custom" | "embed" | "withdraw";

export interface ServiceConfig {
  /** Stable id, e.g. "youtube", "google-analytics". Used by `data-service`. */
  id: string;
  name: string;
  category: CategoryId;
  provider?: string;
  /** Purpose description per language. */
  purpose?: Partial<Record<string, string>>;
  /** True if data is processed outside the EU/EEA (shown on first layer, DSK Rn. 119). */
  thirdCountry?: boolean;
  privacyUrl?: string;
  /** Cookie names/prefixes (`_ga*`) this service sets; removed on withdrawal. */
  cookies?: string[];
  /** Storage duration shown to users (Planet49: duration + third-party access must be disclosed), e.g. "2 Jahre". */
  duration?: string;
}

export interface CmpConfig {
  siteId: string;
  /** Bumped whenever banner texts/services/config change. */
  configVersion: string;
  /** Bumped whenever the privacy policy/purposes change → users are asked again. */
  policyVersion: string;
  /** API origin for logging consent (no trailing slash). Empty string disables logging. */
  apiBase?: string;
  privacyUrl?: string;
  imprintUrl?: string;
  /** Forced language; otherwise auto-detected (html lang → navigator). */
  lang?: string;
  /** Consent lifetime in days (default 365). */
  expiryDays?: number;
  /** Ask again after a full rejection after N days (default 180; CNIL recommendation ~6 months). */
  rejectReaskDays?: number;
  /** Categories that a Global Privacy Control signal denies (default ["marketing"]). */
  gpcCategories?: CategoryId[];
  /** Which optional categories this site actually uses (default all). */
  categories?: CategoryId[];
  services?: ServiceConfig[];
  consentMode?: { enabled?: boolean; waitForUpdate?: number; adsDataRedaction?: boolean; urlPassthrough?: boolean };
  /** Show the floating re-open button after a choice (default true). */
  floatingButton?: boolean;
  /** Reload the page after consent is withdrawn so already-running scripts stop (default true). */
  reloadOnWithdraw?: boolean;
  cookieDomain?: string;
  theme?: Partial<Record<"primary" | "primaryText" | "background" | "text" | "radius" | "font", string>>;
  /** Text overrides: { de: { title: "..." } } */
  texts?: Record<string, Record<string, string>>;
}

export interface ConsentRecord {
  /** schema version */
  v: 1;
  /** random UUID (pseudonymous consent ID) */
  id: string;
  /** ISO timestamp of the decision */
  ts: string;
  /** config version */
  cv: string;
  /** policy version */
  pv: string;
  /** banner (script) version */
  bv: string;
  c: Choices;
  /** per-service grants from embed placeholders */
  s: Record<string, boolean>;
  gpc: boolean;
  m: ConsentMethod;
}
