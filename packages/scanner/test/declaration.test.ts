import { describe, expect, it } from "vitest";
import { buildDeclaration, duration, toHtml, toMarkdown } from "../src/declaration";
import { buildReport, type Item } from "../src/scan";

const item = (over: Partial<Item>): Item => ({
  type: "cookie", name: "x", host: "www.example.de", thirdParty: false, beforeConsent: false, afterConsent: true, pages: ["https://www.example.de/"],
  expiresDays: 30, classification: { category: "unclassified", source: "none" }, ...over,
});

const items: Item[] = [
  item({ name: "_ga", expiresDays: 730, classification: { category: "statistics", source: "ocd", platform: "Google Analytics", controller: "Google", description: "ID used to identify users", privacyUrl: "https://policies.google.com/privacy" } }),
  item({ name: "_ga_ABC", expiresDays: 730, classification: { category: "statistics", source: "ocd", platform: "Google Analytics", controller: "Google" } }),
  item({ name: "gledach_consent", expiresDays: 365, beforeConsent: false, classification: { category: "necessary", source: "builtin" } }),
  item({ type: "request", name: "fonts.googleapis.com", host: "fonts.googleapis.com", thirdParty: true, beforeConsent: true, classification: { category: "preferences", source: "host", service: "Google Fonts", provider: "Google", thirdCountry: true, note: "LG München I" } }),
  item({ name: "<script>", beforeConsent: true }),
];

describe("report findings", () => {
  it("non-necessary before consent = violation; unclassified = warning; after consent = fine", () => {
    const r = buildReport("https://www.example.de", ["https://www.example.de/"], "gledachCMP.acceptAll()", items);
    expect(r.violations.map((v) => v.name)).toEqual(["fonts.googleapis.com"]);
    expect(r.violations[0]!.message).toContain("LG München I");
    expect(r.warnings.map((w) => w.name)).toEqual(["<script>"]);
    expect(r.summary).toMatchObject({ cookies: 4, thirdPartyHosts: 1, violations: 1, warnings: 1 });
  });
  it("warns when consent could not be accepted", () => {
    const r = buildReport("https://www.example.de", [], null, []);
    expect(r.warnings[0]!.message).toMatch(/accept-selector/);
  });
});

describe("declaration", () => {
  const report = buildReport("https://www.example.de", ["https://www.example.de/"], "x", items);
  it("groups by service in a dashboard-importable shape", () => {
    const d = buildDeclaration(report);
    const ga = d.services.find((s) => s.id === "google-analytics")!;
    expect(ga).toMatchObject({ name: "Google Analytics", category: "statistics", provider: "Google", cookies: ["_ga", "_ga_ABC"], privacyUrl: "https://policies.google.com/privacy" });
    expect(ga.purpose.en).toBe("ID used to identify users");
    expect(d.services[0]!.category).toBe("necessary"); // sorted by category
    expect(d.services.find((s) => s.id === "google-fonts")).toMatchObject({ thirdCountry: true, category: "preferences" });
    expect(d.unclassified).toEqual([{ type: "cookie", name: "<script>", host: "www.example.de" }]);
    for (const s of d.services) for (const c of s.cookies ?? []) expect(c).toMatch(/^[\w.\-*]{1,100}$/);
  });
  it("renders escaped HTML and Markdown tables in de/en", () => {
    const html = toHtml(report, "de");
    expect(html).toContain("<th scope=\"col\">Laufzeit</th>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(toMarkdown(report, "en")).toMatch(/\| _ga \| Cookie \| www\.example\.de \| Google \| ID used to identify users \| Statistics \| 2 years \| No \|/);
    expect(toMarkdown(report, "de")).toContain("| 2 Jahre |");
  });
  it("formats durations", () => {
    expect(duration(item({ expiresDays: null }))).toEqual({ de: "Sitzung", en: "Session" });
    expect(duration(item({ expiresDays: 1 }))).toEqual({ de: "1 Tag", en: "1 day" });
    expect(duration(item({ type: "localStorage" })).en).toMatch(/Persistent/);
  });
});
