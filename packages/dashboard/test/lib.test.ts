import { describe, expect, it } from "vitest";
import { mergeDeclaration, parseOrigins, previewConfig, slugify } from "../src/lib";

describe("dashboard helpers", () => {
  it("slugifies site and org names (German umlauts too)", () => {
    expect(slugify("Bäckerei Müller & Söhne GmbH")).toBe("backerei-muller-sohne-gmbh");
    expect(slugify("Straße 42")).toBe("strasse-42");
  });
  it("parses origins from lines/commas and strips trailing slashes", () => {
    expect(parseOrigins("https://a.de/\n https://b.de, ,https://c.de")).toEqual(["https://a.de", "https://b.de", "https://c.de"]);
  });
  it("merges a scanner declaration without overwriting manual edits", () => {
    const draft = { services: [{ id: "google-analytics", name: "GA (custom name)", category: "statistics", cookies: ["_ga"] }] };
    const decl = { services: [{ id: "google-analytics", name: "Google Analytics", category: "statistics", cookies: ["_ga", "_ga_*"] }, { id: "youtube", name: "YouTube", category: "marketing" }] };
    const r = mergeDeclaration(draft, decl);
    expect(r.added).toEqual(["youtube"]);
    expect(r.updated).toEqual(["google-analytics"]);
    expect(r.config.services![0]).toMatchObject({ name: "GA (custom name)", cookies: ["_ga", "_ga_*"] });
    expect(draft.services[0]!.cookies).toEqual(["_ga"]); // input not mutated
    expect(() => mergeDeclaration(draft, { nope: 1 })).toThrow(/declaration/);
  });
  it("preview config never logs and always shows the banner", () => {
    const c = previewConfig("s", { privacyUrl: "/p" }, "en");
    expect(c.apiBase).toBe("/__preview-no-log");
    expect(c.policyVersion).toMatch(/^preview-/);
    expect(c.lang).toBe("en");
  });
});
