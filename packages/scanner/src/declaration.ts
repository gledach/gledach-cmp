/** Cookie declaration from a scan report: dashboard-importable JSON + Markdown/HTML tables (de/en). */
import type { Category } from "./hosts";
import type { Item, ScanReport } from "./scan";

export interface DeclService {
  id: string;
  name: string;
  category: Category;
  provider?: string;
  thirdCountry?: boolean;
  privacyUrl?: string;
  cookies: string[];
  duration?: string;
  purpose: { de: string; en: string };
  items: Array<{ type: string; name: string; host: string; duration: { de: string; en: string }; description?: string }>;
}
export interface Declaration {
  generatedAt: string;
  generator: string;
  site: string;
  /** Import into the dashboard (Services → "Import scanner declaration.json"). */
  services: Array<Omit<DeclService, "items">>;
  unclassified: Array<{ type: string; name: string; host: string }>;
}

const PURPOSE: Record<Category, { de: string; en: string }> = {
  necessary: { de: "Technisch erforderlich für den Betrieb der Website.", en: "Technically required to operate the website." },
  preferences: { de: "Speichert Einstellungen oder bindet externe Inhalte/Funktionen ein.", en: "Stores preferences or embeds external content/features." },
  statistics: { de: "Statistik und Reichweitenmessung.", en: "Statistics and audience measurement." },
  marketing: { de: "Marketing, Werbung und eingebettete Inhalte Dritter mit Tracking.", en: "Marketing, advertising and third-party embeds with tracking." },
};
const CAT_LABEL = {
  de: { necessary: "Notwendig", preferences: "Präferenzen", statistics: "Statistik", marketing: "Marketing" },
  en: { necessary: "Necessary", preferences: "Preferences", statistics: "Statistics", marketing: "Marketing" },
} as const;
const TYPE_LABEL = {
  de: { cookie: "Cookie", localStorage: "Local Storage", sessionStorage: "Session Storage", request: "Verbindung" },
  en: { cookie: "Cookie", localStorage: "Local storage", sessionStorage: "Session storage", request: "Request" },
} as const;

const COOKIE_RE = /^[\w.\-*]{1,100}$/;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "service";

export function duration(it: Item): { de: string; en: string } {
  if (it.type === "request") return { de: "–", en: "–" };
  if (it.type === "sessionStorage" || (it.type === "cookie" && it.expiresDays === null)) return { de: "Sitzung", en: "Session" };
  if (it.type === "localStorage") return { de: "Dauerhaft (bis gelöscht)", en: "Persistent (until cleared)" };
  const d = it.expiresDays ?? 0;
  if (d < 1) return { de: "< 1 Tag", en: "< 1 day" };
  if (d >= 360) {
    const y = Math.round(d / 365);
    return { de: `${y} ${y === 1 ? "Jahr" : "Jahre"}`, en: `${y} ${y === 1 ? "year" : "years"}` };
  }
  return { de: `${d} ${d === 1 ? "Tag" : "Tage"}`, en: `${d} ${d === 1 ? "day" : "days"}` };
}

export function buildDeclaration(report: ScanReport): Declaration {
  const groups = new Map<string, DeclService>();
  const unclassified: Declaration["unclassified"] = [];
  for (const it of report.items) {
    const c = it.classification;
    if (c.category === "unclassified") {
      unclassified.push({ type: it.type, name: it.name, host: it.host });
      continue;
    }
    const name = c.service || c.platform || (c.category === "necessary" ? "Website (first party)" : `${it.host}`);
    const id = slug(name);
    let g = groups.get(id);
    if (!g) {
      g = {
        id, name, category: c.category as Category, provider: c.provider || c.controller, thirdCountry: c.thirdCountry,
        privacyUrl: c.privacyUrl && /^https?:\/\//.test(c.privacyUrl) ? c.privacyUrl : undefined,
        cookies: [], purpose: { ...PURPOSE[c.category as Category] }, items: [],
      };
      if (c.description) g.purpose.en = c.description.slice(0, 1000);
      groups.set(id, g);
    }
    const dur = duration(it);
    if (it.type !== "request") {
      if (COOKIE_RE.test(it.name) && !g.cookies.includes(it.name)) g.cookies.push(it.name);
      if (!g.duration && dur.de !== "–") g.duration = c.retention || dur.de;
    }
    g.items.push({ type: it.type, name: it.name, host: it.host, duration: dur, description: c.description });
  }
  const order: Category[] = ["necessary", "preferences", "statistics", "marketing"];
  const services = [...groups.values()].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name));
  return {
    generatedAt: report.scannedAt,
    generator: report.tool,
    site: report.site,
    services: services.map(({ items: _items, ...s }) => {
      const out: Omit<DeclService, "items"> = { ...s };
      if (!out.cookies.length) delete (out as Partial<DeclService>).cookies;
      for (const k of Object.keys(out) as Array<keyof typeof out>) if (out[k] === undefined) delete out[k];
      return out;
    }),
    unclassified,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const mdEsc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

interface Row { name: string; type: string; host: string; provider: string; purpose: string; category: string; duration: string; thirdCountry: string }

function rows(report: ScanReport, lang: "de" | "en"): Row[] {
  const out: Row[] = [];
  for (const it of report.items) {
    const c = it.classification;
    const cat = c.category === "unclassified" ? (lang === "de" ? "Nicht klassifiziert" : "Unclassified") : CAT_LABEL[lang][c.category];
    const purpose = c.category === "unclassified" ? (lang === "de" ? "Bitte prüfen" : "Please review") : lang === "en" && c.description ? c.description : PURPOSE[c.category][lang];
    out.push({
      name: it.name, type: TYPE_LABEL[lang][it.type], host: it.host, provider: c.service ? `${c.service} – ${c.provider ?? ""}` : c.controller || (it.thirdParty ? it.host : lang === "de" ? "Websitebetreiber" : "Website operator"),
      purpose, category: cat, duration: duration(it)[lang], thirdCountry: c.thirdCountry ? (lang === "de" ? "Ja (USA)" : "Yes (USA)") : lang === "de" ? "Nein" : "No",
    });
  }
  return out;
}

const HEAD = {
  de: ["Name", "Typ", "Domain", "Anbieter", "Zweck", "Kategorie", "Laufzeit", "Drittland"],
  en: ["Name", "Type", "Domain", "Provider", "Purpose", "Category", "Duration", "Third country"],
};

export function toMarkdown(report: ScanReport, lang: "de" | "en"): string {
  const t = lang === "de"
    ? { title: "Cookie-Erklärung", intro: `Automatisch erstellt am ${report.scannedAt.slice(0, 10)} für ${report.site} (${report.pages.length} Seiten). Bitte vor Veröffentlichung prüfen.` }
    : { title: "Cookie declaration", intro: `Generated on ${report.scannedAt.slice(0, 10)} for ${report.site} (${report.pages.length} pages). Please review before publishing.` };
  const lines = [`# ${t.title}`, "", t.intro, "", `| ${HEAD[lang].join(" | ")} |`, `|${HEAD[lang].map(() => "---").join("|")}|`];
  for (const r of rows(report, lang)) lines.push(`| ${[r.name, r.type, r.host, r.provider, r.purpose, r.category, r.duration, r.thirdCountry].map(mdEsc).join(" | ")} |`);
  return lines.join("\n") + "\n";
}

export function toHtml(report: ScanReport, lang: "de" | "en"): string {
  const title = lang === "de" ? "Cookie-Erklärung" : "Cookie declaration";
  const body = rows(report, lang)
    .map((r) => `<tr>${[r.name, r.type, r.host, r.provider, r.purpose, r.category, r.duration, r.thirdCountry].map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`)
    .join("\n");
  return `<section class="gledach-cookie-declaration" lang="${lang}">
<h2>${title}</h2>
<table>
<thead><tr>${HEAD[lang].map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
<tbody>
${body}
</tbody>
</table>
</section>
`;
}
