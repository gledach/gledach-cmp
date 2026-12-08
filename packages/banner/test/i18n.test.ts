import { afterEach, describe, expect, it } from "vitest";
import { detectLang, translator } from "../src/i18n";

describe("i18n", () => {
  afterEach(() => (document.documentElement.lang = ""));
  it("prefers explicit language", () => expect(detectLang("de-AT")).toBe("de"));
  it("falls back to <html lang>", () => {
    document.documentElement.lang = "de";
    expect(detectLang()).toBe("de");
  });
  it("falls back to en for unsupported languages", () => expect(detectLang("xx")).toBe("en"));
  it("interpolates and applies overrides", () => {
    const t = translator("en", { en: { title: "Hi {name}" } });
    expect(t("title", { name: "Ada" })).toBe("Hi Ada");
    expect(translator("de")("acceptAll")).toBe("Alle akzeptieren");
    expect(translator("de")("rejectAll")).toBe("Alle ablehnen");
  });
});
