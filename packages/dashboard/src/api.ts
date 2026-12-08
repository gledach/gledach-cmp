/** Tiny same-origin API client. Session lives in an HttpOnly cookie set by Better Auth. */
export class ApiError extends Error {
  constructor(public status: number, public body: Record<string, unknown>) {
    super(String(body.detail || body.message || body.error || `HTTP ${status}`));
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body !== undefined || method !== "GET" ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : method !== "GET" ? "{}" : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) throw new ApiError(res.status, (data as Record<string, unknown>) || {});
  return data as T;
}

export const get = <T>(p: string) => request<T>("GET", p);
export const post = <T>(p: string, b?: unknown) => request<T>("POST", p, b ?? {});
export const put = <T>(p: string, b: unknown) => request<T>("PUT", p, b);
export const del = <T>(p: string) => request<T>("DELETE", p, {});

// ---- types mirrored from the Worker ----
export type Perm =
  | "site:create" | "site:update" | "site:publish" | "site:delete" | "consent:read" | "consent:export"
  | "stats:read" | "scan:import" | "member:create" | "invitation:create";
export interface Org { id: string; name: string; slug: string; role: string; permissions: Perm[] }
export interface Me { user: { id: string; email: string }; organizations: Org[] }
export interface Service {
  id: string; name: string; category: string; provider?: string; duration?: string; thirdCountry?: boolean;
  privacyUrl?: string; cookies?: string[]; purpose?: Record<string, string>;
}
export interface SiteConfig {
  privacyUrl?: string; imprintUrl?: string; lang?: string; categories?: string[]; services?: Service[];
  theme?: Record<string, string>; texts?: Record<string, Record<string, string>>; [k: string]: unknown;
}
export interface Site {
  id: string; organizationId: string; name: string; allowedOrigins: string[]; ipMode: string; retentionDays: number;
  configVersion: string; policyVersion: string; publishedAt: string | null; publishedBy: string | null;
  draft: SiteConfig; published: SiteConfig; unpublishedChanges: boolean; consents30d?: number;
}
export interface Version { config_version: string; policy_version: string; reconsent: boolean; note: string | null; published_at: string; published_by: string }
export interface LogRecord {
  receipt_id: string; created_at: string; method: string; policy_version: string; config_version: string; banner_version: string;
  choices: Record<string, boolean>; services: Record<string, boolean>; gpc: boolean; ua_family: string | null; key_prefix?: string;
}
export interface Stats {
  days: number; decisions: number; methods: Record<string, number>; rates: { acceptAll: number; rejectAll: number; custom: number };
  categoryOptIn: Record<string, number>; gpcShare: number; perDay: Array<{ day: string; method: string; n: number }>;
}

export const orgApi = (orgId: string) => `/admin/api/orgs/${encodeURIComponent(orgId)}`;
