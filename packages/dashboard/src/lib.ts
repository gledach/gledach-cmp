/** Pure helpers (unit-tested). */
import type { Service, SiteConfig } from "./api";

export const CATEGORIES = ["necessary", "preferences", "statistics", "marketing"] as const;
export const OPTIONAL_CATEGORIES = ["preferences", "statistics", "marketing"] as const;
export const ROLES = ["owner", "admin", "editor", "viewer"] as const;

/** Banner text keys editable in the dashboard (others fall back to the built-in de/en defaults). */
export const TEXT_KEYS = ["title", "intro", "acceptAll", "rejectAll", "settings", "save"] as const;

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
}

export function parseOrigins(text: string): string[] {
  return text.split(/[\s,]+/).map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
}

/**
 * Merge a scanner declaration ({ services: [...] }) into a draft config. Existing services keep
 * manually edited fields; new cookies are added; new services are appended.
 */
export function mergeDeclaration(draft: SiteConfig, decl: unknown): { config: SiteConfig; added: string[]; updated: string[] } {
  if (!decl || typeof decl !== "object" || !Array.isArray((decl as { services?: unknown }).services)) throw new Error("Expected a scanner declaration.json with a services array");
  const incoming = (decl as { services: Service[] }).services;
  const services = [...(draft.services || [])].map((s) => ({ ...s }));
  const added: string[] = [];
  const updated: string[] = [];
  for (const s of incoming) {
    if (!s || typeof s.id !== "string" || typeof s.name !== "string") continue;
    const existing = services.find((x) => x.id === s.id);
    if (!existing) {
      services.push({ ...s });
      added.push(s.id);
      continue;
    }
    const cookies = [...new Set([...(existing.cookies || []), ...(s.cookies || [])])];
    if (cookies.length !== (existing.cookies || []).length) {
      existing.cookies = cookies;
      updated.push(s.id);
    }
  }
  return { config: { ...draft, services }, added, updated };
}

/** Draft config for the live preview iframe (no logging, policy forced so the banner always shows). */
export function previewConfig(siteId: string, draft: SiteConfig, lang: string) {
  return { ...draft, lang, siteId, configVersion: "preview", policyVersion: `preview-${Date.now()}`, apiBase: "/__preview-no-log", floatingButton: false };
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
